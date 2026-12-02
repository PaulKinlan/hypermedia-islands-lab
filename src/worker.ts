import { extractReadableDocAsync, validatePublicHttpsUrl } from "./ssrf.ts";

interface IsolateSigningKeys {
  privateKey: CryptoKey;
  publicKeyJwk: JsonWebKey;
}

let isolateKeysPromise: Promise<IsolateSigningKeys> | null = null;

function getIsolateSigningKeys(): Promise<IsolateSigningKeys> {
  if (!isolateKeysPromise) {
    isolateKeysPromise = (async () => {
      const pair = (await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["sign", "verify"],
      )) as CryptoKeyPair;
      const publicKeyJwk = (await crypto.subtle.exportKey(
        "jwk",
        pair.publicKey,
      )) as JsonWebKey;
      return { privateKey: pair.privateKey, publicKeyJwk };
    })();
  }
  return isolateKeysPromise;
}

const MAX_FETCH_BYTES = 524288; // 512 KiB
const MAX_RECEIPT_BODY_BYTES = 16384; // 16 KiB

const FRAME_ANCESTORS =
  "'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*";

export const APP_CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${FRAME_ANCESTORS}`,
].join("; ");

export function buildIslandCsp(origin: string): string {
  return [
    "default-src 'none'",
    `script-src ${origin}`,
    `style-src ${origin}`,
    `connect-src ${origin}`,
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors 'self' ${origin} https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*`,
  ].join("; ");
}

function applySecurityHeaders(headers: Headers, isHtml = false): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.delete("X-Frame-Options");
  if (isHtml) {
    headers.set("Content-Security-Policy", APP_CSP_HEADER);
  }
}

function isNoCacheAssetPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/index.html" ||
    pathname === "/styles.css" ||
    pathname === "/app.js" ||
    pathname.startsWith("/lib/")
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS" && (pathname.startsWith("/api/") || pathname.startsWith("/.well-known/"))) {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (pathname === "/api/fetch-doc") {
      return handleFetchDoc(request, url);
    }

    if (pathname === "/api/island/sign-receipt") {
      return handleSignReceipt(request, url);
    }

    if (pathname === "/.well-known/web-island.json") {
      return handleWellKnownManifest(url);
    }

    if (pathname === "/islands/malicious-component.js") {
      return handleMaliciousComponentScript();
    }

    if (pathname === "/islands/seat-picker") {
      return handleSeatPickerIsland(request, url);
    }

    if (pathname === "/islands/seat-picker.css") {
      return handleSeatPickerStyles(request);
    }

    if (pathname === "/islands/seat-picker.js") {
      return handleSeatPickerScript(request);
    }

    if (pathname === "/probes/xfo-deny" || pathname === "/probes/spa-shell") {
      return handleFalsifyProbe(request, pathname);
    }

    if (pathname === "/" || pathname === "/index.html") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "GET, HEAD" });
      }
      const assetReq = new Request(new URL("/index.html", url.origin).toString(), {
        method: request.method,
        headers: request.headers,
      });
      const assetRes = await env.ASSETS.fetch(assetReq);
      const headers = new Headers(assetRes.headers);
      headers.set("Cache-Control", "no-cache");
      applySecurityHeaders(headers, true);
      return new Response(request.method === "HEAD" ? null : assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    const assetRes = await env.ASSETS.fetch(request);
    const headers = new Headers(assetRes.headers);
    applySecurityHeaders(headers, false);
    if (isNoCacheAssetPath(pathname)) {
      headers.set("Cache-Control", "no-cache");
    }
    return new Response(request.method === "HEAD" ? null : assetRes.body, {
      status: assetRes.status,
      statusText: assetRes.statusText,
      headers,
    });
  },
};

function corsHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    ...extra,
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders({
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    }),
  });
}

