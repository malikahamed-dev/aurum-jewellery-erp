# User Guide

Aurum is a jewellery ERP and inventory system for a multi-branch retail and wholesale business. It keeps one record for every customer, dealer and supplier; tracks every serialized piece through a stock ledger; prices invoices from the published metal rate; and records every privileged action in an audit trail.

This guide covers signing in, moving around the application, each screen, role permissions, common recipes from a clean workspace, status meanings, FAQ and glossary. For technical details see [Architecture](./architecture.md), [Workflows](./workflows.md), [API](./api.md) and [Payloads](./payloads.md).

---

## 1. First sign-in

1. Open the app at `http://localhost:3000` (or your deployed URL). You are redirected to `/login`.
2. Sign in with the owner account created by the bootstrap:

   | Field | Default |
   | --- | --- |
   | Email | `owner@aurum.local` |
   | Password | `Aurum@2026` |

   On a fresh database, the bootstrap honours `OWNER_NAME`, `OWNER_EMAIL` and `OWNER_PASSWORD` environment overrides. Existing accounts are never overwritten by re-running bootstrap. Change the password/account details through your normal account management process before real use — the default credentials are for local setup only.

3. After login you land on the **Dashboard** (`/dashboard`). If you were sent to login from a protected page, Aurum returns you to that page
   (the `next` target is accepted only when it is a local path starting with `/`, and not `//`).
4. Repeated wrong passwords are throttled: after 8 failed attempts for the same email within a minute, further attempts wait until the one-minute window resets.

### What you see on first run

The workspace ships clean: **no demo parties, stock, invoices, orders or payments.**

| Seeded item | Count / detail |
| --- | --- |
| Permissions | 38 |
| Role templates | 9 |
| Owner account | 1 (`owner@aurum.local`, all locations) |
| Locations | 4 — `CW` Central Warehouse Jaipur (primary), `JB` Johari Bazaar Flagship, `MUM` Zaveri Bazaar Wholesale, `AHM` CG Road Ahmedabad |
| Categories | 8 (Rings, Necklaces, Earrings, Bangles & Bracelets, Mangalsutra, Pendants, Chains, Silver Articles) |
| Designs / variants | 19 designs, one variant each |
| Opening rates | 4 — Gold 24K ₹8,285/g, Gold 22K ₹7,595/g, Gold 18K ₹6,220/g, Silver 925 ₹98.54/g |
| System party | `Walk-in Customer` for POS counter sales |

