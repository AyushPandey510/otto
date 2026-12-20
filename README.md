# LinkVault

Save a link from anywhere and LinkVault reads the page, files it onto a shelf (category), adds tags and writes a two-sentence summary.

## Repo layout

| Path | What |
|---|---|
| `linkvault/`, `tests/` | Python backend: FastAPI API, ingestion pipeline, rule-based categorizer, DynamoDB store |
| `infra/` | AWS SAM template (Lambda, DynamoDB, SQS, S3 + CloudFront), Lambda image, deploy scripts |
| `apps/web/` | **React** web app (Vite + TypeScript). See its README |
| `apps/mobile/` | **React Native** app (Expo) with Share-menu saving. See its README |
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
| Accounts | Email + password (scrypt). Opaque bearer tokens, SHA-256 hashed at rest, 90-day expiry, 30-day idle expiry, max 20 sessions per user. Logout, logout everywhere, list/revoke sessions, change password (signs out other devices), password reset by email (single-use, 30 min), delete account |
| Abuse limits | Per-IP signup/login limits, per-email login limit (credential stuffing), per-user save limits per minute and per day, general per-user API limit. Counters live in DynamoDB so every Lambda shares them; the limiter fails open if DynamoDB throttles |
| Fetching | SSRF guard in the socket layer (every connection re-resolves DNS and refuses private, loopback, link-local and metadata addresses, so DNS rebinding and redirects can't reach internal hosts). Manual redirects (max 5, each re-checked), 10 s timeout and 25 s overall deadline, 5 MB HTML / 15 MB PDF caps, charset detection, PDFs via pypdf, JSON-LD article text for JS-rendered pages, oEmbed for YouTube/Vimeo/Spotify/SoundCloud/TikTok/X, paywall detection (`isAccessibleForFree`), optional headless-browser service (`LINKVAULT_RENDER_URL`) |
| Categorizing (no AI) | `rules.py` scores the 12 categories from: ~400 known sites, anonymous crowd votes per site, schema.org page types (Recipe, Product, NewsArticle...), og:type, citation tags, URL words and weighted keyword lists over title, description, page keywords, sections, headings and body. Gives a confidence and the top three suggestions. Tags come from the page's own keywords plus its most prominent terms; the two-sentence summary is the page's description or its opening sentences. GitHub repos add topics and language via the GitHub API; Reddit links add the subreddit |
| Learning from users | `learning.py`. Moving a link to another category teaches: a site rule for that user (on after 2 consistent corrections; never for YouTube/Medium/Reddit-type platforms), a small per-user word model (title words and tags), and an anonymous crowd vote per site that helps everyone once most users agree. Users can add, change and delete site and keyword rules (`/api/rules`). Applied when links are read, so a new rule re-files old links. Each link says where its category came from (`category_source`, `why`) |
| HTTP | Security headers on API and web app (CSP, HSTS, frame-deny, nosniff), 256 KB body limit, request IDs, JSON logs in production, `/healthz` and `/readyz`, Swagger off in production. API Gateway only accepts traffic that came through CloudFront (secret origin header) |
| Tests | 75+ pytest tests: API, user isolation, dedupe, retries/backoff, stuck-job recovery, SQS worker and API Gateway events end to end (moto), SSRF incl. DNS rebinding, redirects, PDFs, paywalls, size and time limits, rule-based categorizing, learning from corrections, sessions, password reset, rate limits |

## Run it locally

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
docker compose up -d dynamodb          # DynamoDB Local on :8001
set -a; source .env; set +a
uvicorn linkvault.api:app --reload      # API on :8000; jobs run in-process (LINKVAULT_QUEUE=inline)
```

Then start the React app (`cd apps/web && npm install && npm run dev`) and open http://localhost:5173. For the phone app see `apps/mobile/README.md`.

- Try the categorizer on real pages without a database: `python -m linkvault.cli classify https://example.com/article ...`
- Tests: `pytest -q` (no AWS account or Docker needed; AWS is mocked). Lint: `ruff check linkvault tests`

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
  OriginSecret=$(openssl rand -hex 32) MailFrom="LinkVault <no-reply@yourdomain.com>" AlarmEmail=you@yourdomain.com
./deploy-web.sh linkvault-prod          # builds apps/web and uploads it to S3 + CloudFront
```

Then point `app.yourdomain.com` at the `CloudFrontDomain` output (Route 53 alias or CNAME). The mobile app uses `https://app.yourdomain.com` as its API base URL.

To try it without a domain: `sam deploy --config-env dev --parameter-overrides Stage=dev MailProvider=log OriginSecret=...` and open the `AppUrl` output (`MailProvider=log` writes password-reset emails to the logs instead of sending them through SES).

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
- Browser extension, iOS share extension, save by email
