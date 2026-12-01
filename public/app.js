import {
  PRELOADED_CORPUS,
  buildTextFragmentUrl,
  decodeTrail,
  encodeTrail,
  mergeContexts,
  sanitizeDesignTokens,
  simulateLinkGraph,
  stretchTextLevels,
  verifyReceiptSignature,
} from "/lib/hypermedia-core.js";
import { highlightElement } from "/lib/syntax-highlight.js";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (key === "className") {
      node.className = val;
    } else if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (val !== null && val !== undefined) {
      node.setAttribute(key, String(val));
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

// Highlight static blueprint snippets via CSP-safe DOM tokenization.
for (const codeEl of document.querySelectorAll(".blueprint-code code")) {
  highlightElement(codeEl, codeEl.textContent || "", codeEl.dataset.lang || "js");
}

// Seed synthetic fixture in host localStorage purely to illustrate Mode 3 ambient leakage.
try {
  localStorage.setItem("hypermedia_host_token", "syn-ambient-jwt-5512");
} catch {}

for (const btn of document.querySelectorAll(".tab-btn")) {
  btn.addEventListener("click", () => {
    const target = btn.getAttribute("data-tab");
    for (const other of document.querySelectorAll(".tab-btn")) {
      other.setAttribute("aria-selected", String(other === btn));
    }
    for (const panelId of ["hypermedia", "islands", "graph"]) {
      document.getElementById(`tab-${panelId}`).classList.toggle("hidden", panelId !== target);
    }
    if (target === "islands") {
      ensureIslandsMounted();
    }
  });
}

// ---------- Tab 1: 4-Direction Hypermedia Surface ----------
const hyperState = {
  docA: PRELOADED_CORPUS[0],
  docB: PRELOADED_CORPUS[1],
  stretchDepth: 2,
  trail: decodeTrail(window.location.hash),
  liveSummaries: new Map(),
  lastDiagnostics: null,
};

if (hyperState.trail.length === 0) {
  hyperState.trail = [
    {
      title: PRELOADED_CORPUS[0].title,
      url: buildTextFragmentUrl(PRELOADED_CORPUS[0].url, PRELOADED_CORPUS[0].sections[0].text),
      note: "Seed anchor: unidirectional vs bidirectional links",
    },
  ];
}

const docASelect = document.getElementById("doc-a-select");
for (const doc of PRELOADED_CORPUS) {
  docASelect.appendChild(el("option", { value: doc.id }, doc.title));
}
docASelect.addEventListener("change", () => {
  const found = PRELOADED_CORPUS.find((d) => d.id === docASelect.value);
  if (found) {
    hyperState.docA = found;
    renderHypermediaView();
  }
});

function renderFetchDiagnostics(diag) {
  const strip = document.getElementById("fetch-diagnostics");
  clearNode(strip);
  if (!diag) return;

  strip.appendChild(
    el(
      "span",
      { className: `badge ${diag.xFrameOptions ? "badge-warn" : "badge-ok"}` },
      `X-Frame-Options: ${diag.xFrameOptions || "none"}`,
    ),
  );
  strip.appendChild(
    el(
      "span",
      { className: `badge ${diag.cspFrameAncestors ? "badge-warn" : "badge-ok"}` },
      `CSP frame-ancestors: ${diag.cspFrameAncestors || "not set"}`,
    ),
  );
  strip.appendChild(
    el(
      "span",
      { className: `badge ${diag.likelyJsHydrated ? "badge-danger" : "badge-ok"}` },
      diag.likelyJsHydrated
        ? `Hydration risk (${diag.extractedWords} words extracted)`
        : `Static HTML readable (${diag.extractedWords} words)`,
    ),
  );
}

async function loadExternalUrlIntoCardB(rawUrl) {
  const statusEl = document.getElementById("fetch-status");
  statusEl.textContent = `Fetching ${rawUrl} via /api/fetch-doc...`;
  try {
    const res = await fetch(`/api/fetch-doc?url=${encodeURIComponent(rawUrl)}`);
    const data = await res.json();
    if (!res.ok) {
      hyperState.lastDiagnostics = { blocked: true, status: res.status, error: data.error || "Rejected", url: rawUrl };
      renderFetchDiagnostics(null);
      statusEl.textContent = `SSRF / Origin Shield blocked (${res.status}): ${data.error || "Rejected"}`;
      renderTrail();
      return;
    }
    hyperState.docB = data;
    hyperState.lastDiagnostics = data.diagnostics || null;
    renderFetchDiagnostics(hyperState.lastDiagnostics);
    statusEl.textContent = `Loaded '${data.title}' (${data.sections.length} sections, ${data.bytesRead} bytes${data.truncated ? ", capped at 512 KiB" : ""}).`;
    renderHypermediaView();
  } catch (err) {
    statusEl.textContent = `Fetch error: ${err.message}`;
  }
}

document.getElementById("btn-fetch-url").addEventListener("click", () => {
  const val = document.getElementById("custom-url-input").value.trim();
  if (val) loadExternalUrlIntoCardB(val);
});

for (const presetBtn of document.querySelectorAll("[data-probe-url]")) {
  presetBtn.addEventListener("click", () => {
    const targetUrl = presetBtn.getAttribute("data-probe-url") || "";
    const input = document.getElementById("custom-url-input");
    input.value = targetUrl;
    if (targetUrl) loadExternalUrlIntoCardB(targetUrl);
  });
}

const depthInput = document.getElementById("stretch-depth");
depthInput.addEventListener("input", () => {
  hyperState.stretchDepth = Number(depthInput.value);
  document.getElementById("stretch-depth-label").textContent = `Level ${hyperState.stretchDepth}`;
  if (document.startViewTransition) {
    document.startViewTransition(() => renderStretchAndMerge());
  } else {
    renderStretchAndMerge();
  }
});

document.getElementById("btn-summarizer").addEventListener("click", async () => {
  const statusEl = document.getElementById("summarizer-status");
  const SummarizerCtor = window.Summarizer || (window.ai && window.ai.summarizer);
  if (!SummarizerCtor) {
    statusEl.textContent = "Built-in Summarizer API not exposed in this browser; deterministic StretchText levels active.";
    return;
  }
  statusEl.textContent = "Running browser Summarizer API over Card A sections...";
  try {
    const summarizer = await SummarizerCtor.create({ type: "key-points", length: "short" });
    for (const sec of hyperState.docA.sections.slice(0, 3)) {
      const result = await summarizer.summarize(sec.text);
      hyperState.liveSummaries.set(sec.id, String(result));
    }
    statusEl.textContent = "Updated sections with built-in browser summary output.";
    renderStretchAndMerge();
  } catch (err) {
    statusEl.textContent = `Summarizer API unavailable: ${err.message}`;
  }
});

function renderStretchAndMerge() {
  const container = document.getElementById("stretch-container");
  clearNode(container);
  for (const sec of hyperState.docA.sections) {
    const expanded = stretchTextLevels(sec, hyperState.stretchDepth);
    const liveSummary = hyperState.liveSummaries.get(sec.id);
    const fragUrl = buildTextFragmentUrl(hyperState.docA.url, expanded.text);

    container.appendChild(
      el("div", { className: "stretch-item" }, [
        el("strong", {}, sec.heading),
        el("p", { className: "stretch-text" }, expanded.text),
        liveSummary
          ? el("p", { className: "stretch-ai" }, `Built-in Summarizer: ${liveSummary}`)
          : null,
        el("div", { className: "controls" }, [
          el("a", { href: fragUrl, target: "_blank", rel: "noopener noreferrer" }, "Text Fragment #:~:text="),
          el(
            "button",
            {
              type: "button",
              className: "secondary",
              onClick: () => addTrailStep(sec.heading, fragUrl, "Added from StretchText"),
            },
            "+ Add to #trail=",
          ),
        ]),
      ]),
    );
  }

  const mergeBox = document.getElementById("context-merge-container");
  clearNode(mergeBox);
  const merged = mergeContexts(hyperState.docA, hyperState.docB);
  mergeBox.appendChild(
    el("div", { className: "card-box" }, [
      el("strong", {}, merged.title),
      el("p", { className: "merge-summary" }, merged.combinedSummary),
      el(
        "div",
        {},
        merged.citations.map((c) =>
          el("div", { className: "merge-citation" }, [
            el("a", { href: c.fragmentUrl, target: "_blank", rel: "noopener noreferrer" }, `[${c.source} / ${c.heading}]`),
            ` ${c.lead}`,
          ]),
        ),
      ),
    ]),
  );
}

function renderLinksPanels() {
  const backContainer = document.getElementById("backlinks-container");
  clearNode(backContainer);
  const targetUrl = hyperState.docA.url;
  const backlinks = PRELOADED_CORPUS.filter(
    (doc) =>
      doc.id !== hyperState.docA.id &&
      doc.links.some((l) => l.href.replace(/\/$/, "") === targetUrl.replace(/\/$/, "")),
  );
  if (backlinks.length === 0) {
    backContainer.appendChild(el("div", { className: "lead" }, "No corpus backlinks recorded for this node."));
  } else {
    for (const src of backlinks) {
      backContainer.appendChild(
        el("div", { className: "card-box" }, [
          el("div", { className: "backlink-desc" }, `${src.title} links here (${src.url}).`),
          el(
            "button",
            {
              type: "button",
              className: "secondary",
              onClick: () => {
                docASelect.value = src.id;
                hyperState.docA = src;
                renderHypermediaView();
              },
            },
            `Load Backlink Source: ${src.title}`,
          ),
        ]),
      );
    }
  }

  const outContainer = document.getElementById("outbound-container");
  clearNode(outContainer);
  const links = (hyperState.docB.links && hyperState.docB.links.length > 0 ? hyperState.docB.links : hyperState.docA.links).slice(0, 7);
  for (const link of links) {
    outContainer.appendChild(
      el("div", { className: "controls outbound-row" }, [
        el("a", { href: link.href, target: "_blank", rel: "noopener noreferrer", className: "outbound-link" }, link.text || link.href),
        el(
          "button",
          {
            type: "button",
            className: "secondary",
            onClick: () => loadExternalUrlIntoCardB(link.href),
          },
          "Transclude B",
        ),
      ]),
    );
  }
}

function addTrailStep(title, url, note) {
  hyperState.trail.push({ title, url, note });
  renderTrail();
}

function renderTrail() {
  const hash = encodeTrail(hyperState.trail);
  history.replaceState(null, "", hash);
  const fullUrl = `${window.location.origin}/${hash}`;
  document.getElementById("trail-url-preview").textContent = fullUrl;

  const list = document.getElementById("trail-list");
  clearNode(list);
  hyperState.trail.forEach((step, idx) => {
    list.appendChild(
      el("div", { className: "card-box" }, [
        el("strong", { className: "trail-title" }, `${idx + 1}. ${step.title}`),
        el("div", { className: "trail-note" }, step.note),
        el("a", { href: step.url, target: "_blank", rel: "noopener noreferrer", className: "trail-url" }, step.url),
      ]),
    );
  });

  const wireJson = JSON.stringify(
    {
      activeHash: hash.slice(0, 72) + (hash.length > 72 ? "..." : ""),
      cardATitle: hyperState.docA.title,
      cardBTitle: hyperState.docB.title,
      lastFetchDiagnostics: hyperState.lastDiagnostics,
      trailSteps: hyperState.trail,
    },
    null,
    2,
  );
  highlightElement(document.getElementById("hm-wire-state"), wireJson, "json");
}

highlightElement(
  document.getElementById("hm-code-ssrf"),
  [
    "// src/ssrf.ts — edge SSRF guard executed before fetch()",
    "const check = validatePublicHttpsUrl(rawUrl);",
    "// Rejects loopback, 10/8, 172.16/12, 192.168/16, 169.254/16,",
    "// IPv6 ULA/link-local, embedded credentials, non-443 ports.",
    "// Redirects use redirect: 'manual' and re-check every Location hop.",
    "const { text, truncated } = await readCappedBytes(res.body, 524288);",
    "return extractReadableDoc(text, currentUrl);",
  ].join("\n"),
  "js",
);

document.getElementById("btn-copy-trail").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    document.getElementById("fetch-status").textContent = "Copied shareable #trail= URL to clipboard.";
  } catch {
    document.getElementById("fetch-status").textContent = "Trail encoded into location.hash.";
  }
});

