export type UrlValidationResult =
  | { ok: true; url: URL }
  | { ok: false; reason: string };

export interface ExtractedSection {
  id: string;
  heading: string;
  level: number;
  text: string;
  fragmentUrl: string;
}

export interface ExtractedLink {
  href: string;
  text: string;
}

export interface ExtractedDoc {
  url: string;
  title: string;
  sections: ExtractedSection[];
  links: ExtractedLink[];
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

function parseIpv4Quad(hostname: string): number[] | null {
  const parts = hostname.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isBlockedIpv4(octets: number[]): string | null {
  const [a, b, c] = octets;
  if (a === 0) return "0.0.0.0/8 network blocked";
  if (a === 10) return "10.0.0.0/8 private range blocked";
  if (a === 100 && b >= 64 && b <= 127) return "100.64.0.0/10 CGNAT range blocked";
  if (a === 127) return "127.0.0.0/8 loopback blocked";
  if (a === 169 && b === 254) return "169.254.0.0/16 link-local / metadata blocked";
  if (a === 172 && b >= 16 && b <= 31) return "172.16.0.0/12 private range blocked";
  if (a === 192 && b === 0 && c === 0) return "192.0.0.0/24 reserved range blocked";
  if (a === 192 && b === 0 && c === 2) return "192.0.2.0/24 TEST-NET-1 blocked";
  if (a === 192 && b === 88 && c === 99) return "192.88.99.0/24 6to4 relay blocked";
  if (a === 192 && b === 168) return "192.168.0.0/16 private range blocked";
  if (a === 198 && (b === 18 || b === 19)) return "198.18.0.0/15 benchmarking range blocked";
  if (a === 198 && b === 51 && c === 100) return "198.51.100.0/24 TEST-NET-2 blocked";
  if (a === 203 && b === 0 && c === 113) return "203.0.113.0/24 TEST-NET-3 blocked";
  if (a >= 224) return "Multicast / reserved IPv4 range blocked";
  return null;
}

function isBlockedIpv6(rawHost: string): string | null {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return null;
  if (host === "::" || host === "::1" || /^0*:0*:0*:0*:0*:0*:0*:[01]$/.test(host)) {
    return "IPv6 loopback/unspecified blocked";
  }
  const v4Mapped = host.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4Mapped) {
    const octets = parseIpv4Quad(v4Mapped[1]);
    if (octets) {
      const reason = isBlockedIpv4(octets);
      if (reason) return reason;
    }
  }
  if (/^f[cd][0-9a-f]{2}:/i.test(host) || /^f[cd][0-9a-f]{2}$/i.test(host)) {
    return "IPv6 unique-local address (fc00::/7) blocked";
  }
  if (/^fe[89ab][0-9a-f]:/i.test(host)) {
    return "IPv6 link-local address (fe80::/10) blocked";
  }
  if (/^ff[0-9a-f]{2}:/i.test(host)) {
    return "IPv6 multicast blocked";
  }
  return "Direct IPv6 literal hosts are restricted to prevent internal routing";
}

/**
 * Validates that a target URL is a public HTTPS endpoint on port 443.
 * Note: JavaScript pre-connect validation cannot inspect resolved DNS A/AAAA records
 * (DNS rebinding); in Cloudflare Workers production, egress isolation at the network
 * layer blocks private/internal routing after DNS resolution.
 */
export function validatePublicHttpsUrl(rawUrl: string): UrlValidationResult {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: "Invalid URL syntax" };
  }

  if (url.protocol !== "https:") {
    return { ok: false, reason: "Only public https:// URLs are permitted" };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Embedded credentials in URL are prohibited" };
  }
  if (url.port !== "" && url.port !== "443") {
    return { ok: false, reason: "Only standard port 443 is permitted" };
  }

  const host = url.hostname.toLowerCase();
  if (!host) {
    return { ok: false, reason: "Missing hostname" };
  }
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return { ok: false, reason: "Internal or reserved hostname blocked" };
  }

  const ipv6Block = isBlockedIpv6(host);
  if (ipv6Block) {
    return { ok: false, reason: ipv6Block };
  }

  const octets = parseIpv4Quad(host);
  if (octets) {
    const ipv4Block = isBlockedIpv4(octets);
    if (ipv4Block) {
      return { ok: false, reason: ipv4Block };
    }
    return { ok: false, reason: "Direct IP literal hosts are blocked; use a public domain name" };
  }

  if (!host.includes(".")) {
    return { ok: false, reason: "Single-label hostnames are blocked" };
  }

  return { ok: true, url };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&rsquo;|&lsquo;/g, "'")
    .replace(/&rdquo;|&ldquo;/g, '"')
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&hellip;|&mldr;/g, "...")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

