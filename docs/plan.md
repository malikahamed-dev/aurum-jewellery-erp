# Delivery Plan & Roadmap

This document records what was planned and built, what is verified today, and what is deliberately left for later phases. It is written for owners, managers and developers who need to understand the scope of the current application before requesting changes.

Related documents: [Architecture](./architecture.md) · [Workflows](./workflows.md) · [API](./api.md) · [Payloads & Responses](./payloads.md) · [User Guide](./user-guide.md)

---

## 1. Product scope

**Aurum** is a single-tenant, multi-location jewellery ERP covering the full counter-to-books loop:

```
Supplier → Purchase Order → Goods Receipt → Serialized piece in stock
                                              │
                 ┌────────────────────────────┼──────────────────────────────┐
                 ▼                            ▼                              ▼
        Retail POS invoice           Wholesale quote → confirm       Inter-branch transfer
        (counter sale)               → dispatch → invoice            request → allocate →
                 │                            │                      dispatch → receive
                 └──────────────┬─────────────┘                              │
                                ▼                                            ▼
                      Receipts, partial payments                    Bucket moves / quarantine
                      sales returns / credit notes
                                │
                                ▼
                 Finance (receivables, payables, ageing)
                 Reports (sales, stock valuation, finance, GST)
                 Audit trail of every privileged action
```

Out of scope for the current product: multi-tenant SaaS, customer-facing storefront/e-commerce, accounting ledger (Tally/Zoho) integrations, GST portal e-invoicing/e-way bills, email/SMS notifications, payment-gateway capture, barcode scanner hardware integration, offline POS.

---

## 2. Build phases (completed)

| Phase | Scope | Delivered artefacts |
| --- | --- | --- |
| 0 — Foundation | Next.js 16 + Tailwind 4 + Prisma/PostgreSQL project; design tokens; UI kit; auth; database launcher | `package.json`, `src/app/layout.tsx`, `src/components/ui/*`, `src/lib/auth.ts`, `scripts/pg.ts`, `vitest.config.ts` |
| 1 — Access & organisation | Permission catalogue, role templates, users, sessions, locations, document sequences | `src/lib/permissions.ts`, `src/lib/auth.ts`, `Session`/`User`/`Location`/`DocumentSequence` models, bootstrap access/location steps |
| 2 — Catalogue & pricing | Categories, designs, variants, append-only metal rates, decimal pricing engine, bootstrap catalogue/opening rates | `ProductDesign`, `ProductVariant`, `MetalRate`, `src/lib/pricing.ts`, `publishRateAction`, Settings rate card, tests |
| 3 — Stock ledger | Stock objects, piece/lot models, balances, movements, movement lines, concurrency locks, reconciliation | `src/lib/ledger.ts`, tests for negatives and serialized-piece invariant |
| 4 — Parties | Single party with customer/dealer/supplier profiles, credit and trade terms | `Party` + profiles, `parties` actions and pages, `party-form.ts` |
| 5 — Purchasing | Purchase orders with GST and landed-cost lines, goods receipts creating serialized pieces with HUID uniqueness and weight guards, supplier payments | `src/services/purchasing.ts`, `src/app/actions/purchasing.ts`, `/purchases*` |
| 6 — Retail sales | POS catalogue with live pricing, walk-in/credit rules, payments, invoices register/detail, receipts, sales returns/credit notes | `src/services/sales.ts` (retail/returns/payments), `src/app/actions/sales.ts`, `/pos`, `/invoices*`, `pos-terminal.tsx`, `invoice-actions.tsx` |
| 7 — Wholesale | Dealer quotations, dealer discount from profile, credit-limit check with exposure, reservation on confirmation, dispatch raising the tax invoice | `src/services/sales.ts` (wholesale), `src/app/actions/wholesale.ts`, `/wholesale*`, `order-builder.tsx`, `order-actions.tsx` |
| 8 — Transfers | Inter-location request/approve-allocate/dispatch/receive with accept/reject decisions, quarantine on reject, cancel with release | `src/services/transfers.ts`, `src/app/actions/transfers.ts`, `/transfers*`, `transfer-builder.tsx`, `transfer-actions.tsx` |
| 9 — Inventory views & adjustments | Piece register with filters/buckets/low-stock watchlist, piece passport with movements and cost, bullion & stone lots register, bucket adjustments | `/inventory`, `/inventory/[id]`, `/inventory/lots`, `adjustPieceAction`, `adjust-dialog.tsx` |
| 10 — Finance & reporting | Receivables/payables ageing, payment register, month collections, sales/inventory/finance/GST reports, Excel workbooks | `/finance`, `/reports`, `src/lib/reports.ts`, `/api/export/[report]` |
| 11 — Shell & operations | Dashboard, sidebar/nav gating, location switcher, rate ticker, settings, audit trail | `src/app/(app)/layout.tsx`, `src/lib/nav.ts`, `/dashboard`, `/settings`, `/audit` |
| 12 — Clean-up & documentation | Removal of Docker/demo data; idempotent clean-workspace bootstrap; minimal catalogue; smoke test; docs folder | `prisma/bootstrap.ts`, `prisma/catalog.ts`, `scripts/smoke.ts`, `README.md`, `docs/*` |

