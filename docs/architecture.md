# Architecture

This document describes how **Aurum** is built and why. It covers the runtime shape, layers, data model, stock ledger, pricing, authentication, authorization, numbering, audit and the operational constraints that keep the books trustworthy.

Related documents: [Plan](./plan.md) · [Workflows](./workflows.md) · [API](./api.md) · [Payloads & Responses](./payloads.md) · [User Guide](./user-guide.md)

---

## 1. Design goals

| Goal | How it is met |
| --- | --- |
| One system of record for stock | Every quantity-changing operation posts an immutable `StockMovement` through `postMovement()` in `src/lib/ledger.ts`; `StockBalance` is a projection updated in the same transaction. |
| No floating-point money | All money and weight columns are PostgreSQL `NUMERIC`; calculations use `decimal.js` with explicit rounding (`round2` for money, `round3` for weights). |
| Correct tax invoices | Rates, making, wastage, stone value, HSN, GST rates and amounts are snapshotted per invoice/order/PO line; later rate publications never reprice history. |
| Server-side security | Every page calls `requirePermission()`/`requireUser()`; every server action calls `authorize()`; services re-check location access and fine-grained permissions before committing. |
| Multi-location by design | Seven stock buckets, location-scoped balances, transfers that keep stock `IN_TRANSIT` at origin until receipt, consolidated or per-location views. |
| Auditability | Business mutations write an `AuditLog` row inside the same database transaction as the state change. |
| Operable from a clean database | Idempotent bootstrap prepares permissions, roles, owner, locations, catalogue and opening rates; no demo data is seeded. |

---

## 2. Technology stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js `16.5.x` — App Router, React Server Components, Server Actions |
| UI runtime | React `19.3.x`, TypeScript `5.9.x` strict |
| Styling | Tailwind CSS `4.3.x` (PostCSS), `class-variance-authority`, `tailwind-merge`, `clsx` |
| Components | Radix UI primitives (dialog, dropdown, select, checkbox, tabs, tooltip, switch…), `lucide-react` icons, `sonner` toasts, `recharts` charts |
| Forms & validation | `react-hook-form` + `@hookform/resolvers/zod` on the client; `zod` on the server |
| Database | PostgreSQL accessed through Prisma `6.19.x` |
| Local database | `embedded-postgres` managed by `scripts/pg.ts` on port `55432`, database `aurum` |
| Numeric precision | `decimal.js` |
| Auth | `@node-rs/argon2` password hashing; opaque server-side sessions (`Session` table) |
| Exports | `exceljs` (XLSX) |
| Dates/formatting | `date-fns` |
| Tests | `vitest` (`tests/*.test.ts`) |
| Language/build | TypeScript, Next.js build (`next build`), `tsc --noEmit` as `npm run lint` |

Fonts are bundled via `@fontsource-variable/fraunces` (display) and `@fontsource-variable/instrument-sans` (UI).

---

## 3. High-level shape

Aurum is a **modular monolith**:

```
Browser (React client components)
        │
        ├── RSC page requests (GET /dashboard, /pos, /invoices …)
        │        └── page.tsx ── requirePermission() ── Prisma reads / services
        │
        ├── Server Action calls  (POST to same route, "use server")
        │        └── src/app/actions/*.ts ── guard() ── zod ── authorize() ── services ── Prisma transaction
        │
        └── GET /api/export/[report] (Route Handler, Node runtime)
                 └── authorize("report.export") ── src/lib/reports.ts ── ExcelJS ── .xlsx
```

- **Reads happen in Server Components.** Lists, detail pages, dashboards, reports and settings query Prisma directly (or call read helpers in `src/lib/reports.ts` / `src/services/rates.ts`). UI state and dialogs are small client components.
- **Writes happen in Server Actions.** Each action file starts with `"use server"`. Actions parse input with Zod, authorize, delegate to a service, write audit entries and revalidate affected paths.
- **Only one HTTP API route exists:** the Excel export endpoint `/api/export/[report]`. There is no public JSON REST API.
- **Business rules live in `src/services/*` and `src/lib/*`**, not in components, so server-rendered previews and actual postings share the same pure functions (e.g. `computePricing`, `computeInvoiceTotals`).

---

## 4. Repository layout

```
prisma/
  schema.prisma        Data model, enums, relations, indexes
  bootstrap.ts         Idempotent first-run bootstrap (no demo data)
  catalog.ts           Starter reference data: categories, designs/variants, locations, opening rates
scripts/
  pg.ts                Embedded PostgreSQL runner (port 55432, db "aurum", .pgdata)
  smoke.ts             Route + export smoke test with an owner session
src/
  app/
    layout.tsx         Root layout (fonts, global CSS, Toaster)
    page.tsx           "/" redirects to /dashboard (signed in) or /login
    login/             Sign-in page + login form
    (app)/
      layout.tsx       Authenticated shell: sidebar, mobile nav, header, location switcher, rate ticker, user menu
      dashboard/       Executive / branch dashboard
      pos/             Retail point of sale
      invoices/        Invoice register + detail ([id])
      wholesale/       Wholesale order book, new quotation, detail ([id])
      inventory/       Piece register, piece detail ([id]), lots (bullion & stones)
      transfers/       Stock transfers, new request, detail ([id])
      purchases/       Purchase orders, new PO, detail ([id]) with GRN & supplier payment
      parties/         Parties register + detail/edit ([id])
      finance/         Receivables, payables, payment register
      reports/         Sales, inventory/valuation, finance, GST reports
      settings/        Rate card, locations, team, categories, sequences, system rules
      audit/           Audit trail
    actions/
      auth.ts          loginAction, logoutAction, switchLocationAction
      inventory.ts     adjustPieceAction
      parties.ts       createPartyAction, updatePartyAction
      purchasing.ts    createPurchaseOrderAction, postGoodsReceiptAction, recordSupplierPaymentAction
      sales.ts         createRetailInvoiceAction, recordInvoiceReceiptAction, createSalesReturnAction
      wholesale.ts     createWholesaleOrderAction, confirmWholesaleOrderAction, cancelWholesaleOrderAction, dispatchWholesaleOrderAction
      transfers.ts     createTransferAction, approveTransferAction, dispatchTransferAction, receiveTransferAction, cancelTransferAction
      settings.ts      publishRateAction
    api/export/[report]/route.ts   ExcelJS export handler (runtime = nodejs)
  components/
    layout/            sidebar-nav, mobile-nav, location-switcher, rate-ticker, user-menu
    ui/                button, card, badge, dialog, dropdown-menu, tabs, checkbox, pagination, stat-card, page-header,
                       filter-form, empty-state, toaster…
    sales/             pos-terminal, invoice-actions (receipt & return dialogs), …
    wholesale/         order-builder, order-actions
    purchasing/        purchase-order-builder, po-actions (GRN & supplier payment dialogs)
    transfers/         transfer-builder, transfer-actions
    inventory/         adjust-dialog, labels, piece views
    parties/           party-form (shared serialisable shape), party-dialog
    settings/          publish-rate-dialog
    brand/             crest (Crest, Wordmark), piece-art (procedural jewellery illustration)
  lib/
    auth.ts            Sessions, passwords, permission helpers, active-location resolution
    permissions.ts     PERMISSIONS (38) + ROLE_TEMPLATES (9) — no DB imports so bootstrap/tests can share it
    ledger.ts          postMovement, internalLines, getPieceBalance, reconcileBalances
    pricing.ts         computePricing, computeInvoiceTotals, rounding & formatting helpers
    reports.ts         getSalesReport, getInventoryReport, getFinanceReport, getGstReport + types
    sequence.ts        nextDocumentNumber (gapless, transactional)
    audit.ts           writeAudit
    action.ts          guard(), ActionResult<T>
    nav.ts             buildNav(permissions, badges)
    utils.ts           formatINR, formatWeight, formatDate, financialYear, parseDateInput, toNumber…
    brand.ts           BRAND constants
    prisma.ts          PrismaClient singleton
  services/
    sales.ts           createRetailInvoice, wholesale lifecycle, recordPayment, createSalesReturn
    purchasing.ts      createPurchaseOrder, postGoodsReceipt
    transfers.ts       createTransfer, approveAndAllocateTransfer, dispatchTransfer, receiveTransfer, cancelTransfer
    rates.ts           getLatestRates / rate helpers
tests/
  pricing.test.ts permissions.test.ts ledger.test.ts
```