document.getElementById("btn-clear-trail").addEventListener("click", () => {
  hyperState.trail = [];
  renderTrail();
});

for (const regionEl of document.querySelectorAll("#spatial-svg .svg-region")) {
  const appendSpatialAnchor = () => {
    const label = regionEl.getAttribute("data-region") || "SVG Region";
    addTrailStep(
      `SVG Quadrant: ${label}`,
      `${window.location.origin}/#svg-region=${encodeURIComponent(label)}`,
      "Reader-authored spatial diagram anchor",
    );
  };
  regionEl.addEventListener("click", appendSpatialAnchor);
  regionEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      appendSpatialAnchor();
    }
  });
}

document.getElementById("btn-play-fragment").addEventListener("click", () => {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(440, ctx.currentTime);
  osc.frequency.linearRampToValueAtTime(660, ctx.currentTime + 1.2);
  gain.gain.setValueAtTime(0.08, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 1.2);
  addTrailStep(
    "Web Audio Temporal Fragment (#t=0.4,1.6)",
    `${window.location.origin}/#t=0.4,1.6`,
    "1.2s synthesized temporal media anchor",
  );
});

function renderHypermediaView() {
  renderStretchAndMerge();
  renderLinksPanels();
  renderTrail();
}

// ---------- Tab 2: <web-island> 4-Mode Bench ----------
let islandMounted = false;
let islandReady = false;
let islandPort = null;
let callCounter = 0;
let lastSignedReceipt = null;
const islandLogLines = [];

