# API Reference

Aurum has **no public JSON REST API**. All reads are React Server Components rendered on the server, all writes are **Next.js Server Actions** in `src/app/actions/*.ts` (`"use server"`), and there is exactly **one HTTP route handler**: the authenticated Excel export at `GET /api/export/[report]`.

This document is the interface contract between the browser UI (or any program calling the actions) and the server: action signatures, required permissions, location scoping, return shapes, error behaviour, the export route, page routes with their query parameters, and the internal service/report functions that actions delegate to.

Related documents: [Architecture](./architecture.md) · [Workflows](./workflows.md) · [Payloads & Responses](./payloads.md) · [User Guide](./user-guide.md)

---

## 1. Transport model

| Layer | Mechanism | Where |
| --- | --- | --- |
| Pages (reads) | Next.js App Router server components (`page.tsx`), permission-guarded with `requirePermission()` / `requireUser()` | `src/app/(app)/**/page.tsx`, `src/app/login/page.tsx`, `src/app/page.tsx` |
| Mutations | Next.js Server Actions (`"use server"`), permission-guarded with `authorize()` | `src/app/actions/*.ts` |
| Auth form | `loginAction(prevState, formData)` used with `useActionState`; `logoutAction()` | `src/app/actions/auth.ts` |
| File download | `GET /api/export/[report]` route handler (`runtime = "nodejs"`, ExcelJS) | `src/app/api/export/[report]/route.ts` |
| Internal domain layer | Plain async TypeScript functions called by actions | `src/services/*.ts` |
| Reporting | Shared query functions returning typed report objects | `src/lib/reports.ts` |

There are no `POST/PUT/PATCH/DELETE` HTTP endpoints, no OpenAPI document, no API tokens and no webhooks. The browser invokes Server Actions over Next.js' internal action protocol; calling them means importing the exported function from `src/app/actions/*` in a client component (or from a server-side script).

### Conventions

- **IDs** are Prisma `cuid()` strings.
- **Money** is passed and returned as decimal **strings** with up to two decimals (`"1250.00"`). Integer-like values (`grandTotal`, `changeDue`, `total`, `ratePerGram`) are still strings produced by `money()` / `.toFixed(2)`.
- **Weights** are decimal strings with up to three decimals (`"6.200"`).
- **Percentages** are decimal strings (`"12"`, `"3"`, `"1.25"`).
- **Dates from clients** are `YYYY-MM-DD` strings. Actions parse them as `new Date(\`${value}T12:00:00\`)` (local noon) to avoid timezone drift; invalid values throw `"Enter a valid <label>."`.
- **Timestamps** (`effectiveFrom` on rate publication) accept any string parseable by `new Date(...)`; only years 2000–2100 are accepted.

---

## 2. Shared server-action envelope

Every business action wraps its work in `guard()` from `src/lib/action.ts` and returns the same discriminated union:

```ts
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string };
```

`guard()` behaviour:

1. Runs the action body. On success returns `{ ok: true, data }`.
2. **Next.js control-flow exceptions** (`NEXT_REDIRECT`, `NEXT_NOT_FOUND`) are re-thrown untouched so redirects work.
3. `Prisma.PrismaClientKnownRequestError`:
   - `P2002` (unique constraint) → `{ ok: false, error: "A record with these unique details already exists." }`.
   - `P2025` (record not found) → `{ ok: false, error: "That record no longer exists. Refresh the page and try again." }`.
   - Other codes fall through to the generic branch.
4. `Prisma.PrismaClientValidationError` → `{ ok: false, error: "Some details are missing or in the wrong format. Check the form and try again." }` (and logs to server console).
5. Any `Error` with a non-empty message → `{ ok: false, error: error.message }`. Validation messages, permission messages and business-rule messages all travel this way.
6. Unknown/empty errors → `{ ok: false, error: "Something went wrong while saving. Nothing was changed — please try again." }`.

**Transactionality:** action bodies either call a service that runs one `prisma.$transaction` (all business actions touching stock or documents) or run their own transaction. A thrown error rolls back every document, ledger movement, balance, sequence increment and audit row in that transaction; the UI receives the error string.

### Three actions that do not use `guard()`

| Action | Signature | Returns / control flow |
| --- | --- | --- |
| `loginAction` | `(prevState: LoginState \| undefined, formData: FormData) => Promise<LoginState>` | On success calls `redirect(safeNext)` (never returns). On failure returns `{ error, email }`. |
| `logoutAction` | `() => Promise<never>` | Destroys session, clears cookie, calls `redirect("/login")`. |
| `switchLocationAction` | `(locationId: string \| "all") => Promise<{ ok: boolean; error?: string }>` | Plain object (no `data` wrapper). `{ ok: true }` or `{ ok: false, error }`. |

`LoginState` is `{ error?: string; email?: string }`.

### Common authorization and location errors

| Source | Message |
| --- | --- |
| `authorize()` — no valid session | `Your session has expired. Please sign in again.` |
| `authorize(permission)` — missing permission | `You do not have permission to perform this action.` |
| `assertLocationAccess(user, locationId)` — location not among user's assigned active locations (when `allLocations = false`) | `You do not have access to this location.` |
| `requireActiveLocation(user)` / `resolveActiveLocation` — no single concrete location | `Select a location to continue.` |
| `getActiveLocation()` — user has no active assigned location | `No active location is assigned to your account.` |

Server-action permission failures are thrown errors inside the service and surfaced as `{ ok: false, error }`. Page permission failures **redirect** to `/dashboard?denied=1` instead.

---

## 3. Authentication, session and location actions

File: `src/app/actions/auth.ts`. Cookies: `aurum_session` (HttpOnly, SameSite=Lax, Secure in production, path `/`, 7 days) and `aurum_location` (non-HttpOnly, SameSite=Lax, path `/`, 365 days; value `"all"` or a location id).

### 3.1 `loginAction(_prev, formData)`

**FormData fields**

