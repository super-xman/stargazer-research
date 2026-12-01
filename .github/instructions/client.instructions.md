---
applyTo: "apps/dsa-nsh/**,apps/dsa-web/**"
---

# Client Instructions

- Primary cross-platform client lives in `apps/dsa-nsh/` (Web + Android via Native Shell); `apps/dsa-web/` is preserved as the legacy Vite + React reference.
- If a change affects API fields, auth state, route behavior, Markdown rendering, or report payloads, assess client compatibility across Web and Android.
- Validate NSH client changes with `./apps/dsa-nsh/scripts/build_web.sh` (`nsh check`, `nsh test`, Web bundle sync to `static/`), and legacy Web changes with `cd apps/dsa-web && npm ci && npm run lint && npm run build` when feasible.
- For visible changes, link the affected state in screenshots or the current web-gate fixture artifact and say what was inspected.
