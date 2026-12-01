import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.ts";
import { verifyReceiptSignature } from "../public/lib/hypermedia-core.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

function createMockEnv() {
  return {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\//, "");
        const fullPath = path.join(root, "public", rel);
        if (!fs.existsSync(fullPath)) {
          return new Response("Not Found", { status: 404 });
        }
        const body = fs.readFileSync(fullPath);
        const contentType = rel.endsWith(".html")
          ? "text/html; charset=utf-8"
          : rel.endsWith(".css")
            ? "text/css; charset=utf-8"
            : "application/javascript; charset=utf-8";
        return new Response(body, {
          status: 200,
          headers: { "Content-Type": contentType },
        });
      },
    },
  };
}

describe("Worker CSP, caching, island routes, and HTML hygiene", () => {
  it("sets frame-ancestors CSP, omits X-Frame-Options, and sets no-cache on HTML and static assets", async () => {
    const env = createMockEnv();
    const htmlRes = await worker.fetch(new Request("https://hypermedia-islands-lab.example/"), env);
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get("Cache-Control"), "no-cache");
    assert.equal(htmlRes.headers.get("X-Frame-Options"), null);
    const csp = htmlRes.headers.get("Content-Security-Policy") || "";
    assert.ok(csp.includes("frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*"));

    for (const assetPath of ["/index.html", "/styles.css", "/app.js", "/lib/hypermedia-core.js", "/lib/syntax-highlight.js"]) {
      const res = await worker.fetch(new Request(`https://hypermedia-islands-lab.example${assetPath}`), env);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      assert.equal(res.headers.get("Cache-Control"), "no-cache", `Expected no-cache for ${assetPath}`);
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    }
  });

  it("serves /islands/seat-picker with external JS/CSS, zero inline script, and origin connect-src CSP", async () => {
    const env = createMockEnv();
    const res = await worker.fetch(
      new Request("https://hypermedia-islands-lab.example/islands/seat-picker?mode=web-island"),
      env,
    );
    assert.equal(res.status, 200);
    const html = await res.text();
    const csp = res.headers.get("Content-Security-Policy") || "";

    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), "Island HTML must not contain inline scripts");
    assert.ok(!/<style\b/i.test(html), "Island HTML must not contain inline style blocks");
    assert.ok(html.includes("/islands/seat-picker.js"));
    assert.ok(html.includes("/islands/seat-picker.css"));
    assert.ok(csp.includes("script-src https://hypermedia-islands-lab.example"));
    assert.ok(csp.includes("connect-src https://hypermedia-islands-lab.example"));
    assert.ok(csp.includes("frame-ancestors 'self' https://hypermedia-islands-lab.example https://aifoc.us"));

    const jsRes = await worker.fetch(new Request("https://hypermedia-islands-lab.example/islands/seat-picker.js"), env);
    assert.equal(jsRes.status, 200);
    assert.equal(jsRes.headers.get("Cache-Control"), "no-cache");

    const cssRes = await worker.fetch(new Request("https://hypermedia-islands-lab.example/islands/seat-picker.css"), env);
    assert.equal(cssRes.status, 200);
    assert.equal(cssRes.headers.get("Cache-Control"), "no-cache");
  });

  it("issues verifiable ECDSA P-256 receipts via /api/island/sign-receipt", async () => {
    const env = createMockEnv();
    const req = new Request("https://hypermedia-islands-lab.example/api/island/sign-receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seatId: "B1", priceUsd: 65, mode: "web-island" }),
    });
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    const data = await res.json();
    const valid = await verifyReceiptSignature(data.canonicalPayload, data.signatureB64u, data.publicKeyJwk);
    assert.equal(valid, true);
  });

  it("keeps public/index.html free of inline scripts, inline style attributes, and on*= handlers", () => {
    const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, "No inline <script> allowed");
    assert.equal(/<[a-z][^>]*\son[a-z]+\s*=/i.test(html), false, "No inline event handlers allowed");
    assert.equal(/<[a-z][^>]*\ssrcdoc\s*=/i.test(html), false, "No srcdoc allowed");
    assert.equal(/<[a-z][^>]*\sstyle\s*=/i.test(html), false, "No inline style attributes in index.html");
  });
});