| Field | Rules | Error |
| --- | --- | --- |
| `email` | required, trimmed, lower-cased, valid email | `Enter a valid email address.` |
| `password` | required, non-empty | `Enter your password.` |
| `next` | optional redirect target | Ignored unless it starts with `/` and not `//`; otherwise `/dashboard`. |

Additional failure responses (`LoginState`, all echo `email`):

- After **8 failed attempts** for the same email inside a 60-second window: `Too many attempts. Wait a minute and try again.` (in-memory `Map`; resets on success or server restart).
- Wrong email or password: `That email and password don’t match. Check them and try again.`
- `User.status !== "ACTIVE"`: `This account has been suspended. Speak to your administrator.`
- Schema failure: first Zod issue message, e.g. `Enter a valid email address.` / `Enter your password.`

**Success side effects:** creates a `Session` row (hash of a random 32-byte token, 7-day expiry), sets `aurum_session`, deletes expired sessions for that user, deletes `aurum_location`, writes `AuditLog` action `SIGNED_IN` (entity `User`), then `redirect(safeNext)`.

### 3.2 `logoutAction()`

Calls `destroySession()` (deletes session row if resolvable, clears `aurum_session` cookie) and redirects to `/login`.

### 3.3 `switchLocationAction(locationId)`

| Input | Result |
| --- | --- |
| `"all"` with `user.allLocations = true` | Sets `aurum_location="all"`; returns `{ ok: true }` |
| `"all"` without `allLocations` | `{ ok: false, error: "You do not have access to all locations." }` |
| Allowed active location id | Sets `aurum_location=<id>`; returns `{ ok: true }` |
| Any other id or unauthenticated | `{ ok: false, error: "You do not have access to that location." }` (missing session returns `{ ok: false, error: "Session expired." }`) |

No redirect; the client calls `router.refresh()`.

---

## 4. Business action catalogue

Nineteen business Server Actions across seven files. All return `Promise<ActionResult<T>>` as defined in §2. Permission checks happen both in the action (`authorize`) and, for stock/trade operations, again inside the service.

### 4.1 Summary table

| Action | File | Permission | Location scope | Success `data` |
| --- | --- | --- | --- | --- |
| `adjustPieceAction` | `actions/inventory.ts` | `inventory.adjust` | `input.locationId` must be accessible and active | `{ movementNo: string }` |
| `createPartyAction` | `actions/parties.ts` | `party.manage` | none | `{ id: string; name: string }` |
| `updatePartyAction` | `actions/parties.ts` | `party.manage` | none | `{ id: string }` |
| `createPurchaseOrderAction` | `actions/purchasing.ts` | `purchase.create` | `input.locationId` | `{ id: string; orderNo: string }` |
| `postGoodsReceiptAction` | `actions/purchasing.ts` | `purchase.receive` | PO's `locationId` | `{ id: string; grnNo: string; itemsCreated: number }` |
| `recordSupplierPaymentAction` | `actions/purchasing.ts` | `finance.payment` | PO's `locationId` | `{ id: string; paymentNo: string }` |
| `createRetailInvoiceAction` | `actions/sales.ts` | `pos.use` | active concrete location (`requireActiveLocation`) | `{ id, invoiceNo, grandTotal, changeDue }` |
| `recordInvoiceReceiptAction` | `actions/sales.ts` | `finance.payment` (+ `wholesale.view` for wholesale invoices) | invoice's `locationId` | `{ id: string; paymentNo: string }` |
| `createSalesReturnAction` | `actions/sales.ts` | `sales.return` | invoice's `locationId` | `{ id: string; returnNo: string; total: string }` |
| `createWholesaleOrderAction` | `actions/wholesale.ts` | `wholesale.create` | `input.locationId` | `{ id: string; orderNo: string }` |
| `confirmWholesaleOrderAction` | `actions/wholesale.ts` | `wholesale.approve` | order's `locationId` | `{ id: string; orderNo: string }` |
| `cancelWholesaleOrderAction` | `actions/wholesale.ts` | `wholesale.create` | order's `locationId` | `{ id: string }` |
| `dispatchWholesaleOrderAction` | `actions/wholesale.ts` | `wholesale.dispatch` | order's `locationId` | `{ invoiceId: string; invoiceNo: string }` |
| `createTransferAction` | `actions/transfers.ts` | `transfer.create` | access to **either** source or destination | `{ id: string; transferNo: string }` |
| `approveTransferAction` | `actions/transfers.ts` | `transfer.approve` | access to **source** location | `{ id: string }` |
| `dispatchTransferAction` | `actions/transfers.ts` | `transfer.dispatch` | access to **source** location | `{ id: string }` |
| `receiveTransferAction` | `actions/transfers.ts` | `transfer.receive` | access to **destination** location | `{ id, completed, accepted, rejected }` |
| `cancelTransferAction` | `actions/transfers.ts` | `transfer.create` | access to **either** location | `{ id: string }` |
| `publishRateAction` | `actions/settings.ts` | `rates.manage` | none | `{ id, label, ratePerGram }` |

Every action calls `revalidatePath()` for the affected pages after the transaction commits (lists, detail pages, dashboard, and any ledger-affected inventory/report pages).

### 4.2 Inventory — `adjustPieceAction(input)`

Input object validated by `adjustSchema`:

```ts
{
  itemId: string;          // trimmed, min 1
  locationId: string;      // trimmed, min 1
  fromBucket: "AVAILABLE" | "QUARANTINE" | "DAMAGED" | "AT_REPAIR";
  toBucket:   "AVAILABLE" | "QUARANTINE" | "DAMAGED" | "AT_REPAIR";
  reason: string;          // trimmed, 3–280 chars
}
```

`fromBucket` and `toBucket` must differ (`The target bucket must be different from the current bucket.`). Location must exist and be `ACTIVE` (`That location is no longer active. Refresh the page and try again.`); item must exist (`That piece no longer exists. Refresh the page and try again.`); bucket must hold quantity > 0 (`<Design> (<itemCode>) is no longer in <Bucket> at <Location>. Refresh and try again.`); `lifecycleStatus = SCRAPPED` rejected (`A scrapped piece cannot be moved between stock buckets.`).

