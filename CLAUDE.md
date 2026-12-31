# Ledgerly — Working Agreement

Multi-tenant cloud accounting & ERP SaaS. Read `PLAN.md` for the schema, routes and
decision log before changing anything structural.

## Commands

```bash
npm run dev            # next dev
npm run build          # next build  — must pass before any commit
npm run start
npm run typecheck      # tsc --noEmit
npm run lint           # eslint
npm run test           # vitest run
npm run test:watch
npm run e2e            # playwright test
npm run db:generate    # prisma generate
npm run db:migrate     # prisma migrate dev
npm run db:deploy      # prisma migrate deploy  (CI / Vercel)
npm run db:studio
npm run seed           # demo company with 6 months of data
```

**Gate before every commit:** `npm run typecheck && npm run lint && npm run test && npm run build`.

## Non-negotiables

1. **Money is never a JS number.** Use `Prisma.Decimal` / decimal.js via `src/lib/money.ts`.
   No `+`, `*`, `toFixed` on monetary values. No `parseFloat` on an amount.
2. **Every query is tenant-scoped.** Call `requireTenant()` / `requirePermission()` from
   `src/server/tenant.ts` and spread `scope(ctx)` into the Prisma `where`. Never import
   `src/lib/db` outside `src/server/`. The one exception is the read-only platform console
   (`src/server/platform.ts`, `src/server/services/platform/`, PLAN.md D45).
3. **Only `src/server/services/ledger.ts` writes `JournalLine`.** Everything posts through
   `postJournal`, inside the caller's `$transaction`, and must balance to 4 dp.
4. **Balances and reports read the ledger**, not stored document totals.
5. **Nothing posted is hard-deleted.** Void writes a reversing entry.
6. **Every server action:** Zod-parse the input, then `requirePermission`, then do the work,
   then `recordAudit`. In that order.
7. **No mock data, no placeholder pages, no TODO stubs.** If a feature can't be finished,
   say so rather than shipping a stub.

## Conventions

- Server Components by default; `"use client"` only for interactivity.
- Mutations are server actions in `src/server/actions/<module>.ts`, returning
  `{ ok: true, data } | { ok: false, error, fieldErrors? }`.
- Zod schemas live in `src/lib/validations/<module>.ts` and are imported by both the
  React Hook Form resolver and the server action. One schema, two consumers.
- Prisma enums are the single source of truth for statuses; never a bare string.
- Dates are stored UTC, rendered in the org's timezone and date format.
- New UI primitives come from shadcn/ui into `src/components/ui/`; don't hand-roll a button.
- Tailwind v4: theme tokens in `src/app/globals.css` under `@theme`. Brand colour is a
  CSS variable, used by light mode, dark mode and the PDF templates.
- Files stay under ~400 lines; split a module before it sprawls.

## Testing

- Vitest covers the accounting engine: for **every** document type, assert
  `Σ debit === Σ credit`, then assert the specific accounts hit. Also tax math, discount
  math, weighted-average costing, aging buckets, payroll calculation and amount-in-words.
- Playwright covers: signup → org seeded → customer → item → invoice → payment →
  Trial Balance balances → P&L shows the sale.

## Naming

Prisma models PascalCase singular; columns camelCase; tables mapped snake_case via
`@@map`. Route segments kebab-case. Document type slugs match `DocumentType` enum values
lower-kebab (`sale-order`, `goods-received-note`).
