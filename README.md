# Aurum — Jewellery ERP & Inventory Management

A full-stack ERP for a multi-branch jewellery retail and wholesale business: central warehouse, showroom counters, wholesale desk, three kinds of stock (serialized pieces, bullion lots, loose stone parcels), a stock ledger that never lies, and a deliberately calm, ledger-grade interface.

Built with **Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Prisma 6 · PostgreSQL · Decimal.js · ExcelJS · Vitest**.

---

## What is in the box

| Area | What you can do |
| --- | --- |
| **Dashboard** | Consolidated or per-branch pulse: sales, collections, receivables, stock at cost, rate movements, branch performance, low stock and pending work. |
| **Point of Sale** | Compose retail bills from pieces available at the counter. Live pricing from the published rate card, making charges, wastage, stones and GST; invoice snaps the rate, tax and price of every line. Print, collect payment, part-pay, return. |
| **Invoices** | Searchable register with status, balance, channel and location filters; detail view with print-ready tax invoice, payment history and credit notes. |
| **Wholesale** | Dealer quotations → confirmed orders → dispatch → invoice → settlement. Trade discount, per-dealer price tier, credit terms and order book. |
| **Inventory** | Serialized pieces by bucket, location, metal and category; low-stock watchlist from reorder levels; piece passport with weights, certification, stones, indicative retail price, landed cost and full movement history. |
| **Bullion & stones** | Metal lots (fine weight, purity, cost per gram) and loose stone lots (carats, grade, cost per carat), all sourced from the ledger. |
| **Stock transfers** | Request → approve/allocate → dispatch (stock sits `IN_TRANSIT` at origin) → receive or partially receive with rejection; destination balance only moves on receipt. |
| **Purchasing** | Purchase orders to suppliers, goods receipts that create serialized pieces through the ledger (with gross = net + stone + other and a tolerance guard), supplier payments. |
| **Parties** | One record for customers, dealers and suppliers with role-specific terms: credit limit and days, firm name, price tier, trade discount, supplier category and payment terms. |
| **Finance** | Receivables and payables ageing, net position, month collections, payment register by type (receipt / supplier payment / refund), record receipts and supplier payments in place. |
| **Reports** | Sales register, stock & valuation, receivables & payables, GST summary (rate-wise, HSN-wise, supply register), period filter, print view and Excel export. |
| **Settings** | Metal rate card with append-only publication, locations, team and roles, category HSN/GST, document sequences. |
| **Audit trail** | Append-only log of every privileged action with actor, record link, summary and expandable metadata; filterable by person, action, record type, date and text. |

### Roles and location scoping

Permissions are enforced on the server for every page and every server action. Role templates live in `src/lib/permissions.ts`; users can be scoped to a single location or granted all locations. Lists and dashboards respect the location selected in the top bar, and operational screens operate on one concrete location.

---

## Getting started

**Prerequisites:** Node.js 20.12+ (developed and tested on Node 24.18), npm. No external PostgreSQL service is required for local development — the project runs a real PostgreSQL server from the `embedded-postgres` binaries. Docker is optional.

```bash
npm install

# 1. Start the local PostgreSQL server (port 55432, database "aurum")
#    Keep this terminal open; it initialises .pgdata on first run.
npx tsx scripts/pg.ts

# 2. In a second terminal: create the schema and seed realistic demo data
npm run db:push
npm run db:seed

# 3. Run the app
npm run dev
```

Open <http://localhost:3000>. `.env.example` documents the variables; the checked-in `.env` already matches the embedded database.

To use your own PostgreSQL instead, point `DATABASE_URL` in `.env` at it and skip step 1.

### Optional: Docker

`Dockerfile` and `docker-compose.yml` are included as a starting point for a containerised deployment (`postgres:17` plus the Next.js app; the schema is pushed on boot with `prisma db push`). They have not been run in this workspace because Docker was not available here. For a production launch, use `prisma migrate deploy` with checked-in migrations instead of `db push`, and seed data separately (`npm run db:seed`).

### Demo accounts

Password for every demo account: **`Aurum@2026`**

| Email | Role | Locations |
| --- | --- | --- |
| `owner@aurum.local` | Owner / CEO | All (defaults to consolidated view) |
| `accounts@aurum.local` | Accountant | All |
| `purchase@aurum.local` | Purchase Manager | All |
| `warehouse@aurum.local` | Central Warehouse Manager | Central Warehouse, Jaipur |
| `branch@aurum.local` | Branch Manager | Johari Bazaar Flagship, Jaipur |
| `cashier@aurum.local` | Retail Sales Executive | Johari Bazaar Flagship, Jaipur |
| `wholesale@aurum.local` | Wholesale Sales Executive | Mumbai, Ahmedabad |
| `ahmedabad@aurum.local` | Branch Manager | Ahmedabad |

The seed creates ~60 days of trading history: 4 locations, 350+ serialized pieces, bullion and stone lots, retail and wholesale invoices, payments, transfers, purchase orders and goods receipts. Every stock movement and trading document goes through the same services and ledger the UI uses.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Next.js dev server on port 3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | TypeScript check (`tsc --noEmit`) |
| `npm test` | Vitest unit + ledger integration tests |
| `npm run db:push` | Push `prisma/schema.prisma` to the database |
| `npm run db:seed` | Reset and seed demo data |
| `npx tsx scripts/pg.ts` | Start the embedded local PostgreSQL |
| `npx tsx scripts/smoke.ts` | Hit every route (and each Excel export) with an owner session while the dev server is running |