Posts one `ADJUSTMENT` movement (`MV-000001` format, reference `INVENTORY_ITEM`) moving quantity 1 between buckets at the same location, writes audit `STOCK_ADJUSTED`, returns `{ movementNo }`. Does not change lifecycle status or cost.

### 4.3 Parties — `createPartyAction(input)`, `updatePartyAction(partyId, input)`

`input` is `PartyFormValues` from `src/components/parties/party-form.ts`. Field rules (Zod in `actions/parties.ts`):

| Field | Rule |
| --- | --- |
| `type` | `"INDIVIDUAL"` or `"BUSINESS"` (`Choose a party type.`) |
| `name` | required, trimmed, 1–160 (`Party name is required.`) |
| `phone` | optional, trimmed, max 30 → `null` if empty |
| `email` | optional, trimmed, lower-cased, valid email if present, max 200 → `null` |
| `gstin` | optional, trimmed, upper-cased, max 20 → `null` |
| `pan` | optional, trimmed, upper-cased, max 20 → `null` |
| `address` | optional, max 400 → `null` |
| `city` | optional, max 80 → `null` |
| `state` | optional, max 80 → `null` |
| `pincode` | optional, max 12 → `null` |
| `notes` | optional, max 1000 → `null` |
| `isCustomer`, `isDealer`, `isSupplier` | booleans; **at least one must be true** (`Select at least one role — customer, dealer or supplier.`) |
| `customerCreditLimit` | number ≥ 0 (string or number; blank → 0) |
| `customerCreditDays` | integer ≥ 0, ≤ 3650 |
| `dealerFirmName` | optional, max 160 → `null` |
| `dealerPriceTier` | `"STANDARD" \| "PREFERRED" \| "PREMIER"` |
| `dealerDiscountPct` | number ≥ 0, ≤ 100 |
| `dealerCreditLimit` | number ≥ 0 |
| `dealerCreditDays` | integer ≥ 0, ≤ 3650 |
| `supplierCategory` | optional, max 120 → `null` |
| `supplierPaymentTermsDays` | integer ≥ 0, ≤ 3650 |

`createPartyAction` inserts the `Party` and only the selected profile rows (`CustomerProfile`, `DealerProfile`, `SupplierProfile`), writes audit `PARTY_CREATED`, returns `{ id, name }`.

`updatePartyAction` rejects empty `partyId` (`Party reference is missing.`), missing party (`That party no longer exists. Refresh the page and try again.`), and role removal when documents exist:

- Customer with invoices: `The Customer role cannot be removed — N invoice(s) are on record for this party.` (singular/plural wording differs: `1 invoice is` / `N invoices are`).
- Dealer with sales orders: `The Dealer role cannot be removed — N wholesale order(s) ...`
- Supplier with purchase orders: `The Supplier role cannot be removed — N purchase order(s) ...`

Upserts selected profiles and deletes deselected profiles; writes audit `PARTY_UPDATED`; returns `{ id }`.

### 4.4 Purchasing — `createPurchaseOrderAction(input)`, `postGoodsReceiptAction(input)`, `recordSupplierPaymentAction(input)`

#### Create PO

```ts
{
  supplierId: string;                       // min 1
  locationId: string;                       // min 1
  expectedDate?: string | null;             // YYYY-MM-DD
  notes?: string;                           // trimmed, max 500
  lines: Array<{
    variantId: string;
    quantity: number;                       // int 1–500
    estimatedGrossWeight: string;           // weight regex, up to 3 dp
    estimatedNetWeight: string;             // weight regex
    ratePerGram: string;                    // money regex ^\d{1,10}(\.\d{1,2})?$
    makingType: "PERCENT" | "PER_GRAM" | "FLAT";
    makingValue: string;                    // money regex
    wastagePct: string;                     // ^\d{1,3}(\.\d{1,2})?$
    stoneValuePerPiece: string;             // money regex
  }>;                                       // 1–40 lines
}
```

Schema errors return the first Zod message: weight/money regex messages above, `Add at least one line to the purchase order.`, `Select a supplier.`, `Select the receiving location.`, `Quantity must be at least 1.`, `Enter a valid expected date.` from date parsing.

Service errors: `Supplier not found.`, `Select a supplier. Add a supplier profile to the party first.`, `A selected design variant no longer exists.`, `Quantity must be a whole number of at least 1.`, `Estimated net weight must be positive and cannot exceed gross weight.`, `Metal rate must be greater than zero.`

Creates `PurchaseOrder` status `ORDERED` numbered `PO/{FY}/####`; audit `PURCHASE_ORDER_CREATED`; returns `{ id, orderNo }`. No ledger movement.

#### Post goods receipt

```ts
{
  purchaseOrderId: string;
  receivedDate?: string | null;             // YYYY-MM-DD
  supplierInvoiceNo?: string;               // trimmed, max 60
  supplierInvoiceDate?: string | null;      // YYYY-MM-DD
  notes?: string;                           // trimmed, max 300
  lines: Array<{                            // min 1
    purchaseOrderLineId: string;
    grossWeight: string;                    // weight regex
    netWeight: string;                      // weight regex
    stoneWeight: string;                    // weight regex
    otherDeduction?: string;                // weight regex
    ratePerGram?: string;                   // weight regex (up to 3 dp; money-style validated)
    makingCost?: string;                    // money regex
    stoneCost?: string;                     // money regex
    otherCost?: string;                     // money regex
    hallmarkNo?: string;                    // trimmed, max 40
    huid?: string;                          // trimmed, max 20
    certificateNo?: string;                 // trimmed, max 40
  }>;
}
```

Empty `ratePerGram` string is converted to `undefined` before the service call. Service errors include:

