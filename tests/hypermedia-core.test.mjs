import test from "node:test";
import assert from "node:assert/strict";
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
} from "../public/lib/hypermedia-core.js";

test("buildTextFragmentUrl generates clean encoded text fragment without doubling hashes", () => {
  const frag = buildTextFragmentUrl(
    "https://aifoc.us/hypermedia/#existing",
    "Four link directions, bidirectionality, and StretchText.",
  );
  assert.equal(
    frag,
    "https://aifoc.us/hypermedia/#:~:text=Four%20link%20directions%20bidirectionality%20and%20StretchText.",
  );
});

test("stretchTextLevels progressively expands sections across depth 0..3", () => {
  const sec = PRELOADED_CORPUS[0].sections[0];
  const d0 = stretchTextLevels(sec, 0);
  const d1 = stretchTextLevels(sec, 1);
  const d3 = stretchTextLevels(sec, 3);
  assert.match(d0.text, /^\[Headline Only\]/);
  assert.ok(d1.wordCount < d3.wordCount);
  assert.equal(d3.text, sec.text);
});

test("mergeContexts finds shared terms and emits fragment citations from both docs", () => {
  const merged = mergeContexts(PRELOADED_CORPUS[0], PRELOADED_CORPUS[1]);
  assert.match(merged.title, /⊕/);
  assert.ok(merged.citations.length >= 2);
  assert.ok(merged.citations.every((c) => c.fragmentUrl.includes("#:~:text=")));
});

test("encodeTrail and decodeTrail round-trip safely and reject corrupted hashes", () => {
  const steps = [{ title: "Node A", url: "https://aifoc.us/", note: "Anchor note" }];
  const hash = encodeTrail(steps);
  assert.ok(hash.startsWith("#trail="));
  assert.deepEqual(decodeTrail(hash), steps);
  assert.deepEqual(decodeTrail("#trail=not-valid-base64!!!"), []);
});

test("sanitizeDesignTokens keeps allowlisted tokens and strips injection values", () => {
  const clean = sanitizeDesignTokens({
    "--island-bg": "#112233",
    "--island-accent": "url(https://evil.test/track)",
    "--malicious-var": "red",
  });
  assert.deepEqual(clean, { "--island-bg": "#112233" });
});

test("verifyReceiptSignature passes for authentic ECDSA P-256 signature and fails on tampering", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const payload = JSON.stringify({ seatId: "A1", priceUsd: 45 });
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      pair.privateKey,
      new TextEncoder().encode(payload),
    ),
  );
  let bin = "";
  for (let i = 0; i < sig.length; i += 1) bin += String.fromCharCode(sig[i]);
  const sigB64u = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

  assert.equal(await verifyReceiptSignature(payload, sigB64u, jwk), true);
  assert.equal(
    await verifyReceiptSignature(payload.replace("45", "99"), sigB64u, jwk),
    false,
  );
});

test("simulateLinkGraph shows declining referral retention as transclusion and synthesis rise", () => {
  const open = simulateLinkGraph({ transclusionRatio: 0, paywallRatio: 0, aiSynthesisRate: 0 });
  const enclosed = simulateLinkGraph({ transclusionRatio: 0.8, paywallRatio: 0.4, aiSynthesisRate: 0.7 });
  assert.ok(open.totals.referralRetentionPct > enclosed.totals.referralRetentionPct);
});
