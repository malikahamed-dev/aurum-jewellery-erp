# Aurum — Documentation

Aurum is a full-stack **Jewellery ERP & Inventory Management System** for a multi-branch jewellery retail and wholesale business. It runs as a single modular Next.js application backed by PostgreSQL: central warehouse, showroom counters, a wholesale desk, three kinds of stock (serialized pieces, bullion lots, loose stone lots), an immutable stock ledger, and a deliberately calm, ledger-grade interface.

This folder is the complete documentation set for the application as implemented in this repository. Every permission, payload, status value and ledger rule described here matches the source code; if code and docs ever disagree, the code is authoritative.

---

## Documentation map

| Document | What is in it |
| --- | --- |
| [architecture.md](./architecture.md) | System architecture, layers, folder structure, data model, stock ledger, pricing engine, auth, location scoping, numbering, audit, UI architecture, development and testing setup. |
| [plan.md](./plan.md) | Delivery plan, build phases, current status, quality gates, known gaps and the roadmap/backlog for future phases. |
| [workflows.md](./workflows.md) | End-to-end business workflows: bootstrap, sign-in, purchase-to-stock, rate publication, retail sale, returns, wholesale quote-to-dispatch, transfers, parties, finance, reports and audit — with state machines and ledger effects. |
| [api.md](./api.md) | API reference for the Next.js Server Actions, the Excel export HTTP route, every page route (guard + query parameters), and the internal service layer. |
| [payloads.md](./payloads.md) | Request and response payload reference with validation rules, JSON examples, the shared action result envelope, and stored document snapshots. |
| [user-guide.md](./user-guide.md) | Operating guide for end users: sign-in, navigation, screen-by-screen usage, role cheat sheet, common recipes, status reference, FAQ and glossary. |

### Where to start

- **New to the product?** Read the [User Guide](./user-guide.md) first, then skim [Workflows](./workflows.md).
- **Developer onboarding?** Read [Architecture](./architecture.md), then [API](./api.md) and [Payloads](./payloads.md).
- **Planning work or reviewing status?** Read [Plan](./plan.md).

---

## At a glance

| Item | Value |
| --- | --- |
| Application | Aurum — Jewellery ERP & Inventory Management |
| Stack | Next.js 16.5 (App Router) · React 19.3 · TypeScript 5.9 · Tailwind CSS 4.3 · Prisma 6.19 · PostgreSQL · Decimal.js · ExcelJS · Vitest 3.2 |
| Local database | Embedded PostgreSQL via `embedded-postgres`, port `55432`, database `aurum`, data directory `.pgdata` (started with `npx tsx scripts/pg.ts`) |
| App URL (local) | `http://localhost:3000` |
| Default owner sign-in | `owner@aurum.local` / `Aurum@2026` (created by `npm run db:bootstrap`; change on first bootstrap with `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`) |
| First-run setup | `npm run db:setup` → `prisma db push` followed by `db:bootstrap` |
| Starter workspace | 38 permissions, 9 role templates, owner account, 4 locations, 8 categories, 19 designs / 19 variants, opening rate card (Gold 24K/22K/18K, Silver 925), one system "Walk-in Customer" record. **No demo parties, stock, invoices, orders or payments.** |
| Background jobs / queues | None — every operation is request-driven inside a PostgreSQL transaction |

### Modules

| Module | Route(s) | Purpose |
| --- | --- | --- |
| Dashboard | `/dashboard` | Consolidated or branch pulse: sales, collections, receivables, stock, rate movement, branch performance, low stock, pending work, recent audit activity. |
| Point of Sale | `/pos` | Compose retail bills from pieces available at the active counter location, with live pricing and GST preview. |
| Invoices | `/invoices`, `/invoices/[id]` | Register of retail and wholesale tax invoices; print-ready invoice detail; record receipts, process returns. |
| Wholesale | `/wholesale`, `/wholesale/new`, `/wholesale/[id]` | Dealer quotations → confirmation (reserves stock) → dispatch (raises invoice, consumes stock). |
| Inventory | `/inventory`, `/inventory/[id]` | Serialized piece register by bucket/location/metal/category; low-stock watchlist; piece passport with movements, stones and cost. |
| Bullion & stones | `/inventory/lots` | Metal lots and loose stone lots (read-only registers) with balances by bucket. |
| Stock transfers | `/transfers`, `/transfers/new`, `/transfers/[id]` | Request → approve/allocate → dispatch → receive/reject between locations. |
| Purchasing | `/purchases`, `/purchases/new`, `/purchases/[id]` | Purchase orders to suppliers, goods receipts that create serialized pieces and post to the ledger, supplier payments. |
| Parties | `/parties`, `/parties/[id]` | One record for customers, dealers and suppliers with role-specific profiles. |
| Finance | `/finance` | Receivables ageing, payables ageing, month collections, payment register; receipt and supplier payment dialogs. |
| Reports | `/reports` | Sales register, stock & valuation, receivables & payables, GST summary with period filter, print and Excel export. |
| Settings | `/settings` | Rate card + publish rate, locations, team & roles, categories/HSN/GST, document sequences, system rules. |
| Audit trail | `/audit` | Append-only log of privileged actions with actor, entity, summary, metadata, location and filters. |
| Login | `/login` | Email/password sign-in; throttles repeated failures; redirects back to `next` path. |
| Export API | `/api/export/[report]` | Authenticated ExcelJS workbook download (`sales`, `inventory`, `finance`, `gst`). |

### The invariants that shape everything

