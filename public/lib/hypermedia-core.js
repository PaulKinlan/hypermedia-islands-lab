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
        text: "HTML standardized one link direction: clicking an anchor discards the reader's current viewport and navigates forward from document A to document B. Returning context or inspecting how target B connects back requires external search indices.",
      },
      {
        id: "h4-2",
        heading: "2. Bidirectional Links (B -> A) & Inline Transclusion (A <- B)",
        level: 2,
        text: "Ted Nelson's StretchText and transclusion allow fragments of document B to expand directly inside document A while retaining canonical citation pointers. Meanwhile, backlinks expose inbound references without relying on proprietary aggregators.",
      },
      {
        id: "h4-3",
        heading: "3. Reader-Authored Regions and Trails (B <- A)",
        level: 2,
        text: "URL Text Fragments (#:~:text=), spatial SVG regions, and temporal media fragments (#t=) turn passive readers into trail authors whose selections serialize directly inside shareable URLs.",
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
        text: "Embedding interactive capability inside an assistant or portal presents an unresolved triad: raw iframes isolate origins but isolate styling and sizing; host-synthesized HTML blends visually yet strips origin authentication; unisolated Web Components inherit the host DOM and localStorage.",
      },
      {
        id: "wi-2",
        heading: "2. The <web-island> Contract",
        level: 2,
        text: "An isolated sandbox combined with a typed MessageChannel contract exchanges only allowlisted design tokens, ResizeObserver geometry updates, and WebMCP-compatible tool calls without surrendering host ambient credentials.",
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
        text: "When intermediaries absorb facts via transclusion or answer synthesis without transmitting referral traffic back to origin publishers, authors respond by gating documents behind login walls and paywalls, shrinking the public link graph.",
      },
      {
        id: "le-2",
        heading: "2. Preserving Attribution in Synthesized Contexts",
        level: 2,
        text: "Fine-grained fragment citations (#:~:text=) and signed origin manifests enable machine readers to quote verifiable spans without stripping provenance.",
      },
    ],
    links: [
      { href: "https://aifoc.us/hypermedia/", text: "Four-direction hypermedia" },
      { href: "https://aifoc.us/embedding/", text: "Web Islands contract" },
    ],
  },
];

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

export function mergeContexts(docA, docB) {
  if (!docA || !docB) {
    return { title: "Empty Context", citations: [], combinedSummary: "" };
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

function utf8ToB64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64UrlToUtf8(b64u) {
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64u.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeTrail(steps) {
  const normalized = (Array.isArray(steps) ? steps : []).slice(0, 20).map((s) => ({
    title: String(s.title || "").slice(0, 80),
    url: String(s.url || "").slice(0, 300),
    note: String(s.note || "").slice(0, 140),
  }));
  return `#trail=${utf8ToB64Url(JSON.stringify(normalized))}`;
}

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

const ALLOWED_TOKENS = new Set([
  "--island-bg",
  "--island-fg",
  "--island-accent",
  "--island-radius",
  "--island-font",
]);

export function sanitizeDesignTokens(tokens) {
  const clean = {};
  if (!tokens || typeof tokens !== "object") return clean;
  for (const [key, val] of Object.entries(tokens)) {
    if (!ALLOWED_TOKENS.has(key)) continue;
    const str = String(val).trim().slice(0, 64);
    if (!/^[a-zA-Z0-9#(),.%\s-]+$/.test(str)) continue;
    if (/url\(|expression\(|javascript:/i.test(str)) continue;
    clean[key] = str;
  }
  return clean;
}

function b64UrlToBytes(b64u) {
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64u.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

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
 * Simulates directed-graph authority & publisher referral traffic under
 * varying transclusion absorption, paywall lock-in, and direct answer rates.
 */
export function simulateLinkGraph({
  transclusionRatio = 0.25,
  paywallRatio = 0.15,
  aiSynthesisRate = 0.35,
} = {}) {
  const t = Math.max(0, Math.min(1, Number(transclusionRatio) || 0));
  const p = Math.max(0, Math.min(0.9, Number(paywallRatio) || 0));
  const s = Math.max(0, Math.min(0.95, Number(aiSynthesisRate) || 0));

  const labels = [
    { id: "index-hub", label: "Aggregator / Assistant", out: [1, 2, 3] },
    { id: "spec-author", label: "Primary Spec Author", out: [2, 4] },
    { id: "indie-blog", label: "Independent Research Log", out: [1, 3, 5] },
    { id: "data-archive", label: "Open Data Archive", out: [1, 4] },
    { id: "community-wiki", label: "Standards Wiki", out: [0, 2, 5] },
    { id: "tool-vendor", label: "Capability Island Origin", out: [0, 3] },
  ];

  const n = labels.length;
  const openRanks = computePageRank(labels, 0, 0);
  const enclosedRanks = computePageRank(labels, p, s);

  // Under enclosed conditions, transclusion + direct synthesis absorb navigation clicks
  // except on nodes gated behind paywalls (which lose open crawlability too).
  const results = labels.map((node, i) => {
    const gated = i / n < p;
    const referralRetention = gated
      ? 0.12
      : Math.max(0.05, (1 - s * 0.85) * (1 - t * 0.45));
    const openTraffic = Math.round(openRanks[i] * 10000) / 100;
    const enclosedTraffic = Math.round(enclosedRanks[i] * referralRetention * 10000) / 100;
    return {
      id: node.id,
      label: node.label,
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

function computePageRank(graph, paywallRatio, synthRate) {
  const n = graph.length;
  let ranks = Array.from({ length: n }, () => 1 / n);
  const damping = 0.85 * (1 - synthRate * 0.35);

  for (let iter = 0; iter < 25; iter += 1) {
    const next = Array.from({ length: n }, () => (1 - damping) / n);
    for (let i = 0; i < n; i += 1) {
      const nodeGated = i / n < paywallRatio;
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
