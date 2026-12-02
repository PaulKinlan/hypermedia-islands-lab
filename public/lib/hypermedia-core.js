/**
 * @typedef {object} CorpusSection
 * @property {string} id
 * @property {string} heading
 * @property {number} level
 * @property {string} text
 * @property {string} [fragmentUrl]
 */

/**
 * @typedef {object} CorpusLink
 * @property {string} href
 * @property {string} text
 */

/**
 * @typedef {object} CorpusDocument
 * @property {string} [id]
 * @property {string} url
 * @property {string} title
 * @property {CorpusSection[]} sections
 * @property {CorpusLink[]} links
 */

/**
 * @typedef {object} TrailStep
 * @property {string} title
 * @property {string} url
 * @property {string} note
 */

/**
 * @typedef {object} SignedReceiptPayload
 * @property {Record<string, unknown>} [receipt]
 * @property {string} canonicalPayload
 * @property {string} signatureB64u
 * @property {JsonWebKey} [publicKeyJwk]
 */

/** @type {CorpusDocument[]} */
export const PRELOADED_CORPUS = [
  {
    id: "hypermedia-4dir",
    url: "https://aifoc.us/hypermedia/",
    title: "Four-Direction Hypermedia Beyond <a>",
    sections: [
      {
        id: "h4-1",
        heading: "1. Beyond Unidirectional A -> B Navigation",
        level: 2,
        text: "HTML standardized one link direction: clicking an anchor discards the reader's current viewport and navigates forward from document A to document B. Returning context or inspecting how target B connects back requires external search indices or manual history backtracking. Without native inline inclusion, readers constantly open tabs just to verify a single cited paragraph. Bidirectional link metadata keeps source context visible while verifying upstream claims.",
      },
      {
        id: "h4-2",
        heading: "2. Bidirectional Links (B -> A) & Inline Transclusion (A <- B)",
        level: 2,
        text: "Ted Nelson's StretchText and transclusion allow fragments of document B to expand directly inside document A while retaining canonical citation pointers. Each expansion depth reveals additional detail without replacing the host document or breaking scroll position. Meanwhile, backlinks expose inbound references without relying on proprietary aggregators. Combining inline expansion with verifiable fragment URLs preserves attribution across every depth level.",
      },
      {
        id: "h4-3",
        heading: "3. Reader-Authored Regions and Trails (B <- A)",
        level: 2,
        text: "URL Text Fragments (#:~:text=), spatial diagram anchors, and temporal media fragments (#t=) turn passive readers into trail authors whose selections serialize directly inside shareable URLs. Because the entire trail encodes into location.hash as base64url JSON, zero server database state is required to share an annotated sequence. Reopening a trail URL restores both the ordered notes and the exact media time slice. Fragment addressing turns links from whole-page pointers into inspectable span citations.",
      },
    ],
    links: [
      { href: "https://aifoc.us/a-link-is-all-you-need/", text: "A link is all you need" },
      { href: "https://aifoc.us/embedding/", text: "Embeddable application islands" },
    ],
  },
  {
    id: "web-islands",
    url: "https://aifoc.us/embedding/",
    title: "Web Islands & Capability Composition",
    sections: [
      {
        id: "wi-1",
        heading: "1. The Composition Dilemma",
        level: 2,
        text: "Embedding interactive capability inside a portal or conversational shell presents an unresolved architectural triad. Raw iframes isolate origins cleanly, yet they block host typography, theme tokens, and intrinsic height negotiation. Host-synthesized HTML matches local styling visually, yet it strips publisher origin authentication and cryptographic key custody. Unisolated Web Components inherit the host DOM and localStorage directly, exposing ambient session tokens to third-party scripts.",
      },
      {
        id: "wi-2",
        heading: "2. The <web-island> Contract",
        level: 2,
        text: "An isolated sandbox combined with a typed MessageChannel contract exchanges only allowlisted design tokens, ResizeObserver geometry updates, and manifest-validated tool calls. Host pages never surrender ambient credentials or DOM references to embedded frames. Publisher origins can expose /.well-known/web-island.json manifests pinning their verification keys and declared tools. Separating UI layout coordination from origin authority keeps multi-vendor surfaces composable.",
      },
    ],
    links: [
      { href: "https://aifoc.us/hypermedia/", text: "Four-direction hypermedia" },
    ],
  },
  {
    id: "link-economy",
    url: "https://aifoc.us/a-link-is-all-you-need/",
    title: "Links, Transclusion & Crawler Incentives",
    sections: [
      {
        id: "le-1",
        heading: "1. Crawl-Then-Synthesize Equilibrium",
        level: 2,
        text: "When intermediaries absorb facts via transclusion or direct answer synthesis without transmitting referral traffic back to origin publishers, publishing incentives degrade rapidly. Origin authors respond by gating documents behind login walls, paywalls, and restrictive crawl policies. Each gated publisher removes outgoing and incoming edges from the public link graph. Over time, both referral traffic and open web discoverability contract together.",
      },
      {
        id: "le-2",
        heading: "2. Preserving Attribution in Synthesized Contexts",
        level: 2,
        text: "Fine-grained fragment citations (#:~:text=) and signed origin manifests allow automated clients to quote verifiable spans without stripping provenance. Explicit citation links let readers jump straight to the supporting sentence on the publisher's origin. Measuring referral retention under varying transclusion and paywall rates highlights where open indexing breaks down. Sustainable hypermedia depends on keeping attribution and click-through pathways intact.",
      },
    ],
    links: [
      { href: "https://aifoc.us/hypermedia/", text: "Four-direction hypermedia" },
      { href: "https://aifoc.us/embedding/", text: "Web Islands contract" },
    ],
  },
];

