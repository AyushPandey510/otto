# LinkVault

Save a link from anywhere and LinkVault reads the page, files it onto a shelf (category), adds tags and writes a two-sentence summary.

## Repo layout

| Path | What |
|---|---|
| `linkvault/`, `tests/` | Python backend: FastAPI API, ingestion pipeline, rule-based categorizer, DynamoDB store |
| `infra/` | AWS SAM template (Lambda, DynamoDB, SQS, S3 + CloudFront), Lambda image, deploy scripts |
| `apps/web/` | **React** web app (Vite + TypeScript). See its README |
| `apps/mobile/` | **React Native** app (Expo) with Share-menu saving. See its README |
| `apps/extension/` | **Browser extension** (Chrome, Edge, Brave): select a link and click Save, or save the current page. See its README |
| `packages/api-client/` | Typed TypeScript API client shared by web and mobile |

## Architecture (AWS, serverless)

```
Browser / phone ──HTTPS──> CloudFront ──/*──────> S3 (React app)
                               │
                               └──/api/*──> API Gateway (HTTP API) ──> Lambda "api" (FastAPI via Mangum)
                                                                          │   │
                                                                DynamoDB <┘   └─> SQS jobs ──> Lambda "worker"
                                                                (one table)                     fetch page → rules → DynamoDB
                                                                     ▲          EventBridge (10 min) ──> Lambda "sweep"
                                                                     └──────────────── re-sends lost/stuck jobs
```

- **One table** (`linkvault/store.py` documents every item type). A page is stored once per canonical URL and shared by all users who save it, so it is fetched and summarized once; each user's category, tags and note live on their own link item.
- **Jobs:** saving a new URL writes the page as `pending` and sends an SQS message. The worker claims the page with a conditional write (duplicates are harmless), fetches, categorizes and stores the result. Timeouts, rate limits and 5xx errors are retried with backoff (30 s, 2 min, 8 min, 15 min); after 4 attempts the page is marked failed (if only the website kept failing, it is still classified from its URL). Crashed jobs land back on the queue, then in a dead-letter queue with an alarm.
- **Search and filters** run over the user's own links inside the API (DynamoDB has no text search). That is fast up to a few thousand links per user; move to OpenSearch Serverless when libraries grow beyond that.
- **Cost controls:** worker concurrency is capped (default 10), each user can save 500 links a day by default (each new page costs one fetch), and API Gateway throttles to 100 requests/s.

## What's in the backend