- `Purchase order <orderNo> cannot receive stock in its current state.`
- `A received line does not belong to this purchase order.`
- `“<description>” is already fully received.`
- `Net metal weight must be greater than zero.` / `Stone weight and deductions cannot be negative.`
- `Gross weight (${gross.toFixed(3)} g) must equal net metal + stone + other deductions (${net.plus(stone).plus(other).toFixed(3)} g). Adjust the weights before posting.`
- `Received gross weight is more than 25% above the ordered estimate. Revise the purchase order or check the weighing scale.`
- `HUID <huid> is already recorded against piece <itemCode>.`

Posts `GRN/{LOCATION_CODE}/{FY}/####` (status `POSTED`), creates one serialized piece per line (`ITM-#####` / `AUR#######`), one `PURCHASE_RECEIPT` movement into `AVAILABLE` at PO location, increments `receivedQty`, recomputes PO status, writes audit `GOODS_RECEIPT_POSTED`, returns `{ id, grnNo, itemsCreated }`.

#### Supplier payment

```ts
{
  purchaseOrderId: string;
  amount: string;                           // money regex
  method: "CASH" | "UPI" | "CARD" | "BANK_TRANSFER" | "CHEQUE";
  reference?: string;                       // trimmed, max 80
  paymentDate?: string;                     // YYYY-MM-DD
  notes?: string;                           // trimmed, max 300
}
```

Action rejects amount ≤ 0 (`Payment amount must be greater than zero.`), missing PO (`Purchase order not found.`), invalid date. Service rejects `This purchase order is not payable.` (DRAFT/CANCELLED), `This purchase order is fully paid.`, `Payment exceeds the supplier balance of ₹<outstanding>.`

Creates `Payment` type `SUPPLIER_PAYMENT` numbered `PAY/{FY}/####`, increments `PurchaseOrder.amountPaid`, writes audit `SUPPLIER_PAID`, returns `{ id, paymentNo }`.

### 4.5 Sales — `createRetailInvoiceAction(input)`, `recordInvoiceReceiptAction(input)`, `createSalesReturnAction(input)`

#### Retail invoice (POS)

```ts
{
  partyId?: string | null;                  // trimmed min 1 if present; null/empty = walk-in
  customerName?: string;                    // trimmed, max 120
  customerPhone?: string;                   // trimmed, max 20
  lines: Array<{                            // 1–30
    stockObjectId: string;
    discount?: string;                      // ^\d+(\.\d{1,2})?$
  }>;
  payments: Array<{                         // max 6 (may be empty for zero-payment credit sale? see rules)
    method: "CASH" | "UPI" | "CARD" | "BANK_TRANSFER" | "CHEQUE";
    amount: string;                         // ^\d+(\.\d{1,2})?$
    reference?: string;                     // trimmed, max 80
  }>;
  notes?: string;                           // trimmed, max 500
}
```

Schema messages: `Add at least one piece to the bill.`, `Discount must be a positive amount.`, `Enter a valid amount with up to 2 decimals.`

Service errors (all thrown inside the transaction, returned as `{ ok: false, error }`):

- `The same piece appears twice on this bill.`
- `Discount cannot be negative.`
- `You do not have permission to grant discounts. Ask a branch manager to approve this sale.` (any positive discount without `sales.discount`; the `DISCOUNT_ALLOWANCE_PCT = 5` constant is not enforced as a server-side allowance)
- `Only serialized jewellery pieces can be sold from this screen.`
- `No <METAL> <PURITY> rate is configured. Add it in Settings before selling.`
- `Walk-in customer record is missing. Run \`npm run db:bootstrap\` to restore it.`
- `Payment amount cannot be negative.` / `Payments exceed the invoice total.`
- `Walk-in sales must be paid in full. Select a customer to record a credit sale.`
- `Select a customer before leaving a balance due.` (unreachable for current walk-in detection, kept as a guard)
- Piece unavailable: `... is no longer available at <location>.` (message names the piece/design)

Success result: `{ id, invoiceNo, grandTotal, changeDue }` — strings for money fields; `changeDue` is `"0.00"` because over-payment is rejected. Invoice number `INV/{LOCATION_CODE}/{FY}/####`. Posts `SALE` movement draining `AVAILABLE` at the active location, sets pieces `SOLD`, creates one `CUSTOMER_RECEIPT` payment per non-zero payment row (numbered `RCPT/{FY}/####`), writes audit `SALE_CREATED`.

#### Record invoice receipt

```ts
{
  invoiceId: string;
  amount: string;                           // ^\d+(\.\d{1,2})?$
  method: "CASH" | "UPI" | "CARD" | "BANK_TRANSFER" | "CHEQUE";
  reference?: string;                       // max 80
  paymentDate?: string;                     // YYYY-MM-DD
  notes?: string;                           // max 300
}
```

Action errors: `Invoice not found.`, `Enter a valid payment date.` Service errors: `Payment amount must be greater than zero.`, `You do not have permission to record wholesale receipts.` (wholesale channel without `wholesale.view`), `This invoice is cancelled.`, `This invoice has no outstanding balance.`, `Payment exceeds the outstanding balance of ₹<balance>.`, `This invoice has no customer party attached.`

Creates a `CUSTOMER_RECEIPT` payment (`RCPT/{FY}/####`), increments `SalesInvoice.amountPaid`, recomputes status `PAID` / `PARTIALLY_PAID` / `ISSUED` via `settlementStatus(grandTotal, newPaid, creditTotal)`, writes audit `PAYMENT_RECEIVED`. Returns `{ id, paymentNo }`.

#### Sales return / credit note

```ts
{
  invoiceId: string;
  invoiceLineIds: string[];                 // min 1
  restock: boolean;
  reason?: string;                          // trimmed, max 500
}
```

Service errors: `Select at least one piece to return.`, `This invoice is cancelled.`, `A selected line does not belong to this invoice.`, `“<description>” has already been returned.`, `Return value exceeds the creditable balance on this invoice.`

