import {
  PRELOADED_CORPUS,
  buildTextFragmentUrl,
  decodeTrail,
  encodeTrail,
  generatePcmWavBytes,
  mergeContexts,
  parseMediaTimeFragment,
  simulateLinkGraph,
  stretchTextLevels,
  verifyPinnedReceipt,
  verifyReceiptSignature,
} from "/lib/hypermedia-core.js";
import { highlightElement } from "/lib/syntax-highlight.js";

// ---------- Embed Mode (?embed=1) + ResizeObserver Height Bridge ----------
const isEmbedMode =
  new URLSearchParams(window.location.search).get("embed") === "1" ||
  window.self !== window.top;

if (isEmbedMode) {
  document.documentElement.dataset.embed = "1";
}

function initEmbedHeightBridge() {
  if (!isEmbedMode || !window.parent || window.parent === window) return;
  let rafId = 0;
  let lastHeight = 0;

  const postHeight = () => {
    rafId = 0;
    const height = Math.ceil(document.documentElement.scrollHeight);
    if (height > 0 && height !== lastHeight) {
      lastHeight = height;
      window.parent.postMessage({ type: "aifocus:lab-height", height }, "*");
    }
  };

  const schedule = () => {
    if (!rafId) {
      rafId = window.requestAnimationFrame(postHeight);
    }
  };

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(schedule);
    ro.observe(document.documentElement);
    if (document.body) ro.observe(document.body);
  }
  window.addEventListener("load", schedule);
  schedule();
}

initEmbedHeightBridge();

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, unknown>} [attrs]
 * @param {Array<Node | string | null | undefined> | Node | string | null} [children]
 * @returns {HTMLElementTagNameMap[K]}
 */
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (key === "className") {
      node.className = String(val);
    } else if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), /** @type {EventListener} */ (val));
    } else if (val !== null && val !== undefined) {
      node.setAttribute(key, String(val));
    }
  }
  const childList = Array.isArray(children) ? children : [children];
  for (const child of childList) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

/**
 * @param {Element | null} node
 */
function clearNode(node) {
  if (!node) return;
  while (node.firstChild) node.removeChild(node.firstChild);
}

/**
 * @param {string} id
 * @returns {HTMLElement | null}
 */
function byId(id) {
  return document.getElementById(id);
}

// Highlight static blueprint snippets via CSP-safe DOM tokenization.
for (const codeEl of document.querySelectorAll(".blueprint-code code")) {
  if (codeEl instanceof HTMLElement) {
    const lang = /** @type {import("/lib/syntax-highlight.js").HighlightLanguage} */ (
      codeEl.dataset.lang || "js"
    );
    highlightElement(codeEl, codeEl.textContent || "", lang);
  }
}

// ---------- Accessible Tabs ----------
const tabButtons = /** @type {HTMLButtonElement[]} */ (
  Array.from(document.querySelectorAll(".tab-btn"))
);

/**
 * @param {string} targetTab
 */
function activateTab(targetTab) {
  for (const btn of tabButtons) {
    const selected = btn.getAttribute("data-tab") === targetTab;
    btn.setAttribute("aria-selected", String(selected));
    btn.tabIndex = selected ? 0 : -1;
  }
  for (const panelId of ["hypermedia", "graph"]) {
    const panel = byId(`tab-${panelId}`);
    if (panel) panel.classList.toggle("hidden", panelId !== targetTab);
  }
}

tabButtons.forEach((btn, idx) => {
  btn.addEventListener("click", () => {
    const target = btn.getAttribute("data-tab");
    if (target) activateTab(target);
  });
  btn.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const nextIdx =
      event.key === "ArrowRight"
        ? (idx + 1) % tabButtons.length
        : (idx - 1 + tabButtons.length) % tabButtons.length;
    const nextBtn = tabButtons[nextIdx];
    const target = nextBtn.getAttribute("data-tab");
    if (target) {
      activateTab(target);
      nextBtn.focus();
    }
  });
});

// ---------- Tab 1: 4-Direction Hypermedia Surface ----------
/**
 * @typedef {import("/lib/hypermedia-core.js").CorpusDocument} CorpusDocument
 * @typedef {import("/lib/hypermedia-core.js").TrailStep} TrailStep
 */

