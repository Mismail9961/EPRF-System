# Ledgerly

Multi-tenant cloud accounting and ERP: sales, purchasing, inventory, bank, expenses,
payroll, tax and 24 reports, all on one double-entry ledger.

Next.js 15, Prisma 7 on Postgres, Better Auth, Tailwind 4. `PLAN.md` has the schema and
the decision log; `CLAUDE.md` has the rules the code follows.

## Run it locally

Needs Node 20.12 or newer (below 25) and a Postgres database.

```bash
npm install
cp .env.example .env      # set DATABASE_URL, DATABASE_URL_UNPOOLED and BETTER_AUTH_SECRET
npm run db:generate
npm run db:deploy         # applies the migrations
npm run dev               # http://localhost:3000
```

`.env.local` wins over `.env`. Without `RESEND_API_KEY`, emails are printed to the console.

## Demo company

```bash
npm run seed
```

Adds a company with six months of trading and prints its login. It never changes existing
data, and does nothing if the demo login already exists. It writes to whatever
`DATABASE_URL` points at, and prints that host first.

## Checks

```bash
npm run typecheck && npm run lint && npm run test && npm run build
```

End-to-end tests sign up new companies, so they need their own database:

```bash
export E2E_DATABASE_URL=postgresql://localhost/ledgerly_e2e
DATABASE_URL=$E2E_DATABASE_URL DATABASE_URL_UNPOOLED=$E2E_DATABASE_URL npm run db:deploy
npx playwright install chromium
npm run build && npm run e2e
```

`tests/e2e/every-page.spec.ts` seeds a company with six months of trading, signs in as its
owner and opens every page the app links to (two of each kind of detail page, about 160 in
all). It fails on a 404 or 5xx, the error screen, a browser exception or a console error.

## Deploy

Production builds on Vercel apply pending Prisma migrations before building (PLAN.md D44);
if a migration fails, the build fails and the current deployment stays live. Preview builds
never migrate.

Vercel with a Neon database. Set the variables in `.env.example` on the project, for
Production and Preview. Give Preview its own Neon branch so previews never touch live data.

## Sign in with Google

"Continue with Google" appears on the sign-in and sign-up pages once both variables are set.
A first Google sign-in goes straight to naming the company; someone who already has a
password account with a confirmed email is linked to it automatically.

1. In Google Cloud Console → APIs & Services → Credentials, create an **OAuth client ID**
   of type **Web application**.
2. **Authorised JavaScript origins:** your site, e.g. `https://ledgerly-smoky-eight.vercel.app`.
3. **Authorised redirect URIs:** the same site followed by `/api/auth/callback/google`, e.g.
   `https://ledgerly-smoky-eight.vercel.app/api/auth/callback/google`. Add
   `http://localhost:3000/api/auth/callback/google` too for local work.
4. On the OAuth consent screen, publish the app (or add test users while it is in testing).
5. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Vercel (Production), check that
   `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` are that same site, and redeploy: the sign-in
   pages are built once, so the button appears only in a deployment made after the variables.

## FBR Digital Invoicing

Ledgerly reports sale invoices, arrears invoices and credit notes to FBR in real time
through PRAL's Digital Invoicing API (v1.12), with each business's own token and PRAL as
its licensed integrator (PLAN.md D43). Each business sets it up in
**Settings → FBR Digital Invoicing**, which walks through the IRIS steps.

What the server needs:

| Variable | What it is |
|---|---|
| `FBR_TOKEN_KEY` | 32 random bytes in base64 (`openssl rand -base64 32`). Encrypts every company's FBR tokens. Without it tokens cannot be saved; changing it means every company re-enters its tokens. |
| `FBR_OUTBOUND_IPS`, `FBR_HOSTING_COMPANY`, `FBR_HOSTING_COUNTRY` | The 1–3 fixed IPs FBR calls leave from, shown to each business to whitelist in IRIS. |
| `FBR_RELAY_URL`, `FBR_RELAY_SECRET` | Optional. Send FBR calls through `relay/fbr-relay.mjs` instead of directly. |
| `CRON_SECRET` | Vercel Cron sends it to `/api/cron/fbr`. |
| `PLATFORM_ADMIN_EMAILS`, `PLATFORM_ADMIN_PASSWORD` | Who may open Ledgerly Admin at `/admin`, and the optional password that lets them in without an account (see below). |

**Static IPs.** PRAL only answers whitelisted IPs, and Vercel functions call out from
changing addresses. Either turn on Vercel Static IPs (Pro/Enterprise) and list them in
`FBR_OUTBOUND_IPS`, or run the relay on a VPS with a fixed IP:

```bash
FBR_RELAY_SECRET=<same as the app> PORT=8787 node relay/fbr-relay.mjs
```

Put it behind HTTPS, then set `FBR_RELAY_URL` to its address and `FBR_OUTBOUND_IPS` to the
VPS's IP. The relay only forwards to `gw.fbr.gov.pk` and checks an HMAC signature on every request.

**The queue.** An invoice FBR cannot be reached for is issued offline and retried
(1 s, 5 s, then 30 s, 2 min, 10 min). Retries run after every sales approval, from the
document's **Send now** button, from **Send waiting** in settings, and from the cron.
`vercel.json` runs the cron once a day, which every Vercel plan allows; on Pro, set its
schedule to every 10 minutes (`*/10 * * * *`) so offline invoices reach FBR well inside 24 hours.

## Ledgerly Admin

Whoever runs the deployment signs in at **`/admin/login`** and lands on `/admin`, with no
company needed:

- **Overview:** customer companies, users, activity in the last 30 days, FBR stages,
  sign-ups per month, newest companies.
- **Companies:** each company's FBR onboarding: stage, missing profile details, sandbox
  scenarios, invoices waiting or refused, connection failures, team, recent PRAL calls. It
  also checks the deployment's FBR variables.
- **Users:** every login, its companies and roles, and when it was last active.

It is read-only and never shows a token or password. To set it up, in Vercel → Settings →
Environment Variables (Production), then redeploy:

1. `PLATFORM_ADMIN_EMAILS`: the administrators' addresses, comma-separated.
2. Either way of signing in:
   - **No account (simplest):** set `PLATFORM_ADMIN_PASSWORD`, at least 12 characters, marked
     Sensitive. `/admin/login` then asks for an address from step 1 and this password, and
     keeps you signed in for 12 hours. Changing the password signs every administrator out.
   - **A Ledgerly account:** leave `PLATFORM_ADMIN_PASSWORD` unset and sign in with a verified
     account whose address is in step 1. To create one, or reset its password, pull the
     production environment and type the password at the command's hidden prompt:

     ```bash
     vercel env pull .env.local --environment=production
     ```

     ```bash
     npm run admin:create
     ```

Anyone not on the list gets a 404 at `/admin`.