Creates `SalesReturn` numbered `CN/{FY}/####`, one `SalesReturnLine` per selected invoice line (quantity 1, amount = invoice `lineTotal`), posts one `SALES_RETURN` movement: `+1 AVAILABLE` if `restock`, `+1 QUARANTINE` otherwise, at the invoice location; increments `SalesInvoiceLine.returnedQty`, sets item lifecycle `IN_STOCK` or `RETURNED`, increments `SalesInvoice.creditTotal`, recomputes invoice status, writes audit `SALES_RETURN_CREATED`. Returns `{ id, returnNo, total }` where `total` is the sum of selected line totals as a money string.

### 4.6 Wholesale — `createWholesaleOrderAction`, `confirmWholesaleOrderAction`, `cancelWholesaleOrderAction`, `dispatchWholesaleOrderAction`

#### Create quotation

```ts
{
  locationId: string;
  partyId: string;                          // must have DealerProfile
  stockObjectIds: string[];                 // 1–60 unique ids
  validUntil?: string | null;               // YYYY-MM-DD; defaults to now + 7 days
  expectedDeliveryDate?: string | null;     // YYYY-MM-DD
  notes?: string;                           // trimmed, max 500
}
```

Action errors: `Select a dealer.`, `Add at least one piece to the quotation.`, `Enter a valid validity date.`, `Enter a valid delivery date.` Service errors: `Dealer not found.`, `Select a dealer to create a wholesale quotation. Convert the party to a dealer first.`, `The same piece appears twice in this quotation.`, `Add at least one piece to the quotation.`, piece-unavailable errors from `requireAvailablePiece`, missing rate error.

Applies dealer `discountPct` to each line's gross value after base pricing with the category GST and inter-state determination, stores snapshot lines, creates `SalesOrder` status `QUOTATION` numbered `WS/{FY}/####`, writes audit `WHOLESALE_QUOTE_CREATED`. Returns `{ id, orderNo }`. No stock movement.

#### Confirm order

`confirmWholesaleOrderAction(orderId: string)` → `{ id, orderNo }`.

Service errors: `You do not have permission to confirm wholesale orders.`, `Only a quotation can be confirmed.`, `This quotation has expired. Create a fresh quotation so the customer gets current metal rates.`, `The party no longer has a dealer profile.`, `Credit limit exceeded by ₹<over>. Collect an advance or revise the order. Current exposure is ₹<exposure> against a limit of <limit>.` (only when `dealerProfile.creditLimit > 0`), `A quoted piece no longer exists.`, `Piece <itemCode> is no longer available. Remove it from the quotation and reprice.`

Posts `TRANSFER_RESERVE` moving each piece `AVAILABLE → RESERVED` at the order location, sets status `CONFIRMED`, `approvedById`, `approvedAt`, writes audit `WHOLESALE_ORDER_CONFIRMED`. Returns `{ id, orderNo }`.

#### Cancel order

`cancelWholesaleOrderAction(orderId: string)` → `{ id }`.

- `QUOTATION` → status `CANCELLED` (no ledger movement).
- `CONFIRMED` → `TRANSFER_RELEASE` `RESERVED → AVAILABLE` for every line, status `CANCELLED`, audit `WHOLESALE_ORDER_CANCELLED`.
- Any other status → error `A dispatched or completed order cannot be cancelled. Use a sales return instead.`

#### Dispatch and raise invoice

`dispatchWholesaleOrderAction(orderId: string)` → `{ invoiceId, invoiceNo }`.

Service errors: `You do not have permission to dispatch wholesale orders.`, `Confirm the order before dispatching it.`, `A reserved piece is missing from this location. Re-check the order before dispatching.`

Creates a `WHOLESALE` `SalesInvoice` numbered `INV/{LOCATION_CODE}/{FY}/####` copying order lines/totals (no reprice; due date appended to notes), posts `SALE` consuming `RESERVED` at the order location, sets pieces `SOLD`, sets order `COMPLETED`, writes audit `WHOLESALE_DISPATCHED`. Returns `{ invoiceId, invoiceNo }`.

### 4.7 Transfers — `createTransferAction`, `approveTransferAction`, `dispatchTransferAction`, `receiveTransferAction`, `cancelTransferAction`

#### Request transfer

```ts
{
  fromLocationId: string;
  toLocationId: string;
  stockObjectIds: string[];                 // 1–200 unique ids
  notes?: string;                           // trimmed, max 500
}
```

Action schema messages: `Choose the source location.`, `Choose the destination location.`, `Select at least one piece to transfer.` Service errors: `Source and destination locations must be different.`, `A piece is listed twice in this transfer.`, `You do not have access to either location in this transfer.`, `Source or destination location not found.`, `Transfers can only be raised between active locations.`, `A selected piece no longer exists.`, `<Design> (<itemCode>) is not available at <Location>.`

Creates `StockTransfer` status `REQUESTED` numbered `TR/{FY}/####` with one line per piece (`requestedQty = 1`), writes audit `TRANSFER_REQUESTED`. Returns `{ id, transferNo }`. No ledger movement.

#### Approve and allocate

`approveTransferAction(id: string)` → `{ id }`.

Errors: `Only a user with access to the fulfilling location can approve and allocate this transfer.`, `This transfer is not awaiting approval.`, `Piece <itemCode> is no longer available at <Location>. Remove it from the request and try again.`

Posts `TRANSFER_RESERVE` (`AVAILABLE → RESERVED` at source), sets status `ALLOCATED`, `approvedById`, `approvedAt`, writes audit `TRANSFER_APPROVED`.

#### Dispatch

```ts
dispatchTransferAction(id: string, details: {
  carrier?: string;                         // trimmed, max 80
  trackingNo?: string;                      // trimmed, max 80
  notes?: string;                           // trimmed, max 300
})
```

Errors: `Only a user at the dispatching location can dispatch this transfer.`, `Approve and allocate the transfer before dispatching it.`, `An allocated piece is missing from the reserved stock. Re-check the transfer before dispatching.`

Posts `TRANSFER_DISPATCH` (`RESERVED → IN_TRANSIT` at source), sets lines `dispatchedQty = 1`, status `DISPATCHED`, stores dispatcher/carrier/tracking, writes audit `TRANSFER_DISPATCHED`. Returns `{ id }`.