/**
 * @param {string} baseUrl
 * @param {string} textSpan
 * @returns {string}
 */
export function buildTextFragmentUrl(baseUrl, textSpan) {
  const cleanBase = String(baseUrl || "").split("#")[0];
  const words = String(textSpan || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .join(" ")
    .replace(/[,#]/g, "");
  if (!words) return cleanBase;
  return `${cleanBase}#:~:text=${encodeURIComponent(words)}`;
}

/**
 * @param {CorpusSection} section
 * @param {number} [depth=2]
 */
export function stretchTextLevels(section, depth = 2) {
  const numericDepth = Math.max(0, Math.min(3, Math.trunc(Number(depth) || 0)));
  const full = String(section.text || "").trim();
  const sentences = full.split(/(?<=[.!?])\s+/).filter(Boolean);

  let text;
  if (numericDepth === 0) {
    text = `[Headline Only] ${section.heading}`;
  } else if (numericDepth === 1) {
    text = sentences[0] || full;
  } else if (numericDepth === 2) {
    text = sentences.slice(0, 2).join(" ") || full;
  } else {
    text = full;
  }

  return {
    depth: numericDepth,
    heading: section.heading,
    text,
    wordCount: text ? text.split(/\s+/).length : 0,
    fragmentUrl: section.fragmentUrl || buildTextFragmentUrl("https://aifoc.us/", text),
  };
}

/**
 * @param {CorpusDocument | null | undefined} docA
 * @param {CorpusDocument | null | undefined} docB
 */
export function mergeContexts(docA, docB) {
  if (!docA || !docB) {
    return { title: "Empty Context", sharedTerms: /** @type {string[]} */ ([]), citations: [], combinedSummary: "" };
  }
  const secA = docA.sections || [];
  const secB = docB.sections || [];
  const wordsA = new Set(
    secA.map((s) => s.text).join(" ").toLowerCase().match(/[a-z]{5,}/g) || [],
  );
  const wordsB = new Set(
    secB.map((s) => s.text).join(" ").toLowerCase().match(/[a-z]{5,}/g) || [],
  );
  const sharedTerms = [...wordsA].filter((w) => wordsB.has(w)).slice(0, 8);

  const citations = [
    ...secA.slice(0, 2).map((s) => ({
      source: docA.title,
      heading: s.heading,
      lead: stretchTextLevels(s, 1).text,
      fragmentUrl: buildTextFragmentUrl(docA.url, s.text),
    })),
    ...secB.slice(0, 2).map((s) => ({
      source: docB.title,
      heading: s.heading,
      lead: stretchTextLevels(s, 1).text,
      fragmentUrl: buildTextFragmentUrl(docB.url, s.text),
    })),
  ];

  const combinedSummary =
    `Merged (${docA.title} ⊕ ${docB.title}) — ` +
    `Shared concepts: ${sharedTerms.join(", ") || "cross-domain synthesis"}. ` +
    citations.map((c) => `[${c.heading}] ${c.lead}`).join(" ");

  return {
    title: `${docA.title} ⊕ ${docB.title}`,
    sharedTerms,
    citations,
    combinedSummary,
  };
}

/**
 * @param {string} str
 * @returns {string}
 */
function utf8ToB64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * @param {string} b64u
 * @returns {string}
 */
function b64UrlToUtf8(b64u) {
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64u.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * @param {TrailStep[]} steps
 * @returns {string}
 */
export function encodeTrail(steps) {
  const normalized = (Array.isArray(steps) ? steps : []).slice(0, 20).map((s) => ({
    title: String(s.title || "").slice(0, 80),
    url: String(s.url || "").slice(0, 300),
    note: String(s.note || "").slice(0, 140),
  }));
  return `#trail=${utf8ToB64Url(JSON.stringify(normalized))}`;
}

/**
 * @param {string} hashString
 * @returns {TrailStep[]}
 */
export function decodeTrail(hashString) {
  const raw = String(hashString || "");
  const idx = raw.indexOf("trail=");
  if (idx === -1) return [];
  const payload = raw.slice(idx + "trail=".length).split("&")[0];
  if (!payload) return [];
  try {
    const parsed = JSON.parse(b64UrlToUtf8(payload));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === "object")
      .map((item) => ({
        title: String(item.title || ""),
        url: String(item.url || ""),
        note: String(item.note || ""),
      }));
  } catch {
    return [];
  }
}

/**
 * Parses W3C Media Fragment temporal syntax (`#t=start,end` or `#t=start`)
 * from a URL hash string (including combined hashes like `#trail=...&t=0.4,1.6`).
 * @param {string} hashString
 * @returns {{ start: number, end: number | null } | null}
 */
export function parseMediaTimeFragment(hashString) {
  const raw = String(hashString || "").replace(/^#/, "");
  if (!raw) return null;
  const parts = raw.split("&");
  for (const part of parts) {
    if (!part.startsWith("t=")) continue;
    const spec = part.slice(2).trim();
    const match = spec.match(/^(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?$/);
    if (!match) return null;
    const start = Number(match[1]);
    const end = match[2] !== undefined ? Number(match[2]) : null;
    if (!Number.isFinite(start) || start < 0) return null;
    if (end !== null && (!Number.isFinite(end) || end <= start)) return null;
    return { start, end };
  }
  return null;
}

/**
 * Synthesizes a valid 16-bit mono PCM RIFF/WAVE audio buffer in memory so
 * `<audio controls>` can seek and play real `#t=start,end` temporal slices.
 * @param {{ durationSec?: number, sampleRate?: number }} [options]
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function generatePcmWavBytes({ durationSec = 3.0, sampleRate = 8000 } = {}) {
  const clampedDuration = Math.max(0.5, Math.min(10, Number(durationSec) || 3.0));
  const clampedRate = Math.max(4000, Math.min(48000, Math.trunc(Number(sampleRate) || 8000)));
  const numSamples = Math.floor(clampedDuration * clampedRate);
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (/** @type {number} */ offset, /** @type {string} */ str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1 (mono)
  view.setUint32(24, clampedRate, true);
  view.setUint32(28, clampedRate * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let phase = 0;
  for (let i = 0; i < numSamples; i += 1) {
    const t = i / clampedRate;
    // Distinct tones per time band so seeking to #t=0.4,1.6 plays an audible transition.
    const freq = t < 0.4 ? 330 : t < 1.6 ? 440 + ((t - 0.4) / 1.2) * 220 : 523.25;
    phase += (2 * Math.PI * freq) / clampedRate;
    const edgeFade = Math.min(1, t / 0.03, (clampedDuration - t) / 0.03);
    const amplitude = 0.25 * Math.max(0, edgeFade);
    const sample = Math.max(-1, Math.min(1, Math.sin(phase) * amplitude));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  return new Uint8Array(buffer);
}

const ALLOWED_TOKENS = new Set([
  "--island-bg",
  "--island-fg",
  "--island-accent",
  "--island-radius",
  "--island-font",
]);

/**
 * @param {Record<string, unknown> | null | undefined} tokens
 * @returns {Record<string, string>}
 */
export function sanitizeDesignTokens(tokens) {
  /** @type {Record<string, string>} */
  const clean = {};
  if (!tokens || typeof tokens !== "object") return clean;
  for (const [key, val] of Object.entries(tokens)) {
    if (!ALLOWED_TOKENS.has(key)) continue;
    const str = String(val).trim().slice(0, 64);
    if (!/^[a-zA-Z0-9#(),.%'"\s-]+$/.test(str)) continue;
    if (/url\(|expression\(|javascript:/i.test(str)) continue;
    clean[key] = str;
  }
  return clean;
}

/**
 * @param {string} b64u
 * @returns {Uint8Array<ArrayBuffer>}
 */
function b64UrlToBytes(b64u) {
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64u.length % 4)) % 4);
  const bin = atob(padded);
  const buffer = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * @param {string} canonicalPayload
 * @param {string} signatureB64u
 * @param {JsonWebKey} publicKeyJwk
 * @returns {Promise<boolean>}
 */
export async function verifyReceiptSignature(
  canonicalPayload,
  signatureB64u,
  publicKeyJwk,
) {
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      publicKeyJwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const sigBytes = b64UrlToBytes(signatureB64u);
    const dataBytes = new TextEncoder().encode(canonicalPayload);
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      sigBytes,
      dataBytes,
    );
  } catch {
    return false;
  }
}

/**
 * Verifies a receipt strictly against a pinned public JWK loaded from
 * `/.well-known/web-island.json`, ignoring any untrusted `signed.publicKeyJwk`
 * embedded inside the receipt payload.
 * @param {SignedReceiptPayload | null | undefined} signed
 * @param {JsonWebKey | null | undefined} pinnedPublicKeyJwk
 * @returns {Promise<boolean>}
 */
export async function verifyPinnedReceipt(signed, pinnedPublicKeyJwk) {
  if (!signed || !pinnedPublicKeyJwk) return false;
  if (typeof signed.canonicalPayload !== "string" || typeof signed.signatureB64u !== "string") {
    return false;
  }
  return verifyReceiptSignature(
    signed.canonicalPayload,
    signed.signatureB64u,
    pinnedPublicKeyJwk,
  );
}

/**
 * @typedef {object} GraphNodeDef
 * @property {string} id
 * @property {string} label
 * @property {boolean} isAggregator
 * @property {number[]} out
 */

/**
 * Determines whether a graph node is gated behind a paywall/login wall.
 * The aggregator node (`index-hub`) is never gated; only publisher nodes are gated.
 * @param {GraphNodeDef} node
 * @param {number} index
 * @param {number} publisherCount
 * @param {number} paywallRatio
 * @returns {boolean}
 */
function isPublisherGated(node, index, publisherCount, paywallRatio) {
  if (node.isAggregator || paywallRatio <= 0) return false;
  const publisherIndex = index - 1;
  return publisherIndex >= 0 && publisherIndex / Math.max(1, publisherCount) < paywallRatio;
}

/**
 * Simulates directed-graph authority & publisher referral traffic under
 * varying transclusion absorption, paywall lock-in, and direct answer rates.
 * @param {{ transclusionRatio?: number, paywallRatio?: number, aiSynthesisRate?: number }} [options]
 */
export function simulateLinkGraph({
  transclusionRatio = 0.25,
  paywallRatio = 0.15,
  aiSynthesisRate = 0.35,
} = {}) {
  const t = Math.max(0, Math.min(1, Number(transclusionRatio) || 0));
  const p = Math.max(0, Math.min(0.9, Number(paywallRatio) || 0));
  const s = Math.max(0, Math.min(0.95, Number(aiSynthesisRate) || 0));

  /** @type {GraphNodeDef[]} */
  const labels = [
    { id: "index-hub", label: "Aggregator / Assistant", isAggregator: true, out: [1, 2, 3] },
    { id: "spec-author", label: "Primary Spec Author", isAggregator: false, out: [2, 4] },
    { id: "indie-blog", label: "Independent Research Log", isAggregator: false, out: [1, 3, 5] },
    { id: "data-archive", label: "Open Data Archive", isAggregator: false, out: [1, 4] },
    { id: "community-wiki", label: "Standards Wiki", isAggregator: false, out: [0, 2, 5] },
    { id: "tool-vendor", label: "Capability Island Origin", isAggregator: false, out: [0, 3] },
  ];

  const publisherCount = labels.filter((n) => !n.isAggregator).length;
  const openRanks = computePageRank(labels, 0, 0, publisherCount);
  const enclosedRanks = computePageRank(labels, p, s, publisherCount);

  // Under enclosed conditions, transclusion + direct synthesis absorb navigation clicks
  // except on publisher nodes gated behind paywalls (which lose open crawlability too).
  const results = labels.map((node, i) => {
    const gated = isPublisherGated(node, i, publisherCount, p);
    const referralRetention = gated
      ? 0.12
      : Math.max(0.05, (1 - s * 0.85) * (1 - t * 0.45));
    const openTraffic = Math.round(openRanks[i] * 10000) / 100;
    const enclosedTraffic = Math.round(enclosedRanks[i] * referralRetention * 10000) / 100;
    return {
      id: node.id,
      label: node.label,
      isAggregator: node.isAggregator,
      gated,
      openScore: openTraffic,
      enclosedScore: Math.round(enclosedRanks[i] * 10000) / 100,
      publisherReferral: enclosedTraffic,
      deltaPct: Math.round(((enclosedTraffic - openTraffic) / Math.max(0.01, openTraffic)) * 100),
    };
  });

  const totalOpenReferral = results.reduce((acc, r) => acc + r.openScore, 0);
  const totalEnclosedReferral = results.reduce((acc, r) => acc + r.publisherReferral, 0);

  return {
    params: { transclusionRatio: t, paywallRatio: p, aiSynthesisRate: s },
    nodes: results,
    edges: labels.flatMap((src, idx) =>
      src.out.map((dstIdx) => ({ from: idx, to: dstIdx })),
    ),
    totals: {
      openDiscoverability: Math.round(totalOpenReferral * 100) / 100,
      enclosedPublisherReferrals: Math.round(totalEnclosedReferral * 100) / 100,
      referralRetentionPct: Math.round((totalEnclosedReferral / Math.max(0.01, totalOpenReferral)) * 100),
    },
  };
}

/**
 * @param {GraphNodeDef[]} graph
 * @param {number} paywallRatio
 * @param {number} synthRate
 * @param {number} publisherCount
 * @returns {number[]}
 */
function computePageRank(graph, paywallRatio, synthRate, publisherCount) {
  const n = graph.length;
  let ranks = Array.from({ length: n }, () => 1 / n);
  const damping = 0.85 * (1 - synthRate * 0.35);

  for (let iter = 0; iter < 25; iter += 1) {
    const next = Array.from({ length: n }, () => (1 - damping) / n);
    for (let i = 0; i < n; i += 1) {
      const nodeGated = isPublisherGated(graph[i], i, publisherCount, paywallRatio);
      const effectiveOut = nodeGated ? [0] : graph[i].out;
      const share = (ranks[i] * damping) / effectiveOut.length;
      for (const dst of effectiveOut) {
        next[dst] += share;
      }
    }
    ranks = next;
  }
  return ranks;
}
