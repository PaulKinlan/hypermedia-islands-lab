# hypermedia-islands-lab

Standalone Cloudflare Worker + browser platform workbench exploring four-direction hypermedia beyond `<a>`, SSRF-hardened `HTMLRewriter` extraction, real `#t=start,end` PCM WAV temporal media fragments, pinned manifest JWK verification, and directed-graph transclusion referral dynamics.

For the dedicated multi-island `<web-island>` composition workbench (including a separate-origin companion Worker), see [web-island-host-shell](https://web-island-host-shell.kinlan-test.workers.dev).

## Capabilities

1. **Four-Direction Hypermedia Surface (`A -> B`, `A <- B`, `B -> A`, `B <- A`)**
   - Fetch and parse any public `https://` page via an SSRF-hardened Worker route (`/api/fetch-doc`), streaming up to 512 KiB into Cloudflare Workers' native `HTMLRewriter` (skipping `<nav>`, `<footer>`, `<aside>`, `<script>`, `<style>`, and preserving clean punctuation spacing for `#:~:text=`).
   - Built-in falsification probes (`/probes/xfo-deny` returning `X-Frame-Options: DENY` + `frame-ancestors 'none'`, and `/probes/spa-shell` returning a client-only hydration shell).
   - Toggle multi-sentence StretchText expansion depths (`0..3`) with unique CSS `View Transitions` names per card, optional Built-in `Summarizer` API enhancement, `A ⊕ B` Context Merging, shareable `#trail=` Memex URLs, spatial region anchors, and a real 16-bit PCM WAV `Blob` bound to `<audio controls>` seeking `#t=start,end` slices from `location.hash`.
   - Pinned ECDSA P-256 verification against `/.well-known/web-island.json` with an interactive attacker-key forgery check.
2. **Link-Graph vs. Transclusion PageRank Simulator**
   - Interactive 6-node directed graph calculating open discoverability vs. publisher referral shifts across transclusion, publisher paywall gating (leaving `index-hub` ungated), and direct-answer synthesis rates.

## Local Development & Verification

```bash
npm run types
npm run check
npm run dev
```

## Deploying & Connecting Cloudflare Workers Git Integration

Manual CLI deploy:

```bash
npx wrangler deploy
```

To enable automatic Git deployments in the Cloudflare dashboard:
1. Open **Workers & Pages -> `hypermedia-islands-lab` -> Settings -> Build**.
2. Connect `PaulKinlan/hypermedia-islands-lab` (`main` branch).
3. Set the deploy command to `npx wrangler deploy` (build command optional: `npm run check`).
