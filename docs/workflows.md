# Workflows

This document describes every business workflow in Aurum end to end: who can do it, what is validated, what changes in the database, stock ledger and audit trail, and what can go wrong. It matches the code in `src/app/actions/*`, `src/services/*`, `src/lib/ledger.ts` and `prisma/bootstrap.ts`.

Related documents: [Architecture](./architecture.md) · [Plan](./plan.md) · [API](./api.md) · [Payloads & Responses](./payloads.md) · [User Guide](./user-guide.md)

---

## 1. How to read a workflow

Each workflow lists:

- **Actor / permission** — the server-enforced permission key (see [Permissions and roles](./user-guide.md#5-roles-and-permissions)).
- **Preconditions** — checks made before anything is written.
- **Transactional steps** — what is created/updated inside one PostgreSQL transaction.
- **Ledger effect** — `StockMovement` type and signed `StockBalance` changes. If no ledger effect is listed, stock did not move.
- **Audit** — the `AuditLog.action` written in the same transaction.
- **Returns / errors** — the success payload and notable failure messages.

Errors are surfaced through `guard()` as `{ ok: false, error }`; a failed transaction rolls back documents, sequences, balances and audit together. Business dates supplied by forms are `YYYY-MM-DD` and parsed at local noon to avoid timezone drift.

### Document-number quick reference

| Document | Format | Example |
| --- | --- | --- |
| Retail / wholesale tax invoice | `INV/{LOCATION_CODE}/{FY}/NNNN` | `INV/JB/26-27/0001` |
| Wholesale quotation / order | `WS/{FY}/NNNN` | `WS/26-27/0001` |
| Purchase order | `PO/{FY}/NNNN` | `PO/26-27/0001` |
| Goods receipt note | `GRN/{LOCATION_CODE}/{FY}/NNNN` | `GRN/JB/26-27/0001` |
| Stock transfer | `TR/{FY}/NNNN` | `TR/26-27/0001` |
| Customer receipt | `RCPT/{FY}/NNNN` | `RCPT/26-27/0001` |
| Supplier payment | `PAY/{FY}/NNNN` | `PAY/26-27/0001` |
| Sales return / credit note | `CN/{FY}/NNNN` | `CN/26-27/0001` |
| Stock movement | `MV-NNNNNN` | `MV-000001` |
| Piece item code | `ITM-NNNNN` | `ITM-00001` |
| Piece barcode | `AURNNNNNNN` | `AUR0000001` |

`FY` is the Indian financial year `YY-YY` (1 April – 31 March). Numbers are allocated inside the posting transaction, so a rolled-back transaction does not consume a number and cancelled documents never release their number.

---

## 2. Bootstrap and first-run workflow

**Actor:** operator with shell access. **Permission:** none (database bootstrap).

```
Empty PostgreSQL database
        │  npm run db:push        (Prisma schema sync)
        ▼
   schema present
        │  npm run db:bootstrap   (prisma/bootstrap.ts — idempotent)
        ▼
  permissions (38) + roles (9) + grants
  4 locations (CW primary, JB, MUM, AHM)
  8 categories + 19 designs + 19 variants
  4 opening metal rates (only if MetalRate is empty)
  owner account (only if OWNER_EMAIL not present)
  "Walk-in Customer" party (only if missing)
```

Bootstrap details:

1. **Access** — upserts all 38 permissions and 9 role templates from `src/lib/permissions.ts`; role permission grants are added with `skipDuplicates`, so re-running adds missing grants without deleting extra ones. Role names/descriptions are synchronised.
2. **Locations** — upserts the four starter locations from `prisma/catalog.ts` and marks `CW` primary.
3. **Catalogue** — upserts 8 categories (starter GST 3%, HSN `7113`; "Silver Articles" uses `7114`), 19 designs and 19 variants (one variant per design).
4. **Opening rates** — inserts the four opening `MetalRate` rows only if the table is empty; existing rates are never overwritten.
5. **Owner** — creates a user with role `owner`, `allLocations = true`, assigned to all four locations, only when `OWNER_EMAIL` (default `owner@aurum.local`) does not exist. Password default `Aurum@2026` (override with `OWNER_PASSWORD` on a fresh database). Existing accounts and passwords are never overwritten.
6. **Walk-in Customer** — creates the system `Party` named `Walk-in Customer` if missing. POS falls back to this record; deleting it causes a runtime error with instructions to re-run bootstrap.

**Clean result:** 38 permissions, 9 roles, 1 owner, 4 locations, 8 categories, 19 designs, 19 variants, 4 opening rates, 1 system party, **0** stock objects/pieces/lots, **0** invoices, **0** orders, **0** transfers, **0** purchase orders, **0** payments.

No stock or trade documents are created by bootstrap. Every stock piece enters through a goods receipt (or a future opening-stock flow, not yet implemented). The `MetalLot`/`StoneLot` models exist and reports read them, but no action currently creates or moves lots.

---

## 3. Sign-in, session and location switching

### 3.1 Login (`loginAction`)

1. Browser submits `FormData` fields `email`, `password`, optional `next` to `loginAction(prevState, formData)`.
2. Server validates with Zod: valid email (trimmed, lower-cased), non-empty password.
3. **Throttle** — in-memory per-email counter; after 8 failed attempts within a 60-second window the next attempt returns `"Too many attempts. Wait a minute and try again."` until the window resets. Counter resets on successful login and on process restart.
4. User is looked up by normalised email; password verified with Argon2id (`verifyPassword` returns `false` on malformed hashes rather than throwing).
5. Wrong email/password → `"That email and password don’t match. Check them and try again."`; `User.status !== "ACTIVE"` → `"This account has been suspended. Speak to your administrator."`
6. Success:
   - Creates a `Session` row with a SHA-256 hash of a random 32-byte token; expiry = 7 days. Raw token is set in cookie `aurum_session` (HttpOnly, SameSite=Lax, Secure in production, path `/`).
   - Deletes that user's expired sessions.
   - Deletes the location cookie `aurum_location` so location resolution starts fresh.
   - Writes `AuditLog` action `SIGNED_IN` for the user (outside a transaction).
   - Redirects to `next` only if it starts with `/` and not `//`; otherwise `/dashboard`.
   - Returns `LoginState { error?, email? }` only on failure; success exits via redirect.

### 3.2 Session resolution

`getSessionUser()` runs once per request (`React.cache`): reads `aurum_session` cookie, hashes it, loads `Session` with user, role permissions and active locations. Session is rejected if missing, expired or user status not `ACTIVE`. Plain `SessionUser.permissions` is the flattened list from the user's single role.

### 3.3 Location selection (`switchLocationAction`)

- `"all"` is accepted only for users with `allLocations = true`; otherwise `{ ok: false, error: "You do not have access to all locations." }`.
- A location id must be among the user's allowed active locations; otherwise `"You do not have access to that location."`.
- Writes cookie `aurum_location` (non-HttpOnly, SameSite=Lax, 1 year) to `"all"` or the location id. No redirect happens in the action; the client calls `router.refresh()`.
- Resolution when rendering (`getActiveLocation` with `allowAll: true`): if `allLocations` and cookie missing/`"all"` → consolidated `"all"` view; if cookie is an allowed location id → that location; otherwise falls back to the user's primary allowed location, else the first allowed location. If the user has no active location, an error is thrown.
- Operational screens that need one concrete location (POS, mutations) use `getActiveLocation(user, { allowAll: false })`/`requireActiveLocation(user)`, ignoring `"all"` and falling back the same way.

**Consolidated view:** pages that support `"all"` query across every active location the user can access; header/sidebar badges aggregate accordingly. Forms that write stock or documents always target a concrete location (passed in input or resolved active location).

### 3.4 Logout (`logoutAction`)

Deletes the current session row (if resolvable) and the `aurum_session` cookie, then redirects to `/login`.

---

## 4. Metal rate publication

**Action:** `publishRateAction` · **Permission:** `rates.manage` · **UI:** Settings → Publish rate.

1. Validate: metal in `GOLD | SILVER | PLATINUM`; purity label 1–16 chars; fineness integer 1–1000; `ratePerGram` decimal string matching `^\d{1,9}(\.\d{1,2})?$` and > 0; optional `effectiveFrom` string (parsed by `new Date(...)`) constrained to years 2000–2100; optional `source` max 60 chars, default `"Manual"`.
2. Insert a new `MetalRate` row (`effectiveFrom` = supplied timestamp or now). Rates are append-only; no update/delete.
3. Write audit action `RATE_PUBLISHED` with label, fineness, rate, effective timestamp and source.
4. Revalidate `/settings` and `/dashboard`.

**Pricing effect:** documents price using the latest rate row for the piece's `(metalType, purity)` ordered by `effectiveFrom desc, createdAt desc`. There is no `effectiveFrom <= now` predicate in the sales lookup, so any row with the greatest effective timestamp wins; the Settings page's current-rate snapshot filters to `effectiveFrom <= now`, but the rate card history shows recent rows. Existing invoices, orders and PO lines keep their snapshotted `metalRate` and are never repriced. Publishing a rate for a purity that has no stock yet is allowed.

**No ledger or stock effect. No schema for rate expiry; a rate remains "latest" until a newer one is published.**

---

## 5. Party onboarding and role changes

**Actions:** `createPartyAction`, `updatePartyAction` · **Permission:** `party.manage`.

### 5.1 Create party

1. Validate `PartyFormValues` (see [Payloads](./payloads.md#5-party-payloads)): at least one of customer/dealer/supplier must be true; name required; optional contact/GST/PAN/address; role-specific terms default to 0.
2. In one transaction: create `Party`, then create profile rows only for selected roles:
   - Customer → `CustomerProfile { creditLimit, creditDays }`
   - Dealer → `DealerProfile { firmName, priceTier, discountPct, creditLimit, creditDays }`
   - Supplier → `SupplierProfile { category, paymentTermsDays }`
3. Write audit `PARTY_CREATED` with roles and city.
4. Return `{ id, name }`. Revalidate `/parties`, `/finance`, `/dashboard`.

A single party can hold all three roles; there is no separate "customer table" or "supplier table". The "Walk-in Customer" system party exists without profiles; POS handles it specially.

### 5.2 Update party / remove a role

1. Load existing party with profiles and document counts (invoices, sales orders, purchase orders). Missing party → error.
2. **Role removal guard** — if a profile exists and its role checkbox is turned off:
   - Customer with `invoices > 0` → `"The Customer role cannot be removed — N invoice(s) are on record for this party."`
   - Dealer with `salesOrders > 0` → dealer equivalent error.
   - Supplier with `purchaseOrders > 0` → supplier equivalent error.
3. Update party contact/details; upsert selected profiles; delete profiles for deselected roles that passed the guard.
4. Write audit `PARTY_UPDATED`; return `{ id }`.

There is no delete-party action. Historical documents reference the party id; deleting a party is not supported by the UI/actions.

**No ledger effect.**

---

## 6. Purchase-to-stock workflow

```
PO (ORDERED) ──GRN posted──► PARTIALLY_RECEIVED ──all lines received──► RECEIVED
     │                              │
     └──────────────────────────────┴──► supplier payments (PAY/…) reduce payable
```

### 6.1 Create purchase order (`createPurchaseOrderAction` → `createPurchaseOrder`)

**Permission:** `purchase.create`. **Location access:** required for `locationId`.

1. Supplier must exist and have a `SupplierProfile` (`"Select a supplier. Add a supplier profile to the party first."`).
2. At least 1 line, max 40; each line: variant exists; quantity integer 1–500; estimated weights are decimal strings with up to 3 decimals; net weight > 0 and gross ≥ net; making type `PERCENT | PER_GRAM | FLAT`; `wastagePct` non-negative decimal matching up to 3 digits before decimal and 2 after; money fields match up to 10 digits / 2 decimals.
3. **Unit purchase value** per piece (`unitPurchaseValue`):
   - `metal = round2(estimatedNetWeight × ratePerGram)`
   - `wastage = round2(metal × wastagePct / 100)`
   - `making = PERCENT ? round2(metal × makingValue / 100) : PER_GRAM ? round2(estimatedNetWeight × makingValue) : round2(makingValue)`
   - `stone = round2(stoneValuePerPiece)`
   - `unitTotal = round2(metal + wastage + making + stone)`
   - `lineTotal = round2(unitTotal × quantity)`
   - `lineTax = round2(lineTotal × category.gstRate / 100)`
4. Accumulate `subtotal = Σ lineTotal`, `taxAmount = Σ lineTax`, `totalAmount = round2(subtotal + taxAmount)`.
5. Allocate `PO/{FY}/####`; create `PurchaseOrder` with status `ORDERED`, supplier, receiving location, expected date, notes and snapshot lines (`description`, purity, fineness, making/wastage, stone value, line total; HSN/GST category is on the variant's design/category at receipt/time).
6. Write audit `PURCHASE_ORDER_CREATED`. Return `{ id, orderNo }`.

**No stock movement and no ledger entries.** No `DRAFT` state and no separate approval step in the current implementation: POs are created `ORDERED` directly (`purchase.approve` exists but is unused).

### 6.2 Post goods receipt (`postGoodsReceiptAction` → `postGoodsReceipt`)

**Permission:** `purchase.receive` (checked by action and re-checked in service). **Location access:** PO's location.

1. Lock the `PurchaseOrder` row `FOR UPDATE` to serialise concurrent receipts.
2. PO status must be `ORDERED` or `PARTIALLY_RECEIVED`; otherwise `"Purchase order … cannot receive stock in its current state."`
3. Allocate `GRN/{LOC_CODE}/{FY}/####`; create `GoodsReceipt` status `POSTED`, received date (supplied or now), optional supplier invoice no/date, notes, posted-by/at.
4. For each input line (each becomes exactly **one** serialized piece):
   - Must belong to this PO; remaining quantity on that PO line (`quantity − receivedQty` so far) must be ≥ 1. The loop decrements remaining per created piece.
   - Weights rounded to 3 dp. Validation:
     - net > 0;
     - stone ≥ 0 and other deduction ≥ 0;
     - **gross = net + stone + other** exactly (3 dp) — otherwise error showing both totals;
     - **gross ≤ 1.25 × PO line `estimatedGrossWeight`** — otherwise `"Received gross weight is more than 25% above the ordered estimate. Revise the purchase order or check the weighing scale."`
   - **Cost split** (2 dp):
     - `rate = input.ratePerGram ?? poLine.ratePerGram`
     - `metalCost = round2(net × rate)`
     - `wastageCost = round2(metalCost × poLine.wastagePct / 100)`
     - `defaultMaking = PERCENT ? round2(metalCost × poLine.makingValue / 100) : PER_GRAM ? round2(net × poLine.makingValue) : round2(poLine.makingValue)`
     - `makingCost = round2(input.makingCost ?? defaultMaking)`
     - `stoneCost = round2(input.stoneCost ?? poLine.stoneValuePerPiece)`
     - `otherCost = round2(input.otherCost ?? 0)`
     - `costPurchase = round2(metalCost + wastageCost)`
     - `totalCost = round2(costPurchase + makingCost + stoneCost + otherCost)`
   - HUID (if supplied) must not already exist on another item → error naming the existing item code.
   - Allocate item code `ITM-#####` and barcode `AUR#######`.
   - Create `StockObject { kind: PIECE }` + nested `InventoryItem` (`lifecycleStatus = IN_STOCK`, weights, stone value, hallmark/HUID/certificate, imageKey from variant design, costs, `acquiredAt = receivedDate`).
   - Create `GoodsReceiptLine` linking PO line, variant, created item, weights, rate, costs, hallmark/HUID/certificate and `lineTotal = totalCost`.
   - Track counts per PO line.
5. **Ledger:** post one `PURCHASE_RECEIPT` movement with one line per created piece: `+1` quantity to `AVAILABLE` at the PO's location. Audit metadata records item codes.
6. Increment `PurchaseOrderLine.receivedQty` by created count per line.
7. Recompute PO status from lines: all `receivedQty >= quantity` → `RECEIVED`; any received → `PARTIALLY_RECEIVED`; else `ORDERED`.
8. Write audit `GOODS_RECEIPT_POSTED`. Return `{ id, grnNo, itemsCreated }`. Revalidate PO detail/list/inventory/dashboard.

**Partial receipts are allowed** across one or more GRNs until every ordered quantity is received. GRNs cannot be cancelled in the current build (enum `CANCELLED` exists but is unused); posted receipts are immutable.

### 6.3 Pay supplier (`recordSupplierPaymentAction` → `recordPayment`)

**Permission:** `finance.payment`. **Location access:** PO location.

1. Validate amount > 0 (money string with up to 2 decimals), method in `CASH | UPI | CARD | BANK_TRANSFER | CHEQUE`, optional reference/date/notes.
2. Load PO. Status `DRAFT`/`CANCELLED` not payable; `outstanding = round2(totalAmount − amountPaid)` must be > 0; amount ≤ outstanding (`"Payment exceeds the supplier balance of ₹…"`).
3. Allocate `PAY/{FY}/####`; insert `Payment { type: SUPPLIER_PAYMENT, partyId: supplierId, locationId: po.locationId, purchaseOrderId, amount, method, paymentDate, status: COMPLETED }`.
4. Increment `PurchaseOrder.amountPaid` by amount.
5. Write audit `SUPPLIER_PAID`. Return `{ id, paymentNo }`.

Payments are not tied to a specific GRN or line; they reduce the PO balance. There is no payment void/refund action yet. Finance page flags payables with remaining balance > 0.5.

---

## 7. Retail POS workflow

**Action:** `createRetailInvoiceAction` → `createRetailInvoice`. **Permission:** `pos.use`. **Location:** `requireActiveLocation(user)` (must resolve to a single active location).

```
Available piece at counter ──► price with latest rate + making + wastage + stones + GST
        │                        │
        │                        └─ discount only with sales.discount (per line, ≤ grossValue)
        ▼
  Walk-in: payments must equal grand total
  Customer: may pay part (balance stays due) / full
        │
        ▼
  Invoice ISSUED / PARTIALLY_PAID / PAID
  Stock: SALE −1 AVAILABLE; lifecycle SOLD; payment rows RCPT/…
```

### 7.1 Validation and pricing

1. Input: optional `partyId`, optional `customerName`/`customerPhone`, 1–30 lines `{ stockObjectId, discount? }`, up to 6 payments `{ method, amount, reference? }`, notes ≤ 500.
2. At least one line; duplicate pieces rejected (`"The same piece appears twice on this bill."`).
3. Discount is a string matching a non-negative money amount. If `discount > 0` the service requires `can(user, "sales.discount")`; without it: `"You do not have permission to grant discounts. Ask a branch manager to approve this sale."`. **Note:** the constant `DISCOUNT_ALLOWANCE_PCT = 5` exists in `src/lib/permissions.ts` but the current service rejects *any* positive discount without `sales.discount`; it is not an automatic allowance. UI hides discount inputs without the permission.
4. Customer:
   - If `partyId` provided, load party; otherwise load the system Walk-in Customer party (missing → error asking to run bootstrap).
   - `isWalkIn = !partyId || party.name === "Walk-in Customer"`. Walk-in sales use the Walk-in party record and default name `"Walk-in Customer"`; `customerName`/`customerPhone` can override display fields but do not change customer identity or credit rules.
5. **Inter-state determination:** `interState = Boolean(party.gstin && party.state && location.state && party.state.trim().toLowerCase() !== location.state.trim().toLowerCase())`. A party without a GSTIN is always treated intra-state (CGST+SGST), even if its state differs. Place of supply is stored as `party.state ?? location.state`.
6. For each line:
   - Piece must be a serialized `InventoryItem` (`"Only serialized jewellery pieces can be sold from this screen."`) with `AVAILABLE` quantity > 0 at this location; otherwise error naming item/design.
   - Latest `MetalRate` for `(item.metalType, item.purity)` is required; missing → `"No {METAL} {PURITY} rate is configured. Add it in Settings before selling."`
   - Price is computed server-side with `computePricing` using item net weight × latest rate, variant making type/value, wastage %, item `stoneValue`, other charges 0, category `gstRate`, line discount and inter-state flag. See [Pricing engine](./architecture.md#10-pricing-engine).
7. Totals via `computeInvoiceTotals`: line rounded amounts summed; `grandTotal` rounded to whole rupee `HALF_UP`; `roundOff = grandTotal − sum(lineTotal)`.

### 7.2 Payment rules

1. Service parses each payment amount; removes zero-amount rows (POS starts with an empty second payment row). Negative amounts are rejected.
2. `paid = Σ non-zero payment amounts`.
3. `paid > grandTotal` → `"Payments exceed the invoice total."`
4. **Walk-in must be paid in full:** `isWalkIn && paid != grandTotal` → `"Walk-in sales must be paid in full. Select a customer to record a credit sale."` (Under-payment or zero payment both fail.)
5. Named customer may under-pay (credit balance) or pay in full; over-payment still fails. There is no tendered/change flow server-side; `changeDue` is returned as `paid − grand` but since over-payment is rejected it is `"0.00"` on success.

### 7.3 Posting

1. Allocate invoice number `INV/{location.code}/{FY}/####`.
2. Create `SalesInvoice` (`channel = RETAIL`, `status = settlementStatus(grand, paid, 0)` → `PAID` if `paid ≥ grand`, else `PARTIALLY_PAID` if `paid > 0`, else `ISSUED`; `businessDate = now`; `placeOfSupply`; totals; `amountPaid`; notes) with snapshot lines (`description`, weights, purity/fineness, metal type, `metalRate`, metal/making/wastage/stone/other values, discount, taxable value, CGST/SGST/IGST rates and amounts, `lineTotal`, `costBasis = item.totalCost`, HSN).
3. **Ledger:** one `SALE` movement with `−1` from `AVAILABLE` at this location for each priced piece. The ledger's serialized-piece invariant means each piece remains in exactly one location/bucket (or `0` once sold).
4. Set each item `lifecycleStatus = SOLD`.
5. For each non-zero payment row: allocate `RCPT/{FY}/####`; insert `Payment { type: CUSTOMER_RECEIPT, partyId, locationId, invoiceId, amount, method, reference, status: COMPLETED }`. (`createRetailInvoice` writes only the `SALE_CREATED` audit entry; additional receipts recorded later on the invoice write `PAYMENT_RECEIVED`.)
6. Write audit `SALE_CREATED` with invoice no, grand total and piece count.
7. Return `{ id, invoiceNo, grandTotal, changeDue }`. POS redirects to `/invoices/{id}?created=1`.

**Important:** a retail invoice is created fully paid/partially paid according to payment rows supplied in the same action; no separate receipt action is called inside POS. The invoice's `amountPaid` equals the sum of created receipt rows.

---

## 8. Invoice receipts, sales returns and invoice status

### 8.1 Invoice settlement state

`invoiceBalance(invoice) = round2(grandTotal − amountPaid − creditTotal)`. `settlementStatus(grand, paid, credit)`:

| Condition | Status |
| --- | --- |
| `paid + credit >= grand` | `PAID` |
| `paid > 0` (and not fully settled) | `PARTIALLY_PAID` |
| otherwise | `ISSUED` |

`creditTotal` increases only through sales returns; it represents value credited back, not cash refunded. **Outstanding balance** shown/used for collection is `grand − amountPaid − creditTotal`. In some pages (e.g. finance receivables) the balance calculation only subtracts `amountPaid`; confirm the screen definition from its query when reconciling — the authoritative payment guard in `recordPayment` uses all three fields.

### 8.2 Record invoice receipt (`recordInvoiceReceiptAction` → `recordPayment`)

**Permission:** `finance.payment`; for wholesale invoices (`channel = WHOLESALE`) also requires `wholesale.view` (`"You do not have permission to record wholesale receipts."`). **Location access:** the invoice's location.

1. Validate invoice id, amount > 0, method, optional reference/date/notes.
2. Load invoice; missing → `"Invoice not found."`; cancelled → `"This invoice is cancelled."`
3. `balance = invoiceBalance(invoice)` must be > 0 (`"This invoice has no outstanding balance."`); amount ≤ balance (`"Payment exceeds the outstanding balance of ₹…"`); `partyId` must exist.
4. Allocate `RCPT/{FY}/####`; insert `Payment { type: CUSTOMER_RECEIPT, partyId, locationId: invoice.locationId, invoiceId, amount, method, paymentDate, status: COMPLETED }`.
5. Update invoice `amountPaid += amount`; recompute status using `settlementStatus(grand, newPaid, creditTotal)`.
6. Write audit `PAYMENT_RECEIVED`. Return `{ id, paymentNo }`.

### 8.3 Sales return / credit note (`createSalesReturnAction` → `createSalesReturn`)

**Permission:** `sales.return`. **Location access:** invoice location. Eligible for any non-cancelled invoice (retail or wholesale dispatch invoice).

1. Input: `invoiceId`, non-empty `invoiceLineIds`, boolean `restock`, optional reason ≤ 500.
2. Load invoice with lines and existing returns; cancelled invoice rejected (`"This invoice is cancelled."`).
3. Build set of invoice lines already returned in prior returns; for each selected line:
   - must belong to the invoice;
   - must not already be returned (`alreadyReturned` set or `returnedQty >= quantity`) → `"“…” has already been returned."`. Each invoice line quantity is 1, so a piece can be returned once.
4. `total = Σ selected line.lineTotal` (the line total including GST and after discount). `remainingCredit = grandTotal − creditTotal`; if `total > remainingCredit` → `"Return value exceeds the creditable balance on this invoice."`
5. Allocate credit note number `CN/{FY}/####`; create `SalesReturn` (invoiceId, locationId, reason, totalAmount, restock, createdBy) with `SalesReturnLine` per selected line (invoiceLineId, stockObjectId, quantity 1, amount = lineTotal).
6. **Ledger:** one `SALES_RETURN` movement; per returned piece `+1` into:
   - `AVAILABLE` at the invoice location if `restock = true` (inspected, sellable again);
   - `QUARANTINE` at the invoice location if `restock = false` (held, not sellable).
7. Increment each invoice line `returnedQty += 1`. Set each item `lifecycleStatus = IN_STOCK` if restocked, else `RETURNED`.
8. Update invoice: `creditTotal += total`; `status = settlementStatus(grandTotal, amountPaid, newCreditTotal)`.
9. Write audit `SALES_RETURN_CREATED`. Return `{ id, returnNo, total }`.

**No cash refund is posted** and `PaymentType.REFUND` is unused in current actions. A return reduces the amount still collectible through `creditTotal`; if the customer had already paid in full, the invoice status becomes `PAID` (credit makes paid+credit ≥ grand) and the credit is a book credit note, not an automatic payment out. Returns do not reverse whole invoices and there is no invoice cancellation action (the `CANCELLED` enum state is unused by current actions).

---

## 9. Wholesale quotation-to-dispatch workflow

```
QUOTATION ──confirm (reserve pieces)──► CONFIRMED ──dispatch (invoice + consume reserved)──► COMPLETED
    │                                      │
    └──cancel──► CANCELLED                 └──cancel (release reservation)──► CANCELLED
```

Stock is **not** reserved while a quotation is open. Only confirmation moves pieces `AVAILABLE → RESERVED`.

### 9.1 Create quotation (`createWholesaleOrderAction` → `createWholesaleOrder`)

**Permission:** `wholesale.create`. **Location access:** `locationId`.

1. Input: `locationId`, `partyId`, 1–60 unique `stockObjectIds`, optional `validUntil`, `expectedDeliveryDate`, `notes` ≤ 500.
2. Party must exist and have a `DealerProfile`; otherwise `"Dealer not found."` or `"Select a dealer to create a wholesale quotation. Convert the party to a dealer first."`
3. Each piece must be serialized and `AVAILABLE` at the location. Latest rate required for its metal/purity.
4. **Dealer pricing per line:**
   - Base price = `computePricing` at latest rate, no discount, with inter-state rule (`party.gstin` present and party state differs from location state).
   - `dealerDiscount = round2(base.grossValue × dealerProfile.discountPct / 100)`.
   - Final price = `computePricing` with that discount amount, same inputs and inter-state flag (discount cannot exceed gross because dealer discount % ≤ 100).
5. Totals via `computeInvoiceTotals`.
6. Allocate `WS/{FY}/####`; create `SalesOrder` (`channel = WHOLESALE`, `status = QUOTATION`, `validUntil = supplied or now + 7 days`, `expectedDeliveryDate`, `paymentTermsDays = dealerProfile.creditDays`, totals, notes) with snapshot lines (same fields as invoice lines minus returnedQty; `costBasis = item.totalCost`).
7. Write audit `WHOLESALE_QUOTE_CREATED`. Return `{ id, orderNo }`.

**No ledger movement; no reservation; quotation can expire.**

### 9.2 Confirm order (`confirmWholesaleOrderAction` → `confirmWholesaleOrder`)

**Permission:** `wholesale.approve`. **Location access:** order's location.

1. Load order with party/dealer profile, location, lines. Status must be `QUOTATION` (`"Only a quotation can be confirmed."`).
2. Expiry: if `validUntil` is set and earlier than now → `"This quotation has expired. Create a fresh quotation so the customer gets current metal rates."` No reprice occurs; expired quotes must be re-quoted.
3. Dealer profile must still exist (`"The party no longer has a dealer profile."`). **Dealer discount is not recalculated** at confirmation; line prices remain as snapshotted at quotation time.
4. **Credit limit check** — only if `dealerProfile.creditLimit > 0`:
   - `dealerExposure(tx, partyId)` returns:
     - `unpaid` = Σ `invoiceBalance(invoice)` across all non-cancelled invoices for the party (`grandTotal − amountPaid − creditTotal`);
     - `openOrders` = Σ `grandTotal` of orders for the party with status `CONFIRMED` (unbilled reservations);
     - `total = unpaid + openOrders`.
   - `projected = exposure.total + order.grandTotal`; if `projected > creditLimit`, reject with message including overage, current exposure and limit.
   - A credit limit of 0 means "no enforced limit" in this check (the UI treats it as no limit / payment on dispatch). Quotations still do not reserve stock.
5. Availability re-validation: every quoted piece must still exist and have `AVAILABLE` quantity > 0 at the order location; otherwise error naming the item code and asking to remove/reprice.
6. **Ledger:** one `TRANSFER_RESERVE` movement with per-piece internal lines at the order location: `−1 AVAILABLE`, `+1 RESERVED`.
7. Update order `status = CONFIRMED`, `approvedById`, `approvedAt`.
8. Write audit `WHOLESALE_ORDER_CONFIRMED`. Return `{ id, orderNo }`.

The reserved pieces count toward dealer exposure as confirmed orders until invoiced; once dispatched/invoiced they count as unpaid invoice balance instead.

### 9.3 Cancel order (`cancelWholesaleOrderAction` → `cancelWholesaleOrder`)

**Permission:** `wholesale.create`. **Location access:** order location.

- If status is `QUOTATION`: update status to `CANCELLED`; return `{ id }`. **No ledger movement; no audit entry is written in this branch in current code.**
- If status is `CONFIRMED`: post `TRANSFER_RELEASE` movement at order location (`−1 RESERVED`, `+1 AVAILABLE`) for every line; update status `CANCELLED`; write audit `WHOLESALE_ORDER_CANCELLED`; return `{ id }`.
- Any other status (including `COMPLETED`, `CANCELLED`): throw `"A dispatched or completed order cannot be cancelled. Use a sales return instead."`

### 9.4 Dispatch order / raise invoice (`dispatchWholesaleOrderAction` → `dispatchWholesaleOrder`)

**Permission:** `wholesale.dispatch`. **Location access:** order location.

1. Load order with party, location, lines. Status must be `CONFIRMED` (`"Confirm the order before dispatching it."`).
2. Every line must still have `RESERVED` quantity ≥ 1 at the order location; otherwise `"A reserved piece is missing from this location. Re-check the order before dispatching."`
3. Allocate invoice `INV/{location.code}/{FY}/####`. **Due date** = `now + paymentTermsDays × 24h`; it is appended in the invoice `notes` (“Payment due …”) rather than stored as a separate column.
4. Create `SalesInvoice` (`channel = WHOLESALE`, `status = ISSUED`, `partyId`, `salesOrderId = order.id`, location, `businessDate = now`, totals copied from order, `amountPaid = 0`, `placeOfSupply = party.state ?? location.state`) with snapshot lines copied from order lines (rates, values, CGST/SGST/IGST, discount, costBasis, HSN). **No reprice**.
5. **Ledger:** one `SALE` movement consuming `−1` from `RESERVED` at the order location per piece.
6. Set items `lifecycleStatus = SOLD`; update order `status = COMPLETED`, `completedAt = now`.
7. Write audit `WHOLESALE_DISPATCHED` with entity `SalesInvoice` (invoice id) and summary mentioning order no/invoice no.
8. Return `{ invoiceId, invoiceNo }`. Invoice starts unpaid (`ISSUED`); receipts are recorded later through `recordInvoiceReceiptAction` (either from the invoice page or Finance).

**Partial dispatch is not implemented** — every confirmed order dispatches all lines in one invoice and becomes `COMPLETED`. Wholesale invoice cancellations use sales returns, not order cancellation.

---

## 10. Stock transfer workflow

```
REQUESTED ──approve/allocate (reserve at source)──► ALLOCATED ──dispatch──► DISPATCHED
    │                                                   │                         │
    │cancel                                             │cancel (release)         ├─receive some─► PARTIALLY_RECEIVED
    ▼                                                   ▼                         │                    │
CANCELLED                                           CANCELLED                     └─receive all──► COMPLETED ◄┘
```

Locations: source (`fromLocationId`) and destination (`toLocationId`). Both must be active and different. Stock only becomes destination stock when received.

### 10.1 Request transfer (`createTransferAction` → `createTransfer`)

**Permission:** `transfer.create`. **Location access:** at least one of source or destination (access to either is sufficient to create; source approval/dispatch and destination receipt are separately enforced).

1. Validate source ≠ destination; 1–200 unique pieces; both locations exist and are active.
2. Each selected item must exist and have `AVAILABLE` quantity > 0 at source; otherwise error naming design/item code and source.
3. Allocate `TR/{FY}/####`; create `StockTransfer { status: REQUESTED, fromLocationId, toLocationId, requestedById, requestedAt, notes }` with one line per piece (`requestedQty = 1`).
4. Write audit `TRANSFER_REQUESTED` at source location. Return `{ id, transferNo }`.

**No ledger movement yet; stock remains AVAILABLE at source and could still be sold before approval.**

### 10.2 Approve and allocate (`approveTransferAction` → `approveAndAllocateTransfer`)

**Permission:** `transfer.approve`. **Location access:** source (`"Only a user with access to the fulfilling location can approve and allocate this transfer."`).

1. Status must be `REQUESTED` (`"This transfer is not awaiting approval."`).
2. Re-validate every line still has `AVAILABLE` at source; otherwise error naming item code.
3. **Ledger:** `TRANSFER_RESERVE` at source: `−1 AVAILABLE`, `+1 RESERVED` for each line (with `transferLineId`).
4. Update transfer `status = ALLOCATED`, `approvedById`, `approvedAt`.
5. Write audit `TRANSFER_APPROVED`. Return `{ id }`.

### 10.3 Dispatch (`dispatchTransferAction` → `dispatchTransfer`)

**Permission:** `transfer.dispatch`. **Location access:** source (`"Only a user at the dispatching location can dispatch this transfer."`). Details: optional carrier, tracking no, notes (each max length validated).

1. Status must be `ALLOCATED` (`"Approve and allocate the transfer before dispatching it."`).
2. Every line must have `RESERVED` ≥ 1 at source.
3. **Ledger:** `TRANSFER_DISPATCH` at source: `−1 RESERVED`, `+1 IN_TRANSIT` for every line.
4. Set all lines `dispatchedQty = 1`; update transfer `status = DISPATCHED`, `dispatchedById/At`, carrier, trackingNo, appended notes.
5. Write audit `TRANSFER_DISPATCHED`. Return `{ id }`.

**Destination still has no balance.** Stock is held at the origin's `IN_TRANSIT` bucket. Dispatched transfers cannot be cancelled.

### 10.4 Receive with accept/reject (`receiveTransferAction` → `receiveTransfer`)

**Permission:** `transfer.receive`. **Location access:** destination (`"Only a user at the destination location can receive this transfer."`).

1. Input `decisions` (≥ 1): `{ lineId, decision: "ACCEPT" | "REJECT" }`, unique `lineId`s.
2. Transfer status must be `DISPATCHED` or `PARTIALLY_RECEIVED`.
3. Pending lines = `dispatchedQty > 0` and `receivedQty + rejectedQty < dispatchedQty`; every decision must reference a pending line (`"A selected line is not pending receipt on this transfer."`).
4. Group decisions:
   - **ACCEPT** → post `TRANSFER_RECEIVE`: for each, source `IN_TRANSIT −1`, destination `AVAILABLE +1`.
   - **REJECT** → post `TRANSFER_REJECT`: for each, source `IN_TRANSIT −1`, destination `QUARANTINE +1`.
   - Accepted and rejected lines may be processed in the same call (two movements, accepts posted first).
5. Increment each line `receivedQty` or `rejectedQty` by 1.
6. Re-evaluate all lines: if every line has `dispatchedQty > 0` and `receivedQty + rejectedQty >= dispatchedQty` → status `COMPLETED`; else `PARTIALLY_RECEIVED`. Update `receivedById`, `receivedAt`.
7. Write audit `TRANSFER_RECEIVED` with counts and completion note. Return `{ id, completed, accepted, rejected }`.

Because current dispatched quantity is always 1 per line, a transfer is `COMPLETED` once every line has either been accepted or rejected. Partial receipt occurs when a subset of lines is submitted in a call; the remaining pending lines stay `DISPATCHED` at source `IN_TRANSIT` until received. Rejected pieces sit in destination `QUARANTINE` and may later be adjusted to `AVAILABLE`/`DAMAGED`/`AT_REPAIR` via `adjustPieceAction`.

### 10.5 Cancel transfer (`cancelTransferAction` → `cancelTransfer`)

**Permission:** `transfer.create`. **Location access:** either source or destination; otherwise `"You do not have access to this transfer."`

- Already `CANCELLED` → returns `{ id }` idempotently (no audit).
- `REQUESTED` → set `CANCELLED`; no ledger movement.
- `ALLOCATED` → **ledger:** `TRANSFER_RELEASE` at source (`−1 RESERVED`, `+1 AVAILABLE` per line); set `CANCELLED`.
- `DISPATCHED`, `PARTIALLY_RECEIVED`, `COMPLETED` → throw `"Dispatched stock cannot be cancelled. Receive it, or reject lines into quarantine at the destination."`
- Non-idempotent cancellation writes audit `TRANSFER_CANCELLED`.

---

## 11. Stock bucket adjustment workflow

**Action:** `adjustPieceAction` · **Permission:** `inventory.adjust` · **Location access:** `locationId`.

Adjusts the physical bucket of a serialized piece at one location without touching its `lifecycleStatus`:

1. Input `{ itemId, locationId, fromBucket, toBucket, reason }`; `fromBucket` and `toBucket` must be distinct and each in **`AVAILABLE | QUARANTINE | DAMAGED | AT_REPAIR`**. `reason` 3–280 chars. (RESERVED, IN_TRANSIT and WIP are not adjustable through this action; transitioning out of RESERVED happens only via transfer/wholesale flows.)
2. Location must exist and be active. Item must exist. If `lifecycleStatus === SCRAPPED` → `"A scrapped piece cannot be moved between stock buckets."` (There is no action creating SCRAPPED items currently.)
3. Piece must have quantity > 0 in `fromBucket` at that location; otherwise error naming item and bucket.
4. **Ledger:** one `ADJUSTMENT` movement (`internalLines`, quantity 1): `−1` from `fromBucket`, `+1` to `toBucket` at the same location. Movement no `MV-######`; reference type `INVENTORY_ITEM`; notes include reason.
5. Write audit `STOCK_ADJUSTED` with buckets, movementNo, location code and reason.
6. Return `{ movementNo }`.

**No financial entry, no change to item cost or lifecycle status.** Adjustments are the sanctioned way to move a piece between available, quarantine, damaged and at-repair buckets; direct balance edits are never allowed. Scrap/write-off workflows are not implemented.

---

## 12. Finance, reporting and audit workflows

### 12.1 Finance page (read + record actions)

- **Receivables** — open invoices with a party and status `ISSUED`/`PARTIALLY_PAID`, balance `grandTotal − amountPaid` > 0.5 (page-level computation; `creditTotal` is reflected in detailed reports/invoice detail, see note in §8.1), aged by days since `businessDate` into 0–30 / 31–60 / 61–90 / >90 buckets. Search by invoice/customer/location; paginated 15.
- **Payables** — POs in `ORDERED`/`PARTIALLY_RECEIVED`/`RECEIVED` with `totalAmount − amountPaid > 0.5`, aged since `orderDate`, search by PO/supplier/location.
- **Payments** — payment register filtered by type `CUSTOMER_RECEIPT | SUPPLIER_PAYMENT | REFUND` (REFUND currently never written), status `COMPLETED`, searchable; in-place dialogs launch `recordInvoiceReceiptAction` / `recordSupplierPaymentAction` when user has `finance.payment`.
- Month receipts figure = sum of `CUSTOMER_RECEIPT` payments in current local month scoped to location.

### 12.2 Reports (`/reports`)

Permission `report.view`. Tabs: `sales`, `inventory`, `finance`, `gst`; period `from`/`to` defaults to last 30 days (today minus 29 through today); location scope from active view (`single` location or consolidated allowed locations). All revenue-style reports exclude `CANCELLED` invoices; sales/inventory/finance read location-scoped data.

| Report | Source | Notes |
| --- | --- | --- |
| Sales | `getSalesReport` | Non-cancelled invoices within `businessDate ∈ [from 00:00, to+1 00:00)`; totals, returns count/value, by day/location/channel/metal, top 12 designs, payment mix (customer receipts), invoice register rows with balance = max(0, grand − paid) (report row level does not subtract `creditTotal`; see source if reconciling credit notes). |
| Inventory | `getInventoryReport(range, includeCost)` | Current stock as of now (range only scopes locations), by bucket/location/category, metal & stone lots, low-stock watchlist vs variant `reorderLevel`. Cost fields zeroed/hidden unless `inventory.cost`. |
| Finance | `getFinanceReport` | Ageing of open invoices/POs, totals, payment movement in period, by method, top debtors/creditors. |
| GST | `getGstReport` | Non-cancelled invoices within period; totals by rate and HSN from snapshotted line taxes; supply register with GSTIN/place of supply. |

Excel export: `GET /api/export/{sales|inventory|finance|gst}?from=YYYY-MM-DD&to=YYYY-MM-DD` — see [API — Excel export](./api.md#5-excel-export-http-route). It requires `report.export`, uses the same location scope, and includes inventory cost columns only if the exporter has `inventory.cost`. Export generation writes no business records or audit entries.

### 12.3 Audit trail (`/audit`)

Permission `audit.view`. Append-only `AuditLog` rows written inside business transactions (plus `SIGNED_IN` outside a transaction). Page lists newest first, 25 per page, filterable by `q` (summary/actor/entity id text), `action`, `actor` name, `entity` type, `from`/`to` dates, with expandable JSON metadata and links to entities that still exist.

Actions currently emitted: `SIGNED_IN`, `RATE_PUBLISHED`, `STOCK_ADJUSTED`, `PARTY_CREATED`, `PARTY_UPDATED`, `PURCHASE_ORDER_CREATED`, `GOODS_RECEIPT_POSTED`, `SUPPLIER_PAID`, `SALE_CREATED`, `PAYMENT_RECEIVED`, `SALES_RETURN_CREATED`, `WHOLESALE_QUOTE_CREATED`, `WHOLESALE_ORDER_CONFIRMED`, `WHOLESALE_ORDER_CANCELLED`, `WHOLESALE_DISPATCHED`, `TRANSFER_REQUESTED`, `TRANSFER_APPROVED`, `TRANSFER_DISPATCHED`, `TRANSFER_RECEIVED`, `TRANSFER_CANCELLED`. (Quotation cancellation and already-cancelled transfer idempotent return do not write an entry; see relevant sections.)

---

## 13. End-to-end happy path from a clean workspace

1. Start PostgreSQL (`npx tsx scripts/pg.ts`) and run `npm run db:setup`; sign in as `owner@aurum.local` / `Aurum@2026`.
2. **Settings** — review opening rates (Gold 24K/22K/18K, Silver 925); publish updated rates if needed (`RATE_PUBLISHED`).
3. **Parties** — create a supplier (Supplier role) and a dealer/customer with credit terms; add a retail customer if selling on credit.
4. **Purchasing** — create PO to supplier at `JB` (ORDERED, `PO/…`); receive pieces via GRN (`GRN/…`, items `ITM-…` enter `AVAILABLE` at `JB`, `PURCHASE_RECEIPT`). Pay supplier partially or fully (`PAY/…`).
5. **Inventory** — inspect piece passport(s) and ledger movements; adjust a piece to `QUARANTINE` and back to `AVAILABLE` if needed to verify bucket control.
6. **POS** — select customer or walk-in, add piece, collect full payment (or partial for named customer), produce `INV/JB/…`; stock posts `SALE` and item lifecycle becomes `SOLD`.
7. **Invoices** — view/print invoice; record a part-payment or outstanding receipt (`RCPT/…`); process a return with restock/quarantine decision (`CN/…`, `SALES_RETURN`).
8. **Wholesale** — prepare quotation for a dealer (`WS/…`, no stock block), confirm (`TRANSFER_RESERVE` to `RESERVED`), dispatch (`INV/…` raised, `SALE` from `RESERVED`, order `COMPLETED`), then collect receipt against the wholesale invoice.
9. **Stock transfers** — request transfer from `JB` to `MUM` (`TR/…`), approve at source (reserve), dispatch (`IN_TRANSIT` at `JB`), receive at destination (accept → `AVAILABLE` at `MUM`; reject → `QUARANTINE` at `MUM`).
10. **Finance & Reports** — review receivables/payables ageing, payment register, sales/stock/finance/GST reports and download Excel workbooks.
11. **Audit trail** — verify every state change above appears with actor, summary and metadata.