#### Receive

```ts
receiveTransferAction(id: string, decisions: Array<{
  lineId: string;
  decision: "ACCEPT" | "REJECT";
}>)                                         // min 1, unique lineIds
```

Errors: `Choose at least one line to receive.`, `Only a user at the destination location can receive this transfer.`, `This transfer is not out for delivery or awaiting receipt.`, `A selected line is not pending receipt on this transfer.`, `A line was submitted twice.`

Posts `TRANSFER_RECEIVE` (`IN_TRANSIT → AVAILABLE` at destination) for accepted lines and `TRANSFER_REJECT` (`IN_TRANSIT → QUARANTINE` at destination) for rejected lines, updates line `receivedQty`/`rejectedQty`, sets status `COMPLETED` when all dispatched lines are received or rejected else `PARTIALLY_RECEIVED`, stores receiver/timestamp, writes audit `TRANSFER_RECEIVED`. Returns `{ id, completed, accepted, rejected }` (booleans/counts).

#### Cancel

`cancelTransferAction(id: string)` → `{ id }`.

Allowed from `REQUESTED` (nothing to release) or `ALLOCATED` (`TRANSFER_RELEASE` `RESERVED → AVAILABLE` at source). Already `CANCELLED` returns `{ id }` idempotently without audit. Access to either endpoint required (`You do not have access to this transfer.`). Dispatched/partial/completed → `Dispatched stock cannot be cancelled. Receive it, or reject lines into quarantine at the destination.` Writes audit `TRANSFER_CANCELLED` when status changes.

### 4.8 Settings — `publishRateAction(input)`

```ts
{
  metalType: "GOLD" | "SILVER" | "PLATINUM";
  purity: string;                           // trimmed, 1–16 chars
  fineness: number | string;                // coerced integer 1–1000
  ratePerGram: string;                      // ^\d{1,9}(\.\d{1,2})?$, > 0
  effectiveFrom?: string | null;            // parseable date; years 2000–2100
  source?: string | null;                   // trimmed, max 60; blank → "Manual"
}
```

Zod messages: `Choose gold, silver or platinum.`, `Enter a purity label such as 22K or 925.`, `Keep the purity label under 16 characters.`, `Fineness must be between 1 and 1000.`, `Enter a rate per gram with up to 2 decimal places.`, `Rate per gram must be greater than zero.`, `Keep the source under 60 characters.`

Action errors: `Enter a valid effective date and time, or leave it blank to use now.`, `The effective date is outside the supported range.`

Inserts a new `MetalRate` (append-only), writes audit `RATE_PUBLISHED`, returns `{ id, label, ratePerGram }` where `label` is `"<Metal> <purity>"` (e.g. `"Gold 22K"`) and `ratePerGram` is a 2-decimal string.

---

## 5. Excel export HTTP route

**Endpoint:** `GET /api/export/[report]?from=YYYY-MM-DD&to=YYYY-MM-DD`

File: `src/app/api/export/[report]/route.ts` (`runtime = "nodejs"`).

### Authorization and scope

- `authorize("report.export")` — requires a valid session and the `report.export` permission. Missing session throws `Your session has expired. Please sign in again.`; missing permission throws `You do not have permission to perform this action.`
- Location scope comes from `getActiveLocation(user, { allowAll: true })` **and the `aurum_location` cookie**:
  - Single active location → only that location's data; subtitle `${name} (${code})`.
  - Consolidated (`all` or missing cookie with `allLocations`) → all allowed active locations; subtitle `All locations`.
- `from`/`to` default to the last 30 days (today − 29 through today, local midnight). Invalid dates fall back to defaults (`parseDateInput`).
- The `loc` query parameter is read into `resolveRange` but not used for scoping; location is cookie-driven.

### Supported reports and filenames

| `[report]` | Data source | Worksheets | `Content-Disposition` filename |
| --- | --- | --- | --- |
| `sales` | `getSalesReport(range)` | `Sales register`, `Summary` | `aurum-sales-register-{from}-to-{to}.xlsx` |
| `inventory` | `getInventoryReport(range, includeCost)` | `Position by location` | `aurum-stock-valuation-{to}.xlsx` |
| `finance` | `getFinanceReport(range)` | `Ageing & balances`, `Payment movement` | `aurum-receivables-payables-{from}-to-{to}.xlsx` |
| `gst` | `getGstReport(range)` | `GST summary`, `Supply register` | `aurum-gst-summary-{from}-to-{to}.xlsx` |

`inventory` includes cost columns/values only when the exporter has `inventory.cost`; otherwise cost cells render `"—"` and cost totals are omitted by the report function (`includeCost = false`). All exports use the ExcelJS workbook branding (`creator = "Aurum Jewellery ERP"`, brand colour `6C1F2C`, header fill `F3EADB`).

### Responses

**Success — `200 OK`**

```
Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
Content-Disposition: attachment; filename="<filename above>"
Cache-Control: no-store
```

Body: the binary `.xlsx` workbook (`Buffer.from(await wb.xlsx.writeBuffer())`).

**Unknown report — `404`**

```json
{ "error": "Unknown report." }
```

**Errors caught by the route — `403` or `500`**

Errors thrown by `authorize()` or report generation are caught and returned as JSON:

```json
{ "error": "<error.message>" }
```

Status code is `403` when the message contains `"permission"` or `"session"` (i.e. `Your session has expired. Please sign in again.` and `You do not have permission to perform this action.`), otherwise `500` (e.g. `Export failed.` for non-Error throws).

The export is read-only: it writes no business records and no audit entries.

---

## 6. Page routes

All authenticated pages live under the `(app)` route group whose `layout.tsx` calls `requireUser()` and resolves the active location and latest rates for the shell (sidebar, location switcher, rate ticker). Pages that require a permission call `requirePermission(key)` → redirects to `/login` when signed out, or `/dashboard?denied=1` when the permission is missing. Settings uses `requireUser()` plus `canAny(...)` with the same redirect.