---

## 5. Request lifecycle and guards

### 5.1 Page requests

1. `/` (`src/app/page.tsx`) checks `getSessionUser()` and redirects to `/dashboard` or `/login`.
2. `/login` redirects signed-in users to `/dashboard`; otherwise renders the login form.
3. Every `(app)` page calls `requirePermission("…")` (or `requireUser()` for `/settings`, which then checks `canAny` over its section permissions). `requireUser()` redirects unauthenticated visitors to `/login`; `requirePermission()` also redirects to `/dashboard?denied=1` when the permission is missing.
4. The authenticated layout repeats `requireUser()`, resolves the active location, allowed locations and latest metal rates, and renders navigation gated by permissions.
5. Pages read data through Prisma using the location scope resolved by `getActiveLocation(user, { allowAll: true })`:
   - `active.mode === "single"` → queries restricted to that location.
   - `active.mode === "all"` → queries span every active location the user may access; labels collapse to "All locations".
6. Sensitive columns and controls are hidden/omitted when the user lacks the relevant permission (e.g. cost columns need `inventory.cost`; record-receipt/return actions need `finance.payment` / `sales.return`).
7. Unknown or missing records raise `notFound()` from `next/navigation` (rendering `not-found`).

### 5.2 Server Action requests

Every exported action delegates to `guard()` (`src/lib/action.ts`), which returns:

```ts
type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string };
```

`guard()` behaviour:

- **Next.js control flow** (`NEXT_REDIRECT`, `NEXT_NOT_FOUND`) is re-thrown untouched so `redirect()`/`notFound()` keep working.
- **Prisma `P2002`** (unique conflict) → `{ ok: false, error: "A record with these unique details already exists." }`.
- **Prisma `P2025`** (record disappeared) → `{ ok: false, error: "That record no longer exists. Refresh the page and try again." }`.
- **Prisma validation error** → generic `{ ok: false, error: "Some details are missing or in the wrong format. Check the form and try again." }`.
- **Any other `Error`** → its message is returned as `error` (business rule failures are written as user-facing messages).
- Everything unexpected is logged with `console.error("[action]", error)`.

Client components (`useTransition` + `toast`) inspect `res.ok`; on success they call `router.refresh()` or `router.push(...)`; on failure they show `res.error`.

Actions also call `revalidatePath(...)` for the pages whose server-rendered data changed.

### 5.3 Common validation

Zod schemas live beside the actions (not shared with Prisma). Recurring patterns:

- Money strings must match `^\d{1,10}(\.\d{1,2})?$` (or `decimalString` variant); weights `^\d{1,8}(\.\d{1,3})?$`.
- Client-supplied date-only strings (`YYYY-MM-DD`) are converted with `new Date(\`${value}T12:00:00\`)` to avoid timezone day drift; invalid dates throw a readable error.
- Empty optional text fields are normalised to `null` in the database.
- Validation failures throw the first Zod issue message, surfaced through `guard()`.

---

## 6. Authentication and sessions

Source: `src/lib/auth.ts`, `src/app/actions/auth.ts`.

| Aspect | Implementation |
| --- | --- |
| Password hashing | `argon2` via `@node-rs/argon2`: `memoryCost 19456`, `timeCost 2`, `parallelism 1`, `outputLen 32`. Hashes live in `User.passwordHash`. |
| Password verification | `verifyPassword()` returns `false` instead of throwing on malformed hashes. |
| Session token | 32 random bytes hex (`randomBytes(32).toString("hex")`) sent to the browser in cookie `aurum_session`. |
| Server storage | Only `sha256(token)` is stored in `Session.tokenHash` (unique), with `userId`, `expiresAt` (7 days) and `createdAt`. |
| Cookie attributes | `httpOnly: true`, `sameSite: "lax"`, `secure` when `NODE_ENV === "production"`, `path: "/"`, `expires` = session expiry. |
| Session resolution | `getSessionUser()` is wrapped in React `cache()` (once per request). It loads the session, verifies it has not expired and the user status is `ACTIVE`, then returns `SessionUser` (permissions flattened from the role, active locations only). |
| Login throttling | In-memory `Map` keyed by normalised email: 8 failed attempts within a rolling 60-second window return "Too many attempts. Wait a minute and try again." (process-local; resets on restart). |
| Login validation | `loginAction(_prev, formData)` expects `FormData` fields `email`, `password`, optional `next`. Returns `LoginState { error?, email? }` on failure and throws `redirect()` on success. |
| Safe redirect | `next` is honoured only if it starts with `/` and not `//`; otherwise `/dashboard`. |
| Session hygiene | Successful login deletes expired sessions for that user and deletes the location cookie (`aurum_location`) so the next location context resolves fresh. A `SIGNED_IN` audit entry is written. |
| Logout | `logoutAction()` deletes the session row for the current token, deletes the `aurum_session` cookie and redirects to `/login`. |
| Inactive users | If `User.status !== "ACTIVE"`, login is refused and existing sessions resolve to `null`. |

`SessionUser` shape:

```ts
interface SessionUser {
  id: string;
  name: string;
  email: string;
  designation: string | null;
  role: { id: string; name: string; slug: string };
  permissions: string[];
  allLocations: boolean;
  locations: SessionLocation[]; // only ACTIVE locations assigned to the user
}
```

`SessionLocation` includes `id, code, name, type, branchType, city, status, isPrimary, gstin, state`.

> Note: `.env.example` lists `SESSION_SECRET` and `APP_URL`, but the current implementation needs neither: sessions are opaque database-backed tokens and URLs are derived from the request/cookies. Only `DATABASE_URL` is read at runtime (by Prisma), plus optional bootstrap overrides and `SMOKE_BASE`/`PG_*` for scripts.

---

## 7. Authorization and location scoping

### 7.1 Permissions

`src/lib/permissions.ts` defines 38 permission keys in `PERMISSIONS` and 9 role templates in `ROLE_TEMPLATES`. Bootstrap syncs `Permission`, `Role` and `RolePermission` rows from these definitions and never deletes extra rows.

| Module | Permission keys |
| --- | --- |
| Dashboard | `dashboard.view` |
| Inventory | `inventory.view`, `inventory.create`, `inventory.edit`, `inventory.adjust`, `inventory.cost`, `inventory.export` |
| Catalogue | `category.manage` |
| Purchasing | `purchase.view`, `purchase.create`, `purchase.approve`, `purchase.receive` |
| Transfers | `transfer.view`, `transfer.create`, `transfer.approve`, `transfer.dispatch`, `transfer.receive` |
| POS / Sales | `pos.use`, `sales.view`, `sales.create`, `sales.discount`, `sales.return`, `sales.export` |
| Wholesale | `wholesale.view`, `wholesale.create`, `wholesale.approve`, `wholesale.dispatch` |
| Parties | `party.view`, `party.manage` |
| Finance | `finance.view`, `finance.payment`, `finance.export` |
| Reports | `report.view`, `report.export` |
| Administration | `settings.manage`, `users.manage`, `rates.manage`, `audit.view` |