export function normalizeExtractedText(input: string): string {
  return decodeHtmlEntities(input)
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?)\]])/g, "$1")
    .replace(/([(\[])\s+/g, "$1")
    .trim();
}

const BLOCK_TAG_RE =
  /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|blockquote|section|article|main|header|footer|nav|aside|hr|dt|dd|figcaption|figure|pre)\b[^>]*>/gi;

function stripTags(html: string): string {
  const withBlockSpaces = html.replace(BLOCK_TAG_RE, " ").replace(/<[^>]+>/g, "");
  return normalizeExtractedText(withBlockSpaces);
}

export function buildTextFragment(baseUrl: string, text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return baseUrl;
  const snippet = words.slice(0, 6).join(" ").replace(/[,#]/g, "");
  return `${baseUrl.split("#")[0]}#:~:text=${encodeURIComponent(snippet)}`;
}

function stripIgnoredBlocks(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ")
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, " ");
}

export function extractReadableDoc(html: string, sourceUrl: string): ExtractedDoc {
  const cleanHtml = stripIgnoredBlocks(html);

  const titleMatch = cleanHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = cleanHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const title = stripTags(titleMatch?.[1] || h1Match?.[1] || sourceUrl) || sourceUrl;

  const sections: ExtractedSection[] = [];
  const blockRegex = /<(h[1-4]|p)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let currentHeading = title;
  let currentLevel = 1;
  let paragraphBuf: string[] = [];

  function flushSection() {
    const joined = paragraphBuf.join(" ").trim();
    if (joined.length >= 25) {
      const idx = sections.length + 1;
      const truncated = joined.length > 900 ? `${joined.slice(0, 900)}...` : joined;
      sections.push({
        id: `sec-${idx}`,
        heading: currentHeading,
        level: currentLevel,
        text: truncated,
        fragmentUrl: buildTextFragment(sourceUrl, truncated),
      });
    }
    paragraphBuf = [];
  }

  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(cleanHtml)) !== null && sections.length < 18) {
    const tag = match[1].toLowerCase();
    const content = stripTags(match[2]);
    if (!content) continue;
    if (tag.startsWith("h")) {
      flushSection();
      currentHeading = content.slice(0, 120);
      currentLevel = Number(tag.slice(1)) || 2;
    } else if (content.length >= 20) {
      paragraphBuf.push(content);
      if (paragraphBuf.join(" ").length >= 450) {
        flushSection();
      }
    }
  }
  flushSection();

  if (sections.length === 0) {
    const fallbackText = stripTags(cleanHtml).slice(0, 900);
    if (fallbackText) {
      sections.push({
        id: "sec-1",
        heading: title,
        level: 1,
        text: fallbackText,
        fragmentUrl: buildTextFragment(sourceUrl, fallbackText),
      });
    }
  }

  const links: ExtractedLink[] = [];
  const seenHrefs = new Set<string>();
  const linkRegex = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(cleanHtml)) !== null && links.length < 24) {
    const rawHref = decodeHtmlEntities(linkMatch[1] ?? linkMatch[2] ?? "").trim();
    const anchorText = stripTags(linkMatch[3]);
    if (!rawHref || rawHref.startsWith("#") || !anchorText) continue;
    try {
      const resolved = new URL(rawHref, sourceUrl);
      if (resolved.protocol !== "https:") continue;
      const normalized = resolved.toString();
      if (seenHrefs.has(normalized)) continue;
      seenHrefs.add(normalized);
      links.push({ href: normalized, text: anchorText.slice(0, 90) });
    } catch {
      continue;
    }
  }

  return { url: sourceUrl, title, sections, links };
}

/**
 * Uses Cloudflare Workers' native streaming HTMLRewriter when available, skipping
 * <nav>, <footer>, <aside>, <script>, <style>, <noscript>, <template>, and <svg>
 * without inserting stray spaces before punctuation. Falls back to extractReadableDoc()
 * in runtimes where HTMLRewriter is absent (such as Node unit tests).
 */