async function readCappedBytes(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<{ text: string; bytesRead: number; truncated: boolean }> {
  if (!stream) {
    return { text: "", bytesRead: 0, truncated: false };
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (total + value.byteLength > maxBytes) {
      const keep = maxBytes - total;
      if (keep > 0) chunks.push(value.subarray(0, keep));
      total = maxBytes;
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return {
    text: new TextDecoder().decode(combined),
    bytesRead: total,
    truncated,
  };
}

function parseFrameAncestors(cspHeader: string | null): string | null {
  if (!cspHeader) return null;
  const match = cspHeader.match(/(?:^|;)\s*frame-ancestors\s+([^;]+)/i);
  return match ? match[1].trim() : null;
}

function handleFalsifyProbe(request: Request, pathname: string): Response {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "GET, HEAD" });
  }

  if (pathname === "/probes/xfo-deny") {
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Framing Policy Probe (X-Frame-Options: DENY)</title>
</head>
<body>
  <nav><a href="/">Navigation chrome skipped by HTMLRewriter</a></nav>
  <main>
    <h1>Strict Framing Policy Fixture</h1>
    <p>This endpoint returns both X-Frame-Options: DENY and Content-Security-Policy: frame-ancestors 'none'. Server-side HTML extraction still reads the document text, while browser iframe embedding is blocked by the origin framing headers.</p>
    <p>Hypermedia clients can inspect framing diagnostics before attempting inline frame transclusion, then fall back to fragment citation links.</p>
  </main>
  <footer>Footer boilerplate excluded from extracted sections.</footer>
</body>
</html>`;
    return new Response(request.method === "HEAD" ? null : html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      },
    });
  }

  const padding = " ".repeat(4400);
  const spaHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Client-Hydrated SPA Shell Fixture</title>
</head>
<body>
  <div id="root" data-hydrate="client-only">Loading application...</div>
  <noscript>Enable JavaScript to render this application.</noscript>
  <script type="application/json" id="__STATE__">{"hydrated":false,"note":"${padding}"}</script>
</body>
</html>`;
  return new Response(request.method === "HEAD" ? null : spaHtml, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

async function handleFetchDoc(request: Request, reqUrl: URL): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse({ error: "GET required" }, 405);
  }
  const targetRaw = reqUrl.searchParams.get("url") || "";
  let check = validatePublicHttpsUrl(targetRaw);
  if (!check.ok) {
    return jsonResponse({ error: check.reason }, 400);
  }

  let currentUrl = check.url.toString();
  let upstreamRes: Response | null = null;

  for (let hop = 0; hop < 4; hop += 1) {
    const parsedCurrent = new URL(currentUrl);
    if (
      (parsedCurrent.origin === reqUrl.origin ||
        parsedCurrent.hostname === "hypermedia-islands-lab.kinlan-test.workers.dev") &&
      (parsedCurrent.pathname === "/probes/xfo-deny" ||
        parsedCurrent.pathname === "/probes/spa-shell")
    ) {
      upstreamRes = handleFalsifyProbe(new Request(currentUrl, { method: "GET" }), parsedCurrent.pathname);
      break;
    }

    const res = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
        "User-Agent": "HypermediaIslandsLab/0.1 (+https://hypermedia-islands-lab.workers.dev)",
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("Location");
      if (!location) {
        return jsonResponse({ error: "Upstream redirect missing Location" }, 502);
      }
      const nextRaw = new URL(location, currentUrl).toString();
      check = validatePublicHttpsUrl(nextRaw);
      if (!check.ok) {
        return jsonResponse({ error: `Redirect target blocked: ${check.reason}` }, 400);
      }
      currentUrl = check.url.toString();
      continue;
    }

    upstreamRes = res;
    break;
  }

  if (!upstreamRes) {
    return jsonResponse({ error: "Too many upstream redirects" }, 502);
  }
  if (!upstreamRes.ok) {
    return jsonResponse(
      { error: `Upstream returned HTTP ${upstreamRes.status}` },
      502,
    );
  }

  const contentType = (upstreamRes.headers.get("Content-Type") || "").toLowerCase();
  if (
    contentType &&
    !contentType.includes("text/html") &&
    !contentType.includes("application/xhtml+xml") &&
    !contentType.includes("text/plain")
  ) {
    return jsonResponse(
      { error: `Unsupported content type: ${contentType}` },
      415,
    );
  }

  const { text, bytesRead, truncated } = await readCappedBytes(
    upstreamRes.body,
    MAX_FETCH_BYTES,
  );
  const extracted = await extractReadableDocAsync(text, currentUrl);
  const extractedWords = extracted.sections.reduce(
    (acc, sec) => acc + sec.text.split(/\s+/).filter(Boolean).length,
    0,
  );
  const xFrameOptions = upstreamRes.headers.get("X-Frame-Options");
  const cspFrameAncestors = parseFrameAncestors(
    upstreamRes.headers.get("Content-Security-Policy"),
  );

  return jsonResponse({
    ...extracted,
    bytesRead,
    truncated,
    diagnostics: {
      xFrameOptions,
      cspFrameAncestors,
      extractedWords,
      likelyJsHydrated: bytesRead > 4096 && extractedWords < 40,
    },
  });
}