1. **Decimal-safe money and weights.** Money and weights are stored as PostgreSQL `NUMERIC` and calculated with `decimal.js`; values are rounded explicitly (2 dp for money, 3 dp for weights).
2. **Stock is an append-only ledger.** Every stock change is a `StockMovement` + `StockMovementLine` posted through `postMovement()` in `src/lib/ledger.ts`, which also updates the `StockBalance` projection in the same transaction. Balances are never edited directly.
3. **No negative stock, no phantom pieces.** `postMovement()` locks affected `StockObject` rows in sorted order, rejects any negative balance, and enforces that a serialized piece can exist in at most one bucket/location at a time.
4. **In-transit stock is not destination stock.** Dispatching a transfer moves pieces to `IN_TRANSIT` at the origin; only receipt moves them to the destination (accepted pieces to `AVAILABLE`, rejected pieces to `QUARANTINE`).
5. **Prices, rates and tax are snapshotted.** Invoice, order and purchase lines store the rate per gram, making, wastage, stone value, HSN and tax rates used when priced. Publishing a new metal rate only affects future documents.
6. **Identifiers are unique and gapless.** Item codes, SKUs, barcodes and document numbers are database-unique; document numbers are drawn from a locked sequence in the same transaction (`INV/JB/26-27/0001`, `PO/26-27/0001`, `MV-000001`, …).
7. **Authorization is server-side and location-scoped.** Every page calls `requirePermission()`/`requireUser()`; every action calls `authorize()` and checks location access on the records it touches.
8. **Audit is transactional.** Business actions write their audit entry through the same database transaction, so state and trail commit or roll back together.

### Quick start

```bash
npm install

# 1. Start local PostgreSQL (keep this terminal open; initialises .pgdata on first run)
npx tsx scripts/pg.ts

# 2. In a second terminal: create schema + bootstrap the clean workspace
npm run db:setup

# 3. Run the app
npm run dev
```

Open `http://localhost:3000`, sign in as `owner@aurum.local` / `Aurum@2026`.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Next.js dev server on port 3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | TypeScript check (`tsc --noEmit`) |
| `npm test` | Vitest unit + database-backed ledger tests |
| `npm run db:push` | Push `prisma/schema.prisma` to the database |
| `npm run db:bootstrap` | Idempotent bootstrap: roles/permissions, owner, locations, catalogue, opening rates, Walk-in Customer |
| `npm run db:setup` | `db:push` followed by `db:bootstrap` |
| `npm run db:studio` | Open Prisma Studio |
| `npx tsx scripts/pg.ts` | Start the embedded local PostgreSQL server |
| `npx tsx scripts/smoke.ts` | Smoke-test every page and export with an owner session (server must be running) |

### Conventions used across these documents

- **"Action"** means a Next.js Server Action in `src/app/actions/*` (`"use server"`). There is no public JSON REST API beyond the Excel export route.
- **IDs** are Prisma `cuid()` strings unless stated.
- **Money** in payloads and on the wire is a decimal string with up to 2 decimals (`"1250.00"`). **Weights** are decimal strings with up to 3 decimals (`"6.200"`).
- **Dates from clients** are `YYYY-MM-DD` strings; the server parses them at local noon (`new Date(\`${value}T12:00:00\`)`) so the calendar day does not drift across time zones.
- **Sessions**: opaque random tokens; only a SHA-256 hash is stored in the `Session` table. The cookie is `aurum_session` (HttpOnly, SameSite=Lax, 7 days). The location preference cookie is `aurum_location` (`"all"` or a location id, 1 year).
- **Roles** are templates in `src/lib/permissions.ts`; the database holds `Role`, `Permission`, `RolePermission` rows created by bootstrap. Permissions are plain string keys such as `pos.use` or `transfer.receive`.

---

## Source map

```
prisma/
  schema.prisma      Data model, enums and relations (source of truth)
  bootstrap.ts       Idempotent first-run bootstrap (access, owner, locations, catalogue, rates, walk-in)
  catalog.ts         Starter catalogue: categories, designs/variants, locations, opening rate card
scripts/
  pg.ts              Embedded PostgreSQL launcher (port 55432)
  smoke.ts           Route smoke test
src/
  app/
    page.tsx         Redirects to /dashboard or /login
    login/           Sign-in page and form
    (app)/           Authenticated shell + all module pages
    actions/         Server actions: auth, sales, wholesale, transfers, purchasing, inventory, parties, settings
    api/export/[report]/route.ts   ExcelJS workbook export (runtime = nodejs)
  components/
    layout/          Sidebar, mobile nav, location switcher, rate ticker, user menu
    ui/              Buttons, cards, badges, dialogs, tables, filters, pagination, stat cards, tabs, toaster…
    sales/ wholesale/ transfers/ purchasing/ inventory/ parties/ settings/   Feature UI
    brand/ piece-art.tsx
  lib/
    auth.ts          Sessions, passwords, permission helpers, location resolution
    permissions.ts   Permission catalogue (38 keys) + role templates (9 roles)
    ledger.ts        postMovement, internalLines, reconcileBalances, getPieceBalance
    pricing.ts       Decimal-safe pricing engine and invoice totals
    reports.ts       Report queries shared by pages and Excel exports
    sequence.ts      Transactional document numbering
    audit.ts         Transactional audit writer
    action.ts        guard() wrapper and ActionResult type
    nav.ts           Navigation builder gated by permissions
    utils.ts         Formatting, financial year, date helpers
    brand.ts         Organisation brand constants
    prisma.ts        PrismaClient singleton
  services/
    sales.ts         Retail invoice, wholesale lifecycle, payments, sales returns
    purchasing.ts    Purchase orders, goods receipts
    transfers.ts     Transfer lifecycle and receiving decisions
    rates.ts         Latest metal rate ticker and rate map
tests/
  pricing.test.ts permissions.test.ts ledger.test.ts
```

See [architecture.md](./architecture.md) for detail on each layer.