| Area | Details |
|---|---|
| Accounts | Sign in with Google (ID token checked against Google's keys; links to an existing account with the same email) and email + password (scrypt). Opaque bearer tokens, SHA-256 hashed at rest, 90-day expiry, 30-day idle expiry, max 20 sessions per user. Logout, logout everywhere, list/revoke sessions, change password (signs out other devices), password reset by email (single-use, 30 min), delete account |
| Abuse limits | Per-IP signup/login limits, per-email login limit (credential stuffing), per-user save limits per minute and per day, general per-user API limit. Counters live in DynamoDB so every Lambda shares them; the limiter fails open if DynamoDB throttles |
| Fetching | SSRF guard in the socket layer (every connection re-resolves DNS and refuses private, loopback, link-local and metadata addresses, so DNS rebinding and redirects can't reach internal hosts). Manual redirects (max 5, each re-checked), 10 s timeout and 25 s overall deadline, 5 MB HTML / 15 MB PDF caps, charset detection, PDFs via pypdf, JSON-LD article text for JS-rendered pages, oEmbed for YouTube/Vimeo/Spotify/SoundCloud/TikTok/X, paywall detection (`isAccessibleForFree`), optional headless-browser service (`LINKVAULT_RENDER_URL`) |
| Categorizing (no AI) | `rules.py` scores the 12 categories from: ~400 known sites, anonymous crowd votes per site, schema.org page types (Recipe, Product, NewsArticle...), og:type, citation tags, URL words and weighted keyword lists over title, description, page keywords, sections, headings and body. Gives a confidence and the top three suggestions. Tags come from the page's own keywords plus its most prominent terms; the two-sentence summary is the page's description or its opening sentences. GitHub repos add topics and language via the GitHub API; Reddit links add the subreddit |
| Learning from users | `learning.py`. Moving a link to another category teaches: a site rule for that user (on after 2 consistent corrections; never for YouTube/Medium/Reddit-type platforms), a small per-user word model (title words and tags), and an anonymous crowd vote per site that helps everyone once most users agree. Users can add, change and delete site and keyword rules (`/api/rules`). Applied when links are read, so a new rule re-files old links. Each link says where its category came from (`category_source`, `why`) |
| HTTP | Security headers on API and web app (CSP, HSTS, frame-deny, nosniff), 256 KB body limit, request IDs, JSON logs in production, `/healthz` and `/readyz`, Swagger off in production. API Gateway only accepts traffic that came through CloudFront (secret origin header) |
| Tests | 95+ pytest tests: API, Google sign-in (forged, expired, wrong-audience tokens; account linking), user isolation, dedupe, retries/backoff, stuck-job recovery, SQS worker and API Gateway events end to end (moto), SSRF incl. DNS rebinding, redirects, PDFs, paywalls, size and time limits, rule-based categorizing, learning from corrections, sessions, password reset, rate limits |

## Public collections

A collection is a hand-picked, ordered list of your links (web: Collections in the sidebar, or
"Collections" in a link's details; phone: Shelves → Collections). Switch on **Public** and anyone
can open it at `<LINKVAULT_PUBLIC_URL>/c/<slug>`, signed in or not. Signed-in visitors can save one
link or the whole collection into their own vault.

- What visitors see: the shared page data (title, site, summary, image, automatic category, tags),
  plus the collection's title, description and per-link captions. Never the owner's notes, own
  shelf names, read state or email. Links use the canonical URL (tracking params stripped).
- Slugs are fixed at creation (`title-words-xxxxxx`, random tail), so renaming never breaks a link.
  Making it private, deleting it, or deleting the account makes the link 404 at once (no caching).
- API: `/api/collections` (CRUD, items, captions, order) and, without sign-in,
  `GET /api/public/collections/{slug}`; `POST /api/public/collections/{slug}/save` copies it.
- Limits: 50 collections per user, 200 links each; public page reads are rate limited per IP
  (`LINKVAULT_RL_PUBLIC_IP`, default 120/60).
- DynamoDB: `U#<uid> / COL#<id>` holds the collection with its items; `CSLUG#<slug>` maps a slug
  to its owner. No new table or index, so no infra change.

## Run it locally

Needs Python 3.11+, Docker and Node.js 20+. From the repo root:

```bash
./dev.sh
```

That creates `.venv` and `.env` if they are missing, installs packages, starts DynamoDB Local in Docker (on port 8001, or the next free port if something else uses it), waits until it answers, then runs the API on http://127.0.0.1:8000 and the React app on http://localhost:5173. Ctrl+C stops the API and web app; DynamoDB Local keeps your data in a Docker volume.

| Command | What it does |
|---|---|
| `./dev.sh --phone` | Same, but the API listens on your Wi-Fi and `apps/mobile/.env` points at this laptop. Then `cd apps/mobile && npm install && npx expo run:android` |
| `./dev.sh api` | DynamoDB Local + API only |
| `./dev.sh check` | End-to-end check of the running API: signs up a throwaway account, saves real links, waits until they are filed and summarized, moves one, adds a rule, searches, deletes the account |
| `./dev.sh test` | Backend tests (AWS is mocked; no Docker needed). Extra args go to pytest, e.g. `./dev.sh test -k rules` |
| `./dev.sh stop` | Stop DynamoDB Local |

By hand instead: `docker compose up -d dynamodb`, then `set -a; . ./.env; set +a` and `.venv/bin/python -m uvicorn linkvault.api:app --reload`. Use `python -m pytest` from the venv, not a global `pytest`. The API waits up to `LINKVAULT_DYNAMODB_WAIT` seconds (30) for DynamoDB Local at startup and ignores any shell proxy for it.

- Try the categorizer on real pages without a database: `.venv/bin/python -m linkvault.cli classify https://example.com/article ...`
- Lint: `.venv/bin/ruff check linkvault tests scripts`

## Sign in with Google

The web app and the Android app show a "Sign in with Google" button once the API knows your Google client ID. Both apps read it from `/api/meta`, so it's set in one place.

**1. Create the Google Cloud project and consent screen (once)**

1. Open https://console.cloud.google.com, create a project called `LinkVault`.
2. Go to **Google Auth Platform** (search "OAuth consent" if you can't find it) and click **Get started**. App name `LinkVault`, your support email, Audience **External**, your contact email. Save.
3. Under **Audience**, the app starts in **Testing**: add your own Gmail under *Test users*. Only test users can sign in until you click **Publish app**. LinkVault only asks for name and email, so publishing needs no Google review.

**2. Web client ID (used by the web app, the phone app and the API)**

1. **Google Auth Platform → Clients → Create client**, type **Web application**, name `LinkVault web`.
2. **Authorized JavaScript origins**: add `http://localhost` and `http://localhost:5173`. Later also add your real site, e.g. `https://app.yourdomain.com` or the CloudFront `AppUrl`. Redirect URIs: leave empty.
3. Create, and copy the **Client ID** (ends in `.apps.googleusercontent.com`). No client secret is needed.

**3. Android client ID (lets the phone app ask Google; nothing to paste)**

1. Get your app's signing fingerprint. For a dev build made with `npx expo run:android`:
   ```bash
   cd apps/mobile/android && ./gradlew signingReport     # copy the SHA1 under "Variant: debug"
   ```
   (EAS builds: `npx eas-cli credentials`. Play Store: the "App signing key" SHA-1 in Play Console.)
2. **Clients → Create client**, type **Android**, name `LinkVault Android`, package name `app.linkvault.mobile`, paste the SHA-1. Create. Add one Android client per fingerprint (debug, EAS, Play).

**4. Tell the API**

- Local: in `.env` set `LINKVAULT_GOOGLE_CLIENT_ID=<web client ID>` and restart `./dev.sh`.
- AWS: add `GoogleClientId=<web client ID>` to the `sam deploy --parameter-overrides` list (or to `parameter_overrides` in `infra/samconfig.toml`).
- Phone: `cd apps/mobile && npm install && npx expo run:android` once, to rebuild with the Google module.

How accounts are matched: a new Google user gets a new account (no password). If an account with that email already exists, Google is linked to it. If that account's email was never confirmed (no reset link was ever used), its password is removed and its sessions signed out, so someone who registered your email before you can't keep a way in; you can set a password again with "Forgot password". Google-only accounts set a password from Settings and confirm account deletion with Google.

Notes: Google only allows `https://` or `localhost` web origins, so the Google button won't work when you open the web app via your laptop's LAN IP. The iPhone app needs an iOS client and the library's Expo config plugin (`iosUrlScheme`) before Google works there.

## Deploy to AWS

One-time setup (in the AWS account, region `ap-south-1` (Mumbai) by default; change `region` in `infra/samconfig.toml` to move it):

1. **Email:** verify your sending domain in Amazon SES and request production access (SES starts in sandbox mode).
2. **Domain (prod):** an ACM certificate for `app.yourdomain.com` **in us-east-1** (CloudFront requires that region).
3. Install the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) and Docker.

Deploy:

```bash
cd infra
sam build
sam deploy --parameter-overrides \
  Stage=prod DomainName=app.yourdomain.com CertificateArn=arn:aws:acm:us-east-1:...:certificate/... \
  OriginSecret=$(openssl rand -hex 32) MailFrom="LinkVault <no-reply@yourdomain.com>" AlarmEmail=you@yourdomain.com \
  GoogleClientId=1234-abc.apps.googleusercontent.com
./deploy-web.sh linkvault-prod          # builds apps/web and uploads it to S3 + CloudFront
```

Then point `app.yourdomain.com` at the `CloudFrontDomain` output (Route 53 alias or CNAME). The mobile app uses `https://app.yourdomain.com` as its API base URL.

To try it without a domain: `sam deploy --config-env dev --parameter-overrides Stage=dev MailProvider=log OriginSecret=...` and open the `AppUrl` output (`MailProvider=log` writes password-reset emails to the logs instead of sending them through SES).

### Web app on Vercel (while CloudFront is not available)

`apps/web/vercel.json` builds the web app and forwards `/api/*` to the dev stack's API Gateway URL, so the browser still talks to one address. If the API URL ever changes, change it there.

1. Vercel → **Add New → Project**, import the repo, set **Root Directory** to `apps/web`. The rest is read from `vercel.json`.
2. Environment variable `LINKVAULT_PROXY_SECRET` = the stack's `OriginSecret`. The API then trusts the visitor IP Vercel reports, so rate limits count per visitor. Without it everything works, but all web visitors share Vercel's IP limits.
3. Google Cloud → Clients → LinkVault web → **Authorized JavaScript origins**: add `https://<project>.vercel.app`.
4. Redeploy the backend with `WebUrl=https://<project>.vercel.app` (GitHub variable `WEB_URL` for the Actions deploy), so reset emails and links shared from the phone app point at the live site.

The web app is installable (PWA): `vite-plugin-pwa` writes the service worker at build time, so it opens offline and queues links you save. On Android it appears in the Share menu (`share_target` in `public/manifest.webmanifest`). iOS has no share target for web apps. API answers are never cached on the device.

CI (`.github/workflows/ci.yml`) lints and tests the backend, validates the SAM template, builds the Lambda image, and builds/type-checks the web and mobile apps. Running it manually with **deploy** ticked deploys to AWS using a GitHub OIDC role (`AWS_DEPLOY_ROLE_ARN` secret).

## Assumptions (open questions not answered yet)

1. **Categories:** default list of 12 that users can extend; one category per link (automatic pick, user can override, and the app learns from overrides).
2. **No LLM for now** (decided 2026-12-20): categories, tags and summaries come from rules and the page itself. `classifier.py` is the single place to plug an LLM in later.
3. **Region:** ap-south-1 (Mumbai), single region. Only the CloudFront certificate lives in us-east-1.

## Next steps

- Measure the categorizer on 100+ real links and tune `rules.py` (sites, keywords, weights)
- Email verification at signup; WAF on CloudFront with bot control
- OpenSearch Serverless for full-text search once libraries are large
- Use the user's custom categories in the automatic pick
- Browser extension on the Chrome Web Store, iOS share extension, save by email