| Route | Guard | Query params | Notes |
| --- | --- | --- | --- |
| `/` | none | — | Redirects signed-in users to `/dashboard`, guests to `/login`. |
| `/login` | none (redirects signed-in users to `/dashboard`) | `next` | Login form passes `next` through to the action. |
| `/dashboard` | `dashboard.view` | `denied` | `denied=1` renders the access-denied notice when redirected from a guarded page. Scope: consolidated for `allLocations` users unless a single location is selected. |
| `/pos` | `pos.use` | `add=<stockObjectId>` | Forces a concrete location (`getActiveLocation(user, { allowAll: false })`); `add` pre-adds a piece to the tray. Passes `canDiscount = can(user, "sales.discount")`. |
| `/invoices` | `sales.view` | `q`, `status`, `channel`, `location`, `from`, `to`, `page` | `status ∈ ISSUED \| PARTIALLY_PAID \| PAID \| CANCELLED`; `channel ∈ RETAIL \| WHOLESALE`; `from`/`to` are `YYYY-MM-DD` day bounds; `location` applies only in consolidated mode; 15 per page. |
| `/invoices/[id]` | `sales.view`; wholesale invoice also requires `wholesale.view` (else redirect `/dashboard?denied=1`); no location access or missing invoice → `notFound()` | `created=1` | Shows print-ready tax invoice, receipts, credit notes and return dialog. |
| `/wholesale` | `wholesale.view` | `q`, `status`, `page` | `status ∈ QUOTATION \| CONFIRMED \| COMPLETED \| CANCELLED`; 15 per page. |
| `/wholesale/new` | `wholesale.create` | — | Concrete active location; dealer selection and piece picker. |
| `/wholesale/[id]` | `wholesale.view`; missing order or no location access → `notFound()` | — | Quotation/order detail with confirm, cancel, dispatch actions based on permission and status. |
| `/inventory` | `inventory.view` | `q`, `view`, `bucket`, `metal`, `category`, `page` | `view=low` switches to reorder watchlist; `bucket` one of seven `StockBucket` values; `metal ∈ GOLD \| SILVER \| PLATINUM`; `category` is a category id; 15 per page. Cost shown only with `inventory.cost`. |
| `/inventory/[id]` | `inventory.view` | — | Piece passport: attributes, costs (gated), stones, movement history, adjust action when `inventory.adjust`. |
| `/inventory/lots` | `inventory.view` | `kind=metal\|stone` | Read-only bullion and loose stone lot registers; default shows both. |
| `/transfers` | `transfer.view` | `q`, `status`, `direction`, `page` | `status ∈ REQUESTED \| ALLOCATED \| DISPATCHED \| PARTIALLY_RECEIVED \| COMPLETED \| CANCELLED`; `direction=incoming\|outgoing` only honored in single-location mode; 15 per page. |
| `/transfers/new` | `transfer.create` | — | Concrete active location as default source; destination must be active and different. |
| `/transfers/[id]` | `transfer.view`; missing or no endpoint access → `notFound()` | — | Detail with approve/allocate, dispatch, receive decisions and cancel controls gated by permissions, location access and status. |
| `/purchases` | `purchase.view` | `q`, `status`, `page` | `status ∈ ORDERED \| PARTIALLY_RECEIVED \| RECEIVED \| CANCELLED`; 15 per page. |
| `/purchases/new` | `purchase.create` | — | Concrete active location; supplier and variant picker. |
| `/purchases/[id]` | `purchase.view`; missing or no location access → `notFound()` | — | PO detail with lines, GRN history and posted pieces; receive dialog (`purchase.receive`) and supplier payment dialog (`finance.payment`). |
| `/parties` | `party.view` | `q`, `role`, `page` | `role ∈ customer \| dealer \| supplier`; receivable/payable columns computed per party; 15 per page. |
| `/parties/[id]` | `party.view`; missing party → `notFound()` | — | Party profile, role terms, invoices, orders, POs and payments; edit when `party.manage`. |
| `/finance` | `finance.view` | `tab`, `q`, `type`, `page` | `tab ∈ receivables \| payables \| payments` (default `receivables`); `type ∈ CUSTOMER_RECEIPT \| SUPPLIER_PAYMENT \| REFUND` for the payments tab; 15 per page. Receipt/payment dialogs when `finance.payment`. |
| `/reports` | `report.view` | `tab`, `from`, `to` | `tab ∈ sales \| inventory \| finance \| gst` (default `sales`); default period last 30 days; export link only when `report.export`; cost columns only with `inventory.cost`. |
| `/settings` | `requireUser()` + `canAny(["settings.manage","rates.manage","users.manage","category.manage"])` else redirect `/dashboard?denied=1` | — | Publishes rates (`rates.manage`), shows locations, team/roles (`users.manage`), categories/HSN/GST, sequences (`settings.manage`) and starter GST note. |
| `/audit` | `audit.view` | `q`, `action`, `actor`, `entity`, `from`, `to`, `page` | 25 per page; `q` text, exact-ish action/actor/entity filters, date range on `createdAt`. |

### Query parameter parsing

- `page` is parsed by `parsePage()` in `src/components/ui/pagination.tsx`: positive integer ≥ 1, default 1.
- `q` is trimmed; filters use case-insensitive `contains` where supported by Prisma (SQLite-independent Postgres `mode: "insensitive"` used for text fields).
- Unknown or invalid enum values for `status`, `channel`, `role`, `bucket`, `metal`, `tab`, `type`, `direction`, `kind`, `view` are ignored (fall back to no filter/default tab).

---

## 7. Internal service layer

Server Actions are thin validation/permission/revalidation wrappers around these functions. They can be called directly from server code/tests when a `SessionUser` and explicit location id are available.

### `src/services/sales.ts`

