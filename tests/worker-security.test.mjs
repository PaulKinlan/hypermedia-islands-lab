import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.ts";
import { verifyPinnedReceipt } from "../public/lib/hypermedia-core.js";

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

describe("Worker CSP, caching, island routes, SSRF proxy, and HTML hygiene", () => {
  it("sets frame-ancestors and media-src blob: CSP, omits X-Frame-Options, and sets no-cache", async () => {
    const env = createMockEnv();
    const htmlRes = await worker.fetch(new Request("https://hypermedia-islands-lab.example/"), env);
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get("Cache-Control"), "no-cache");
    assert.equal(htmlRes.headers.get("X-Frame-Options"), null);
    const csp = htmlRes.headers.get("Content-Security-Policy") || "";
    assert.ok(csp.includes("frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*"));
    assert.ok(csp.includes("media-src 'self' blob:"));

    for (const assetPath of ["/index.html", "/styles.css", "/app.js", "/lib/hypermedia-core.js", "/lib/syntax-highlight.js"]) {
      const res = await worker.fetch(new Request(`https://hypermedia-islands-lab.example${assetPath}`), env);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      assert.equal(res.headers.get("Cache-Control"), "no-cache", `Expected no-cache for ${assetPath}`);
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    }
  });

  it("enforces SSRF checks, redirect blocking, 512 KiB cap, and falsification probes on /api/fetch-doc", async () => {
    const env = createMockEnv();

    // 1. Direct private URL rejection
    const ssrfRes = await worker.fetch(
      new Request("https://hypermedia-islands-lab.example/api/fetch-doc?url=http%3A%2F%2F127.0.0.1%2F"),
      env,
    );
    assert.equal(ssrfRes.status, 400);

    // 2. Method guard
    const postRes = await worker.fetch(
      new Request("https://hypermedia-islands-lab.example/api/fetch-doc", { method: "POST" }),
      env,
    );
    assert.equal(postRes.status, 405);

    // 3. Falsify probe: X-Frame-Options: DENY
    const xfoRes = await worker.fetch(
      new Request(
        "https://hypermedia-islands-lab.example/api/fetch-doc?url=" +
          encodeURIComponent("https://hypermedia-islands-lab.example/probes/xfo-deny"),
      ),
      env,
    );
    assert.equal(xfoRes.status, 200);
    const xfoData = await xfoRes.json();
    assert.equal(xfoData.diagnostics.xFrameOptions, "DENY");
    assert.equal(xfoData.diagnostics.cspFrameAncestors, "'none'");
    assert.ok(xfoData.sections.length >= 1);
    assert.ok(!xfoData.sections[0].text.includes("Navigation chrome"));

    // 4. Falsify probe: Empty SPA Shell
    const spaRes = await worker.fetch(
      new Request(
        "https://hypermedia-islands-lab.example/api/fetch-doc?url=" +
          encodeURIComponent("https://hypermedia-islands-lab.example/probes/spa-shell"),
      ),
      env,
    );
    assert.equal(spaRes.status, 200);
    const spaData = await spaRes.json();
    assert.equal(spaData.diagnostics.likelyJsHydrated, true);
    assert.ok(spaData.diagnostics.extractedWords < 40);

    // 5. Redirect hop SSRF blocking & 512 KiB truncation using mocked fetch
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (input) => {
        const u = String(input);
        if (u === "https://public.example/redirect-to-loopback") {
          return new Response(null, {
            status: 302,
            headers: { Location: "http://127.0.0.1/secret" },
          });
        }
        if (u === "https://public.example/huge") {
          const big = "<p>" + "hypermedia ".repeat(60000) + "</p>";
          return new Response(big, {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
        return new Response("Not found", { status: 404 });
      };

      const redirRes = await worker.fetch(
        new Request(
          "https://hypermedia-islands-lab.example/api/fetch-doc?url=" +
            encodeURIComponent("https://public.example/redirect-to-loopback"),
        ),
        env,
      );
      assert.equal(redirRes.status, 400);
      const redirBody = await redirRes.json();
      assert.match(redirBody.error, /Redirect target blocked/i);

      const hugeRes = await worker.fetch(
        new Request(
          "https://hypermedia-islands-lab.example/api/fetch-doc?url=" +
            encodeURIComponent("https://public.example/huge"),
        ),
        env,
      );
      assert.equal(hugeRes.status, 200);
      const hugeBody = await hugeRes.json();
      assert.equal(hugeBody.truncated, true);
      assert.equal(hugeBody.bytesRead, 524288);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("serves /islands/seat-picker with locked ISLAND_INIT and url/expression/javascript token guard", async () => {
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
    const jsText = await jsRes.text();
    assert.ok(jsText.includes("initialized"), "seat-picker.js must lock ISLAND_INIT once initialized");
    assert.ok(jsText.includes("url\\(|expression\\(|javascript:"), "seat-picker.js must block url/expression/javascript tokens");

    const cssRes = await worker.fetch(new Request("https://hypermedia-islands-lab.example/islands/seat-picker.css"), env);
    assert.equal(cssRes.status, 200);
    assert.equal(cssRes.headers.get("Cache-Control"), "no-cache");
  });

  it("pins JWK from /.well-known/web-island.json and rejects attacker-forged receipts", async () => {
    const env = createMockEnv();
    const manifestRes = await worker.fetch(
      new Request("https://hypermedia-islands-lab.example/.well-known/web-island.json"),
      env,
    );
    assert.equal(manifestRes.status, 200);
    const manifest = await manifestRes.json();
    const pinnedJwk = manifest.receiptSigningKey.publicKeyJwk;
    assert.ok(pinnedJwk && pinnedJwk.crv === "P-256");

    const req = new Request("https://hypermedia-islands-lab.example/api/island/sign-receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seatId: "B1", priceUsd: 65, mode: "web-island" }),
    });
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(await verifyPinnedReceipt(data, pinnedJwk), true);

    // Attacker signs with their own keypair and embeds their JWK -> must fail against pinned JWK
    const attacker = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const attackerJwk = await crypto.subtle.exportKey("jwk", attacker.publicKey);
    const forgedPayload = JSON.stringify({ seatId: "B1", priceUsd: 1 });
    const sigBytes = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        attacker.privateKey,
        new TextEncoder().encode(forgedPayload),
      ),
    );
    let bin = "";
    for (let i = 0; i < sigBytes.length; i += 1) bin += String.fromCharCode(sigBytes[i]);
    const forgedSigB64u = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    assert.equal(
      await verifyPinnedReceipt(
        { canonicalPayload: forgedPayload, signatureB64u: forgedSigB64u, publicKeyJwk: attackerJwk },
        pinnedJwk,
      ),
      false,
    );
  });

  it("keeps public/index.html free of inline scripts, static SVG text diagrams, unsafe links, and on*= handlers", () => {
    const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, "No inline <script> allowed");
    assert.equal(/<[a-z][^>]*\son[a-z]+\s*=/i.test(html), false, "No inline event handlers allowed");
    assert.equal(/<[a-z][^>]*\ssrcdoc\s*=/i.test(html), false, "No srcdoc allowed");
    assert.equal(/<[a-z][^>]*\sstyle\s*=/i.test(html), false, "No inline style attributes in index.html");
    assert.equal(/<text\b/i.test(html), false, "No static <svg><text> architecture diagrams allowed in index.html");

    const blankLinks = html.match(/<a\b[^>]*target="_blank"[^>]*>/gi) || [];
    assert.ok(blankLinks.length > 0);
    for (const tag of blankLinks) {
      assert.ok(tag.includes('rel="noopener noreferrer"'), `External link missing noopener noreferrer: ${tag}`);
    }
  });
});