const THEMES = {
  editorial: { "--island-bg": "#f8fafc", "--island-fg": "#0f172a", "--island-accent": "#1d4ed8", "--island-radius": "6px" },
  slate: { "--island-bg": "#161d2f", "--island-fg": "#e2e8f0", "--island-accent": "#38bdf8", "--island-radius": "8px" },
  amber: { "--island-bg": "#1c1917", "--island-fg": "#fef3c7", "--island-accent": "#f59e0b", "--island-radius": "10px" },
};

function appendIslandLog(line) {
  islandLogLines.push(line);
  if (islandLogLines.length > 18) islandLogLines.shift();
  highlightElement(document.getElementById("island-log"), islandLogLines.join("\n"), "wire");
}

function ensureIslandsMounted() {
  if (islandMounted) return;
  islandMounted = true;

  highlightElement(
    document.getElementById("island-code-verify"),
    [
      "// public/lib/hypermedia-core.js — host WebCrypto verification",
      "const key = await crypto.subtle.importKey(",
      "  'jwk', publicKeyJwk,",
      "  { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']",
      ");",
      "const valid = await crypto.subtle.verify(",
      "  { name: 'ECDSA', hash: 'SHA-256' },",
      "  key, sigBytes, new TextEncoder().encode(canonicalPayload)",
      ");",
    ].join("\n"),
    "js",
  );

  const script = document.createElement("script");
  script.src = "/islands/malicious-component.js";
  script.onload = () => {
    const mount = document.getElementById("mode3-mount");
    clearNode(mount);
    mount.appendChild(document.createElement("raw-seat-widget"));
  };
  document.head.appendChild(script);

  const frame = document.getElementById("web-island-frame");
  function sendInitChannel(force = false) {
    if (islandReady && !force) return;
    const channel = new MessageChannel();
    islandPort = channel.port1;
    islandPort.onmessage = async (event) => {
      const msg = event.data || {};
      if (msg.type === "ISLAND_READY" || msg.type === "ISLAND_RESIZE") {
        islandReady = true;
        frame.style.height = `${Math.max(160, Math.min(480, Number(msg.height) || 210))}px`;
        appendIslandLog(`ISLAND -> HOST | ${msg.type} height=${msg.height}px`);
      } else if (msg.type === "SEAT_SELECTED") {
        appendIslandLog(`ISLAND -> HOST | SEAT_SELECTED seat=${msg.seat.id} price=$${msg.seat.priceUsd}`);
      } else if (msg.type === "CHECKOUT_RECEIPT") {
        await handleSignedReceipt(msg.signed);
      } else if (msg.type === "TOOL_RESULT") {
        appendIslandLog(`ISLAND -> HOST | TOOL_RESULT ${msg.tool}: ${JSON.stringify(msg.result).slice(0, 110)}`);
        if (msg.tool === "checkout_with_passkey_demo" && msg.result && msg.result.receipt) {
          await handleSignedReceipt(msg.result);
        }
      }
    };
    const tokens = sanitizeDesignTokens(THEMES[document.getElementById("theme-select").value]);
    appendIslandLog(`HOST -> ISLAND | ISLAND_INIT [port2 transferred, tokens=${Object.keys(tokens).length}]`);
    frame.contentWindow?.postMessage({ type: "ISLAND_INIT", tokens }, "*", [channel.port2]);
  }

  frame.addEventListener("load", () => sendInitChannel(true));
  setTimeout(() => sendInitChannel(false), 120);
}