| Function | Signature (abridged) | Returns |
| --- | --- | --- |
| `invoiceBalance` | `(invoice: { grandTotal; amountPaid; creditTotal })` | `Decimal` = `grandTotal − amountPaid − creditTotal` rounded 2 dp |
| `createRetailInvoice` | `(input: RetailSaleInput, user, locationId)` | `{ id, invoiceNo, grandTotal, changeDue }` |
| `createWholesaleOrder` | `(input: WholesaleOrderInput, user, locationId)` | `{ id, orderNo }` |
| `dealerExposure` | `(tx, partyId)` | `{ unpaid: Decimal, openOrders: Decimal, total: Decimal }` |
| `confirmWholesaleOrder` | `(orderId, user)` | `{ id, orderNo }` |
| `cancelWholesaleOrder` | `(orderId, user)` | `{ id }` |
| `dispatchWholesaleOrder` | `(orderId, user)` | `{ invoiceId, invoiceNo }` |
| `recordPayment` | `(input: PaymentInput, user, locationId)` | `{ id, paymentNo }` |
| `createSalesReturn` | `(input: SalesReturnInput, user)` | `{ id, returnNo, total }` |

### `src/services/purchasing.ts`

| Function | Signature | Returns |
| --- | --- | --- |
| `createPurchaseOrder` | `(input: PurchaseOrderInput, user)` | `{ id, orderNo }` |
| `postGoodsReceipt` | `(input: GoodsReceiptInput, user)` | `{ id, grnNo, itemsCreated }` |

### `src/services/transfers.ts`

| Function | Signature | Returns |
| --- | --- | --- |
| `createTransfer` | `(input: TransferInput, user)` | `{ id, transferNo }` |
| `approveAndAllocateTransfer` | `(id, user)` | `{ id }` |
| `dispatchTransfer` | `(id, user, details: { carrier?; trackingNo?; notes? })` | `{ id }` |
| `receiveTransfer` | `(id, user, decisions: ReceiveDecision[])` | `{ id, completed, accepted, rejected }` |
| `cancelTransfer` | `(id, user)` | `{ id }` |

### `src/services/rates.ts`

| Function | Returns |
| --- | --- |
| `getLatestRates()` | `RateQuote[]` for tracked series (Gold 22K, Gold 18K, Silver 925) from the last 21 days, with latest-first ordering and change vs previous; used by the shell ticker. |
| `getLatestRateMap()` | Map of `"<METAL>|<purity>"` → latest rate row, used by pricing/POS pages to build the live rate card. |

### `src/lib/reports.ts`

Shared by `/reports` pages and Excel export. Types are documented in [Payloads — Report payloads](./payloads.md#12-report-payloads).

| Function | Input | Output |
| --- | --- | --- |
| `getSalesReport(range)` | `ReportRange` | `SalesReport` |
| `getInventoryReport(range, includeCost)` | `ReportRange`, boolean | `InventoryReport` |
| `getFinanceReport(range)` | `ReportRange` | `FinanceReport` |
| `getGstReport(range)` | `ReportRange` | `GstReport` |

`ReportRange = { from: Date; to: Date; locationIds: string[]; locationLabel: string }`. Each report's `from`/`to` semantics use local-day boundaries: `from` at 00:00 inclusive, `to + 1 day` at 00:00 exclusive.

### Other library entry points

| Module | Function | Purpose |
| --- | --- | --- |
| `src/lib/auth.ts` | `getSessionUser`, `requireUser`, `requirePermission`, `authorize`, `can`, `canAny`, `getAllowedLocations`, `assertLocationAccess`, `getActiveLocation`, `requireActiveLocation`, `createSession`, `destroySession`, `verifyPassword` | Session resolution, guards, location scoping. |
| `src/lib/ledger.ts` | `postMovement(tx, input)`, `internalLines(input)`, `reconcileBalances`, `getPieceBalance` | Only sanctioned way to change stock; throws on negative stock/phantom pieces. |
| `src/lib/sequence.ts` | `nextDocumentNumber(tx, key, prefix, padding)` | Transactional, gapless document numbering via `DocumentSequence`. |
| `src/lib/audit.ts` | `writeAudit(tx, input)` | Append-only `AuditLog` insert. |
| `src/lib/pricing.ts` | `computePricing`, `computeInvoiceTotals` | Decimal-safe line and invoice pricing. |
| `src/lib/action.ts` | `guard(fn)`, `ActionResult<T>` | Shared action result envelope. |

---

## 8. Page/action error handling summary

| Situation | Page behaviour | Action behaviour |
| --- | --- | --- |
| No session | `requireUser()`/`requirePermission()` redirect to `/login` | `{ ok: false, error: "Your session has expired. Please sign in again." }` |
| Missing permission | redirect to `/dashboard?denied=1` | `{ ok: false, error: "You do not have permission to perform this action." }` or domain-specific permission message |
| No location access | pages render only active-location data | `{ ok: false, error: "You do not have access to this location." }` or endpoint-specific message (`Only a user at ...`) |
| Record not found | page calls `notFound()` where implemented (route `[id]` pages) | `{ ok: false, error: "That record no longer exists..." }` via `guard` P2025 mapping, or service message |
| Validation failure | form displays inline/toast error from action | `{ ok: false, error: "<first Zod issue>" }` |
| Business rule failure | toast error | `{ ok: false, error: "<service error>" }` |

---

## 9. Export API quick reference

```http
GET /api/export/sales?from=2026-04-01&to=2026-04-30 HTTP/1.1
Host: localhost:3000
Cookie: aurum_session=<token>; aurum_location=<locationId|all>
```

```http
HTTP/1.1 200 OK
Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
Content-Disposition: attachment; filename="aurum-sales-register-2026-04-01-to-2026-04-30.xlsx"
Cache-Control: no-store

<binary xlsx>
```

```http
GET /api/export/unknown HTTP/1.1
Cookie: aurum_session=<token>
```

```http
HTTP/1.1 404 Not Found
Content-Type: application/json

{ "error": "Unknown report." }
```

```http
GET /api/export/sales HTTP/1.1
(no session cookie)
```

```http
HTTP/1.1 403 Forbidden
Content-Type: application/json

{ "error": "Your session has expired. Please sign in again." }
```
