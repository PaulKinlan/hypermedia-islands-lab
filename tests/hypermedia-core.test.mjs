import test from "node:test";
import assert from "node:assert/strict";
import {
  PRELOADED_CORPUS,
  buildTextFragmentUrl,
  decodeTrail,
  encodeTrail,
  generatePcmWavBytes,
  mergeContexts,
  parseMediaTimeFragment,
  sanitizeDesignTokens,
  simulateLinkGraph,
  stretchTextLevels,
  verifyPinnedReceipt,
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

test("stretchTextLevels produces four distinct outputs across depth 0..3 for every preloaded section", () => {
  for (const doc of PRELOADED_CORPUS) {
    for (const sec of doc.sections) {
      const d0 = stretchTextLevels(sec, 0);
      const d1 = stretchTextLevels(sec, 1);
      const d2 = stretchTextLevels(sec, 2);
      const d3 = stretchTextLevels(sec, 3);
      assert.match(d0.text, /^\[Headline Only\]/, `${sec.id} depth 0 must be headline only`);
      assert.notEqual(d0.text, d1.text, `${sec.id} depth 0 vs 1 must differ`);
      assert.notEqual(d1.text, d2.text, `${sec.id} depth 1 vs 2 must differ`);
      assert.notEqual(d2.text, d3.text, `${sec.id} depth 2 vs 3 must differ`);
      assert.ok(d1.wordCount < d2.wordCount, `${sec.id} depth 1 < depth 2 word count`);
      assert.ok(d2.wordCount < d3.wordCount, `${sec.id} depth 2 < depth 3 word count`);
      assert.equal(d3.text, sec.text);
    }
  }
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

test("parseMediaTimeFragment parses #t=start,end and combined #trail=&t= hashes", () => {
  assert.deepEqual(parseMediaTimeFragment("#t=0.4,1.6"), { start: 0.4, end: 1.6 });
  assert.deepEqual(parseMediaTimeFragment("#trail=eyJhIjoxfQ&t=0.5,2.25"), { start: 0.5, end: 2.25 });
  assert.deepEqual(parseMediaTimeFragment("#t=1.2"), { start: 1.2, end: null });
  assert.equal(parseMediaTimeFragment("#t=2.0,1.0"), null);
  assert.equal(parseMediaTimeFragment("#t=invalid"), null);
  assert.equal(parseMediaTimeFragment(""), null);
});

test("generatePcmWavBytes produces a valid 16-bit mono PCM RIFF/WAVE buffer", () => {
  const wav = generatePcmWavBytes({ durationSec: 2.0, sampleRate: 8000 });
  assert.equal(wav.byteLength, 44 + 2 * 8000 * 2);
  const ascii = (offset, len) => String.fromCharCode(...wav.slice(offset, offset + len));
  assert.equal(ascii(0, 4), "RIFF");
  assert.equal(ascii(8, 4), "WAVE");
  assert.equal(ascii(12, 4), "fmt ");
  assert.equal(ascii(36, 4), "data");
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // Mono
  assert.equal(view.getUint32(24, true), 8000); // Sample rate
  assert.equal(view.getUint16(34, true), 16); // Bits per sample
  assert.equal(view.getUint32(40, true), 2 * 8000 * 2); // Data bytes
});

test("sanitizeDesignTokens keeps allowlisted tokens and strips injection values", () => {
  const clean = sanitizeDesignTokens({
    "--island-bg": "#112233",
    "--island-accent": "url(https://evil.test/track)",
    "--island-fg": "expression(alert(1))",
    "--island-font": "javascript:alert(1)",
    "--malicious-var": "red",
  });
  assert.deepEqual(clean, { "--island-bg": "#112233" });
});

test("verifyPinnedReceipt passes for pinned key and rejects attacker-forged keypairs", async () => {
  const issuerPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const attackerPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const pinnedJwk = await crypto.subtle.exportKey("jwk", issuerPair.publicKey);
  const attackerJwk = await crypto.subtle.exportKey("jwk", attackerPair.publicKey);

  const signPayload = async (privKey, payload) => {
    const sig = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        privKey,
        new TextEncoder().encode(payload),
      ),
    );
    let bin = "";
    for (let i = 0; i < sig.length; i += 1) bin += String.fromCharCode(sig[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  };

  const payload = JSON.stringify({ seatId: "A1", priceUsd: 45 });
  const validSig = await signPayload(issuerPair.privateKey, payload);
  assert.equal(await verifyReceiptSignature(payload, validSig, pinnedJwk), true);
  assert.equal(
    await verifyPinnedReceipt({ canonicalPayload: payload, signatureB64u: validSig, publicKeyJwk: pinnedJwk }, pinnedJwk),
    true,
  );
  assert.equal(
    await verifyPinnedReceipt({ canonicalPayload: payload.replace("45", "99"), signatureB64u: validSig }, pinnedJwk),
    false,
  );

  // Forged receipt signed with attacker keypair: self-verifies with attackerJwk, rejected by pinnedJwk!
  const forgedPayload = JSON.stringify({ seatId: "A1", priceUsd: 1 });
  const forgedSig = await signPayload(attackerPair.privateKey, forgedPayload);
  assert.equal(await verifyReceiptSignature(forgedPayload, forgedSig, attackerJwk), true);
  assert.equal(
    await verifyPinnedReceipt(
      { canonicalPayload: forgedPayload, signatureB64u: forgedSig, publicKeyJwk: attackerJwk },
      pinnedJwk,
    ),
    false,
  );
});

test("simulateLinkGraph never gates aggregator index-hub and gates only publishers", () => {
  for (const paywallRatio of [0.15, 0.4, 0.8]) {
    const sim = simulateLinkGraph({ transclusionRatio: 0.3, paywallRatio, aiSynthesisRate: 0.35 });
    const aggregator = sim.nodes.find((n) => n.id === "index-hub");
    assert.ok(aggregator, "index-hub must exist");
    assert.equal(aggregator.isAggregator, true);
    assert.equal(aggregator.gated, false, `index-hub must NEVER be gated at paywallRatio=${paywallRatio}`);
    const gatedPublishers = sim.nodes.filter((n) => !n.isAggregator && n.gated);
    assert.ok(gatedPublishers.length >= 1, `Expected at least 1 gated publisher at paywallRatio=${paywallRatio}`);
  }

  const open = simulateLinkGraph({ transclusionRatio: 0, paywallRatio: 0, aiSynthesisRate: 0 });
  const enclosed = simulateLinkGraph({ transclusionRatio: 0.8, paywallRatio: 0.4, aiSynthesisRate: 0.7 });
  assert.ok(open.totals.referralRetentionPct > enclosed.totals.referralRetentionPct);
});
