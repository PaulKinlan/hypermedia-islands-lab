import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectLanguage,
  tokenizeCode,
} from "../public/lib/syntax-highlight.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

describe("CSP-safe syntax highlighter", () => {
  it("tokenizes JS + HTML setup snippets losslessly with expected token classes", () => {
    const sample = [
      "<!-- 1. Page HTML Setup -->",
      '<iframe id="web-island-frame" sandbox="allow-scripts" src="/islands/seat-picker?mode=web-island"></iframe>',
      "// Comparison must not misparse as an HTML tag",
      "const active = depth < 3 && count >= 1;",
      'const res = await fetch(`/api/fetch-doc?url=${encodeURIComponent(rawUrl)}`);',
    ].join("\n");

    assert.equal(detectLanguage(sample), "js");
    const tokens = tokenizeCode(sample, "js");
    assert.equal(tokens.map((t) => t.value).join(""), sample);

    const types = new Set(tokens.map((t) => t.type));
    assert.ok(types.has("cm"));
    assert.ok(types.has("tag"));
    assert.ok(types.has("attr"));
    assert.ok(types.has("str"));
    assert.ok(types.has("kw"));
    assert.ok(types.has("num"));
    assert.ok(types.has("fn"));

    const countToken = tokens.find((t) => t.value.includes("count"));
    assert.equal(countToken?.type, "plain");
  });

  it("tokenizes JSON state losslessly with key, string, number, and keyword tokens", () => {
    const sample = JSON.stringify(
      {
        activeHash: "#trail=abc",
        cardATitle: "Four-Direction Hypermedia",
        extractedWords: 120,
        likelyJsHydrated: false,
      },
      null,
      2,
    );

    assert.equal(detectLanguage(sample), "json");
    const tokens = tokenizeCode(sample, "json");
    assert.equal(tokens.map((t) => t.value).join(""), sample);
    assert.ok(tokens.some((t) => t.type === "key" && t.value === '"activeHash"'));
    assert.ok(tokens.some((t) => t.type === "num" && t.value === "120"));
    assert.ok(tokens.some((t) => t.type === "kw" && t.value === "false"));
  });

  it("tokenizes MessageChannel wire logs losslessly", () => {
    const sample = [
      "HOST -> ISLAND | ISLAND_INIT [port2 transferred, tokens=4]",
      "ISLAND -> HOST | ISLAND_READY height=214px",
      "HOST VERIFY | crypto.subtle.verify=true receipt=abc-123",
      "TAMPER CHECK | altered priceUsd -> crypto.subtle.verify=false",
    ].join("\n");

    assert.equal(detectLanguage(sample), "wire");
    const tokens = tokenizeCode(sample, "wire");
    assert.equal(tokens.map((t) => t.value).join(""), sample);
    assert.ok(tokens.some((t) => t.type === "hdr" && t.value.startsWith("HOST -> ISLAND")));
    assert.ok(tokens.some((t) => t.type === "ok" && t.value === "verify=true"));
    assert.ok(tokens.some((t) => t.type === "deny" && t.value === "verify=false"));
  });

  it("keeps public client files free of unsafe HTML injection sinks", () => {
    const files = [
      "public/lib/syntax-highlight.js",
      "public/lib/hypermedia-core.js",
      "public/app.js",
    ];
    const sinkRe = /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|document\.write)\b|\beval\s*\(|\bnew\s+Function\b/;
    for (const rel of files) {
      const src = fs.readFileSync(path.join(root, rel), "utf8");
      assert.equal(sinkRe.test(src), false, `Unsafe sink found in ${rel}`);
    }
  });
});