---

## How it is put together

```
prisma/
  schema.prisma        Data model and enums (source of truth)
  seed.ts / seed-*.ts  Deterministic 60-day demo history through the real services
scripts/
  pg.ts                Embedded PostgreSQL runner
  smoke.ts             Route smoke test
src/
  app/
    (app)/             Authenticated shell and module pages
    actions/           Server actions (auth, sales, wholesale, transfers, purchasing,
                       inventory, parties, settings) — validated with Zod, guarded by guard()
    api/export/[report] ExcelJS workbooks for sales / inventory / finance / gst
    login/             Sign-in
  components/
    layout/            Sidebar, mobile drawer, location switcher, rate ticker, user menu
    ui/                Buttons, cards, dialogs, tables, filters, pagination, stat cards …
    sales/ purchasing/ transfers/ inventory/ parties/ settings/   Feature UI
  lib/
    auth.ts            Opaque DB sessions (sha256 token hash, argon2 passwords), permissions,
                       location resolution
    ledger.ts          postMovement, internalLines, reconcileBalances — the only stock write path
    pricing.ts         Decimal-safe pricing engine and invoice totals
    permissions.ts     Permission catalogue and role templates
    reports.ts         Report queries shared by pages and Excel exports
    sequence.ts        Gapless document numbering (INV/FY/…, PO/…, TR/…, MV-…)
    audit.ts           Audit writer
  services/
    sales.ts           Retail invoice, wholesale lifecycle, payments, returns
    purchasing.ts      Purchase orders and goods receipts
    transfers.ts       Transfer lifecycle and receiving decisions
    rates.ts           Latest metal rates
tests/                 Pricing, permissions/navigation and ledger tests
```

### The invariants that matter

1. **Money and weights never touch floats.** Database columns are PostgreSQL `NUMERIC`; calculations run on `Decimal` (`decimal.js`) and are rounded explicitly (2 dp for money, 3 dp for weights). Invoice totals round to the nearest rupee and record the round-off.
2. **Stock is an append-only ledger.** Every change is a `StockMovement` with signed lines posted through `postMovement()` in the same transaction as a balance projection. Balances are never edited directly; corrections are new movements. `reconcileBalances()` compares projection to ledger and the test suite asserts zero drift.
3. **No negative stock, no phantom pieces.** `postMovement()` locks affected `StockObject` rows in a deterministic order, rejects any negative bucket, and enforces that a serialized piece can exist in at most one bucket at one location at a time.
4. **In-transit stock is not destination stock.** Dispatching a transfer moves pieces from origin `AVAILABLE` to origin `IN_TRANSIT`; only receiving moves them to destination `AVAILABLE`. Rejected or short-received lines are posted back explicitly.
5. **Prices, rates and tax are snapshotted.** Invoice, order and purchase lines store the rate per gram, making, wastage, stone value, HSN and tax rates they were priced at. Publishing a new metal rate only affects future documents.
6. **Identifiers are unique.** Item codes, SKUs, barcodes and document numbers are database-unique; document numbers are allocated from a locked sequence inside the same transaction (`INV/JB/26-27/00012` style).
7. **Authorization is server-side.** Pages call `requirePermission()`, actions call `authorize()` and location checks; the UI merely hides what a role cannot use.
8. **Audit is transactional.** Business actions write their audit entry through the same transaction, so nothing commits without its trail.

### Tax configuration — read this before using real data

The workspace ships with a **demonstration GST configuration**: a default **3%** rate split as **CGST 1.5% + SGST 1.5%** for intra-state supplies and **IGST 3%** for inter-state supplies, with HSN defaulting to `7113`. Each category stores its own `gstRate` and `hsnCode`, and each invoice line records the rates and amounts applied.

These defaults are not tax advice. Confirm the applicable GST rates, HSN classifications, place-of-supply rules and rounding conventions with a qualified tax advisor before issuing live invoices or filing returns.

### Excel exports

`GET /api/export/[report]?from=YYYY-MM-DD&to=YYYY-MM-DD` supports `sales`, `inventory`, `finance` and `gst`, requires the `report.export` permission, honours the active location context and returns a styled `.xlsx` workbook. Cost figures in the inventory export are only included when the user holds `inventory.cost`.

---

## Testing

```bash
npm test
```

- `tests/pricing.test.ts` — pricing engine, GST split, discounts, rounding, invoice totals.
- `tests/permissions.test.ts` — permission catalogue, role templates, UI navigation gating.
- `tests/ledger.test.ts` — `internalLines` plus database-backed tests that post a real movement, verify bucket moves, reject negative stock and double-state pieces inside a transaction that is rolled back. The database tests run when PostgreSQL is reachable and are skipped otherwise; reconciliation against the whole ledger is asserted too.

For an end-to-end pass, start PostgreSQL and `npm run dev`, then run `npx tsx scripts/smoke.ts` (set `DATABASE_URL` or rely on `.env`). It signs in as the owner by creating a temporary session, requests every page and export, and removes the session afterwards.