Role templates (`ROLE_TEMPLATES`) are documented in full, with their exact permission lists, in the [User Guide — role matrix](./user-guide.md#5-roles-and-permissions).

A user's effective permissions come from their single `Role` (`RolePermission` → `Permission.key`). `can(user, key)` and `canAny(user, keys)` are plain array checks.

### 7.2 Two guard styles

- **Pages** use `requirePermission(key)` / `requireUser()` → redirects (graceful navigation). `authorize`-style thrown errors are reserved for actions.
- **Actions/services** use `authorize(key)` (throws `"Your session has expired. Please sign in again."` or `"You do not have permission to perform this action."`) and service-level `can(user, …)` checks where the required permission depends on the record (e.g. wholesale invoices need `wholesale.view` to receive payment; discount lines require `sales.discount`).

### 7.3 Location model

- `User.allLocations = true` grants access to every active location and unlocks the "All locations" consolidated view.
- Otherwise `UserLocation` assignments define the allowed active locations.
- `assertLocationAccess(user, locationId)` throws `"You do not have access to this location."` unless `allLocations` or explicitly assigned.
- `getAllowedLocations(user)` returns `LocationLite[]` sorted (primary first, then name) for all-location users, or their assigned active locations.
- `getActiveLocation(user, { allowAll = true })`:
  1. If `allowAll` and `allLocations` and the cookie `aurum_location` is absent or `"all"` → `{ mode: "all" }`.
  2. If the cookie holds a location id allowed for the user → `{ mode: "single", location }`.
  3. Otherwise falls back to the allowed location marked `isPrimary`, else the first allowed location; if none exist, throws `"No active location is assigned to your account."`.
- `requireActiveLocation(user)` calls `getActiveLocation(user, { allowAll: false })`, forcing one concrete location for mutations and operational screens (e.g. POS). If none resolves it throws.
- `switchLocationAction(locationId | "all")`:
  - Requires a valid session (`"Session expired."`).
  - `"all"` requires `user.allLocations`, else `"You do not have access to all locations."`.
  - Any other id must be in `getAllowedLocations(user)`, else `"You do not have access to that location."`.
  - Sets cookie `aurum_location` (non-HttpOnly, SameSite=Lax, path `/`, 1 year).
  - Returns `{ ok: true }` or `{ ok: false, error }` (not wrapped in `guard()`).
- UI: the header `LocationSwitcher` lists "All locations" (when allowed) and each allowed location with code/city/branch type. Switching calls `router.refresh()`.
- Some services check **either** endpoint access (e.g. creating a transfer requires access to at least one of source/destination; cancelling a transfer requires access to either; approving/dispatching requires source access; receiving requires destination access). Wholesale confirmation/dispatch/cancel require access to the order's location. Sales returns and receipts require access to the invoice's location. Purchase receipts/payments require access to the PO's location.

---

## 8. Data model

`prisma/schema.prisma` is the source of truth. Conventions:

- IDs are `cuid()` strings unless a model shares a `StockObject` id (`InventoryItem`, `MetalLot`, `StoneLot`).
- Money and weights are `Decimal` mapped to PostgreSQL `NUMERIC`:
  - money usually `@db.Decimal(14, 2)` (rates, costs, totals, payments)
  - percentages `@db.Decimal(5, 2)`; weights `@db.Decimal(12, 3)` or `(14, 3)`; stone carat weights `(10, 3)`.
- Timestamps are `DateTime` (UTC in Postgres); date-only business dates are stored as `DateTime` at local midday when supplied by forms.

### 8.1 Enums

| Enum | Values |
| --- | --- |
| `UserStatus` | `ACTIVE`, `SUSPENDED` |
| `LocationType` | `CENTRAL_WAREHOUSE`, `BRANCH` |
| `BranchType` | `RETAIL`, `WHOLESALE`, `HYBRID` |
| `LocationStatus` | `ACTIVE`, `INACTIVE` |
| `PartyType` | `INDIVIDUAL`, `BUSINESS` |
| `MetalType` | `GOLD`, `SILVER`, `PLATINUM` |
| `MakingType` | `PERCENT`, `PER_GRAM`, `FLAT` |
| `StockKind` | `PIECE`, `METAL_LOT`, `STONE_LOT` |
| `StockBucket` | `AVAILABLE`, `RESERVED`, `IN_TRANSIT`, `QUARANTINE`, `DAMAGED`, `WIP`, `AT_REPAIR` |
| `ItemLifecycle` | `IN_STOCK`, `SOLD`, `RETURNED`, `SCRAPPED` |
| `StockMovementType` | `OPENING`, `PURCHASE_RECEIPT`, `SALE`, `SALES_RETURN`, `TRANSFER_RESERVE`, `TRANSFER_RELEASE`, `TRANSFER_DISPATCH`, `TRANSFER_RECEIVE`, `TRANSFER_REJECT`, `ADJUSTMENT` |
| `PurchaseOrderStatus` | `DRAFT`, `ORDERED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CANCELLED` |
| `GrnStatus` | `DRAFT`, `POSTED`, `CANCELLED` |
| `TransferStatus` | `REQUESTED`, `ALLOCATED`, `DISPATCHED`, `PARTIALLY_RECEIVED`, `COMPLETED`, `CANCELLED` |
| `SalesChannel` | `RETAIL`, `WHOLESALE` |
| `OrderStatus` | `QUOTATION`, `CONFIRMED`, `DISPATCHED`, `COMPLETED`, `CANCELLED` |
| `InvoiceStatus` | `ISSUED`, `PARTIALLY_PAID`, `PAID`, `CANCELLED` |
| `PaymentType` | `CUSTOMER_RECEIPT`, `SUPPLIER_PAYMENT`, `REFUND` |
| `PaymentMethod` | `CASH`, `UPI`, `CARD`, `BANK_TRANSFER`, `CHEQUE` |
| `PaymentStatus` | `COMPLETED`, `VOID` |

> The schema includes `DRAFT`/`CANCELLED` PO and GRN states and `OrderStatus.DISPATCHED`/`PaymentType.REFUND`/`PaymentStatus.VOID` as part of the enum vocabulary, but the current application creates POs directly as `ORDERED`, posts GRNs directly as `POSTED`, completes wholesale orders directly on dispatch, and only writes `COMPLETED` receipt/supplier-payment rows. Those extra values are reserved for future flows.

### 8.2 Model groups

**Identity & access**

| Model | Key fields / relationships |
| --- | --- |
| `Role` | `id`, `name` (unique), `slug` (unique), `description?`, `isSystem`, `users[]`, `permissions[]` (`RolePermission`), `createdAt`. |
| `Permission` | `id`, `key` (unique), `module`, `action`, `description?`, `roles[]`. |
| `RolePermission` | Composite PK `(roleId, permissionId)`; cascade delete. |
| `User` | `id`, `name`, `email` (unique), `passwordHash`, `phone?`, `designation?`, `status` (`ACTIVE`), `roleId`, `allLocations` (default false), `locations[]` (`UserLocation`), `sessions[]`, timestamps. |
| `UserLocation` | Composite PK `(userId, locationId)`. |
| `Session` | `id`, `tokenHash` (unique), `userId`, `expiresAt`, `createdAt`. |

**Organisation**

| Model | Key fields |
| --- | --- |
| `Location` | `id`, `code` (unique), `name`, `type` (`LocationType`), `branchType?`, `address?`, `city?`, `state?`, `pincode?`, `phone?`, `email?`, `gstin?`, `managerName?`, `status` (`ACTIVE`), `isPrimary`, timestamps. Relations to users, balances, movement lines, POs, GRNs, transfers (from/to), invoices, sales orders, payments, returns. |
| `DocumentSequence` | `key` (PK), `prefix`, `nextNumber` (default 1), `updatedAt`. |

**Parties**

| Model | Key fields |
| --- | --- |
| `Party` | `id`, `type` (`INDIVIDUAL`/`BUSINESS`), `name`, `phone?`, `email?`, `gstin?`, `pan?`, `address?`, `city?`, `state?`, `pincode?`, `notes?`, timestamps; profile relations, orders, invoices, payments. Indexed on `name`, `phone`. |
| `CustomerProfile` | 1-1 with Party: `creditLimit` (14,2 default 0), `creditDays` (int default 0), `notes?`. |
| `DealerProfile` | 1-1 with Party: `firmName?`, `priceTier` (default `"STANDARD"`), `discountPct` (5,2 default 0), `creditLimit` (14,2 default 0), `creditDays`, `notes?`. |
| `SupplierProfile` | 1-1 with Party: `category?`, `paymentTermsDays` (default 0), `notes?`. |

Parties are single records that can hold any combination of the three roles via their profile rows. `party.manage` controls creation/update.

**Catalogue & pricing**

| Model | Key fields |
| --- | --- |
| `Category` | `id`, `name` (unique), `slug` (unique), `description?`, `hsnCode` (default `"7113"`), `gstRate` (5,2 default `3`), `designs[]`, `createdAt`. |
| `ProductDesign` | `id`, `code` (unique), `name`, `categoryId`, `collection?`, `description?`, `imageKey` (default `"ring"`), `makingType` (default `PERCENT`), `makingValue` (12,2 default 12), `wastagePct` (5,2 default 0), `isActive` (true), `variants[]`, timestamps. |
| `ProductVariant` | `id`, `designId`, `sku` (unique), `metalType` (default GOLD), `purity`, `fineness` (int), `size?`, `stoneSummary?`, `makingType`, `makingValue`, `wastagePct`, `reorderLevel` (int default 2), `isActive` (true), timestamps. |
| `MetalRate` | `id`, `metalType`, `purity`, `fineness` (int), `ratePerGram` (14,2), `effectiveFrom` (default now), `source` (default `"Manual"`), `createdAt`. Indexed `(metalType, purity, effectiveFrom)`. Append-only: latest `(effectiveFrom desc, createdAt desc)` wins. |

**Stock**

| Model | Key fields |
| --- | --- |
| `StockObject` | `id`, `kind` (`PIECE`/`METAL_LOT`/`STONE_LOT`), optional `item`/`metalLot`/`stoneLot`, `balances[]`, `movementLines[]`, `transferLines[]`, `invoiceLines[]`, `orderLines[]`, `returnLines[]`, `createdAt`. |
| `InventoryItem` | Shares `StockObject.id`; `itemCode` (unique), `barcode` (unique), `variantId`, `metalType`, `purity`, `fineness`, weights (`grossWeight`, `netWeight`, `stoneWeight`, `otherDeduction` — all 12,3), `stoneValue` (14,2), `hallmarkNo?`, `huid?` (unique), `certificateNo?`, `description?`, `imageKey?`, costs (`costPurchase`, `costMaking`, `costStone`, `costOther`, `totalCost`), `acquiredAt`, `lifecycleStatus` (`IN_STOCK`), `conditionNote?`, `stones[]`, `goodsReceiptLine?`. |
| `ItemStone` | `itemId`, `stoneType`, `quantity` (default 1), `caratWeight` (10,3), `color?`, `clarity?`, `cut?`, `certificateNo?`, `value` (14,2). |
| `MetalLot` | Shares `StockObject.id`; `lotCode` (unique), `metalType`, `purity`, `fineness`, `costPerGram`, `totalCost`, `acquiredAt`, `notes?`, `createdAt`. |
| `StoneLot` | Shares `StockObject.id`; `lotCode` (unique), `stoneType`, `shape?`, `color?`, `clarity?`, `cut?`, `certificateNo?`, `costPerCarat`, `totalCost`, `acquiredAt`, `notes?`, `createdAt`. |
| `StockBalance` | Projection: `(stockObjectId, locationId, bucket)` unique; `quantity`, `netWeight`, `fineWeight`, `carats` (14,3 default 0), `updatedAt`. Rows with all-zero values are deleted. |
| `StockMovement` | `id`, `movementNo` (unique), `type`, `businessDate`, `postedAt`, `createdById?`, `referenceType?`, `referenceId?`, `notes?`, `lines[]`. |
| `StockMovementLine` | `movementId`, `stockObjectId`, `locationId`, `bucket`, signed deltas `quantityDelta`, `netWeightDelta`, `fineWeightDelta`, `caratsDelta` (14,3), optional `transferLineId`. Indexed `(stockObjectId, locationId, bucket)` and `movementId`. |

**Purchasing**

| Model | Key fields |
| --- | --- |
| `PurchaseOrder` | `orderNo` (unique), `supplierId` (Party), `locationId`, `status` (created as `ORDERED`), `orderDate`, `expectedDate?`, `notes?`, `subtotal`, `taxAmount`, `totalAmount`, `amountPaid`, `createdById?`, timestamps; `lines[]`, `receipts[]`, `payments[]`. |
| `PurchaseOrderLine` | `purchaseOrderId`, `variantId?`, `description`, `metalType`, `purity`, `fineness`, `purityLabel?`, `quantity`, `estimatedGrossWeight` (12,3), `estimatedNetWeight` (12,3), `ratePerGram`, `makingType`, `makingValue`, `wastagePct`, `stoneValuePerPiece`, `gstRate` (5,2 default 3), `lineTotal`, `receivedQty` (default 0), `grnLines[]`. |
| `GoodsReceipt` | `grnNo` (unique), `purchaseOrderId`, `locationId`, `status` (`POSTED`), `receivedDate`, `supplierInvoiceNo?`, `supplierInvoiceDate?`, `notes?`, `createdById?`, `postedById?`, `postedAt?`, `createdAt`, `lines[]`. |
| `GoodsReceiptLine` | `grnId`, `purchaseOrderLineId?`, `variantId?`, `itemId?` (unique, 1-1 with created `InventoryItem`), `description`, `metalType`, `purity`, `fineness`, `quantity`, weights (`grossWeight`, `netWeight`, `stoneWeight`, `otherDeduction`), `ratePerGram`, `makingCost`, `stoneCost`, `otherCost`, `lineTotal`, `hallmarkNo?`, `huid?`, `certificateNo?`, `createdAt`. |

**Transfers**

| Model | Key fields |
| --- | --- |
| `StockTransfer` | `transferNo` (unique), `fromLocationId`, `toLocationId`, `status` (`REQUESTED`), `requestedById?`, `requestedAt`, `approvedById?`, `approvedAt?`, `dispatchedById?`, `dispatchedAt?`, `receivedById?`, `receivedAt?`, `carrier?`, `trackingNo?`, `notes?`, timestamps; `lines[]`. |
| `StockTransferLine` | `transferId`, `stockObjectId`, `requestedQty` (14,3 default 1), `dispatchedQty`, `receivedQty`, `rejectedQty` (all 14,3 default 0), `note?`, `createdAt`. |

**Sales**

| Model | Key fields |
| --- | --- |
| `SalesOrder` | `orderNo` (unique), `channel` (default WHOLESALE), `partyId`, `locationId`, `status` (`QUOTATION`), `orderDate`, `validUntil?`, `expectedDeliveryDate?`, `paymentTermsDays` (int), `subtotal`, `discountTotal`, `taxableValue`, `taxAmount`, `roundOff`, `grandTotal`, `notes?`, `createdById?`, `approvedById?`, `approvedAt?`, `completedAt?`, timestamps; `lines[]`, `invoices[]`. |
| `SalesOrderLine` | `salesOrderId`, `stockObjectId`, `description`, `hsnCode` (default `"7113"`), `quantity`, `grossWeight`, `netWeight`, `stoneWeight`, `purity`, `fineness`, `metalType`, `metalRate`, `metalValue`, `makingCharge`, `wastageAmount`, `stoneValue`, `otherCharges`, `discount`, `taxableValue`, `cgstRate`, `cgstAmount`, `sgstRate`, `sgstAmount`, `igstRate`, `igstAmount`, `lineTotal`, `costBasis`. |
| `SalesInvoice` | `invoiceNo` (unique), `channel`, `locationId`, `partyId?`, `customerName?`, `customerPhone?`, `salesOrderId?`, `status` (`ISSUED`), `businessDate`, `issuedAt`, `createdById?`, `placeOfSupply?`, `subtotal`, `discountTotal`, `taxableValue`, `cgstTotal`, `sgstTotal`, `igstTotal`, `roundOff`, `grandTotal`, `amountPaid`, `creditTotal`, `notes?`, timestamps; `lines[]`, `payments[]`, `returns[]`. |
| `SalesInvoiceLine` | Same snapshot columns as `SalesOrderLine` plus `returnedQty` (default 0); links `stockObjectId` and `returnLines[]`. |
| `SalesReturn` | `returnNo` (unique), `invoiceId`, `locationId`, `reason?`, `totalAmount`, `restock` (bool), `createdById?`, `createdAt`, `lines[]`. |
| `SalesReturnLine` | `returnId`, `invoiceLineId`, `stockObjectId`, `quantity`, `amount`. |

**Finance & audit**

| Model | Key fields |
| --- | --- |
| `Payment` | `paymentNo` (unique), `type` (`CUSTOMER_RECEIPT`/`SUPPLIER_PAYMENT`), `partyId`, `locationId`, `invoiceId?`, `purchaseOrderId?`, `amount` (14,2), `method`, `reference?`, `paymentDate`, `notes?`, `status` (`COMPLETED`), `createdById?`, `createdAt`. Indexed on `partyId`, `paymentDate`, `invoiceId`. |
| `AuditLog` | `id`, `actorId?`, `actorName` (default `"System"`), `action`, `entityType`, `entityId?`, `summary`, `metadata` (JSON), `locationId?`, `createdAt`. Indexed on `createdAt` and `(entityType, entityId)`. Append-only by convention. |

### 8.3 Relationship overview

```
Role 1─* User 1─* Session
 Role 1─* RolePermission *─1 Permission
 User *─* Location (UserLocation)

Party 1─0..1 CustomerProfile
Party 1─0..1 DealerProfile
Party 1─0..1 SupplierProfile
Party 1─* SalesInvoice / SalesOrder / PurchaseOrder / Payment

StockObject 1─0..1 InventoryItem 1─* ItemStone
StockObject 1─0..1 MetalLot
StockObject 1─0..1 StoneLot
StockObject 1─* StockBalance *─1 Location
StockMovement 1─* StockMovementLine *─1 StockObject / Location

PurchaseOrder 1─* PurchaseOrderLine
PurchaseOrder 1─* GoodsReceipt 1─* GoodsReceiptLine ─1 InventoryItem
PurchaseOrder 1─* Payment

StockTransfer 1─* StockTransferLine *─1 StockObject

SalesOrder 1─* SalesOrderLine *─1 StockObject
SalesOrder 0..1─* SalesInvoice
SalesInvoice 1─* SalesInvoiceLine *─1 StockObject
SalesInvoice 1─* SalesReturn 1─* SalesReturnLine *─1 SalesInvoiceLine
SalesInvoice 1─* Payment
```

---

## 9. Stock ledger

Source: `src/lib/ledger.ts`. This is the only module that writes `StockBalance` or stock movement rows.

### 9.1 The two sides

- **Ledger (truth):** immutable `StockMovement` header + signed `StockMovementLine` rows (one per stock object + location + bucket delta).
- **Projection (speed):** `StockBalance` unique on `(stockObjectId, locationId, bucket)` with `quantity`, `netWeight`, `fineWeight`, `carats`.

`reconcileBalances(tx, locationId?)` recomputes each balance row from grouped movement lines and returns any mismatch `{ stockObjectId, locationId, bucket, field, balance, ledger }`, including ledger rows with no balance projection. The test suite uses it to assert zero drift.

### 9.2 `postMovement(tx, input)`

Input: `{ type, businessDate, createdById?, referenceType?, referenceId?, notes?, lines }` where each line is `{ stockObjectId, locationId, bucket, quantityDelta?, netWeightDelta?, fineWeightDelta?, caratsDelta?, transferLineId? }`. Defaults for deltas are `0`.

Steps (all inside the caller's transaction):

1. Reject empty `lines`.
2. Allocate movement number `MV-000001` (`nextDocumentNumber(tx, "STOCK_MOVEMENT", "MV-", 6)`) and insert the `StockMovement`.
3. Load affected `StockObject`s; fail if any disappeared.
4. Lock each affected `StockObject` row **in sorted id order** with `SELECT … FOR UPDATE`, so concurrent sales/transfers of the same piece serialise.
5. Load existing `StockBalance` rows for those objects and build an in-memory state map keyed `stockObjectId|locationId|bucket`.
6. Apply every line's deltas.
7. Validate:
   - Any touched bucket with negative quantity, netWeight, fineWeight or carats fails with `Insufficient <bucket> stock. The balance would become negative, so the operation was stopped.` (`AVAILABLE` renders as "available"; other buckets lowercase).
   - For every affected `PIECE` `StockObject`, total quantity across all locations/buckets must be exactly `1` (or `0` if absent): more than 1, less than 0, or fractional fails with `"A serialized piece cannot exist in more than one stock state at once."` This enforces that a piece is never simultaneously in two buckets/locations.
8. For each touched bucket: if all four fields are zero, **delete** the balance row; otherwise upsert the new values.
9. Insert all `StockMovementLine` rows.
10. Return `{ id, movementNo }`.

Weight fields (`netWeightDelta`, `fineWeightDelta`, `caratsDelta`) are part of the generic ledger for future bullion/stone support; current business services post quantity deltas (`±1`) only.

### 9.3 `internalLines(...)`

Convenience helper producing a balanced pair for an internal move at one location (`fromBucket` negative delta, `toBucket` positive delta), optionally carrying `quantity`, `netWeight`, `fineWeight`, `carats` and `transferLineId`.

### 9.4 Buckets in use

| Bucket | Meaning | How pieces enter / leave |
| --- | --- | --- |
| `AVAILABLE` | Sellable at this location | `PURCHASE_RECEIPT` (+1), `SALES_RETURN` if restocked (+1), `TRANSFER_RELEASE`/`TRANSFER_REJECT`… (see workflows); leaves via `SALE` (−1), `TRANSFER_RESERVE` (→ RESERVED), `ADJUSTMENT` |
| `RESERVED` | Allocated to a confirmed wholesale order or an approved transfer at origin | Created by `TRANSFER_RESERVE`; released by `TRANSFER_RELEASE` back to `AVAILABLE`; consumed on dispatch (`SALE`/`TRANSFER_DISPATCH`) |
| `IN_TRANSIT` | Physically away from destination, still at origin's books | Created by `TRANSFER_DISPATCH` (from `RESERVED` at origin); leaves on `TRANSFER_RECEIVE`/`TRANSFER_REJECT` (−1 at origin) |
| `QUARANTINE` | Held, not sellable | Entered via `SALES_RETURN` when not restocked, `TRANSFER_REJECT` at destination, or `ADJUSTMENT`; can be adjusted to `AVAILABLE`/`DAMAGED`/`AT_REPAIR` |
| `DAMAGED`, `AT_REPAIR`, `WIP` | Physical/operational states | Reachable through `ADJUSTMENT` (except `RESERVED`/`IN_TRANSIT`/`WIP` are not adjustable via the UI) |

### 9.5 Movement types used by services

| Type | Posted by | Effect |
| --- | --- | --- |
| `PURCHASE_RECEIPT` | Goods receipt | +1 `AVAILABLE` at PO location per created piece |
| `SALE` | Retail invoice / wholesale dispatch | −1 `AVAILABLE` (retail) or −1 `RESERVED` (wholesale) at location |
| `SALES_RETURN` | Sales return | +1 `AVAILABLE` (restock) or +1 `QUARANTINE` at invoice location |
| `TRANSFER_RESERVE` | Wholesale confirm; transfer approval | −1 `AVAILABLE`, +1 `RESERVED` at location |
| `TRANSFER_RELEASE` | Wholesale cancel (confirmed); transfer cancel (allocated) | −1 `RESERVED`, +1 `AVAILABLE` |
| `TRANSFER_DISPATCH` | Transfer dispatch | −1 `RESERVED`, +1 `IN_TRANSIT` at origin |
| `TRANSFER_RECEIVE` | Transfer receive (accept) | −1 `IN_TRANSIT` at origin, +1 `AVAILABLE` at destination |
| `TRANSFER_REJECT` | Transfer receive (reject) | −1 `IN_TRANSIT` at origin, +1 `QUARANTINE` at destination |
| `ADJUSTMENT` | Piece bucket adjustment | −1 from bucket, +1 to bucket at one location |
| `OPENING` | Enum value only | Reserved; bootstrap seeds no opening stock, so no code posts it yet |

---

## 10. Pricing engine

Source: `src/lib/pricing.ts` (pure, shared by client previews and server postings).

### 10.1 Per-line pricing (`computePricing`)

Inputs (all decimal strings unless noted):

```ts
{
  netWeight, ratePerGram, makingType: "PERCENT" | "PER_GRAM" | "FLAT", makingValue,
  wastagePct, stoneValue = 0, otherCharges = 0, discount = 0,
  gstRate, interState?: boolean
}
```

Rejects negative inputs and GST > 100%. Steps:

| Step | Formula | Rounding |
| --- | --- | --- |
| Metal value | `netWeight × ratePerGram` | 2 dp HALF_UP |
| Wastage | `metalValue × wastagePct / 100` | 2 dp |
| Making charge | `PERCENT`: `metalValue × makingValue / 100`; `PER_GRAM`: `netWeight × makingValue`; `FLAT`: `makingValue` | 2 dp |
| Gross value | `metalValue + wastageAmount + makingCharge + stoneValue + otherCharges` | 2 dp |
| Discount | input discount; must be `0 ≤ discount ≤ grossValue` (zero gross permits only zero discount) | 2 dp |
| Discount % | `discount / grossValue × 100` (0 when gross 0) | 2 dp |
| Taxable value | `grossValue − discount` | 2 dp |
| Intra-state tax (`interState` false) | `cgstRate = sgstRate = gstRate / 2`; `cgstAmount = taxableValue × cgstRate / 100`; `sgstAmount = taxableValue × sgstRate / 100` | rates/amounts 2 dp |
| Inter-state tax (`interState` true) | `igstRate = gstRate`; `igstAmount = taxableValue × igstRate / 100` | 2 dp |
| Total tax | `cgstAmount + sgstAmount + igstAmount` | 2 dp |
| Line total | `taxableValue + totalTax` | 2 dp |

Returns strings (money with 2 dp, percentages with 2 dp): `metalValue, wastageAmount, makingCharge, stoneValue, otherCharges, grossValue, discount, discountPct, taxableValue, cgstRate, cgstAmount, sgstRate, sgstAmount, igstRate, igstAmount, totalTax, lineTotal`.

Inter-state rule used by sales services: inter-state only when the party has a `gstin` **and** both party state and location state are present **and** they differ case-insensitively. Otherwise intra-state. Place of supply is stored as party state if present, else location state.

### 10.2 Invoice totals (`computeInvoiceTotals`)

Sums already-rounded line fields:

- `subtotal = Σ (taxableValue + discount)` (i.e. gross value)
- `discountTotal = Σ discount`
- `taxableValue = Σ taxableValue`
- `cgstTotal = Σ cgstAmount`, `sgstTotal = Σ sgstAmount`, `igstTotal = Σ igstAmount`
- `taxTotal = cgstTotal + sgstTotal + igstTotal`
- `lineTotal = Σ lineTotal`
- `grandTotal = lineTotal` rounded to the nearest whole rupee (`ROUND_HALF_UP`, 0 dp)
- `roundOff = grandTotal − lineTotal`

All outputs are 2-dp money strings except the rounded grand total (still formatted with `.00`).

### 10.3 Other helpers

- `round2`, `round3`, `money`, `weight`, `dec`, `ZERO = "0.00"`.
- `fineWeight(netWeight, fineness) = netWeight × fineness / 1000` (3 dp).
- `taxExclusiveAmount(inclusive, gstRate) = inclusive × 100 / (gstRate + 100)` (2 dp).
- `percentOf(value, pct)`.

### 10.4 Rate lookup

Sales services look up the latest `MetalRate` for the piece's `(metalType, purity)`, ordering by `effectiveFrom desc, createdAt desc`. If none exists they throw:

```
No {METALTYPE} {PURITY} rate is configured. Add it in Settings before selling.
```

The invoice/order line stores the rate per gram used (`metalRate`), and each invoice stores line-level HSN and GST snapshots. Publishing a new rate never alters issued documents.

---

## 11. Document numbering

Source: `src/lib/sequence.ts` + `src/lib/utils.ts` (`financialYear`).

`nextDocumentNumber(tx, key, prefix, width)` executes a single atomic PostgreSQL upsert:

```sql
INSERT INTO "DocumentSequence" ("key","prefix","nextNumber","updatedAt")
VALUES ($key, $prefix, 1, NOW())
ON CONFLICT ("key") DO UPDATE
  SET "nextNumber" = "DocumentSequence"."nextNumber" + 1, "updatedAt" = NOW()
RETURNING "nextNumber";
```

The returned number is `${prefix}${String(nextNumber).padStart(width, "0")}`. Because it runs inside the posting transaction, numbers are gapless per key, serialised under concurrency, and roll back with a failed transaction. Numbers are never reused after cancellation.

`financialYear()` returns the Indian financial year label `YY-YY` (April–March): dates in Jan–Mar belong to the previous April's FY.

| Document | Key | Prefix | Width | Example |
| --- | --- | --- | --- | --- |
| Retail / wholesale tax invoice | `INVOICE:{LOC_CODE}:{FY}` | `INV/{LOC_CODE}/{FY}/` | 4 | `INV/JB/26-27/0001` |
| Wholesale quotation/order | `WHOLESALE_ORDER:{FY}` | `WS/{FY}/` | 4 | `WS/26-27/0001` |
| Stock transfer | `TRANSFER:{FY}` | `TR/{FY}/` | 4 | `TR/26-27/0001` |
| Purchase order | `PURCHASE_ORDER:{FY}` | `PO/{FY}/` | 4 | `PO/26-27/0001` |
| Goods receipt | `GOODS_RECEIPT:{LOC_CODE}:{FY}` | `GRN/{LOC_CODE}/{FY}/` | 4 | `GRN/JB/26-27/0001` |
| Sales return / credit note | `SALES_RETURN:{FY}` | `CN/{FY}/` | 4 | `CN/26-27/0001` |
| Customer receipt | `RECEIPT:{FY}` | `RCPT/{FY}/` | 4 | `RCPT/26-27/0001` |
| Supplier payment | `SUPPLIER_PAYMENT:{FY}` | `PAY/{FY}/` | 4 | `PAY/26-27/0001` |
| Stock movement | `STOCK_MOVEMENT` | `MV-` | 6 | `MV-000011` |
| Piece item code | `ITEM_CODE` | `ITM-` | 5 | `ITM-00001` |
| Piece barcode | `ITEM_BARCODE` | `AUR` | 7 | `AUR0000001` |

The Settings page shows the next number for each existing `DocumentSequence` row.

---

## 12. Audit trail

`writeAudit(tx, input)` inserts an `AuditLog` row inside the caller's transaction. `actor` is `{ id, name }` (or omitted → `actorName: "System"`). `metadata` is optional JSON.

Audit actions written by the application (all privileged business mutations):

| Action | Entity type | Written by |
| --- | --- | --- |
| `SIGNED_IN` | `User` | `loginAction` (outside a transaction) |
| `RATE_PUBLISHED` | `MetalRate` | `publishRateAction` |
| `PARTY_CREATED`, `PARTY_UPDATED` | `Party` | `createPartyAction`, `updatePartyAction` |
| `STOCK_ADJUSTED` | `InventoryItem` | `adjustPieceAction` |
| `PURCHASE_ORDER_CREATED` | `PurchaseOrder` | `createPurchaseOrder` |
| `GOODS_RECEIPT_POSTED` | `GoodsReceipt` | `postGoodsReceipt` |
| `SUPPLIER_PAID` | `Payment` | `recordPayment` (supplier branch) |
| `SALE_CREATED` | `SalesInvoice` | `createRetailInvoice` |
| `PAYMENT_RECEIVED` | `Payment` | `recordPayment` (customer receipt branch) |
| `SALES_RETURN_CREATED` | `SalesReturn` | `createSalesReturn` |
| `WHOLESALE_QUOTE_CREATED` | `SalesOrder` | `createWholesaleOrder` |
| `WHOLESALE_ORDER_CONFIRMED` | `SalesOrder` | `confirmWholesaleOrder` |
| `WHOLESALE_ORDER_CANCELLED` | `SalesOrder` | `cancelWholesaleOrder` |
| `WHOLESALE_DISPATCHED` | `SalesInvoice` | `dispatchWholesaleOrder` |
| `TRANSFER_REQUESTED`, `TRANSFER_APPROVED`, `TRANSFER_DISPATCHED`, `TRANSFER_RECEIVED`, `TRANSFER_CANCELLED` | `StockTransfer` | transfer services |

The `/audit` page (permission `audit.view`) lists entries newest first with filters for free text (`q`), action, actor, entity type, date range and pagination (`page`), and links entities to their detail pages where available. Metadata is expandable per row.

---

## 13. Services layer

Server actions are thin; business logic lives in services and helpers.

### 13.1 `src/services/sales.ts`

- `invoiceBalance(invoice) = round2(grandTotal − amountPaid − creditTotal)`.
- `settlementStatus(grandTotal, amountPaid, creditTotal)` → `PAID` if `paid + credit ≥ grand`, else `PARTIALLY_PAID` if `paid > 0`, else `ISSUED`.
- `dealerExposure(tx, partyId)` → `{ unpaid, openOrders, total }` where `unpaid` sums balances of all non-cancelled invoices and `openOrders` sums `grandTotal` of `CONFIRMED` sales orders.
- `createRetailInvoice(input, user, locationId)` — full retail sale transaction (see [Workflows](./workflows.md)).
- `createWholesaleOrder`, `confirmWholesaleOrder`, `cancelWholesaleOrder`, `dispatchWholesaleOrder`.
- `recordPayment(input, user, locationId)` — handles both customer receipts (`CUSTOMER_RECEIPT`) and supplier payments (`SUPPLIER_PAYMENT`); shared by invoice receipts and PO payments.
- `createSalesReturn(input, user)`.
- All write operations use `prisma.$transaction(fn, { maxWait: 10_000, timeout: 20_000 })`.

### 13.2 `src/services/purchasing.ts`

- `createPurchaseOrder` — validates supplier profile, variant, weights, computes unit purchase values and line/GST totals, creates `ORDERED` PO.
- `postGoodsReceipt` — locks the PO `FOR UPDATE`, creates a `POSTED` GRN, one `InventoryItem`+`StockObject` per received piece (with item code, barcode, cost split, optional hallmark/HUID/certificate), posts `PURCHASE_RECEIPT`, increments `receivedQty`, updates PO status.

### 13.3 `src/services/transfers.ts`

- `createTransfer`, `approveAndAllocateTransfer`, `dispatchTransfer`, `receiveTransfer`, `cancelTransfer`. Every step checks the acting user's location access (origin/destination) and writes audit.

### 13.4 `src/services/rates.ts`

Read helpers used by the app shell and price lists for latest metal rates per metal/purity (used for the rate ticker and pickers).

### 13.5 `src/lib/reports.ts`

Read-only report builders. `ReportRange = { from, to, locationIds, locationLabel }`. Date boundaries: `from` at local 00:00:00; `to` is inclusive through local end-of-day (`endExclusive` = next day 00:00). Non-cancelled invoices only.

| Function | Returns |
| --- | --- |
| `getSalesReport(range)` | `kind: "sales"`: `totals` (invoiceCount, subtotal, discount, taxable, tax, grandTotal, collected, outstanding, returnsCount, returnsTotal, avgTicket), `byDay`, `byLocation`, `byChannel`, `byMetal`, `topDesigns`, `paymentMix`, `invoices` rows (`invoiceNo, date, party, location, channel, status, taxableValue, tax, grandTotal, amountPaid, balance`). |
| `getInventoryReport(range, includeCost)` | `kind: "inventory"`, `asOf`, `locationLabel`, `includeCost`, `totals` (availablePieces, heldPieces, unsellablePieces, totalCostValue, metalFineWeight, metalValue, stoneCarats, stoneValue), `byBucket`, `byLocation`, `byCategory`, `metalLots`, `stoneLots`, `lowStock`. Cost-related values are zeroed/omitted when `includeCost` is false. `range` is used for its location scope; inventory is valued "as of now". |
| `getFinanceReport(range)` | `kind: "finance"`: `receivableTotal`, `payableTotal`, `receivableAgeing`, `payableAgeing`, `movements` (receipts, supplierPayments, refunds, counts), `byMethod`, `topDebtors`, `topCreditors`, `receipts` (payment register rows with invoice/PO reference). Ageing buckets: 0–30, 31–60, 61–90, over 90 days. |
| `getGstReport(range)` | `kind: "gst"`: `totals` (taxable, cgst, sgst, igst, totalTax, invoiceValue, invoices), `byRate`, `byHsn`, `supplies` (invoice-level rows with GSTIN, place of supply, taxable/tax/IGST, grandTotal). |

`/reports` renders these under tabs `sales` (default), `inventory`, `finance`, `gst`, defaulting the period to the last 30 days.

### 13.6 Excel export route

`GET /api/export/[report]` (`src/app/api/export/[report]/route.ts`, `runtime = "nodejs"`):

1. `authorize("report.export")` (throws for no session/permission).
2. Validates `report` ∈ `sales | inventory | finance | gst`; otherwise HTTP 404 `{ "error": "Unknown report." }`.
3. Resolves date range from `from`/`to` query params (`YYYY-MM-DD`, falling back to last 30 days) and the active location context (`getActiveLocation(user, { allowAll: true })`): single location → that location only; "all" → every allowed active location.
4. Builds an ExcelJS workbook with brand styling (oxblood `6C1F2C`, header fill `F3EADB`), title/subtitle block, and these sheets:
   - **sales** — "Sales register" (invoice rows + TOTAL) and "Summary" (measures, by day, by location, by channel, top designs, collections by mode).
   - **inventory** — "Position by location" (locations, buckets, categories, metal lots, stone lots, reorder watchlist). Cost columns are included only when the caller holds `inventory.cost`; otherwise cells show `—`.
   - **finance** — "Ageing & balances" (totals, receivable/payable ageing, top debtors/creditors) and "Payment movement" (payments in period).
   - **gst** — "GST summary" (rate-wise and HSN-wise) and "Supply register".
5. Returns the buffer with:
   - `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
   - `Content-Disposition: attachment; filename="<fileName>"`
   - `Cache-Control: no-store`
6. Errors return JSON `{ "error": message }` with status 403 if the message mentions `permission` or `session`, otherwise 500.

The Reports page builds the export URL from the current tab, period and location scope (`/api/export/{tab}?from=…&to=…`), shown only to users with `report.export`.

---

## 14. Bootstrap and reference catalogue

Source: `prisma/bootstrap.ts`, `prisma/catalog.ts`, run with `npm run db:bootstrap` (or `npm run db:setup` = `prisma db push` + bootstrap).

The bootstrap is **idempotent** and creates no demo parties, stock, invoices, orders or payments. On every run it:

1. **Permissions & roles** — upserts all 38 permissions (`module` = first key segment, `action` = remainder) and all 9 roles with their permission grants (`createMany ... skipDuplicates`). Role names/descriptions are kept in sync.
2. **Locations** — upserts 4 active locations from `catalog.ts` (code, name, type, branch type, address, city, state, pincode, phone, email, GSTIN, manager name; primary flag set on create):
   - `CW` — Central Warehouse, Jaipur (Central Warehouse, India · Rajasthan, **primary**)
   - `JB` — Johari Bazaar Flagship (Retail branch, Jaipur, Rajasthan)
   - `MUM` — Zaveri Bazaar Wholesale (Wholesale branch, Mumbai, Maharashtra)
   - `AHM` — CG Road, Ahmedabad (Hybrid branch, Ahmedabad, Gujarat)
3. **Catalogue** — upserts 8 categories, 19 designs and 19 variants (one variant per design) with making/wastage defaults and reorder levels. All starter categories default to GST `3`; seven use HSN `7113` and "Silver Articles" uses HSN `7114`.
4. **Opening rate card** — only if `MetalRate` is empty, inserts 4 rates with `effectiveFrom = now`, `source = "Opening rate card"`: Gold 24K (`fineness 999`, ₹8,285/g), Gold 22K (`916`, ₹7,595/g), Gold 18K (`750`, ₹6,220/g), Silver 925 (`925`, ₹98.54/g). Never overwrites published rates.
5. **Owner account** — if no user exists with `OWNER_EMAIL` (default `owner@aurum.local`), creates one with `OWNER_NAME` (default `Malik Ahamed`), `OWNER_PASSWORD` (default `Aurum@2026`), designation `"Owner"`, role `owner`, `allLocations = true`, assigned to all bootstrapped locations. Existing owner accounts are left untouched. Environment overrides only affect a fresh bootstrap.
6. **Walk-in Customer** — creates a system `Party` named `"Walk-in Customer"` if missing. Retail POS uses this record when no customer is selected; deleting it breaks counter sales (services throw a message to run `npm run db:bootstrap`).

`npm run db:setup` must be run against an empty database after starting PostgreSQL; re-running is safe. `prisma/catalog.ts` is the only place starter locations, categories, designs and rates are defined.

---

## 15. UI architecture

### 15.1 Layout and navigation

- Root layout (`src/app/layout.tsx`) sets metadata, loads the bundled fonts and mounts the Sonner `<Toaster />`.
- Authenticated layout (`src/app/(app)/layout.tsx`):
  - Left dark espresso sidebar with brand wordmark, permission-filtered `SidebarNav`, financial-year card ("Ledger live") and user/role label.
  - Sticky header with mobile nav drawer trigger, `LocationSwitcher`, `RateTicker` (desktop, from latest rates), "New sale" quick link (when `pos.use`), and `UserMenu` (profile links, Settings, Sign out).
  - `RateStrip` ticker under the header on smaller screens.
  - Main content area constrained to `max-w-[92rem]`.
- `buildNav(permissions, badges)` (`src/lib/nav.ts`) produces sections in this order:
  1. **Overview** — Dashboard (`dashboard.view`)
  2. **Trade** — Point of Sale (`pos.use`), Invoices (`sales.view`), Wholesale (`wholesale.view`)
  3. **Stock** — Inventory (`inventory.view`), Bullion & stones (`inventory.view`), Stock transfers (`transfer.view`, pending badge), Purchasing (`purchase.view`, open-PO badge)
  4. **Relationships** — Parties (`party.view`)
  5. **Finance** — Finance (`finance.view`), Reports (`report.view`)
  6. **Administration** — Settings (any of `settings.manage`, `rates.manage`, `users.manage`, `category.manage`), Audit trail (`audit.view`)
  Sections with no permitted items are removed. Badges count:
  - pending transfers (when a single location is active: outgoing `REQUESTED`/`ALLOCATED` from that location + incoming `DISPATCHED`/`PARTIALLY_RECEIVED` to that location; otherwise all `REQUESTED`/`ALLOCATED`/`DISPATCHED`/`PARTIALLY_RECEIVED`),
  - open purchase orders (`ORDERED`/`PARTIALLY_RECEIVED`, scoped to the active location).
- `UserMenu` uses a hidden HTML form whose `action={logoutAction}` is submitted programmatically by the Sign out item.

### 15.2 Client/server boundary

- Pages are Server Components. Interactive pieces (`pos-terminal`, builders, dialogs, `location-switcher`, `user-menu`, filters) are isolated `"use client"` components that receive serialisable props (strings for dates/money; never Prisma `Decimal` objects or functions, except server action references which Next serialises).
- Money formatting uses `formatINR` (Indian grouping, `₹`); weights use `formatWeight` (g with 3 decimals by default, or ct); dates use `formatDate` / `formatDateTime` / `toDateInput` against `date-fns`.
- Print-ready invoice/report views use a `no-print` class on navigation and controls and rely on browser printing.

### 15.3 Design system

- Tailwind typography and color tokens: parchment backgrounds, espresso text/sidebar, oxblood primary actions, brass accents, moss/ochre/slateblue/crimson status tones.
- Custom UI primitives in `src/components/ui`: `Button` (variants `primary`, `brass`, `outline`, `ghost`, `danger-outline`; supports `pending` spinner), `Card`/`CardHeader`/`CardBody`, `Badge`/`StatusBadge`, `Dialog`, `DropdownMenu`, `Pagination`, `StatCard`, `PageHeader`, `FilterForm`/`FilterSelect`, `EmptyState`.
- Brand constants live in `src/lib/brand.ts` (`BRAND`: name, legal name, address, GSTIN, phone, email, currency INR, timezone Asia/Kolkata) and are used on invoices, receipts and print headers.
- Piece illustrations are generated procedurally by `PieceArt` from an `imageKey` (no external image assets required).

---

## 16. Configuration and environment

- `.env` (git-ignored) holds `DATABASE_URL`; `.env.example` is the template.
- **Runtime requirement:** `DATABASE_URL` for Prisma. Default local value: `postgresql://aurum:aurum@127.0.0.1:55432/aurum?schema=public`.
- **Bootstrap overrides (fresh DB only):** `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`.
- **Local database script:** `scripts/pg.ts` reads optional `PG_PORT` (55432), `PG_USER` (`aurum`), `PG_PASSWORD` (`aurum`), `PG_DATABASE` (`aurum`); data directory is `.pgdata` in the repo root, initialised with `--encoding=UTF8 --locale=C`. Initialisation and database creation happen only when missing; `createDatabase` errors for an existing database are ignored. Stop with Ctrl+C (graceful `pg.stop()`).
- **Smoke script:** `SMOKE_BASE` (default `http://localhost:3000`), `OWNER_EMAIL` (default `owner@aurum.local`). It loads `.env` when `DATABASE_URL` is not set.
- In production, point `DATABASE_URL` at a managed PostgreSQL instance and run `prisma db push` (or a migration workflow) + `prisma/bootstrap.ts`. `.env.example` also mentions `SESSION_SECRET`/`APP_URL`; they are not required by the current code (see §6).
- Do not commit `.env`, `.pgdata`, `.next`, `node_modules`, logs (`.gitignore` covers these).

---

## 17. Testing and quality gates

| Gate | Command | What it covers |
| --- | --- | --- |
| Type check | `npm run lint` (`tsc --noEmit`) | Whole project type safety. |
| Unit + integration tests | `npm test` (`vitest run`) | See below. |
| Production build | `npm run build` | Next.js build of all routes. |
| Smoke test | `npx tsx scripts/smoke.ts` | With dev server + DB running: creates a temporary owner session directly in the DB, GETs `/login`, every page, detail pages when records exist, every export endpoint, and a nonexistent route; fails on 5xx or error pages; removes the session. |
| Ledger reconciliation | `tests/ledger.test.ts` | `reconcileBalances()` returns no mismatches after test postings. |

Test suites (`vitest.config.ts`: node environment, `tests/**/*.test.ts`, 30 s timeouts, `fileParallelism: false`, alias `@` → `src`):

- **`tests/pricing.test.ts`** — pricing engine, GST split (CGST/SGST vs IGST), discounts, rounding, invoice totals.
- **`tests/permissions.test.ts`** — permission catalogue integrity, role template expectations, navigation gating.
- **`tests/ledger.test.ts`** — pure `internalLines` tests plus database-backed tests inside a rolled-back transaction (skipped when the database is unreachable): create a temp piece + stock object, post receipts/moves, verify bucket moves, reject negative stock, reject a piece existing in two buckets, check the serialized-piece invariant and reconciliation.

---

## 18. Key design decisions and limits

- **SQL-enforced decimals, not floats.** Prisma `Decimal` maps to `NUMERIC`; app code always goes through `decimal.js` helpers. Serialising to client components uses strings to preserve precision across the RSC boundary.
- **Projection is disposable.** `StockBalance` can be rebuilt from movement lines; `reconcileBalances` verifies this. Stock never changes without a movement.
- **One transaction per business action.** Document creation, ledger posting, balance updates, lifecycle changes, status updates and audit all commit or roll back together. Heavy reads in transactions are avoided; report queries run outside transactions.
- **Sequences are transactional.** A sequence increment is part of the posting transaction, so a rolled-back posting also rolls back its number and successful postings are gapless per key. Cancellations never recycle a number.
- **No background workers.** Every operation is synchronous within the request; there are no queues, cron jobs or outbox processes.
- **Single-role users.** A user has exactly one role; permission changes are made by editing role grants (bootstrap/Prisma), not per-user overrides. Settings shows team/role data read-only in the current build (there is no user-management action yet).
- **Append-only rates with effective dates.** `publishRateAction` accepts an optional `effectiveFrom`; it does not validate that the date is not in the past or deduplicate, and pricing always takes the latest row by `effectiveFrom` then `createdAt`.
- **Starter tax configuration.** Categories ship with GST 3% and HSN `7113`; this is starter data, not tax advice. Confirm rates, HSN codes, place-of-supply rules and rounding with a tax advisor before issuing live invoices.
- **STONE/METAL lot data model is present, but there is no UI/action to create lots or move them yet.** Reports read `MetalLot`/`StoneLot` balances if present.
- **Purchase approval, draft POs/GRNs, and refunds are not implemented**; the corresponding enum values exist but no action creates them.
- **Login throttling is in-process and per-instance.** It resets on server restart and is not shared across multiple app instances.
- **`prisma db push` is the migration mechanism** in this repository; there is no `prisma/migrations` history yet.
