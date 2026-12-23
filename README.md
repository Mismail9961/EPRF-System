# Ledgerly

Multi-tenant cloud accounting and ERP: sales, purchasing, inventory, bank, expenses,
payroll, tax, jobs and 25 reports, all on one double-entry ledger.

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

## Deploy

Vercel with a Neon database. Set the variables in `.env.example` on the project, and run
`npm run db:deploy` against the production database before a release that adds a migration:
the build does not run migrations.