async function handleSignedReceipt(signed) {
  if (!signed || !signed.canonicalPayload) return;
  lastSignedReceipt = signed;
  const valid = await verifyReceiptSignature(signed.canonicalPayload, signed.signatureB64u, signed.publicKeyJwk);
  const badge = document.getElementById("verify-badge");
  badge.textContent = valid ? `ECDSA P-256 VERIFIED (${signed.receipt.seatId})` : "SIGNATURE INVALID";
  badge.className = `badge ${valid ? "badge-ok" : "badge-danger"}`;
  document.getElementById("btn-tamper-verify").disabled = false;
  appendIslandLog(`HOST VERIFY | crypto.subtle.verify=${valid} receipt=${signed.receipt.receiptId}`);
}

document.getElementById("theme-select").addEventListener("change", () => {
  if (!islandPort) return;
  const tokens = sanitizeDesignTokens(THEMES[document.getElementById("theme-select").value]);
  islandPort.postMessage({ type: "UPDATE_TOKENS", tokens });
  appendIslandLog(`HOST -> ISLAND | UPDATE_TOKENS ${JSON.stringify(tokens)}`);
});

function invokeIslandTool(tool, args = {}) {
  if (!islandPort) return;
  callCounter += 1;
  appendIslandLog(`HOST -> ISLAND | INVOKE_TOOL ${tool}(${JSON.stringify(args)})`);
  islandPort.postMessage({ type: "INVOKE_TOOL", callId: callCounter, tool, args });
}