To start trading you need a supplier (for stock), stock pieces received through Purchasing, and optionally customers/dealers. The [recipes](#9-common-recipes-from-a-clean-workspace) below walk through this.

---

## 2. The application shell

- **Sidebar** — navigation grouped as **Overview** (Dashboard), **Trade** (Point of Sale, Invoices, Wholesale), **Stock** (Inventory, Bullion & stones, Stock transfers, Purchasing), **Relationships** (Parties), **Finance** (Finance, Reports), **Administration** (Settings, Audit trail). Items you do not have permission for are hidden.
- **Top bar** — location switcher, page context, live metal-rate ticker (Gold 22K, Gold 18K, Silver 925 with change direction) and user menu (sign out).
- **Location switcher** — users with access to all locations can choose **All locations** (consolidated view) or one branch. Users restricted to assigned locations see only those. The choice is stored in the `aurum_location` cookie for a year. Operational screens that must write to one location — POS, new purchase order, new wholesale quotation, new transfer — ignore "All locations" and resolve one concrete location: your primary location if one is marked primary, otherwise your first allowed active location (if your account has no active location at all, the screen shows an error).
- **Print** — invoice, quotation/order and report pages have print-friendly layouts; browser print hides navigation.
- **Toasts** — every action failure returns a readable message shown as an error toast; success shows a confirmation and refreshes the affected screens.

---

## 3. Screen-by-screen guide

### 3.1 Dashboard (`/dashboard`)

Requires `dashboard.view`. Shows a consolidated group view or a single-location view depending on the location switcher:

- headline performance metrics (sales, collections, receivables, stock at cost where permitted) for the recent period;
- **Sales rhythm** — billed value across retail and wholesale;
- **Needs attention** — documents waiting on someone (pending transfers/orders/POs and low stock);
- **What the house is selling** — last-30-day share by category;
- **House favourites** — top designs by billed value;
- **Counter performance** — billed value by location;
- **Recently posted** — latest audit-trail entries;
- **Stock composition** and **Running low** — stock by bucket / location and variants below reorder level.

If you followed a link to a page you lack permission for, you arrive at `/dashboard?denied=1` and see the access-denied notice.

### 3.2 Point of Sale (`/pos`)

Requires `pos.use`. POS always works at **one physical location** and lists only pieces in the `AVAILABLE` bucket there.

1. **Pick pieces** — search or filter by category/metal, then add pieces to the counter tray. Only serialized pieces can be sold; each appears once. You can also pre-add a piece by arriving from Inventory with `/pos?add=<itemId>`.
2. **See the live price** — each line previews metal value (net weight × latest published rate for the piece's metal/purity), wastage, making charge, stone value, discount and GST. The server re-computes the final price when the bill is posted, so the preview is indicative.
3. **Choose customer** — leave it as **Walk-in Customer** for a counter sale, or pick a named customer for credit/part payment. A walk-in bill must be paid in full; a named customer can pay part and leave a balance due (invoice marked `PARTIALLY_PAID`).
4. **Discounts** — the discount field appears only if you have `sales.discount` (branch manager and above). Without it, any discount is rejected: *"You do not have permission to grant discounts. Ask a branch manager to approve this sale."*
5. **Payments** — add up to 6 payment rows: Cash, UPI, Card, Bank transfer or Cheque, each with amount and optional reference. Totals must not exceed the invoice total; walk-in totals must match it exactly.
6. **Post the bill** — Aurum creates the invoice `INV/<LOCATION>/<FY>/####`, posts a `SALE` movement (−1 available), marks the pieces `SOLD`, records each payment as a receipt (`RCPT/…`), and opens the invoice page.

**GST on POS** — if the selected customer has a GSTIN and their state differs from the location state, IGST is charged at the category rate; otherwise CGST + SGST at half the category rate each. Customers without a GSTIN are always intra-state.

### 3.3 Invoices (`/invoices`, `/invoices/[id]`)

Requires `sales.view`; viewing a wholesale invoice also requires `wholesale.view`.

**Register** — filter by text (invoice no, customer name/phone, party name), status (`ISSUED`, `PARTIALLY_PAID`, `PAID`, `CANCELLED`), channel (Retail / Wholesale), location (consolidated view only), and date range (`from`/`to`). Summaries show billed, collected and balance; 15 per page.

**Invoice detail** — a print-ready tax invoice with:

- seller location details, buyer details, date, place of supply, linked wholesale order number if any;
- line table (description, net weight, rate/g, taxable value, GST, amount);
- amount in words, tax summary (CGST/SGST/IGST), gross/discount/taxable/round-off/grand total;
- **Balance due** after payments and credit notes;
- **Receipts against this invoice** (`RCPT/…` history);
- **Credit notes & returns** list;
- actions: **Print invoice**, **Record receipt** (`finance.payment`), **Create return** (`sales.return`).

**Record a receipt** — enter amount (≤ outstanding balance), method, optional reference/date/notes. The invoice's `amountPaid` increases and status updates to `PAID` when `amountPaid + creditTotal` covers the grand total, otherwise `PARTIALLY_PAID`.

**Create a sales return** — pick one or more unreturned lines from the invoice, enter a reason, and choose **restock**:

- **Restock** — inspected and sellable: piece returns to `AVAILABLE` at the invoice location and lifecycle `IN_STOCK`;
- **Do not restock** — held as `QUARANTINE` at the invoice location and lifecycle `RETURNED`.

Each invoice line can be returned once. A credit note `CN/<FY>/####` is created for the selected line totals and added to the invoice's `creditTotal`; there is no cash-refund record. The reduced balance is `grandTotal − amountPaid − creditTotal`.

### 3.4 Wholesale (`/wholesale`, `/wholesale/new`, `/wholesale/[id]`)

Requires `wholesale.view`; creation requires `wholesale.create`; confirmation requires `wholesale.approve`; dispatch requires `wholesale.dispatch`.

**List** — filter by text and status (`QUOTATION`, `CONFIRMED`, `COMPLETED`, `CANCELLED`), 15 per page.

**New quotation** (`/wholesale/new`) —

1. Choose the issuing location and a **dealer** (party with the Dealer role). Only dealers have dealer profiles; the dealer's discount % and payment terms come from that profile.
2. Select 1–60 available pieces at that location.
3. Set optional validity date (defaults to +7 days) and expected delivery date, add notes.
4. Save. Aurum prices each line using the latest metal rates and the dealer's discount, and creates `WS/<FY>/####` in status `QUOTATION`. **Stock is not reserved for a quotation.**

**Detail and actions** —

- **Confirm order** (`wholesale.approve`, status `QUOTATION`) — checks validity has not expired, dealer profile still exists, every piece is still available, and the dealer's credit limit if one is set (`creditLimit > 0`). Exposure = unpaid invoice balances (grand total − paid − credited) + totals of the dealer's other `CONFIRMED` orders. On success the pieces move `AVAILABLE → RESERVED` and status becomes `CONFIRMED`.
- **Cancel quotation** (`wholesale.create`, status `QUOTATION`) — status becomes `CANCELLED`; no stock effect.
- **Cancel & release stock** (`wholesale.create`, status `CONFIRMED`) — reserved pieces move `RESERVED → AVAILABLE`; status becomes `CANCELLED`.
- **Dispatch & raise invoice** (`wholesale.dispatch`, status `CONFIRMED`) — raises a wholesale tax invoice `INV/<LOCATION>/<FY>/####` from the order's snapshotted lines (no repricing), consumes each reserved piece (`SALE` from `RESERVED`), marks pieces `SOLD`, sets the order `COMPLETED`, and links the invoice. The invoice starts `ISSUED` with `amountPaid = 0`; collect payment through the invoice or Finance.
- Completed/dispatched orders cannot be cancelled; use a sales return on the invoice instead.

### 3.5 Inventory (`/inventory`, `/inventory/[id]`, `/inventory/lots`)

Requires `inventory.view`. Cost/margin/valuation data requires `inventory.cost`.

**Inventory register** (`/inventory`) —

- **Pieces** view — searchable by item code, barcode, design, SKU/HUID; filter by bucket (Available, Reserved, In transit, Quarantine, Damaged, At repair, WIP), metal (Gold/Silver/Platinum), category; 15 per page. Shows available/reserved/in-transit/quarantine counts and low-stock count.
- **Low stock** view (`view=low`) — variants whose available pieces are below their reorder level, with shortfall.

**Piece passport** (`/inventory/[id]`) — item code, barcode, design/variant, purity, fineness, weights (gross/net/stone), stone details/value, hallmark/HUID/certificate, cost breakdown (when permitted), lifecycle status, current balances by location/bucket, movement history, and an **Adjust stock** action for users with `inventory.adjust`.

**Adjust stock** (`inventory.adjust`) — move a serialized piece at one location between `AVAILABLE`, `QUARANTINE`, `DAMAGED` and `AT_REPAIR` with a 3–280 character reason. The system posts an `ADJUSTMENT` movement (`MV-…`) and writes `STOCK_ADJUSTED` audit. `RESERVED` and `IN_TRANSIT` are managed only by their workflows (approve/dispatch/receive/cancel); scrapped pieces cannot be adjusted.

**Bullion & stones** (`/inventory/lots`) — read-only registers of metal lots and loose stone lots (`kind=metal|stone` to filter), showing lot code, metal/stone details, location, bucket, weights/carats and value. No action currently creates or moves lots.

### 3.6 Stock transfers (`/transfers`, `/transfers/new`, `/transfers/[id]`)

Requires `transfer.view`; creation/cancellation `transfer.create`; approval `transfer.approve`; dispatch `transfer.dispatch`; receipt `transfer.receive`.

1. **Request transfer** (`/transfers/new`) — choose source and destination (must be different active locations), select 1–200 available pieces at the source, add notes. Creates `TR/<FY>/####` in `REQUESTED`. Stock is still available at the source until approval.
2. **Approve & allocate** (source-location user with `transfer.approve`, status `REQUESTED`) — re-checks every piece is still available and moves it `AVAILABLE → RESERVED` at the source. Status becomes `ALLOCATED`.
3. **Dispatch** (source-location user with `transfer.dispatch`, status `ALLOCATED`) — optionally record carrier, tracking number and notes. Pieces move `RESERVED → IN_TRANSIT` at the source. Status becomes `DISPATCHED`. **Destination stock does not exist yet.**
4. **Receive** (destination-location user with `transfer.receive`, status `DISPATCHED` or `PARTIALLY_RECEIVED`) — for each pending line choose **Accept** (moves `IN_TRANSIT → AVAILABLE` at the destination) or **Reject** (moves `IN_TRANSIT → QUARANTINE` at the destination). You may receive some lines now and the rest later (`PARTIALLY_RECEIVED`); when every dispatched line is accepted or rejected the transfer becomes `COMPLETED`. Rejected pieces can later be adjusted out of quarantine if appropriate.
5. **Cancel** (`transfer.create`, either endpoint's location user) — allowed from `REQUESTED` (nothing to release) or `ALLOCATED` (reserved pieces released back to `AVAILABLE` at source). Dispatched or received transfers cannot be cancelled. Cancelling an already-cancelled transfer is harmless and returns success.

**List** — filter by text, status (`REQUESTED`, `ALLOCATED`, `DISPATCHED`, `PARTIALLY_RECEIVED`, `COMPLETED`, `CANCELLED`) and direction (incoming/outgoing) when viewing a single location.

### 3.7 Purchasing (`/purchases`, `/purchases/new`, `/purchases/[id]`)

Requires `purchase.view`; create `purchase.create`; receive goods `purchase.receive`; supplier payment `finance.payment`. `purchase.approve` exists in the permission catalogue but POs are created directly in `ORDERED` and there is no draft/approval step.

**Create purchase order** (`/purchases/new`) —

1. Choose a supplier (party with the Supplier role) and receiving location; optional expected date and notes.
2. Add 1–40 lines: design variant, quantity (1–500), estimated gross weight, estimated net weight, rate per gram, making type (Percent / Per gram / Flat) and value, wastage %, stone value per piece.
3. The screen shows estimated cost per piece and line total with GST. Saving creates `PO/<FY>/####` in status `ORDERED`. No stock moves yet.

**PO detail** (`/purchases/[id]`) — progress bars for receiving and payment, order lines, receipt history and posted pieces;

- **Receive goods** (`purchase.receive`, allowed while `ORDERED` or `PARTIALLY_RECEIVED`) — choose how many pieces to create per line (each received piece is a separate serialized piece), then enter for every piece: gross weight, net weight, stone weight, other deduction, optional rate override, optional making/stone/other cost overrides, hallmark no, HUID, certificate no, plus received date, supplier invoice no/date and notes. The server enforces:
  - `net > 0`, `stone ≥ 0`, `other ≥ 0`;
  - **gross = net + stone + other** (3 decimals);
  - gross **≤ 1.25 × the PO line's estimated gross weight**;
  - HUID (if entered) must be unique across all pieces.
  Each piece gets an item code `ITM-#####` and barcode `AUR#######`, enters `AVAILABLE` at the PO location via a `PURCHASE_RECEIPT` movement, updates received quantities and PO status (`PARTIALLY_RECEIVED` or `RECEIVED`), and creates `GRN/<LOCATION>/<FY>/####`.
- **Record payment** (`finance.payment`) — amount up to the PO balance, method, optional reference/date/notes. Creates `PAY/<FY>/####`, increments `amountPaid` and writes `SUPPLIER_PAID` audit.

### 3.8 Parties (`/parties`, `/parties/[id]`)

Requires `party.view`; adding/editing requires `party.manage`.

**Register** — search by name/phone/GSTIN/city etc.; filter by role (Customer / Dealer / Supplier); lists roles, contact, city/state, GSTIN, receivable and payable balances; 15 per page. Each party is one record that can hold any combination of Customer, Dealer and Supplier roles with their own profile terms:

- **Customer profile** — credit limit, credit days.
- **Dealer profile** — firm name, price tier (Standard / Preferred / Premier), dealer discount %, credit limit, credit days.
- **Supplier profile** — category, payment terms days.

**Add/edit party** — choose type Individual/Business, name, phone, email, GSTIN, PAN, address, city, state, pincode, notes, tick the roles you need and fill the corresponding terms. At least one role is required. A role cannot be removed while documents rely on its profile (invoices for Customer, sales orders for Dealer, purchase orders for Supplier). There is no delete action — historical documents point at the party record.

**Party detail** — profile, role badges, terms, receivable/payable, lifetime billed/purchased, credit utilisation for customers/dealers, and tabs/lists of invoices, wholesale orders, purchase orders and payments.

### 3.9 Finance (`/finance`)

Requires `finance.view`; recording payments requires `finance.payment`.

Three tabs:

- **Receivables** — open invoices of named parties with balance `grandTotal − amountPaid > 0.5`, aged into 0–30 / 31–60 / 61–90 / over 90 days, searchable by invoice/customer/phone/location, with **Record receipt** dialog on each row. (Note: this page's balance view ignores `creditTotal`; the invoice detail and payment guard account for credit notes.)
- **Payables** — purchase orders in `ORDERED`/`PARTIALLY_RECEIVED`/`RECEIVED` with `totalAmount − amountPaid > 0.5`, aged since order date, searchable by PO/supplier/location, with **Record payment** dialog.
- **Payments** — payment register filtered by type (`CUSTOMER_RECEIPT`, `SUPPLIER_PAYMENT`, `REFUND`; refunds are not produced by the current app), searchable by payment/party/reference/against, with month receipts and receivables/payables ageing summary.

### 3.10 Reports (`/reports`)

Requires `report.view`; **Export Excel** appears only with `report.export`; cost values appear only with `inventory.cost`. Pick a period with **From** / **To** (defaults to the last 30 days) and a tab:

| Tab | What it shows |
| --- | --- |
| **Sales register** | Non-cancelled invoices in the period: totals (invoices, subtotal, discounts, taxable, GST, invoice value, collected, outstanding, average ticket, returns count/value), by day, location, channel and metal, top designs, collections by mode, and the invoice register table. |
| **Stock & valuation** | Current position by location, bucket, category, metal lots, stone lots and reorder watchlist; cost columns only when `inventory.cost` is present. |
| **Receivables & payables** | Total receivables/payables, net position, period receipts/supplier payments/refunds, ageing buckets for both sides, payment mix by method, top debtors/creditors and payments table. |
| **GST summary** | Rate-wise summary (taxable, CGST, SGST, IGST, total tax, invoice value), HSN summary and supply register with recipient GSTIN and place of supply, built from snapshotted invoice lines. |

**Export Excel** downloads a formatted `.xlsx` workbook for the active tab, current period and current location scope via `GET /api/export/<tab>?from=…&to=…`. Files: `aurum-sales-register-…xlsx`, `aurum-stock-valuation-<to>.xlsx`, `aurum-receivables-payables-…xlsx`, `aurum-gst-summary-…xlsx`. The download respects the same permissions and location cookie as the page. **Print report** prints the on-screen report.

### 3.11 Settings (`/settings`)

Visible to users with any of `settings.manage`, `rates.manage`, `users.manage`, `category.manage`; otherwise redirected to `/dashboard?denied=1`.

- **Rate card & publish rate** (`rates.manage`) — tiles for Gold 22K, Gold 24K and Silver 925, the latest effective rate per metal/purity, a collapsible recent publication history, and the **Publish rate** dialog (metal, purity label, fineness 1–1000, rate per gram with up to 2 decimals, optional effective timestamp, optional source). Rates are append-only: the latest effective row wins for future pricing; already-issued invoices, wholesale orders and purchase orders keep their snapshotted rates.
- **Locations** — read-only table of the four locations with type (Warehouse/Branch), branch type, city/state, GSTIN, team count and status.
- **Team & roles** (`users.manage`) — read-only list of users (role, locations or "All locations", status) and role permission counts. Note: there is no user/role creation or editing action in the current build; accounts and role assignments come from bootstrap/database seeding.
- **Categories, HSN & GST** — every category with HSN code, GST %, design count and tax treatment.
- **Starter GST settings** — explains the starter defaults: **3% default GST** (CGST 1.5% + SGST 1.5% intra-state, IGST 3% inter-state), HSN `7113` for jewellery and `7114` for Silver Articles. These are starter defaults, not tax advice — confirm rates, HSN classifications and place-of-supply rules with a qualified tax advisor before issuing live invoices or filing returns.
- **Document sequences** (`settings.manage`) — the next number for each document sequence (when rows exist).
- **System rules** — short reminders of rate snapshots, location scoping, immutable ledger and no-negative-stock checks.

### 3.12 Audit trail (`/audit`)

Requires `audit.view`. Shows append-only audit entries newest first, 25 per page, filterable by free text (`q`), action, actor, entity type and date range. Each entry shows actor, action, timestamp, summary, entity link (when the record still exists), location and expandable JSON metadata.

Actions recorded by current workflows: `SIGNED_IN`, `RATE_PUBLISHED`, `STOCK_ADJUSTED`, `PARTY_CREATED`, `PARTY_UPDATED`, `PURCHASE_ORDER_CREATED`, `GOODS_RECEIPT_POSTED`, `SUPPLIER_PAID`, `SALE_CREATED`, `PAYMENT_RECEIVED`, `SALES_RETURN_CREATED`, `WHOLESALE_QUOTE_CREATED`, `WHOLESALE_ORDER_CONFIRMED`, `WHOLESALE_ORDER_CANCELLED`, `WHOLESALE_DISPATCHED`, `TRANSFER_REQUESTED`, `TRANSFER_APPROVED`, `TRANSFER_DISPATCHED`, `TRANSFER_RECEIVED`, `TRANSFER_CANCELLED`.

---

## 4. Status reference

### Invoices (`SalesInvoice.status`)

| Status | Meaning |
| --- | --- |
| `ISSUED` | Raised, nothing paid/credited yet |
| `PARTIALLY_PAID` | Some payment received (or credited) but not fully settled |
| `PAID` | `amountPaid + creditTotal ≥ grandTotal` |
| `CANCELLED` | Reserved in schema; no current action cancels an invoice (use a sales return) |

### Wholesale orders (`SalesOrder.status`)

| Status | Meaning |
| --- | --- |
| `QUOTATION` | Priced quotation; stock not reserved; expires at `validUntil` (default +7 days) |
| `CONFIRMED` | Approved; pieces reserved and counted in dealer exposure |
| `COMPLETED` | Dispatched and invoiced; pieces sold |
| `CANCELLED` | Quotation cancelled or confirmed order cancelled (released back to available) |

### Purchase orders (`PurchaseOrder.status`)

| Status | Meaning |
| --- | --- |
| `ORDERED` | Created; awaiting receipt (and payment) |
| `PARTIALLY_RECEIVED` | Some quantity received against lines |
| `RECEIVED` | Every ordered quantity received |
| `CANCELLED` / `DRAFT` | Present in schema but no current action creates or cancels these states |

### Stock transfers (`StockTransfer.status`)

| Status | Meaning |
| --- | --- |
| `REQUESTED` | Awaiting source approval; pieces still `AVAILABLE` at source |
| `ALLOCATED` | Approved; pieces `RESERVED` at source |
| `DISPATCHED` | In transit (`IN_TRANSIT` at source); awaiting destination receipt |
| `PARTIALLY_RECEIVED` | Some lines accepted/rejected; others still pending |
| `COMPLETED` | Every dispatched line accepted or rejected |
| `CANCELLED` | Cancelled before dispatch (reservation released if allocated) |

### Stock buckets (`StockBucket`) and piece lifecycle

Buckets: `AVAILABLE`, `RESERVED`, `IN_TRANSIT`, `QUARANTINE`, `DAMAGED`, `AT_REPAIR`, `WIP`. Only `AVAILABLE` pieces can be sold or requested on transfers/quotations; manual adjustments are limited to `AVAILABLE`, `QUARANTINE`, `DAMAGED`, `AT_REPAIR`.

Piece lifecycle statuses include `IN_STOCK` (sellable stock), `SOLD`, `RETURNED`, `SCRAPPED` (no current action scraps a piece). Returned-with-restock pieces become `IN_STOCK`; returned-to-quarantine pieces become `RETURNED`.

### Payment methods and types

Methods: Cash, UPI, Card, Bank transfer, Cheque. Payment types in schema: `CUSTOMER_RECEIPT` (receipts, written by POS and invoice receipts), `SUPPLIER_PAYMENT` (supplier payments), `REFUND` (unused). Payment status: `COMPLETED` on all posted payments.

---

## 5. Roles and permissions

Roles are seeded templates from `src/lib/permissions.ts` and enforced on the server for every page and action. The Settings page shows the current role list/grants (read-only in the current UI). The table lists each template's permission count and what it can do in practice.

| Role | Slug | Permissions | All-locations template | Can do |
| --- | --- | --- | --- | --- |
| Super Admin | `super_admin` | All 38 (`*`) | Yes | Everything, including setup/recovery |
| Owner / CEO | `owner` | All 38 (`*`) | Yes | Everything; approval authority across locations |
| Central Warehouse Manager | `warehouse_manager` | 17 | No | Dashboard, inventory (view/create/edit/adjust/cost/export), purchasing view + receive, all transfer views and steps (create/approve/dispatch/receive), parties view, reports view/export |
| Branch Manager | `branch_manager` | 31 | No | Dashboard, inventory view/create/edit/adjust/cost/export, purchase view/create/receive, transfers view/create/approve/receive, full POS + sales view/create/discount/return/export, full wholesale view/create/approve/dispatch, parties view/manage, finance view/payment, reports view/export, audit view |
| Inventory Manager | `inventory_manager` | 19 | Yes | Dashboard, inventory view/create/edit/adjust/cost/export, category.manage, purchase view/create/receive, all transfer steps, parties view, reports view/export |
| Retail Sales Executive | `retail_sales` | 7 | No | Dashboard, inventory view, POS, sales view/create, parties view/manage |
| Wholesale Sales Executive | `wholesale_sales` | 9 | No | Dashboard, inventory view, sales view, wholesale view/create, parties view/manage, finance view, reports view |
| Accountant | `accountant` | 15 | Yes | Dashboard, inventory view/cost/export, purchase view, sales view/export, wholesale view, parties view, finance view/payment/export, reports view/export, audit view |
| Purchase Manager | `purchase_manager` | 14 | Yes | Dashboard, inventory view/cost, purchase view/create/approve/receive, parties view/manage, transfers view/create, rates.manage, reports view/export |

Notes:

- A role's template `allLocations` flag is a seeding guide; actual all-location access is stored per user (`User.allLocations`). The bootstrap owner has `allLocations = true`.
- `purchase.approve` is granted to Branch Manager and Purchase Manager but is not consumed by any current action (POs are created `ORDERED`).
- Permission keys in full: `dashboard.view`, `inventory.view`, `inventory.create`, `inventory.edit`, `inventory.adjust`, `inventory.cost`, `inventory.export`, `category.manage`, `purchase.view`, `purchase.create`, `purchase.approve`, `purchase.receive`, `transfer.view`, `transfer.create`, `transfer.approve`, `transfer.dispatch`, `transfer.receive`, `pos.use`, `sales.view`, `sales.create`, `sales.discount`, `sales.return`, `sales.export`, `wholesale.view`, `wholesale.create`, `wholesale.approve`, `wholesale.dispatch`, `party.view`, `party.manage`, `finance.view`, `finance.payment`, `finance.export`, `report.view`, `report.export`, `settings.manage`, `users.manage`, `rates.manage`, `audit.view`.

---

## 6. Roles at a glance — who does what

| Task | Typical role(s) |
| --- | --- |
| Publish metal rates | Owner, Super Admin, Purchase Manager |
| Onboard supplier / dealer / customer | Owner, Branch Manager, Purchase Manager, Retail/Wholesale Executive (as granted) |
| Raise purchase order | Owner, Branch Manager, Inventory Manager, Purchase Manager |
| Receive goods into stock | Owner, Warehouse Manager, Branch Manager, Inventory Manager, Purchase Manager |
| Pay supplier | Owner, Branch Manager, Accountant |
| Sell at the retail counter | Owner, Branch Manager, Retail Sales Executive |
| Approve a discount | Any user with `sales.discount` (Owner, Branch Manager, Super Admin) |
| Record customer receipt | Owner, Branch Manager, Accountant |
| Process return / credit note | Owner, Branch Manager |
| Create wholesale quotation | Owner, Branch Manager, Wholesale Sales Executive |
| Confirm wholesale order | Owner, Branch Manager (`wholesale.approve`) |
| Dispatch wholesale order | Owner, Branch Manager |
| Request transfer | Owner, Warehouse Manager, Branch Manager, Inventory Manager, Purchase Manager |
| Approve / dispatch transfer | Owner, Warehouse Manager, Branch Manager, Inventory Manager |
| Receive transfer at destination | Owner, Warehouse Manager, Branch Manager, Inventory Manager (destination access) |
| Adjust stock bucket | Owner, Warehouse Manager, Branch Manager, Inventory Manager |
| Export reports | Owner, Warehouse Manager, Branch Manager, Inventory Manager, Accountant, Purchase Manager |
| View audit trail | Owner, Branch Manager, Accountant |

---

## 7. Common recipes from a clean workspace

### Recipe A — Receive your first stock and sell it (walk-in)

1. **Parties → Add party**: create a supplier (e.g. "Kundan & Sons Jewellers") with the **Supplier** role and payment terms.
2. **Purchasing → New PO**: choose the supplier and location `CW`, add the "Kundan Halo Ring" variant with quantity 1, weights, rate, making and wastage, save (`PO/…`).
3. **PO detail → Receive goods**: enter gross/net/stone weights that add up (gross = net + stone + other), HUID (unique), hallmark/certificate if available, submit. The piece is created as `ITM-00001`, barcode `AUR0000001`, in `AVAILABLE` at `CW`.
4. **Transfers → New transfer**: move the piece from `CW` to `JB`; approve at `CW`, dispatch, then receive at `JB` with **Accept**. The piece is now `AVAILABLE` at `JB`.
5. **Location switcher**: choose `JB`. **Point of Sale**: add the piece, keep Walk-in Customer, pay the full amount by UPI/Cash, submit. Invoice `INV/JB/…` opens.
6. **PO detail → Record payment**: pay the supplier fully or partially (`PAY/…`).

### Recipe B — Credit sale and collection

1. Create a **Customer** party with a credit limit/days if needed.
2. **POS**: select the customer, add pieces; enter a payment less than the total (or none for a zero-payment credit invoice). Submit. Invoice status is `PARTIALLY_PAID` or `ISSUED`, balance due remains.
3. **Invoices → open invoice → Record receipt** (or **Finance → Receivables**): record the balance or a partial amount. On full settlement the invoice becomes `PAID`.

### Recipe C — Return a sold piece

1. **Invoices → open the invoice → Create return** (`sales.return`).
2. Tick the piece(s), enter a reason, choose whether to restock.
3. Submit. A credit note `CN/…` is posted; the piece goes to `AVAILABLE` (restock) or `QUARANTINE` (no restock) at the invoice location; invoice `creditTotal` increases.

### Recipe D — Wholesale dealer order

1. Create a **Dealer** party with dealer discount %, credit limit and credit days.
2. **Wholesale → New quotation**: choose location, dealer and available pieces; save (`WS/…`, `QUOTATION`).
3. **Confirm order** (`wholesale.approve`): checks expiry, availability and credit limit (if limit > 0); pieces become `RESERVED`; status `CONFIRMED`.
4. **Dispatch & raise invoice** (`wholesale.dispatch`): creates wholesale invoice `INV/…`, pieces leave `RESERVED` to `SOLD`, order `COMPLETED`.
5. **Invoice → Record receipt** (or Finance): collect payment; wholesale receipts require `wholesale.view` in addition to `finance.payment`.

### Recipe E — Inter-branch transfer

1. **Transfers → New transfer**: source `CW`, destination `JB`, pick available pieces; save (`TR/…`, `REQUESTED`).
2. Source user: **Approve & allocate** (`ALLOCATED`; pieces `RESERVED`).
3. Source user: **Dispatch** (`DISPATCHED`; pieces `IN_TRANSIT`).
4. Destination user: **Receive transfer**, accept or reject each line. Accepted → `AVAILABLE` at `JB`; rejected → `QUARANTINE` at `JB`. When all lines are decided, status `COMPLETED`.

### Recipe F — Period reports and GST export

1. **Reports**: pick the period (defaults to last 30 days) and a tab (Sales / Stock & valuation / Receivables & payables / GST summary). Use the location switcher for a branch or consolidated view.
2. **Export Excel** (needs `report.export`) downloads the formatted workbook for the active tab and period. Cost columns require `inventory.cost`.

---

## 8. FAQ and troubleshooting

**Why don't I see a menu item?** Navigation and pages check your permission keys server-side. Ask an owner/administrator to review your role or use an account with the required permission. There is no in-app user editor yet.

**Why does POS show a branch I didn't pick?** POS must write to one concrete location. If the location switcher is on "All locations", POS (like the new-PO, new-quotation and new-transfer screens) uses your primary location, or your first allowed active location if no primary is set. Pick a branch in the top-bar switcher to work at a different location. If your account has no active location at all, POS shows a prompt to select one.

**Why was my discount rejected?** Any positive discount requires the `sales.discount` permission. The 5% `DISCOUNT_ALLOWANCE_PCT` constant in the code is for display/allowance wording only; it is not an automatic server-side allowance.

**Why can't I receive more weight than ordered?** The goods receipt rejects gross weight more than 25% above the PO line's estimated gross weight, and requires gross = net + stone + other. Revise the PO or check the weighing scale.

**Why is a piece not available to sell or transfer?** It may be `RESERVED` (confirmed wholesale order or allocated transfer), `IN_TRANSIT` (dispatched transfer), or in `QUARANTINE`/`DAMAGED`/`AT_REPAIR` after a return, rejection or adjustment. Use the piece passport to see its balances and movement history. Adjustments can move it back to `AVAILABLE` only from the four adjustable buckets, never out of `RESERVED` or `IN_TRANSIT`.

**Why is a wholesale quotation expired or unavailable at confirmation?** Quotations default to 7 days validity. After expiry you must create a fresh quotation so current rates apply. If a piece was sold or reserved by another document before confirmation, remove it and reprice.

**Why is my dealer over the credit limit?** Exposure = unpaid invoice balances + totals of confirmed but uninvoiced orders. Collect payment, cancel a confirmed order to release stock, or revise the order. A dealer credit limit of 0 disables the automatic limit check.

**Why is a HUID rejected?** HUIDs are unique across all pieces. The error names the existing piece that already holds it.

**How do returns affect invoice status?** A return adds to `creditTotal`. The invoice is `PAID` when `amountPaid + creditTotal ≥ grandTotal`; the outstanding collectible balance is `grandTotal − amountPaid − creditTotal`. Returns do not post cash refunds.

**Why do my Finance receivables and invoice detail balances sometimes differ after a return?** The Finance receivables page/list computes `grandTotal − amountPaid` (ignoring `creditTotal`), while the invoice detail, `invoiceBalance()` and the receipt guard subtract `creditTotal`. Treat the invoice detail as authoritative for collecting against a credited invoice.

**Where are lots created?** Bullion lots and stone lots exist as models/screens but no action creates or moves them in this build.

**Can I cancel an invoice or a dispatched transfer?** No. Invoices are credited through sales returns; dispatched/completed wholesale orders cannot be cancelled (use a return on the invoice); dispatched transfers cannot be cancelled — receive them or reject lines into quarantine at the destination.

**What are the report/GST defaults?** Reports default to the last 30 days. The starter GST rate is 3% (CGST 1.5% + SGST 1.5% or IGST 3%) with HSN 7113 (7114 for Silver Articles). These are starter defaults, not tax advice.

**Where do the login credentials come from?** `npm run db:bootstrap` creates the owner if missing (`owner@aurum.local` / `Aurum@2026` by default; override with `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD` on a fresh database). Re-running bootstrap never overwrites existing accounts.

---

## 9. Glossary

| Term | Meaning |
| --- | --- |
| **Serialized piece** | An individually tracked jewellery item (`StockObject` + `InventoryItem`) with item code `ITM-#####`, barcode, weights, hallmark/HUID and lifecycle status. |
| **Stock object** | The ledger-tracked holder of inventory (serialized piece, metal lot or stone lot). |
| **Bucket** | Where a stock object currently sits (`AVAILABLE`, `RESERVED`, `IN_TRANSIT`, `QUARANTINE`, `DAMAGED`, `AT_REPAIR`, `WIP`). |
| **Ledger / movement** | Append-only `StockMovement` + lines with signed quantity/weight deltas that update `StockBalance` projections in the same transaction. Balances are never edited directly. No bucket may go negative, and a serialized piece cannot sit in two states/locations at once. |
| **Lifecycle status** | Commercial state of a piece (`IN_STOCK`, `SOLD`, `RETURNED`, `SCRAPPED`), separate from the bucket. |
| **GRN** | Goods Receipt Note (`GRN/…`) that creates stock pieces from a purchase order. |
| **HUID** | Hallmark Unique Identification number; unique per piece when supplied. |
| **POS** | Point of Sale screen for retail counter billing at one location. |
| **Quotation / wholesale order** | `SalesOrder` (`WS/…`); reserved stock only after confirmation (`CONFIRMED`). |
| **Credit note / sales return** | `SalesReturn` (`CN/…`) crediting selected invoice lines; may restock to `AVAILABLE` or hold in `QUARANTINE`. |
| **Dealer discount** | Percentage on gross line value from the dealer profile, applied when a wholesale quotation is built. |
| **Dealer exposure** | Unpaid invoice balances + totals of `CONFIRMED` orders, compared to the dealer credit limit at confirmation when the limit is above zero. |
| **Snapshot** | Rates, making, wastage, discount, HSN and tax stored on a document line at posting time; later rate changes never reprice history. |
| **Financial year (FY)** | Indian financial year 1 April – 31 March, formatted `YY-YY` in document numbers. |
| **Location scope** | The active location (or consolidated "all locations" view) chosen in the switcher, enforced server-side for pages, actions and exports. |
| **Audit trail** | Append-only `AuditLog` written in the same transaction as each business change (sign-in is written separately). |

---

## 10. Legal / tax note

Aurum ships with **starter tax configuration**: 3% default GST on jewellery categories (CGST 1.5% + SGST 1.5% intra-state, IGST 3% inter-state), HSN `7113` for most categories and `7114` for Silver Articles. These values are sample defaults for demonstration and setup, not tax advice. Confirm applicable GST rates, HSN classifications, place-of-supply and invoicing rules with a qualified tax advisor before issuing live invoices or filing returns.
