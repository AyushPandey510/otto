# LinkVault web (React)

The LinkVault web app, built from the design canvas ("light and cute", Otto the sea otter).
Vite + React 19 + TypeScript, React Router, TanStack Query, Fredoka + Figtree via @fontsource.
Talks to the FastAPI backend through `@linkvault/api-client` (`packages/api-client`). No backend changes needed.

```bash
# terminal 1, repo root: the API
uvicorn linkvault.api:app --reload          # http://localhost:8000
# terminal 2
cd apps/web && npm install && npm run dev    # http://localhost:5173 (proxies /api to :8000)
```

## Screens
- `/login`, `/signup`: split layout, inline errors ("Log in instead" when the email exists).
- `/welcome`: 3-step onboarding after sign-up (pick shelves, ways to save, first link with live progress). Always skippable.
- `/` Home: greeting, links Otto is still reading, "3 for today" (old unopened saves), shelves, recently saved.
- `/all`, `/unread`, `/videos`, `/shelf/:name`: lists with card/list toggle, tag + "Not opened" filters, infinite scroll, low-confidence banner.
- `?link=<id>` on any page: link details drawer (summary, open original, shelf, tags, note, mark opened, read again, delete with 5 s undo).
- `/search`: live search with shelf/type/unread filters and highlighted matches. `Ctrl/⌘ K` or `/` jumps here.
- `/shelves`: shelves with counts, add/remove your own shelves.
- `/settings`: calm mode (hides Otto and motion), bigger text, bookmarklet, import (paste many links), export (bookmarks HTML / JSON), log out.
- `/save`: bookmarklet popup and phone share target (`public/manifest.webmanifest`), with duplicate detection.

Also: paste a link anywhere to save it, offline banner + offline save queue, skeletons only after 400 ms, toasts with undo,
mobile layout with bottom tab bar under 900 px.

Client-only preferences (calm mode, pinned shelves, view, "3 for today" dismissals) live in localStorage under `linkvault_prefs`.

PWA: see "Web app on Vercel" in the root README. To try the real service worker locally: `npm run build && npm run preview` (`npm run dev` uses a do-nothing one).

Analytics: Vercel Web Analytics (`<Analytics />` in `src/main.tsx`), page views only. `src/lib/analytics.ts` strips private values from
addresses before they are sent; add any new route that has a private value in its path there.

Build: `npm run build` → `dist/`. In production serve `dist/` on the same domain as the API, or set `VITE_API_URL` at build time and add the web origin to `LINKVAULT_CORS_ORIGINS` on the API.

The previous MVP UI is kept in `apps/web-previous-ui/` for reference.