---

## 3. Module scope matrix

Legend: **Done** = UI + action(s) + service/ledger/audit + tests or smoke coverage.

| Module | Capabilities | Status |
| --- | --- | --- |
| Auth | Email/password sign-in, 8-failures-per-minute throttle, safe `next` redirect, 7-day opaque sessions, logout, location cookie reset, `SIGNED_IN` audit | Done |
| RBAC | 38 permissions, 9 role templates, page redirect guards, action `authorize()`, conditional UI controls, location access checks | Done |
| Location scope | All-locations access flag, per-user location assignments, persistent `aurum_location` cookie, "All locations" consolidated reads for all-location users, single-location fallback (primary → first) | Done |
| Dashboard | KPI pulse, sales rhythm, needs-attention queue, category/design/counter performance, stock composition, rate movements, recent audit; cost-gated values; consolidated or branch view; `?denied=1` notice | Done |
| Settings | Rate card + append-only publish rate, locations, team & roles (read-only listing), categories/HSN/GST (read-only listing), document sequences, system rules | Done (see gaps for editing) |
| Catalogue bootstrap | 8 categories, 19 designs/19 variants, 4 locations, 4 opening rates | Done |
| Parties | Create/update with role profiles (customer, dealer, supplier), role-removal guard when documents exist, role filters, search, party passport with balances/activity | Done |
| Purchasing | Create PO (supplier, receiving location, 1–40 lines, estimates + making/wastage/stone, GST), list/filter, PO detail, post GRN (creates pieces + ledger + PO status), supplier payments | Done |
| Retail POS | Available pieces at active location, search/filter, live pricing preview, per-line discounts (needs `sales.discount`), customer optional, multi-mode payments, full-payment walk-in rule, credit sales only with party, redirect to invoice | Done |
| Invoices | Register with status/channel/date/location/search, print-ready tax invoice, payment history, credit notes, outstanding balance, record receipt, sales return | Done |
| Wholesale | Dealer-only quotations (1–60 pieces, validity defaults +7 days), dealer % discount on gross, confirmation with validity/credit-limit/availability checks that reserves pieces, cancellation with release, dispatch that raises invoice, marks pieces sold and order completed | Done |
| Inventory | Piece register by bucket/location/metal/category/search; low-stock watchlist; piece passport with weights, stones, indicative price, cost, movements; bucket adjustments between AVAILABLE/QUARANTINE/DAMAGED/AT_REPAIR | Done |
| Bullion & stones | Read-only metal/stone lot registers with balances, valuation and cost-gated values | Done (read-only) |
| Transfers | Request, approve+allocate (reserve), dispatch (in transit), receive with ACCEPT/REJECT per line, cancel with release, carrier/tracking | Done |
| Finance | Receivables ageing, payables ageing, payment register with type/search/pagination, month collection summary, record receipt/supplier payment in place | Done |
| Reports | Sales register, stock & valuation, receivables & payables, GST (rate/HSN/supply register), period filter (last 30 days default), print, status-gated actions | Done |
| Exports | XLSX for sales/inventory/finance/gst with brand formatting, location scope, period, cost gating | Done |
| Audit trail | Append-only log, filters (text/action/actor/entity/date), pagination, expandable metadata, entity links | Done |
| Bootstrap | Idempotent clean workspace: permissions, roles, owner, locations, catalogue, opening rates, Walk-in Customer | Done |
| Operations scripts | `scripts/pg.ts` embedded PostgreSQL; `scripts/smoke.ts` route/export smoke test | Done |

---

## 4. Clean-database strategy

### 4.1 What changed in the clean-up phase

The project originally included Docker Compose files and a demo-seed script that populated parties, stock, invoices, orders and payments. Those were removed so the repository can be handed over without fake accounting data:

- Removed Docker files and the old demo seed.
- Replaced seeding with **`prisma/bootstrap.ts`** + **`prisma/catalog.ts`**.
- Rewrote `README.md` and the login page; removed quick-login demo buttons and `DEMO_USERS`.
- Database scripts are now:

| Script | Action |
| --- | --- |
| `npm run db:push` | `prisma db push` (schema sync) |
| `npm run db:bootstrap` | Idempotent clean-workspace bootstrap |
| `npm run db:setup` | `db:push` then `db:bootstrap` |
| `npm run db:studio` | Prisma Studio |

### 4.2 Bootstrap contract

Running `db:bootstrap` on an empty or existing database must be safe and repeatable:

- Creates/syncs the **38 permissions** and **9 roles** with their grants.
- Creates/syncs the **4 active locations** (`CW` primary central warehouse in Jaipur, `JB` retail flagship in Jaipur, `MUM` wholesale desk in Mumbai, `AHM` hybrid branch in Ahmedabad).
- Creates/syncs **8 categories**, **19 designs**, **19 variants**.
- Inserts the **4 opening metal rates** only when the rate table is empty.
- Creates the owner account only when the configured email is absent; never overwrites an existing owner or password.
- Creates the system **"Walk-in Customer"** party when absent; never deletes or edits existing parties.
- Creates **zero** demo parties (other than Walk-in Customer), stock pieces, lots, invoices, orders, transfers, payments or audit rows beyond the bootstrap data.
- It does not reset published rates or existing owner credentials on re-run.

### 4.3 Local environment

- Node.js 20.12+ (developed/tested on Node 24), npm.
- Embedded PostgreSQL on `127.0.0.1:55432` with user/password/database `aurum` via `npx tsx scripts/pg.ts`; data in `.pgdata`.
- `DATABASE_URL` in local `.env`: `postgresql://aurum:aurum@127.0.0.1:55432/aurum?schema=public`.
- Dev server on `http://localhost:3000`.
- Production can point `DATABASE_URL` to any managed PostgreSQL; embedded Postgres is a developer convenience only.

### 4.4 Clean state after setup

Latest verified clean bootstrap state before documentation work:

- 38 permissions, 9 roles, 1 owner (`owner@aurum.local`, role `owner`, all locations, 38 grants).
- 4 locations, 8 categories, 19 designs, 19 variants, 4 opening metal rates.
- 1 system party (`Walk-in Customer`).
- 0 stock objects, 0 invoices, 0 orders, 0 transfers, 0 purchase orders, 0 payments.

---

## 5. Verification & quality gates

| Gate | Command | Latest result before docs |
| --- | --- | --- |
| TypeScript | `npm run lint` | Clean |
| Unit + ledger tests | `npm test` | 25 / 25 passed (pricing 11, permissions 9, ledger 5) |
| Production build | `npm run build` | Succeeds; 27 app routes compiled |
| Route smoke | `npx tsx scripts/smoke.ts` | ALL ROUTES OK on the empty bootstrap (detail routes exercised when records exist) |
| End-to-end business pass | Manual/automated against running app | PO → GRN (piece created) → retail invoice → record receipt → reconcile OK |

After docs are added, run `npm run lint` and `npm test` again before release. `npm run build` requires the dev server to be stopped on Windows.

---

## 6. Known gaps and deliberate deferrals

These are not defects in the delivered scope; they are the backlog for the next phase.

### 6.1 Administration

| Gap | Current behaviour | Suggested next step |
| --- | --- | --- |
| User management actions | Settings lists team and roles read-only; `users.manage` permission exists but no create/edit/suspend-user action or password reset exists | Add user CRUD + role assignment + location assignment actions gated by `users.manage` |
| Role editing | Role permissions are defined in `src/lib/permissions.ts` and synced by bootstrap; no UI to edit grants | Add role editor or documented config-only workflow |
| Location editing | Locations are created/updated by bootstrap; no UI editor | Add location settings under `settings.manage` |
| Category/design/variant editing | Catalogue is read-only in Settings and seeded by bootstrap; `category.manage` exists but no action | Add category/design/variant management UI |
| Purchase order approval | Permission `purchase.approve` exists and role `purchase_manager` has it, but POs are created directly `ORDERED`; no draft/approve step | Add DRAFT creation + approval action |
| Purchase order cancellation | Enum `CANCELLED` exists, no action | Add cancel action with guards for received stock |
| Company profile editing | `BRAND` constants are static in `src/lib/brand.ts` | Make brand/company settings database-backed |

### 6.2 Operations