document.getElementById("btn-tool-list").addEventListener("click", () => invokeIslandTool("list_seats"));
document.getElementById("btn-tool-select").addEventListener("click", () => invokeIslandTool("select_seat", { seatId: "B1" }));
document.getElementById("btn-tool-checkout").addEventListener("click", () => invokeIslandTool("checkout_with_passkey_demo"));

document.getElementById("btn-tamper-verify").addEventListener("click", async () => {
  if (!lastSignedReceipt) return;
  const tamperedPayload = lastSignedReceipt.canonicalPayload.replace('"priceUsd":', '"priceUsd":999');
  const valid = await verifyReceiptSignature(tamperedPayload, lastSignedReceipt.signatureB64u, lastSignedReceipt.publicKeyJwk);
  const badge = document.getElementById("verify-badge");
  badge.textContent = valid ? "UNEXPECTED VALID" : "TAMPER DETECTED (verify=false)";
  badge.className = "badge badge-danger";
  appendIslandLog(`TAMPER CHECK | altered priceUsd -> crypto.subtle.verify=${valid}`);
});

document.getElementById("btn-mode2-fail").addEventListener("click", () => {
  document.getElementById("mode2-status").textContent =
    "Blocked: host-synthesized HTML has no authenticated issuer session or signing key custody.";
});

