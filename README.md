# hypermedia-islands-lab

Standalone Cloudflare Worker + browser platform workbench exploring four-direction hypermedia beyond `<a>`, capability-isolated `<web-island>` UI composition over `MessageChannel`, and directed-graph transclusion referral dynamics.

## Capabilities

1. **Four-Direction Hypermedia Surface (`A -> B`, `A <- B`, `B -> A`, `B <- A`)**
   - Fetch and parse any public `https://` page via an SSRF-hardened Worker route (`/api/fetch-doc`), streaming up to 512 KiB and emitting live URL Text Fragments (`#:~:text=`).
   - Toggle StretchText expansion depths (`0..3`) with `View Transitions`, optional Built-in `Summarizer` API enhancement, `A ⊕ B` Context Merging, shareable `#trail=` Memex URLs, interactive SVG region anchors, and `#t=` Web Audio fragment playback.
2. **`<web-island>` 4-Mode Composability Bench**
   - Compares Classic `<iframe>`, Host-Synthesized HTML, Raw Unisolated Custom Elements (`<raw-seat-widget>` reading synthetic host `localStorage` and DOM), and an isolated `<web-island>` prototype communicating via `MessageChannel`, allowlisted design tokens, `ResizeObserver` height sync, WebMCP-style tools, and real ECDSA P-256 receipts verified in-browser with `crypto.subtle.verify`.
3. **Link-Graph vs. Transclusion PageRank Simulator**
   - Interactive 6-node directed graph calculating open discoverability vs. publisher referral shifts across transclusion, paywall crawl gating, and direct-answer synthesis rates.

## Local Development & Verification

```bash
npm install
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
