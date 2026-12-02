import test from "node:test";
import assert from "node:assert/strict";
import {
  extractReadableDoc,
  extractReadableDocAsync,
  normalizeExtractedText,
  validatePublicHttpsUrl,
} from "../src/ssrf.ts";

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

test("extractReadableDoc skips nav/footer/aside/script/style and avoids punctuation spacing bugs", () => {
  const html = `
    <html>
      <head><title>Sample Hypermedia Article</title></head>
      <body>
        <nav><p>Top navigation menu boilerplate that must be skipped cleanly.</p><a href="/nav-only">Nav Link</a></nav>
        <script>window.evil = 1;</script>
        <style>.hidden { color: red; }</style>
        <main>
          <h1>Heading One</h1>
          <p>Read this <a href="/second-page">post about super-apps</a>. Follow the <a href="https://example.org/spec">Spec</a>, cleanly!</p>
        </main>
        <aside><p>Sidebar promo text that should never appear in extracted sections.</p></aside>
        <footer><p>Copyright footer boilerplate excluded from readable sections.</p></footer>
      </body>
    </html>
  `;
  const doc = extractReadableDoc(html, "https://aifoc.us/sample");
  assert.equal(doc.title, "Sample Hypermedia Article");
  assert.equal(doc.sections.length, 1);
  assert.ok(!doc.sections[0].text.includes("window.evil"));
  assert.ok(!doc.sections[0].text.includes("navigation menu"));
  assert.ok(!doc.sections[0].text.includes("Sidebar promo"));
  assert.ok(!doc.sections[0].text.includes("Copyright footer"));
  assert.ok(doc.sections[0].text.includes("post about super-apps."), "Must not insert space before period");
  assert.ok(!doc.sections[0].text.includes("super-apps ."), "No stray space before punctuation");
  assert.ok(doc.sections[0].text.includes("Spec, cleanly!"), "No stray space before comma/exclamation");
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

test("extractReadableDocAsync matches extractReadableDoc cleanly in fallback runtime", async () => {
  const html = `
    <html>
      <head><title>Async Extraction Check</title></head>
      <body>
        <nav><p>Skipped nav text with enough characters to trigger if unstripped.</p></nav>
        <p>Inline <em>emphasis</em> and <a href="https://aifoc.us/hypermedia/">links</a>.</p>
      </body>
    </html>
  `;
  const doc = await extractReadableDocAsync(html, "https://aifoc.us/async-test");
  assert.equal(doc.title, "Async Extraction Check");
  assert.equal(doc.sections.length, 1);
  assert.equal(doc.sections[0].text, "Inline emphasis and links.");
  assert.ok(doc.sections[0].fragmentUrl.includes("#:~:text=Inline%20emphasis%20and%20links."));
  assert.equal(normalizeExtractedText("Hello  world , test ."), "Hello world, test.");
});