| Gap | Current behaviour | Suggested next step |
| --- | --- | --- |
| Bullion & stone lot intake | Models and ledger support lots; no PO/GRN flow or adjustment action for `METAL_LOT`/`STONE_LOT` | Add lot purchase/cast/issue actions |
| Piece creation outside GRN | No manual opening-stock or scrap action; `OPENING` movement type unused | Add opening stock import + scrap/write-off actions |
| Purchase return / debit note | Not modelled | Add supplier return with stock movement and adjustment |
| Invoice cancellation | `InvoiceStatus.CANCELLED` exists; no cancel-credit-note flow beyond returns | Decide policy; add cancel with credit note/stock reversal |
| Wholesale partial dispatch / multiple invoices | Dispatch is single shot and marks order `COMPLETED` | Add partial dispatch support if needed |
| Transfers with partial dispatch quantities | Lines carry `requestedQty`/`dispatchedQty` but UI always sends 1 per piece | Optional quantity-level transfers for lots |
| Payment refund | `PaymentType.REFUND` exists but no action records refunds; sales return credits the invoice without cash refund | Add refund payment linked to credit balance |
| Payment void/reversal | `PaymentStatus.VOID` exists, no void action | Add void with audit and balance recompute |
| Barcode printing / scanning | Barcode values are generated and stored (`AUR0000001`); UI does not print/scan labels | Add label print and camera/USB scanner input |

### 6.3 Reporting & finance

| Gap | Current behaviour | Suggested next step |
| --- | --- | --- |
| Purchases/GST input credit reports | Reports cover sales/GST outward supply and inventory/finance only | Add purchase register and ITC-oriented report |
| Ledger reconciliation UI | `reconcileBalances` exists and is tested; not exposed in UI | Admin "verify ledger integrity" screen |
| Day-close / cash-drawer reconciliation | Not present | Add counter day-close report |
| Accounting export | Excel reports only | Add Tally/Zoho export formats |

### 6.4 Platform

| Gap | Current behaviour | Suggested next step |
| --- | --- | --- |
| Migrations | Uses `prisma db push`; no `prisma/migrations` folder | Adopt `prisma migrate dev/deploy` before production schema evolution |
| Login throttle across instances | Process-local in-memory map | Move to database/Redis if multi-instance |
| Automated E2E suite | Vitest unit/ledger + smoke route check; end-to-end flow was manually/script verified | Add Playwright/Vitest browser E2E against a seeded test DB |
| Observability | `console.error` in `guard()` | Structured logging/error tracking |
| Tax configuration guidance | Starter GST 3% / HSN 7113–7114 defaults; no validation of real rates | Configure per category with tax advisor; GST report is working summary, not a filing substitute |

---

## 7. Suggested next-phase roadmap

### Phase 13 — Administration & catalogue (high priority)
User CRUD, password reset, role/location assignment UI; location editing; category/design/variant editing; brand/company settings; authenticated forced password change for bootstrap owner.

### Phase 14 — Purchase-to-stock completeness
PO draft → approve → cancel; bullion/stone lot receipts; opening stock migration; supplier returns; purchase register report.

### Phase 15 — Counter & wholesale depth
Barcode label printing and scanning; invoice cancellation/credit-note policy; refunds and payment voids; wholesale partial dispatch if the business needs it.

### Phase 16 — Controls & reporting
Ledger reconciliation admin screen; day-close; purchase/GST input reports; accounting exports; database migrations and automated E2E.

---

## 8. Change checklist for future work

Any new mutation should follow the established pattern:

1. Add/adjust Prisma model + run `prisma db push` (or a migration).
2. Extend `PERMISSIONS` (and roles if needed) in `src/lib/permissions.ts`; bootstrap syncs them; add a test expectation in `tests/permissions.test.ts` if navigation changes.
3. Implement business logic in `src/services/*` using `prisma.$transaction`; post stock changes **only** via `postMovement`/`internalLines`; write audit via `writeAudit` inside the transaction.
4. Add a Zod schema and action in `src/app/actions/*` wrapped in `guard()`, calling `authorize(permission)` and `assertLocationAccess` where relevant; revalidate affected paths.
5. Add client dialog/button gated by `can(user, permission)` and show `res.error` on failure.
6. Add/update unit tests (`tests/*.test.ts`) and run `npm run lint`, `npm test`, `npm run build`, and `scripts/smoke.ts`.
7. Update `docs/api.md`, `docs/payloads.md`, `docs/workflows.md` and `docs/user-guide.md` alongside the code.