const hyperState = {
  /** @type {CorpusDocument} */
  docA: PRELOADED_CORPUS[0],
  /** @type {CorpusDocument} */
  docB: PRELOADED_CORPUS[1],
  stretchDepth: 2,
  /** @type {TrailStep[]} */
  trail: decodeTrail(window.location.hash),
  /** @type {Map<string, string>} */
  liveSummaries: new Map(),
  /** @type {Map<string, CorpusDocument>} */
  sessionDocs: new Map(),
  /** @type {Record<string, unknown> | null} */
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

const docASelect = /** @type {HTMLSelectElement | null} */ (byId("doc-a-select"));
if (docASelect) {
  for (const doc of PRELOADED_CORPUS) {
    docASelect.appendChild(el("option", { value: doc.id || doc.url }, doc.title));
  }
  docASelect.addEventListener("change", () => {
    const found = PRELOADED_CORPUS.find((d) => (d.id || d.url) === docASelect.value);
    if (found) {
      hyperState.docA = found;
      renderHypermediaView();
    }
  });
}

/**
 * @param {{ xFrameOptions?: string | null, cspFrameAncestors?: string | null, extractedWords?: number, likelyJsHydrated?: boolean } | null} diag
 */
function renderFetchDiagnostics(diag) {
  const strip = byId("fetch-diagnostics");
  clearNode(strip);
  if (!strip || !diag) return;

  strip.appendChild(
    el(
      "span",
      { className: `badge ${diag.xFrameOptions ? "badge-danger" : "badge-ok"}` },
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
        ? `Hydration falsification (${diag.extractedWords ?? 0} static words)`
        : `Static HTML readable (${diag.extractedWords ?? 0} words)`,
    ),
  );
}

/**
 * @param {string} rawUrl
 */
async function loadExternalUrlIntoCardB(rawUrl) {
  const statusEl = byId("fetch-status");
  if (statusEl) statusEl.textContent = `Fetching ${rawUrl} via /api/fetch-doc...`;
  try {
    const res = await fetch(`/api/fetch-doc?url=${encodeURIComponent(rawUrl)}`);
    const data = await res.json();
    if (!res.ok) {
      hyperState.lastDiagnostics = {
        blocked: true,
        status: res.status,
        error: data.error || "Rejected",
        url: rawUrl,
      };
      renderFetchDiagnostics(null);
      if (statusEl) {
        statusEl.textContent = `SSRF / Origin Shield blocked (${res.status}): ${data.error || "Rejected"}`;
      }
      renderTrail();
      return;
    }
    hyperState.docB = data;
    hyperState.sessionDocs.set(String(data.url || rawUrl), data);
    hyperState.lastDiagnostics = data.diagnostics || null;
    renderFetchDiagnostics(data.diagnostics || null);
    if (statusEl) {
      statusEl.textContent = `Loaded '${data.title}' (${data.sections.length} sections, ${data.bytesRead} bytes${data.truncated ? ", capped at 512 KiB" : ""}).`;
    }
    renderHypermediaView();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (statusEl) statusEl.textContent = `Fetch error: ${msg}`;
  }
}

const fetchBtn = byId("btn-fetch-url");
const customUrlInput = /** @type {HTMLInputElement | null} */ (byId("custom-url-input"));
if (fetchBtn && customUrlInput) {
  fetchBtn.addEventListener("click", () => {
    const val = customUrlInput.value.trim();
    if (val) void loadExternalUrlIntoCardB(val);
  });
}

for (const presetBtn of document.querySelectorAll("[data-probe-url]")) {
  presetBtn.addEventListener("click", () => {
    const targetUrl = presetBtn.getAttribute("data-probe-url") || "";
    if (customUrlInput) customUrlInput.value = targetUrl;
    if (targetUrl) void loadExternalUrlIntoCardB(targetUrl);
  });
}

const depthInput = /** @type {HTMLInputElement | null} */ (byId("stretch-depth"));
if (depthInput) {
  depthInput.addEventListener("input", () => {
    hyperState.stretchDepth = Number(depthInput.value);
    const label = byId("stretch-depth-label");
    if (label) label.textContent = `Level ${hyperState.stretchDepth}`;
    if (typeof document.startViewTransition === "function") {
      document.startViewTransition(() => renderStretchAndMerge());
    } else {
      renderStretchAndMerge();
    }
  });
}

const summarizerBtn = byId("btn-summarizer");
if (summarizerBtn) {
  summarizerBtn.addEventListener("click", async () => {
    const statusEl = byId("summarizer-status");
    const win = /** @type {Record<string, any>} */ (/** @type {unknown} */ (window));
    const SummarizerCtor = win.Summarizer || (win.ai && win.ai.summarizer);
    if (!SummarizerCtor) {
      if (statusEl) {
        statusEl.textContent =
          "Built-in Summarizer API not exposed in this browser; deterministic StretchText levels active.";
      }
      return;
    }
    if (statusEl) statusEl.textContent = "Running browser Summarizer API over Card A sections...";
    try {
      const summarizer = await SummarizerCtor.create({ type: "key-points", length: "short" });
      for (const sec of hyperState.docA.sections.slice(0, 3)) {
        const result = await summarizer.summarize(sec.text);
        hyperState.liveSummaries.set(sec.id, String(result));
      }
      if (statusEl) statusEl.textContent = "Updated sections with built-in browser summary output.";
      renderStretchAndMerge();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (statusEl) statusEl.textContent = `Summarizer API unavailable: ${msg}`;
    }
  });
}

function renderStretchAndMerge() {
  const container = byId("stretch-container");
  clearNode(container);
  if (container) {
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
  }

  const mergeBox = byId("context-merge-container");
  clearNode(mergeBox);
  if (mergeBox) {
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
}

function renderLinksPanels() {
  const backContainer = byId("backlinks-container");
  clearNode(backContainer);
  if (backContainer) {
    const targetUrl = hyperState.docA.url.replace(/\/$/, "");
    const candidateDocs = [...PRELOADED_CORPUS, ...hyperState.sessionDocs.values()];
    /** @type {CorpusDocument[]} */
    const backlinks = [];
    const seen = new Set();
    for (const doc of candidateDocs) {
      const normalizedDocUrl = doc.url.replace(/\/$/, "");
      if (normalizedDocUrl === targetUrl || seen.has(normalizedDocUrl)) continue;
      if (doc.links.some((l) => l.href.replace(/\/$/, "") === targetUrl)) {
        seen.add(normalizedDocUrl);
        backlinks.push(doc);
      }
    }

    if (backlinks.length === 0) {
      backContainer.appendChild(el("div", { className: "lead" }, "No corpus or session backlinks recorded for this node."));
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
                  if (docASelect && src.id) docASelect.value = src.id;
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
  }

  const outContainer = byId("outbound-container");
  clearNode(outContainer);
  if (outContainer) {
    const links = (
      hyperState.docB.links && hyperState.docB.links.length > 0
        ? hyperState.docB.links
        : hyperState.docA.links
    ).slice(0, 7);
    for (const link of links) {
      outContainer.appendChild(
        el("div", { className: "controls outbound-row" }, [
          el(
            "a",
            { href: link.href, target: "_blank", rel: "noopener noreferrer", className: "outbound-link" },
            link.text || link.href,
          ),
          el(
            "button",
            {
              type: "button",
              className: "secondary",
              onClick: () => void loadExternalUrlIntoCardB(link.href),
            },
            "Transclude B",
          ),
        ]),
      );
    }
  }
}

/**
 * @param {string} title
 * @param {string} url
 * @param {string} note
 */
function addTrailStep(title, url, note) {
  hyperState.trail.push({ title, url, note });
  renderTrail();
}

function renderTrail() {
  const existingMedia = parseMediaTimeFragment(window.location.hash);
  const trailHash = encodeTrail(hyperState.trail);
  const combinedHash = existingMedia
    ? `${trailHash}&t=${existingMedia.start}${existingMedia.end !== null ? `,${existingMedia.end}` : ""}`
    : trailHash;
  history.replaceState(null, "", combinedHash);

  const preview = byId("trail-url-preview");
  if (preview) preview.textContent = `${window.location.origin}/${combinedHash}`;

  const list = byId("trail-list");
  clearNode(list);
  if (list) {
    hyperState.trail.forEach((step, idx) => {
      list.appendChild(
        el("div", { className: "card-box" }, [
          el("strong", { className: "trail-title" }, `${idx + 1}. ${step.title}`),
          el("div", { className: "trail-note" }, step.note),
          el("a", { href: step.url, target: "_blank", rel: "noopener noreferrer", className: "trail-url" }, step.url),
        ]),
      );
    });
  }

  const wireJson = JSON.stringify(
    {
      activeHash: combinedHash.slice(0, 72) + (combinedHash.length > 72 ? "..." : ""),
      cardATitle: hyperState.docA.title,
      cardBTitle: hyperState.docB.title,
      lastFetchDiagnostics: hyperState.lastDiagnostics,
      trailSteps: hyperState.trail,
    },
    null,
    2,
  );
  highlightElement(byId("hm-wire-state"), wireJson, "json");
}

highlightElement(
  byId("hm-code-ssrf"),
  [
    "// src/ssrf.ts — edge SSRF guard + streaming HTMLRewriter",
    "const check = validatePublicHttpsUrl(rawUrl);",
    "// Rejects loopback, 10/8, 172.16/12, 192.168/16, 169.254/16,",
    "// IPv6 ULA/link-local, embedded credentials, non-443 ports.",
    "// Redirects use redirect: 'manual' and re-check every Location hop.",
    "const { text, truncated } = await readCappedBytes(res.body, 524288);",
    "return await extractReadableDocAsync(text, currentUrl);",
  ].join("\n"),
  "js",
);

highlightElement(
  byId("hm-code-pinned"),
  [
    "// public/lib/hypermedia-core.js — pinned manifest key verification",
    "const manifest = await (await fetch('/.well-known/web-island.json')).json();",
    "const pinnedJwk = manifest.receiptSigningKey.publicKeyJwk;",
    "// Ignores any untrusted signed.publicKeyJwk attached inside the receipt:",
    "const valid = await verifyPinnedReceipt(signed, pinnedJwk);",
  ].join("\n"),
  "js",
);

const copyTrailBtn = byId("btn-copy-trail");
if (copyTrailBtn) {
  copyTrailBtn.addEventListener("click", async () => {
    const statusEl = byId("fetch-status");
    try {
      await navigator.clipboard.writeText(window.location.href);
      if (statusEl) statusEl.textContent = "Copied shareable #trail= URL to clipboard.";
    } catch {
      if (statusEl) statusEl.textContent = "Trail encoded into location.hash.";
    }
  });
}

const clearTrailBtn = byId("btn-clear-trail");
if (clearTrailBtn) {
  clearTrailBtn.addEventListener("click", () => {
    hyperState.trail = [];
    renderTrail();
  });
}

for (const regionEl of document.querySelectorAll("#spatial-regions .spatial-region")) {
  regionEl.addEventListener("click", () => {
    const label = regionEl.getAttribute("data-region") || "Spatial Region";
    addTrailStep(
      `Spatial Quadrant: ${label}`,
      `${window.location.origin}/#region=${encodeURIComponent(label)}`,
      "Reader-authored spatial region anchor",
    );
  });
}

// ---------- Real #t=start,end PCM WAV Audio Fragment Player ----------
const mediaAudio = /** @type {HTMLAudioElement | null} */ (byId("media-fragment-audio"));
const mediaStatus = byId("media-fragment-status");
/** @type {number | null} */
let activeSliceEnd = null;

if (mediaAudio) {
  const wavBytes = generatePcmWavBytes({ durationSec: 3.0, sampleRate: 8000 });
  const wavBlob = new Blob([wavBytes], { type: "audio/wav" });
  const wavUrl = URL.createObjectURL(wavBlob);
  mediaAudio.src = wavUrl;

  mediaAudio.addEventListener("timeupdate", () => {
    if (activeSliceEnd !== null && mediaAudio.currentTime >= activeSliceEnd) {
      mediaAudio.pause();
      if (mediaStatus) {
        mediaStatus.textContent = `Paused at fragment boundary t=${activeSliceEnd}s (3.0s PCM WAV Blob).`;
      }
      activeSliceEnd = null;
    }
  });
}

/**
 * @param {number} startSec
 * @param {number | null} endSec
 * @param {boolean} autoplay
 */
function seekAndPlayMediaSlice(startSec, endSec, autoplay) {
  if (!mediaAudio) return;
  activeSliceEnd = endSec;
  const applySeek = () => {
    mediaAudio.currentTime = Math.min(2.95, Math.max(0, startSec));
    if (autoplay) {
      void mediaAudio.play().catch(() => {
        if (mediaStatus) {
          mediaStatus.textContent = `Seeked to #t=${startSec}${endSec !== null ? `,${endSec}` : ""}. Press play on audio controls.`;
        }
      });
    }
  };
  if (mediaAudio.readyState >= 1) {
    applySeek();
  } else {
    mediaAudio.addEventListener("loadedmetadata", applySeek, { once: true });
  }
  if (mediaStatus) {
    mediaStatus.textContent = `Active #t=${startSec}${endSec !== null ? `,${endSec}` : ""} slice on 3.0s PCM WAV Blob (${autoplay ? "playing" : "seeked from location.hash"}).`;
  }
}

function syncMediaFragmentFromHash() {
  const slice = parseMediaTimeFragment(window.location.hash);
  if (slice) {
    seekAndPlayMediaSlice(slice.start, slice.end, false);
  }
}

window.addEventListener("hashchange", syncMediaFragmentFromHash);
syncMediaFragmentFromHash();

const playFragmentBtn = byId("btn-play-fragment");
if (playFragmentBtn) {
  playFragmentBtn.addEventListener("click", () => {
    const startSec = 0.4;
    const endSec = 1.6;
    seekAndPlayMediaSlice(startSec, endSec, true);
    const trailHash = encodeTrail(hyperState.trail);
    history.replaceState(null, "", `${trailHash}&t=${startSec},${endSec}`);
    addTrailStep(
      `PCM WAV Temporal Fragment (#t=${startSec},${endSec})`,
      `${window.location.origin}/#t=${startSec},${endSec}`,
      "1.2s playable slice inside 3.0s PCM WAV Blob",
    );
  });
}

// ---------- Pinned JWK Verification (/.well-known/web-island.json) ----------
/** @type {JsonWebKey | null} */
let pinnedPublicKeyJwk = null;

/**
 * @returns {Promise<JsonWebKey | null>}
 */
async function loadPinnedManifestKey() {
  if (pinnedPublicKeyJwk) return pinnedPublicKeyJwk;
  const badge = byId("pinned-verify-badge");
  try {
    const res = await fetch("/.well-known/web-island.json");
    const manifest = await res.json();
    const jwk = manifest?.receiptSigningKey?.publicKeyJwk || null;
    if (jwk) {
      pinnedPublicKeyJwk = jwk;
      if (badge) {
        badge.textContent = `Pinned JWK loaded (crv=${jwk.crv || "P-256"})`;
        badge.className = "badge badge-ok";
      }
    }
    return pinnedPublicKeyJwk;
  } catch {
    if (badge) {
      badge.textContent = "Failed to load /.well-known/web-island.json";
      badge.className = "badge badge-danger";
    }
    return null;
  }
}

void loadPinnedManifestKey();

const verifyPinnedBtn = byId("btn-verify-pinned");
if (verifyPinnedBtn) {
  verifyPinnedBtn.addEventListener("click", async () => {
    const badge = byId("pinned-verify-badge");
    const detail = byId("pinned-verify-detail");
    const pinned = await loadPinnedManifestKey();
    if (!pinned) return;
    try {
      const res = await fetch("/api/island/sign-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seatId: "B1", priceUsd: 65, mode: "web-island" }),
      });
      const signed = await res.json();
      const valid = await verifyPinnedReceipt(signed, pinned);
      if (badge) {
        badge.textContent = valid ? "PINNED JWK VERIFIED (true)" : "PINNED JWK FAILED (false)";
        badge.className = `badge ${valid ? "badge-ok" : "badge-danger"}`;
      }
      if (detail) {
        detail.textContent = `Verified receipt ${signed.receipt?.receiptId || ""} strictly against JWK pinned from /.well-known/web-island.json.`;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (detail) detail.textContent = `Verification error: ${msg}`;
    }
  });
}

const forgeAttackerBtn = byId("btn-forge-attacker");
if (forgeAttackerBtn) {
  forgeAttackerBtn.addEventListener("click", async () => {
    const badge = byId("pinned-verify-badge");
    const detail = byId("pinned-verify-detail");
    const pinned = await loadPinnedManifestKey();
    if (!pinned) return;

    const attackerPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const attackerJwk = await crypto.subtle.exportKey("jwk", attackerPair.publicKey);
    const forgedPayload = JSON.stringify({
      receiptId: "forged-attacker-receipt",
      issuedAt: new Date().toISOString(),
      seatId: "B1",
      priceUsd: 1,
      algorithm: "ECDSA-P256-SHA256",
    });
    const sigBuf = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      attackerPair.privateKey,
      new TextEncoder().encode(forgedPayload),
    );
    const bytes = new Uint8Array(sigBuf);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    const sigB64u = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

    const unpinnedResult = await verifyReceiptSignature(forgedPayload, sigB64u, attackerJwk);
    const pinnedResult = await verifyPinnedReceipt(
      { canonicalPayload: forgedPayload, signatureB64u: sigB64u, publicKeyJwk: attackerJwk },
      pinned,
    );

    if (badge) {
      badge.textContent = pinnedResult
        ? "UNEXPECTED PINNED PASS"
        : "FORGED KEY REJECTED (pinned=false)";
      badge.className = "badge badge-danger";
    }
    if (detail) {
      detail.textContent =
        `Attacker-signed receipt: naive unpinned verify=${unpinnedResult} (unsafe), pinned /.well-known JWK verify=${pinnedResult} (rejected).`;
    }
  });
}

function renderHypermediaView() {
  renderStretchAndMerge();
  renderLinksPanels();
  renderTrail();
}

// ---------- Tab 2: Link-Graph Simulator ----------
function renderSimulator() {
  const transEl = /** @type {HTMLInputElement | null} */ (byId("sim-transclusion"));
  const payEl = /** @type {HTMLInputElement | null} */ (byId("sim-paywall"));
  const synthEl = /** @type {HTMLInputElement | null} */ (byId("sim-synth"));
  if (!transEl || !payEl || !synthEl) return;

  const t = Number(transEl.value) / 100;
  const p = Number(payEl.value) / 100;
  const s = Number(synthEl.value) / 100;
  const valTrans = byId("val-transclusion");
  const valPay = byId("val-paywall");
  const valSynth = byId("val-synth");
  if (valTrans) valTrans.textContent = `${Math.round(t * 100)}%`;
  if (valPay) valPay.textContent = `${Math.round(p * 100)}%`;
  if (valSynth) valSynth.textContent = `${Math.round(s * 100)}%`;

  const sim = simulateLinkGraph({ transclusionRatio: t, paywallRatio: p, aiSynthesisRate: s });
  const totalsEl = byId("sim-totals");
  clearNode(totalsEl);
  if (totalsEl) {
    totalsEl.appendChild(
      el("span", { className: "badge badge-ok" }, `Open Web Total Score: ${sim.totals.openDiscoverability}`),
    );
    totalsEl.appendChild(
      el(
        "span",
        { className: `badge ${sim.totals.referralRetentionPct >= 60 ? "badge-warn" : "badge-danger"}` },
        `Enclosed Referral Retention: ${sim.totals.referralRetentionPct}%`,
      ),
    );
  }

  const svg = byId("graph-svg");
  if (svg) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    // Wide 560x320 coordinates with >=120px side margins so labels never clip.
    const coords = [
      [280, 44],
      [440, 102],
      [410, 232],
      [150, 232],
      [120, 102],
      [280, 158],
    ];

    for (const edge of sim.edges) {
      const [x1, y1] = coords[edge.from];
      const [x2, y2] = coords[edge.to];
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", String(x1));
      line.setAttribute("y1", String(y1));
      line.setAttribute("x2", String(x2));
      line.setAttribute("y2", String(y2));
      line.setAttribute("stroke", "var(--hairline-strong)");
      line.setAttribute("stroke-width", "1.5");
      svg.appendChild(line);
    }

    sim.nodes.forEach((node, idx) => {
      const [cx, cy] = coords[idx];
      const r = Math.max(12, Math.min(26, 10 + node.publisherReferral * 0.65));
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", String(cx));
      circle.setAttribute("cy", String(cy));
      circle.setAttribute("r", String(r));
      circle.setAttribute("fill", node.gated ? "var(--danger-soft)" : "var(--accent-soft)");
      circle.setAttribute("stroke", node.gated ? "var(--danger)" : "var(--accent)");
      circle.setAttribute("stroke-width", "2");
      svg.appendChild(circle);

      const txt = document.createElementNS("http://www.w3.org/2000/svg", "text");
      txt.setAttribute("x", String(cx));
      txt.setAttribute("y", String(cy + r + 15));
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("fill", "var(--ink)");
      txt.setAttribute("font-size", "11");
      txt.setAttribute("font-family", "var(--mono)");
      txt.textContent = `${node.id} (${node.publisherReferral})`;
      svg.appendChild(txt);
    });
  }

  const tbody = byId("sim-tbody");
  clearNode(tbody);
  if (tbody) {
    for (const row of sim.nodes) {
      const accessLabel = row.isAggregator
        ? "aggregator"
        : row.gated
          ? "paywall/login"
          : "open";
      const accessClass = row.gated ? "badge-danger" : "badge-ok";
      tbody.appendChild(
        el("tr", {}, [
          el("td", {}, row.label),
          el("td", {}, el("span", { className: `badge ${accessClass}` }, accessLabel)),
          el("td", {}, String(row.openScore)),
          el("td", {}, String(row.publisherReferral)),
          el("td", {}, `${row.deltaPct}%`),
        ]),
      );
    }
  }
}

for (const id of ["sim-transclusion", "sim-paywall", "sim-synth"]) {
  const input = byId(id);
  if (input) input.addEventListener("input", renderSimulator);
}

renderHypermediaView();
renderSimulator();