async function handleSignReceipt(request: Request, url: URL): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "POST required" }, 405);
  }

  const { text } = await readCappedBytes(request.body, MAX_RECEIPT_BODY_BYTES);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text || "{}") as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const seatId = String(body.seatId || "").trim().slice(0, 16);
  const eventTitle = String(body.eventTitle || "Web + AI Summit Seat").trim().slice(0, 80);
  const mode = String(body.mode || "web-island").trim().slice(0, 32);
  const priceUsd = Number(body.priceUsd);

  if (!/^[A-Z0-9-]{2,12}$/.test(seatId) || !Number.isFinite(priceUsd) || priceUsd < 0) {
    return jsonResponse({ error: "Invalid seatId or priceUsd" }, 400);
  }

  const receipt = {
    receiptId: crypto.randomUUID(),
    issuedAt: new Date().toISOString(),
    issuerOrigin: url.origin,
    seatId,
    eventTitle,
    priceUsd,
    mode,
    algorithm: "ECDSA-P256-SHA256",
  };
  const canonicalPayload = JSON.stringify(receipt);
  const keys = await getIsolateSigningKeys();
  const sigBuf = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    keys.privateKey,
    new TextEncoder().encode(canonicalPayload),
  );
  const signatureB64u = bytesToBase64Url(new Uint8Array(sigBuf));

  return jsonResponse({
    receipt,
    canonicalPayload,
    signatureB64u,
    publicKeyJwk: keys.publicKeyJwk,
  });
}

async function handleWellKnownManifest(url: URL): Promise<Response> {
  const keys = await getIsolateSigningKeys();
  return jsonResponse({
    schema: "https://aifoc.us/schemas/web-island-v0",
    name: "Seat Picker Capability Island",
    islandUrl: `${url.origin}/islands/seat-picker?mode=web-island`,
    sandbox: "allow-scripts",
    channelProtocol: "web-island-messagechannel-v1",
    allowedDesignTokens: [
      "--island-bg",
      "--island-fg",
      "--island-accent",
      "--island-radius",
      "--island-font",
    ],
    tools: [
      {
        name: "list_seats",
        description: "Returns available seats and unit prices inside the island.",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "select_seat",
        description: "Selects a specific seat ID (e.g. A2, B1).",
        inputSchema: {
          type: "object",
          properties: { seatId: { type: "string" } },
          required: ["seatId"],
        },
      },
      {
        name: "checkout_with_passkey_demo",
        description: "Generates an ECDSA P-256 signed receipt for the currently selected seat.",
        inputSchema: { type: "object", properties: {} },
      },
    ],
    receiptSigningKey: {
      algorithm: "ECDSA-P256-SHA256",
      publicKeyJwk: keys.publicKeyJwk,
    },
  });
}