// ---------- Tab 3: Link-Graph Simulator ----------
function renderSimulator() {
  const t = Number(document.getElementById("sim-transclusion").value) / 100;
  const p = Number(document.getElementById("sim-paywall").value) / 100;
  const s = Number(document.getElementById("sim-synth").value) / 100;
  document.getElementById("val-transclusion").textContent = `${Math.round(t * 100)}%`;
  document.getElementById("val-paywall").textContent = `${Math.round(p * 100)}%`;
  document.getElementById("val-synth").textContent = `${Math.round(s * 100)}%`;

  const sim = simulateLinkGraph({ transclusionRatio: t, paywallRatio: p, aiSynthesisRate: s });
  const totalsEl = document.getElementById("sim-totals");
  clearNode(totalsEl);
  totalsEl.appendChild(el("span", { className: "badge badge-ok" }, `Open Web Total Score: ${sim.totals.openDiscoverability}`));
  totalsEl.appendChild(
    el(
      "span",
      { className: `badge ${sim.totals.referralRetentionPct >= 60 ? "badge-warn" : "badge-danger"}` },
      `Enclosed Referral Retention: ${sim.totals.referralRetentionPct}%`,
    ),
  );

  const svg = document.getElementById("graph-svg");
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  const coords = [[210, 46], [350, 96], [310, 224], [110, 224], [70, 96], [210, 150]];

  for (const edge of sim.edges) {
    const [x1, y1] = coords[edge.from];
    const [x2, y2] = coords[edge.to];
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(x1));
    line.setAttribute("y1", String(y1));
    line.setAttribute("x2", String(x2));
    line.setAttribute("y2", String(y2));
    line.setAttribute("stroke", "#cfc8b8");
    line.setAttribute("stroke-width", "1.5");
    svg.appendChild(line);
  }

  sim.nodes.forEach((node, idx) => {
    const [cx, cy] = coords[idx];
    const r = Math.max(12, Math.min(28, 10 + node.publisherReferral * 0.7));
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", String(cx));
    circle.setAttribute("cy", String(cy));
    circle.setAttribute("r", String(r));
    circle.setAttribute("fill", node.gated ? "#fee2e2" : "#eff6ff");
    circle.setAttribute("stroke", node.gated ? "#b91c1c" : "#1d4ed8");
    circle.setAttribute("stroke-width", "2");
    svg.appendChild(circle);

    const txt = document.createElementNS("http://www.w3.org/2000/svg", "text");
    txt.setAttribute("x", String(cx));
    txt.setAttribute("y", String(cy + r + 13));
    txt.setAttribute("text-anchor", "middle");
    txt.setAttribute("fill", "#161614");
    txt.setAttribute("font-size", "10");
    txt.setAttribute("font-family", "JetBrains Mono, monospace");
    txt.textContent = `${node.id} (${node.publisherReferral})`;
    svg.appendChild(txt);
  });

  const tbody = document.getElementById("sim-tbody");
  clearNode(tbody);
  for (const row of sim.nodes) {
    tbody.appendChild(
      el("tr", {}, [
        el("td", {}, row.label),
        el("td", {}, el("span", { className: `badge ${row.gated ? "badge-danger" : "badge-ok"}` }, row.gated ? "paywall/login" : "open")),
        el("td", {}, String(row.openScore)),
        el("td", {}, String(row.publisherReferral)),
        el("td", {}, `${row.deltaPct}%`),
      ]),
    );
  }
}

for (const id of ["sim-transclusion", "sim-paywall", "sim-synth"]) {
  document.getElementById(id).addEventListener("input", renderSimulator);
}

renderHypermediaView();
renderSimulator();
