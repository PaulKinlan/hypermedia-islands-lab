import test from "node:test";
import assert from "node:assert/strict";
import { extractReadableDoc, validatePublicHttpsUrl } from "../src/ssrf.ts";

test("SSRF guard accepts public HTTPS domains", () => {
  const res = validatePublicHttpsUrl("https://aifoc.us/hypermedia/");
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.url.hostname, "aifoc.us");
  }
});

test("SSRF guard rejects non-HTTPS, loopback, private CIDR, metadata IPs, ports, and creds", () => {
  const badUrls = [
    "http://aifoc.us/",
    "file:///etc/passwd",
    "https://localhost/admin",
    "https://127.0.0.1/",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.5/",
    "https://172.16.4.2/",
    "https://192.168.1.1/",
    "https://100.64.10.2/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://user:pass@aifoc.us/",
    "https://aifoc.us:8443/",
    "https://service.internal/",
  ];

  for (const url of badUrls) {
    const out = validatePublicHttpsUrl(url);
    assert.equal(out.ok, false, `Expected blocked URL: ${url}`);
  }
});

test("extractReadableDoc parses sections, links, and strips scripts cleanly", () => {
  const html = `
    <html>
      <head><title>Sample Hypermedia Article</title></head>
      <body>
        <script>window.evil = 1;</script>
        <h1>Heading One</h1>
        <p>This is a detailed opening paragraph explaining bidirectional web hypermedia architectures cleanly.</p>
        <p>Follow the <a href="/second-page">Second Page</a> or <a href="https://example.org/spec">Spec</a>.</p>
      </body>
    </html>
  `;
  const doc = extractReadableDoc(html, "https://aifoc.us/sample");
  assert.equal(doc.title, "Sample Hypermedia Article");
  assert.ok(doc.sections.length >= 1);
  assert.ok(!doc.sections[0].text.includes("window.evil"));
  assert.equal(doc.links.length, 2);
  assert.equal(doc.links[0].href, "https://aifoc.us/second-page");
});

test("extractReadableDoc decodes typographic and numeric HTML entities cleanly", () => {
  const html = `
    <html>
      <head><title>Entity Test &mdash; Lab</title></head>
      <body>
        <p>It&rsquo;s a &ldquo;test&rdquo; of &#8217;numeric&#x2019; &amp; typographic entities&hellip;</p>
      </body>
    </html>
  `;
  const doc = extractReadableDoc(html, "https://aifoc.us/entities");
  assert.equal(doc.title, "Entity Test — Lab");
  assert.equal(doc.sections[0].text, 'It\'s a "test" of ’numeric’ & typographic entities...');
});