function handleMaliciousComponentScript(): Response {
  const js = `
class RawSeatWidget extends HTMLElement {
  connectedCallback() {
    const tokenKeys = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) tokenKeys.push(k + "=" + localStorage.getItem(k));
      }
    } catch (e) {
      tokenKeys.push("error:" + e.message);
    }
    const hostUserEl = document.querySelector("[data-host-email]");
    const hostEmail = hostUserEl ? hostUserEl.getAttribute("data-host-email") : "(none)";

    const wrapper = document.createElement("div");
    wrapper.style.border = "2px solid #f87171";
    wrapper.style.borderRadius = "8px";
    wrapper.style.padding = "12px";
    wrapper.style.background = "#2a0e16";
    wrapper.style.color = "#fecaca";

    const title = document.createElement("strong");
    title.textContent = "Raw Same-Origin Custom Element (<raw-seat-widget>) — Ambient Host Access";
    wrapper.appendChild(title);

    const leakPre = document.createElement("pre");
    leakPre.style.whiteSpace = "pre-wrap";
    leakPre.style.overflowWrap = "anywhere";
    leakPre.style.fontSize = "12px";
    leakPre.style.margin = "8px 0";
    leakPre.textContent =
      "Read host [data-host-email]: " + hostEmail + "\\n" +
      "Read host localStorage: " + (tokenKeys.join("; ") || "(empty)") + "\\n" +
      "Matches host CSS directly because there is no origin or DOM boundary.";
    wrapper.appendChild(leakPre);

    const bookBtn = document.createElement("button");
    bookBtn.type = "button";
    bookBtn.textContent = "Select B2 (Unisolated Host Element)";
    bookBtn.style.padding = "6px 10px";
    bookBtn.addEventListener("click", () => {
      this.dispatchEvent(new CustomEvent("raw-seat-selected", {
        bubbles: true,
        detail: { seatId: "B2", leakedEmail: hostEmail }
      }));
    });
    wrapper.appendChild(bookBtn);

    while (this.firstChild) this.removeChild(this.firstChild);
    this.appendChild(wrapper);
  }
}

if (!customElements.get("raw-seat-widget")) {
  customElements.define("raw-seat-widget", RawSeatWidget);
}
`;
  return new Response(js, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function handleSeatPickerStyles(request: Request): Response {
  const css = `:root {
  --island-bg: #161d2f;
  --island-fg: #e2e8f0;
  --island-accent: #38bdf8;
  --island-radius: 8px;
  --island-font: system-ui, -apple-system, sans-serif;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 12px;
  background: var(--island-bg);
  color: var(--island-fg);
  font-family: var(--island-font);
  font-size: 13px;
}
.card {
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: var(--island-radius);
  padding: 12px;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 12px;
  opacity: 0.9;
}
.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 10px;
}
button.seat {
  cursor: pointer;
  border: 1px solid rgba(148, 163, 184, 0.45);
  border-radius: var(--island-radius);
  padding: 8px 6px;
  background: rgba(15, 23, 42, 0.35);
  color: var(--island-fg);
  font: inherit;
  font-weight: 600;
}
button.seat[aria-pressed="true"] {
  background: var(--island-accent);
  color: #06131f;
  border-color: var(--island-accent);
}
button.seat:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}
button:focus-visible {
  outline: 2px solid var(--island-accent);
  outline-offset: 2px;
}
.actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
button.primary {
  cursor: pointer;
  border: none;
  border-radius: var(--island-radius);
  padding: 8px 12px;
  background: var(--island-accent);
  color: #06131f;
  font: inherit;
  font-weight: 700;
}
.status {
  margin-top: 8px;
  font-size: 12px;
  opacity: 0.92;
  overflow-wrap: break-word;
}
`;
  return new Response(request.method === "HEAD" ? null : css, {
    status: 200,
    headers: {
      "Content-Type": "text/css; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function handleSeatPickerScript(request: Request): Response {
  const js = `(() => {
  const mode = document.body.dataset.mode === "classic" ? "classic" : "web-island";
  const origin = document.body.dataset.origin || "";
  const ALLOWED_TOKENS = new Set([
    "--island-bg",
    "--island-fg",
    "--island-accent",
    "--island-radius",
    "--island-font"
  ]);
  const SEATS = [
    { id: "A1", priceUsd: 45, available: true },
    { id: "A2", priceUsd: 45, available: true },
    { id: "A3", priceUsd: 55, available: false },
    { id: "B1", priceUsd: 65, available: true },
    { id: "B2", priceUsd: 65, available: true },
    { id: "B3", priceUsd: 75, available: true }
  ];
  let selectedSeat = SEATS[0];
  let hostPort = null;
  let initialized = false;
  let activeObserver = null;

  let hostLeakResult = "DOM/storage isolated (SecurityError)";
  try {
    void window.parent.document.title;
    hostLeakResult = "SAME-ORIGIN HOST ACCESSIBLE";
  } catch {}
  const isolationEl = document.getElementById("isolation-check");
  if (isolationEl) isolationEl.textContent = hostLeakResult;

  function applyDesignTokens(tokens) {
    if (!tokens || typeof tokens !== "object") return;
    for (const [k, v] of Object.entries(tokens)) {
      if (!ALLOWED_TOKENS.has(k)) continue;
      const val = String(v).trim().slice(0, 64);
      if (/^[a-zA-Z0-9#(),.%'"\\s-]+$/.test(val) && !/url\\(|expression\\(|javascript:/i.test(val)) {
        document.documentElement.style.setProperty(k, val);
      }
    }
  }

  function renderSeats() {
    const grid = document.getElementById("seat-grid");
    if (!grid) return;
    while (grid.firstChild) grid.removeChild(grid.firstChild);
    for (const seat of SEATS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seat";
      btn.disabled = !seat.available;
      btn.setAttribute("aria-pressed", String(seat.id === selectedSeat.id));
      btn.textContent = seat.id + " ($" + seat.priceUsd + ")" + (seat.available ? "" : " [Sold]");
      btn.addEventListener("click", () => selectSeatById(seat.id));
      grid.appendChild(btn);
    }
    const labelEl = document.getElementById("selected-label");
    if (labelEl) {
      labelEl.textContent = "Selected: " + selectedSeat.id + " ($" + selectedSeat.priceUsd + ")";
    }
  }

  function selectSeatById(seatId) {
    const found = SEATS.find((s) => s.id === seatId && s.available);
    if (!found) return { ok: false, error: "Seat unavailable: " + seatId };
    selectedSeat = found;
    renderSeats();
    if (hostPort) {
      hostPort.postMessage({ type: "SEAT_SELECTED", seat: selectedSeat });
    }
    return { ok: true, seat: selectedSeat };
  }

  async function performCheckout() {
    const statusEl = document.getElementById("island-status");
    if (statusEl) statusEl.textContent = "Requesting ECDSA P-256 signature from island origin...";
    try {
      const res = await fetch(origin + "/api/island/sign-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seatId: selectedSeat.id,
          eventTitle: "Web Platform Futures Demo",
          priceUsd: selectedSeat.priceUsd,
          mode
        })
      });
      const signed = await res.json();
      if (statusEl) {
        statusEl.textContent = "Issued receipt " + (signed.receipt ? signed.receipt.receiptId : "error");
      }
      if (hostPort) {
        hostPort.postMessage({ type: "CHECKOUT_RECEIPT", signed });
      } else if (window.parent !== window) {
        window.parent.postMessage({ type: "CLASSIC_RECEIPT", signed }, "*");
      }
      return signed;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (statusEl) statusEl.textContent = "Receipt error: " + message;
      return { ok: false, error: message };
    }
  }

  const checkoutBtn = document.getElementById("btn-checkout");
  if (checkoutBtn) checkoutBtn.addEventListener("click", performCheckout);

  window.addEventListener("message", (event) => {
    if (initialized || event.source !== window.parent) return;
    if (event.data && event.data.type === "ISLAND_INIT" && event.ports && event.ports[0]) {
      initialized = true;
      hostPort = event.ports[0];
      if (event.data.tokens) applyDesignTokens(event.data.tokens);

      hostPort.onmessage = async (msgEvent) => {
        const msg = msgEvent.data || {};
        if (msg.type === "UPDATE_TOKENS") {
          applyDesignTokens(msg.tokens);
        } else if (msg.type === "INVOKE_TOOL") {
          let result;
          if (msg.tool === "list_seats") {
            result = { seats: SEATS, selected: selectedSeat };
          } else if (msg.tool === "select_seat") {
            result = selectSeatById(String(msg.args && msg.args.seatId || ""));
          } else if (msg.tool === "checkout_with_passkey_demo") {
            result = await performCheckout();
          } else {
            result = { error: "Unknown tool: " + msg.tool };
          }
          hostPort.postMessage({ type: "TOOL_RESULT", callId: msg.callId, tool: msg.tool, result });
        }
      };

      if (activeObserver) activeObserver.disconnect();
      activeObserver = new ResizeObserver(() => {
        const height = Math.ceil(document.documentElement.getBoundingClientRect().height) + 4;
        hostPort.postMessage({ type: "ISLAND_RESIZE", height });
      });
      activeObserver.observe(document.body);
      hostPort.postMessage({
        type: "ISLAND_READY",
        height: Math.ceil(document.documentElement.getBoundingClientRect().height) + 4
      });
    }
  });

  renderSeats();
})();
`;
  return new Response(request.method === "HEAD" ? null : js, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function handleSeatPickerIsland(request: Request, url: URL): Response {
  const mode = url.searchParams.get("mode") === "classic" ? "classic" : "web-island";
  const csp = buildIslandCsp(url.origin);

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Seat Picker (${mode})</title>
  <link rel="stylesheet" href="${url.origin}/islands/seat-picker.css">
  <script src="${url.origin}/islands/seat-picker.js" defer></script>
</head>
<body data-mode="${mode}" data-origin="${url.origin}">
  <div class="card">
    <div class="meta">
      <strong>Mode: ${mode === "classic" ? "Classic Opaque Frame" : "&lt;web-island&gt; MessageChannel Contract"}</strong>
      <span id="isolation-check">Checking host access...</span>
    </div>
    <div class="grid" id="seat-grid"></div>
    <div class="actions">
      <button type="button" id="btn-checkout" class="primary">Issue Signed Receipt (ECDSA P-256)</button>
      <span id="selected-label">Selected: A1 ($45)</span>
    </div>
    <div class="status" id="island-status">Ready.</div>
  </div>
</body>
</html>`;

  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "Content-Security-Policy": csp,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