export async function extractReadableDocAsync(
  html: string,
  sourceUrl: string,
): Promise<ExtractedDoc> {
  if (typeof HTMLRewriter !== "function") {
    return extractReadableDoc(html, sourceUrl);
  }

  let ignoreDepth = 0;
  let inTitle = false;
  let titleBuf = "";
  let firstH1 = "";

  let activeBlock: { tag: string; buf: string } | null = null;
  let activeLink: { href: string; buf: string } | null = null;

  const rawBlocks: Array<{ tag: string; text: string }> = [];
  const links: ExtractedLink[] = [];
  const seenHrefs = new Set<string>();

  const rewriter = new HTMLRewriter()
    .on("script, style, noscript, template, svg, nav, footer, aside", {
      element(el) {
        ignoreDepth += 1;
        el.onEndTag(() => {
          ignoreDepth = Math.max(0, ignoreDepth - 1);
        });
      },
    })
    .on("title", {
      element(el) {
        if (ignoreDepth > 0) return;
        inTitle = true;
        el.onEndTag(() => {
          inTitle = false;
        });
      },
      text(chunk) {
        if (inTitle && ignoreDepth === 0) {
          titleBuf += chunk.text;
        }
      },
    })
    .on("h1, h2, h3, h4, p", {
      element(el) {
        if (ignoreDepth > 0) return;
        const tag = el.tagName.toLowerCase();
        const block = { tag, buf: "" };
        activeBlock = block;
        el.onEndTag(() => {
          if (activeBlock === block) {
            const text = normalizeExtractedText(block.buf);
            if (text) {
              if (tag === "h1" && !firstH1) firstH1 = text;
              rawBlocks.push({ tag, text });
            }
            activeBlock = null;
          }
        });
      },
      text(chunk) {
        if (activeBlock && ignoreDepth === 0) {
          activeBlock.buf += chunk.text;
        }
      },
    })
    .on("a[href]", {
      element(el) {
        if (ignoreDepth > 0 || links.length >= 24) return;
        const href = el.getAttribute("href") || "";
        if (!href || href.startsWith("#")) return;
        const link = { href, buf: "" };
        activeLink = link;
        el.onEndTag(() => {
          if (activeLink === link) {
            const anchorText = normalizeExtractedText(link.buf);
            activeLink = null;
            if (!anchorText || links.length >= 24) return;
            try {
              const resolved = new URL(link.href.trim(), sourceUrl);
              if (resolved.protocol !== "https:") return;
              const normalized = resolved.toString();
              if (seenHrefs.has(normalized)) return;
              seenHrefs.add(normalized);
              links.push({ href: normalized, text: anchorText.slice(0, 90) });
            } catch {
              // Ignore malformed URLs
            }
          }
        });
      },
      text(chunk) {
        if (activeLink && ignoreDepth === 0) {
          activeLink.buf += chunk.text;
        }
      },
    });

  const transformed = rewriter.transform(
    new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
  );
  await transformed.arrayBuffer();

  const title = normalizeExtractedText(titleBuf) || firstH1 || sourceUrl;
  const sections: ExtractedSection[] = [];
  let currentHeading = title;
  let currentLevel = 1;
  let paragraphBuf: string[] = [];

  function flushSection() {
    const joined = paragraphBuf.join(" ").trim();
    if (joined.length >= 25 && sections.length < 18) {
      const idx = sections.length + 1;
      const truncated = joined.length > 900 ? `${joined.slice(0, 900)}...` : joined;
      sections.push({
        id: `sec-${idx}`,
        heading: currentHeading,
        level: currentLevel,
        text: truncated,
        fragmentUrl: buildTextFragment(sourceUrl, truncated),
      });
    }
    paragraphBuf = [];
  }

  for (const block of rawBlocks) {
    if (sections.length >= 18) break;
    if (block.tag.startsWith("h")) {
      flushSection();
      currentHeading = block.text.slice(0, 120);
      currentLevel = Number(block.tag.slice(1)) || 2;
    } else if (block.text.length >= 20) {
      paragraphBuf.push(block.text);
      if (paragraphBuf.join(" ").length >= 450) {
        flushSection();
      }
    }
  }
  flushSection();

  if (sections.length === 0) {
    const fallbackText = stripTags(stripIgnoredBlocks(html)).slice(0, 900);
    if (fallbackText) {
      sections.push({
        id: "sec-1",
        heading: title,
        level: 1,
        text: fallbackText,
        fragmentUrl: buildTextFragment(sourceUrl, fallbackText),
      });
    }
  }

  return { url: sourceUrl, title, sections, links };
}
