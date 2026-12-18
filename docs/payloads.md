# Payloads & Responses

This document shows the exact request payloads, validation rules, success payloads and error responses for every Server Action in Aurum, plus the auth form fields, cookies, stored document snapshots, report shapes and generated document/identifier formats. Signatures, permissions and location scoping are in [API Reference](./api.md); business rules are explained in [Workflows](./workflows.md).

All examples are JSON-equivalent views of the JavaScript objects passed to / received from the server actions. There is no JSON HTTP endpoint for these actions: Server Actions are imported and called in React client components.

---

## 1. Conventions and field formats

| Kind | Format | Regex / rule | Examples |
| --- | --- | --- | --- |
| Money | String, up to 2 decimals | `^\d{1,10}(\.\d{1,2})?$` in purchasing/settings; `^\d+(\.\d{1,2})?$` in sales/transfers amounts | `"0"`, `"1250"`, `"1250.50"` |
| Weight (grams) | String, up to 3 decimals | `^\d{1,8}(\.\d{1,3})?$` | `"4.120"`, `"0.650"`, `"12"` |
| Percentage | String, up to 2 decimals | `^\d{1,3}(\.\d{1,2})?$` (wastage), `z.number()` ≤ 100 (dealer discount) | `"5"`, `"12.5"`, `"3"` |
| Purity label | String 1–16 chars | — | `"22K"`, `"18K"`, `"925"` |
| Fineness | Integer 1–1000 | `z.coerce.number().int()` | `916`, `750`, `925` |
| Calendar date | String `YYYY-MM-DD` (or `null`) | parsed at local noon `${v}T12:00:00` | `"2026-04-18"` |
| ID | CUID string | `min(1)` unless noted | `"clx1a2b3c..."` |
| Optional text | Trimmed; empty string often normalised to `null` | max length per field | `"ref 2214"` |

**Enums on the wire**

- `metalType`: `GOLD | SILVER | PLATINUM`
- `makingType`: `PERCENT | PER_GRAM | FLAT`
- `paymentMethod`: `CASH | UPI | CARD | BANK_TRANSFER | CHEQUE`
- `adjustBucket`: `AVAILABLE | QUARANTINE | DAMAGED | AT_REPAIR` (adjustment input; stock also has `RESERVED`, `IN_TRANSIT`, `WIP`)
- `decision`: `ACCEPT | REJECT`
- `partyType`: `INDIVIDUAL | BUSINESS`
- `priceTier`: `STANDARD | PREFERRED | PREMIER`
- `partyRole` filter: `customer | dealer | supplier`
- `invoiceStatus`: `ISSUED | PARTIALLY_PAID | PAID | CANCELLED`
- `paymentMethod` for reports: `CASH | UPI | CARD | BANK_TRANSFER | CHEQUE`

---

## 2. Action result envelope

Every business action returns:

```ts
type ActionResult<T> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string };
```

**Success**

```json
{
  "ok": true,
  "data": { "id": "clx_inv_001", "invoiceNo": "INV/JB/26-27/0001", "grandTotal": "96564.00", "changeDue": "0.00" }
}
```

**Failure — validation**

```json
{ "ok": false, "error": "Add at least one piece to the bill." }
```

**Failure — permission**

```json
{ "ok": false, "error": "You do not have permission to perform this action." }
```

**Failure — expired session**

```json
{ "ok": false, "error": "Your session has expired. Please sign in again." }
```

**Failure — unique constraint (`P2002`)**

```json
{ "ok": false, "error": "A record with these unique details already exists." }
```

**Failure — record not found (`P2025`)**

```json
{ "ok": false, "error": "That record no longer exists. Refresh the page and try again." }
```

**Failure — unexpected with no message**

```json
{ "ok": false, "error": "Something went wrong while saving. Nothing was changed — please try again." }
```

---

## 3. Auth, session and location payloads

### 3.1 `loginAction` FormData

The login form submits `FormData` to `loginAction(prevState, formData)`. Fields:

| Field | Example |
| --- | --- |
| `email` | `owner@aurum.local` |
| `password` | `Aurum@2026` |
| `next` | `/invoices` (optional) |

**Failure state returned** (`LoginState`):

```json
{ "error": "That email and password don’t match. Check them and try again.", "email": "owner@aurum.local" }
```

Validation failure examples:

```json
{ "error": "Enter a valid email address.", "email": "not-an-email" }
```

```json
{ "error": "Enter your password.", "email": "owner@aurum.local" }
```

Throttle failure (after 8 failures within 60 s for the same email):

```json
{ "error": "Too many attempts. Wait a minute and try again.", "email": "owner@aurum.local" }
```

Suspended account:

```json
{ "error": "This account has been suspended. Speak to your administrator.", "email": "owner@aurum.local" }
```

On success the action sets the cookie, writes `SIGNED_IN` audit and redirects — no state object is returned to the form.

**Cookie details**

| Cookie | Value | Attributes |
| --- | --- | --- |
| `aurum_session` | opaque random token (only SHA-256 hash stored server-side) | HttpOnly, SameSite=Lax, path `/`, Secure in production, 7 days |
| `aurum_location` | location id or `"all"` | non-HttpOnly, SameSite=Lax, path `/`, maxAge 1 year |

### 3.2 `switchLocationAction`

Request (client helper call, not JSON):

```ts
switchLocationAction("clx_jb_location")
switchLocationAction("all")
```

Responses:

```json
{ "ok": true }
```

```json
{ "ok": false, "error": "Session expired." }
```

```json
{ "ok": false, "error": "You do not have access to all locations." }
```

```json
{ "ok": false, "error": "You do not have access to that location." }
```

---

## 4. Inventory adjustment payload

### `adjustPieceAction(input)`

**Request**

```json
{
  "itemId": "clx_item_0001",
  "locationId": "clx_jb_location",
  "fromBucket": "AVAILABLE",
  "toBucket": "QUARANTINE",
  "reason": "Stone inspection found a loose prong"
}
```

**Success**

```json
{ "ok": true, "data": { "movementNo": "MV-000001" } }
```

**Validation failures**

| Condition | Error |
| --- | --- |
| Missing item | `Choose a piece to adjust.` |
| Missing location | `Choose the location holding the piece.` |
| Invalid bucket | `Choose the bucket the piece is moving from.` / `...moving to.` |
| Same bucket | `The target bucket must be different from the current bucket.` |
| Reason < 3 chars | `Give a short reason for the adjustment.` |
| Reason > 280 chars | `Keep the reason under 280 characters.` |

**Business failures**

```json
{ "ok": false, "error": "That location is no longer active. Refresh the page and try again." }
```

```json
{ "ok": false, "error": "That piece no longer exists. Refresh the page and try again." }
```

```json
{ "ok": false, "error": "Aura Solitaire Ring (ITM-00001) is no longer in Available at Johari Bazaar Flagship. Refresh and try again." }
```

```json
{ "ok": false, "error": "A scrapped piece cannot be moved between stock buckets." }
```

---

## 5. Party payloads

Both `createPartyAction(input)` and `updatePartyAction(partyId, input)` take a `PartyFormValues` object:

```json
{
  "type": "BUSINESS",
  "name": "Kundan & Sons Jewellers",
  "phone": "+91 98200 11223",
  "email": "purchasing@kundansons.example",
  "gstin": "27AAACX1234B1Z9",
  "pan": "AAACX1234B",
  "address": "Shop 21, Zaveri Bazaar",
  "city": "Mumbai",
  "state": "Maharashtra",
  "pincode": "400002",
  "notes": "Reliable wholesale buyer; prefers 22K kundan sets.",
  "isCustomer": false,
  "isDealer": true,
  "isSupplier": true,
  "customerCreditLimit": "0",
  "customerCreditDays": 0,
  "dealerFirmName": "Kundan & Sons",
  "dealerPriceTier": "PREFERRED",
  "dealerDiscountPct": "2",
  "dealerCreditLimit": "250000",
  "dealerCreditDays": 30,
  "supplierCategory": "Kundan & polki manufacturing",
  "supplierPaymentTermsDays": 21
}
```

Numeric fields (`customerCreditLimit`, `customerCreditDays`, `dealerDiscountPct`, `dealerCreditLimit`, `dealerCreditDays`, `supplierPaymentTermsDays`) accept a number or a numeric string; blank strings become `0`; non-numeric values error (`<Label> must be a number.`), negatives error (`<Label> cannot be negative.`), decimals on integer fields error (`<Label> must be a whole number.`), and days above 3650 error (`<Label> cannot exceed 3650.`). `dealerDiscountPct` above 100 errors (`Dealer discount cannot exceed 100.`).

**Success — create**

```json
{ "ok": true, "data": { "id": "clx_party_0001", "name": "Kundan & Sons Jewellers" } }
```

**Success — update**

```json
{ "ok": true, "data": { "id": "clx_party_0001" } }
```

**Validation / business failures**

| Condition | Error |
| --- | --- |
| Invalid type | `Choose a party type.` |
| Empty name | `Party name is required.` |
| Name > 160 | `Party name is too long.` |
| Bad email | `Enter a valid email address or leave it blank.` |
| Too long optional text | `Too long — keep this under <max> characters.` |
| No roles selected | `Select at least one role — customer, dealer or supplier.` |
| Invalid price tier | `Choose a valid price tier.` |
| Invalid GSTIN length | `GSTIN looks too long.` / `PAN looks too long.` |
| Update without id | `Party reference is missing.` |
| Missing party | `That party no longer exists. Refresh the page and try again.` |
| Removing customer role with invoices | `The Customer role cannot be removed — 3 invoices are on record for this party.` (or `1 invoice is`) |
| Removing dealer role with orders | `The Dealer role cannot be removed — 2 wholesale orders are on record for this party.` |
| Removing supplier role with POs | `The Supplier role cannot be removed — 1 purchase order is on record for this party.` |

---

## 6. Purchasing payloads

### 6.1 `createPurchaseOrderAction(input)`

**Request**

```json
{
  "supplierId": "clx_supplier_party",
  "locationId": "clx_cw_location",
  "expectedDate": "2026-04-25",
  "notes": "Wedding season replenishment",
  "lines": [
    {
      "variantId": "clx_variant_rng_kun_22k",
      "quantity": 2,
      "estimatedGrossWeight": "8.000",
      "estimatedNetWeight": "7.400",
      "ratePerGram": "7595.00",
      "makingType": "PERCENT",
      "makingValue": "12",
      "wastagePct": "5",
      "stoneValuePerPiece": "10400.00"
    }
  ]
}
```

Pricing produced by the service for that line:

| Component | Value |
| --- | --- |
| `metal = round2(7.400 × 7595.00)` | `56203.00` |
| `wastage = round2(metal × 5 / 100)` | `2810.15` |
| `making = round2(metal × 12 / 100)` | `6744.36` |
| `stone` | `10400.00` |
| `unitPurchaseValue` | `76157.51` |
| `lineTotal = round2(unit × 2)` | `152315.02` |
| `lineTax = round2(lineTotal × 3 / 100)` | `4569.45` |
| Order `subtotal` / `taxAmount` / `totalAmount` | `152315.02` / `4569.45` / `156884.47` |

**Success**

```json
{ "ok": true, "data": { "id": "clx_po_0001", "orderNo": "PO/26-27/0001" } }
```

**Failures**

| Condition | Error |
| --- | --- |
| Weight regex fail | `Enter a weight in grams with up to 3 decimals.` |
| Money regex fail | `Enter an amount with up to 2 decimals.` |
| Wastage regex fail | `Wastage must be a percentage.` |
| No lines / > 40 | `Add at least one line to the purchase order.` (max is enforced by Zod array `.max(40)` with default message) |
| Quantity out of range | `Quantity must be at least 1.` |
| Missing supplier/location | `Select a supplier.` / `Select the receiving location.` |
| Invalid expected date | `Enter a valid expected date.` |
| Missing supplier row | `Supplier not found.` |
| Party has no supplier role | `Select a supplier. Add a supplier profile to the party first.` |
| Missing variant | `A selected design variant no longer exists.` |
| Net ≤ 0 or gross < net | `Estimated net weight must be positive and cannot exceed gross weight.` |
| Rate ≤ 0 | `Metal rate must be greater than zero.` |

### 6.2 `postGoodsReceiptAction(input)`

**Request**

```json
{
  "purchaseOrderId": "clx_po_0001",
  "receivedDate": "2026-04-20",
  "supplierInvoiceNo": "KS/26/0412",
  "supplierInvoiceDate": "2026-04-19",
  "notes": "First of two pieces received",
  "lines": [
    {
      "purchaseOrderLineId": "clx_po_line_0001",
      "grossWeight": "8.000",
      "netWeight": "7.350",
      "stoneWeight": "0.650",
      "otherDeduction": "0.000",
      "ratePerGram": "7595.00",
      "makingCost": "6698.79",
      "stoneCost": "10400.00",
      "otherCost": "0.00",
      "hallmarkNo": "HMC-22K-8891",
      "huid": "HUID1234567890",
      "certificateNo": "IGI-2026-114"
    }
  ]
}
```

Weights check: `net 7.350 + stone 0.650 + other 0.000 = 8.000 = gross`; gross `8.000 ≤ 1.25 × estimatedGrossWeight (10.000)`.

Cost split stored on the created piece and `GoodsReceiptLine`:

| Component | Value |
| --- | --- |
| `metalCost = round2(7.350 × 7595.00)` | `55823.25` |
| `wastageCost = round2(metalCost × 5 / 100)` | `2791.16` |
| `makingCost` (explicit) | `6698.79` |
| `stoneCost` (explicit) | `10400.00` |
| `otherCost` | `0.00` |
| `costPurchase = metalCost + wastageCost` | `58614.41` |
| `totalCost = costPurchase + making + stone + other` | `75713.20` |

If `makingCost` is omitted, default making is computed from the PO line: `PERCENT → round2(metalCost × makingValue / 100)`, `PER_GRAM → round2(net × makingValue)`, `FLAT → round2(makingValue)`. Defaults: `ratePerGram` falls back to PO line rate, `stoneCost` to PO line `stoneValuePerPiece`, `otherCost` to 0.

**Success**

```json
{ "ok": true, "data": { "id": "clx_grn_0001", "grnNo": "GRN/CW/26-27/0001", "itemsCreated": 1 } }
```

**Failures**

| Condition | Error |
| --- | --- |
| Schema | `Enter a weight in grams with up to 3 decimals.`, `Enter an amount with up to 2 decimals.`, `Add at least one received piece.`, `Enter a valid received date.`, `Enter a valid supplier invoice date.` |
| PO state | `Purchase order PO/26-27/0001 cannot receive stock in its current state.` |
| Missing line | `A received line does not belong to this purchase order.` |
| Over-received | `“Kundan Halo Ring (22K)” is already fully received.` |
| Net weight | `Net metal weight must be greater than zero.` |
| Negative stone/other | `Stone weight and deductions cannot be negative.` |
| Weight mismatch | `Gross weight (8.000 g) must equal net metal + stone + other deductions (8.010 g). Adjust the weights before posting.` |
| > 25 % over estimate | `Received gross weight is more than 25% above the ordered estimate. Revise the purchase order or check the weighing scale.` |
| Duplicate HUID | `HUID HUID1234567890 is already recorded against piece ITM-00001.` |

### 6.3 `recordSupplierPaymentAction(input)`

**Request**

```json
{
  "purchaseOrderId": "clx_po_0001",
  "amount": "50000.00",
  "method": "BANK_TRANSFER",
  "reference": "NEFT-884120",
  "paymentDate": "2026-04-21",
  "notes": "Part payment against PO/26-27/0001"
}
```

**Success**

```json
{ "ok": true, "data": { "id": "clx_pay_0001", "paymentNo": "PAY/26-27/0001" } }
```

**Failures**

| Condition | Error |
| --- | --- |
| Amount ≤ 0 | `Payment amount must be greater than zero.` |
| Invalid date | `Enter a valid payment date.` |
| Missing PO | `Purchase order not found.` |
| Invalid status | `This purchase order is not payable.` |
| Fully paid | `This purchase order is fully paid.` |
| Overpay | `Payment exceeds the supplier balance of ₹106884.47.` |

---

## 7. Sales payloads

### 7.1 `createRetailInvoiceAction(input)`

**Request — walk-in, paid in full by UPI**

```json
{
  "partyId": null,
  "customerName": "Walk-in Customer",
  "customerPhone": "",
  "lines": [
    { "stockObjectId": "clx_stock_0001", "discount": "0" }
  ],
  "payments": [
    { "method": "UPI", "amount": "96564", "reference": "UPI-409122" }
  ],
  "notes": ""
}
```

Base price for `Aura Solitaire Ring` (18K, net 4.120 g, rate 6220.00, making 16 %, wastage 4 %, stone value 63000.00, GST 3 % intra-state):

| Component | Value |
| --- | --- |
| `metalValue` | `25626.40` |
| `wastageAmount` | `1025.06` |
| `makingCharge` | `4100.22` |
| `stoneValue` | `63000.00` |
| `grossValue` | `93751.68` |
| `discount` | `0.00` |
| `taxableValue` | `93751.68` |
| CGST 1.5 % / SGST 1.5 % | `1406.28` / `1406.28` |
| `lineTotal` | `96564.24` |
| `grandTotal` (rounded to rupee) | `96564.00` |
| `roundOff` | `-0.24` |

If the line had a `discount` of `"1500.00"` and the user has `sales.discount`: taxable becomes `92251.68`, CGST/SGST `1383.78` each, line total `95019.24`. Without `sales.discount`, any discount > 0 fails with the permission error below.

Inter-state: when the party has a GSTIN and its `state` differs from the location state (case-insensitive), IGST at the full category rate replaces CGST+SGST. Without a GSTIN, intra-state split is always used.

**Success**

```json
{
  "ok": true,
  "data": {
    "id": "clx_inv_0001",
    "invoiceNo": "INV/JB/26-27/0001",
    "grandTotal": "96564.00",
    "changeDue": "0.00"
  }
}
```

**Failures**

| Condition | Error |
| --- | --- |
| No lines / > 30 | `Add at least one piece to the bill.` |
| Bad discount format | `Discount must be a positive amount.` |
| Bad payment amount format | `Enter a valid amount with up to 2 decimals.` |
| Duplicate piece | `The same piece appears twice on this bill.` |
| Negative discount | `Discount cannot be negative.` |
| Discount without permission | `You do not have permission to grant discounts. Ask a branch manager to approve this sale.` |
| Not a serialized piece | `Only serialized jewellery pieces can be sold from this screen.` |
| Missing rate | `No GOLD 18K rate is configured. Add it in Settings before selling.` |
| Missing walk-in record | `Walk-in customer record is missing. Run `npm run db:bootstrap` to restore it.` |
| Negative payment | `Payment amount cannot be negative.` |
| Overpayment | `Payments exceed the invoice total.` |
| Walk-in underpayment / no payment | `Walk-in sales must be paid in full. Select a customer to record a credit sale.` |
| Piece not available at active location | `Aura Solitaire Ring (ITM-00001) is no longer available at Johari Bazaar Flagship.` |
| No concrete active location | `Select a location to continue.` |

**Part payment example for a named customer**

```json
{
  "partyId": "clx_party_customer",
  "lines": [{ "stockObjectId": "clx_stock_0002" }],
  "payments": [{ "method": "CASH", "amount": "20000.00" }]
}
```

Returns `{ id, invoiceNo, grandTotal, changeDue: "0.00" }`; invoice status becomes `PARTIALLY_PAID`, `amountPaid = 20000.00`, one `RCPT/…` payment row. Zero payment rows create an `ISSUED` credit invoice for the named customer. POS redirects to `/invoices/{id}?created=1`.

### 7.2 `recordInvoiceReceiptAction(input)`

**Request**

```json
{
  "invoiceId": "clx_inv_0001",
  "amount": "25000.00",
  "method": "CASH",
  "reference": "Cash counter",
  "paymentDate": "2026-04-22",
  "notes": "Balance against INV/JB/26-27/0001"
}
```

**Success**

```json
{ "ok": true, "data": { "id": "clx_pay_0002", "paymentNo": "RCPT/26-27/0002" } }
```

**Failures**

| Condition | Error |
| --- | --- |
| Missing invoice | `Invoice not found.` |
| Bad date | `Enter a valid payment date.` |
| Zero amount | `Payment amount must be greater than zero.` |
| Wholesale invoice without `wholesale.view` | `You do not have permission to record wholesale receipts.` |
| Cancelled invoice (unused state) | `This invoice is cancelled.` |
| Nothing due | `This invoice has no outstanding balance.` |
| Overpay | `Payment exceeds the outstanding balance of ₹71564.00.` |
| No party on invoice | `This invoice has no customer party attached.` |

On success the invoice status is recomputed: `PAID` when `amountPaid + creditTotal ≥ grandTotal`, else `PARTIALLY_PAID` when `amountPaid > 0`, else `ISSUED`.

### 7.3 `createSalesReturnAction(input)`

**Request**

```json
{
  "invoiceId": "clx_inv_0001",
  "invoiceLineIds": ["clx_inv_line_0001"],
  "restock": true,
  "reason": "Customer exchanged for a larger size"
}
```

**Success**

```json
{
  "ok": true,
  "data": {
    "id": "clx_return_0001",
    "returnNo": "CN/26-27/0001",
    "total": "96564.24"
  }
}
```

`total` is the sum of the selected `SalesInvoiceLine.lineTotal` values, before grand-total round-off. The return credits the invoice by that amount; with `restock: true` the piece posts to `AVAILABLE` at the invoice location and lifecycle `IN_STOCK`; with `restock: false` it posts to `QUARANTINE` and lifecycle `RETURNED`.

**Failures**

| Condition | Error |
| --- | --- |
| Empty selection | `Select at least one piece to return.` |
| Cancelled invoice | `This invoice is cancelled.` |
| Line from another invoice | `A selected line does not belong to this invoice.` |
| Already returned | `“Aura Solitaire Ring (18K)” has already been returned.` |
| Value above remaining credit | `Return value exceeds the creditable balance on this invoice.` |

---

## 8. Wholesale payloads

### 8.1 `createWholesaleOrderAction(input)`

**Request**

```json
{
  "locationId": "clx_jb_location",
  "partyId": "clx_party_dealer",
  "stockObjectIds": ["clx_stock_0003", "clx_stock_0004"],
  "validUntil": "2026-04-27",
  "expectedDeliveryDate": "2026-04-24",
  "notes": "Bridal set for Mumbai showroom"
}
```

Limits: 1–60 unique pieces. `validUntil` defaults to 7 days from creation if omitted. Each line is priced with the latest metal rate, the piece's variant making/wastage and stone value, category GST, inter-state rule, then a dealer discount = `round2(baseGrossValue × dealerProfile.discountPct / 100)` applied as a discount amount to the final pricing call.

**Success**

```json
{ "ok": true, "data": { "id": "clx_ws_0001", "orderNo": "WS/26-27/0001" } }
```

**Failures**

| Condition | Error |
| --- | --- |
| Missing dealer | `Select a dealer.` |
| Too many pieces | Zod `.max(60)` message (default) |
| Duplicate piece | `The same piece appears twice in this quotation.` |
| Dealer not found | `Dealer not found.` |
| Party has no dealer profile | `Select a dealer to create a wholesale quotation. Convert the party to a dealer first.` |
| Bad dates | `Enter a valid validity date.` / `Enter a valid delivery date.` |
| Piece unavailable | `Aura Solitaire Ring (ITM-00001) is no longer available at Johari Bazaar Flagship.` |
| Missing rate | `No GOLD 18K rate is configured. Add it in Settings before selling.` |

### 8.2 `confirmWholesaleOrderAction(orderId)`

**Request argument**

```ts
confirmWholesaleOrderAction("clx_ws_0001")
```

**Success**

```json
{ "ok": true, "data": { "id": "clx_ws_0001", "orderNo": "WS/26-27/0001" } }
```

**Failures**

| Condition | Error |
| --- | --- |
| Invalid id | `Invalid order.` |
| Not a quotation | `Only a quotation can be confirmed.` |
| Expired validity | `This quotation has expired. Create a fresh quotation so the customer gets current metal rates.` |
| Dealer profile vanished | `The party no longer has a dealer profile.` |
| Piece missing | `A quoted piece no longer exists.` |
| Piece unavailable | `Piece ITM-00003 is no longer available. Remove it from the quotation and reprice.` |
| Credit limit exceeded | `Credit limit exceeded by ₹15000.00. Collect an advance or revise the order. Current exposure is ₹245000.00 against a limit of 250000.00.` |

Exposure detail (`dealerExposure`): `unpaid = Σ (grandTotal − amountPaid − creditTotal)` over non-cancelled invoices of the party; `openOrders = Σ grandTotal` of orders in `CONFIRMED`; `total = unpaid + openOrders`; projected = `total + quotation.grandTotal`. Check is skipped when `creditLimit <= 0`.

### 8.3 `cancelWholesaleOrderAction(orderId)`

**Success**

```json
{ "ok": true, "data": { "id": "clx_ws_0001" } }
```

**Failure for dispatched/completed**

```json
{ "ok": false, "error": "A dispatched or completed order cannot be cancelled. Use a sales return instead." }
```

`QUOTATION` cancellation returns `{ id }` with no ledger movement; `CONFIRMED` cancellation releases reserved pieces back to `AVAILABLE` and audits `WHOLESALE_ORDER_CANCELLED`.

### 8.4 `dispatchWholesaleOrderAction(orderId)`

**Success**

```json
{
  "ok": true,
  "data": { "invoiceId": "clx_inv_0002", "invoiceNo": "INV/JB/26-27/0002" }
}
```

**Failures**

```json
{ "ok": false, "error": "Confirm the order before dispatching it." }
```

```json
{ "ok": false, "error": "A reserved piece is missing from this location. Re-check the order before dispatching." }
```

The created wholesale invoice starts `ISSUED` with `amountPaid = 0`, `salesOrderId = order.id`, and notes containing the due date (`now + dealerProfile.creditDays * 24h`). Collect payment with `recordInvoiceReceiptAction`.

---

## 9. Transfer payloads

### 9.1 `createTransferAction(input)`

**Request**

```json
{
  "fromLocationId": "clx_cw_location",
  "toLocationId": "clx_mum_location",
  "stockObjectIds": ["clx_stock_0001", "clx_stock_0005"],
  "notes": "Weekly wholesale replenishment"
}
```

**Success**

```json
{ "ok": true, "data": { "id": "clx_tr_0001", "transferNo": "TR/26-27/0001" } }
```

**Failures**

| Condition | Error |
| --- | --- |
| Missing source | `Choose the source location.` |
| Missing destination | `Choose the destination location.` |
| No pieces | `Select at least one piece to transfer.` |
| Same location | `Source and destination locations must be different.` |
| Duplicate piece | `A piece is listed twice in this transfer.` |
| No access to either | `You do not have access to either location in this transfer.` |
| Location missing | `Source or destination location not found.` |
| Inactive endpoint | `Transfers can only be raised between active locations.` |
| Missing piece | `A selected piece no longer exists.` |
| Not available at source | `Aura Solitaire Ring (ITM-00001) is not available at Central Warehouse, Jaipur.` |

### 9.2 `approveTransferAction(id)`

**Success**

```json
{ "ok": true, "data": { "id": "clx_tr_0001" } }
```

**Failures**

```json
{ "ok": false, "error": "Only a user with access to the fulfilling location can approve and allocate this transfer." }
```

```json
{ "ok": false, "error": "This transfer is not awaiting approval." }
```

```json
{ "ok": false, "error": "Piece ITM-00001 is no longer available at Central Warehouse, Jaipur. Remove it from the request and try again." }
```

### 9.3 `dispatchTransferAction(id, details)`

**Request**

```ts
dispatchTransferAction("clx_tr_0001", {
  carrier: "Blue Dart Surface",
  trackingNo: "BD88412091",
  notes: "Packed in tamper-evident box"
})
```

**Success**

```json
{ "ok": true, "data": { "id": "clx_tr_0001" } }
```

**Failures**

```json
{ "ok": false, "error": "Only a user at the dispatching location can dispatch this transfer." }
```

```json
{ "ok": false, "error": "Approve and allocate the transfer before dispatching it." }
```

```json
{ "ok": false, "error": "An allocated piece is missing from the reserved stock. Re-check the transfer before dispatching." }
```

### 9.4 `receiveTransferAction(id, decisions)`

**Request**

```ts
receiveTransferAction("clx_tr_0001", [
  { lineId: "clx_tr_line_0001", decision: "ACCEPT" },
  { lineId: "clx_tr_line_0002", decision: "REJECT" }
])
```

**Success**

```json
{
  "ok": true,
  "data": {
    "id": "clx_tr_0001",
    "completed": true,
    "accepted": 1,
    "rejected": 1
  }
}
```

Accepted lines enter `AVAILABLE` at destination; rejected lines enter `QUARANTINE` at destination. When only a subset of dispatched lines is decided, `completed` is `false` and transfer status becomes `PARTIALLY_RECEIVED`.

**Failures**

| Condition | Error |
| --- | --- |
| Empty decisions | `Choose at least one line to receive.` |
| Destination access | `Only a user at the destination location can receive this transfer.` |
| Wrong status | `This transfer is not out for delivery or awaiting receipt.` |
| Line not pending | `A selected line is not pending receipt on this transfer.` |
| Duplicate line | `A line was submitted twice.` |
| Invalid id | `Invalid transfer.` |

### 9.5 `cancelTransferAction(id)`

**Success (including idempotent re-cancel)**

```json
{ "ok": true, "data": { "id": "clx_tr_0001" } }
```

**Failures**

```json
{ "ok": false, "error": "You do not have access to this transfer." }
```

```json
{ "ok": false, "error": "Dispatched stock cannot be cancelled. Receive it, or reject lines into quarantine at the destination." }
```

---

## 10. Settings payload

### `publishRateAction(input)`

**Request**

```json
{
  "metalType": "GOLD",
  "purity": "22K",
  "fineness": 916,
  "ratePerGram": "7625.50",
  "effectiveFrom": "2026-04-18T09:00:00.000Z",
  "source": "MCX opening"
}
```

**Success**

```json
{
  "ok": true,
  "data": {
    "id": "clx_rate_0005",
    "label": "Gold 22K",
    "ratePerGram": "7625.50"
  }
}
```

**Failures**

| Condition | Error |
| --- | --- |
| Invalid metal | `Choose gold, silver or platinum.` |
| Purity missing / long | `Enter a purity label such as 22K or 925.` / `Keep the purity label under 16 characters.` |
| Fineness not int / out of range | `Fineness must be a whole number.` / `Fineness must be between 1 and 1000.` |
| Bad rate format | `Enter a rate per gram with up to 2 decimal places.` |
| Rate ≤ 0 | `Rate per gram must be greater than zero.` |
| Source too long | `Keep the source under 60 characters.` |
| Invalid effective timestamp | `Enter a valid effective date and time, or leave it blank to use now.` |
| Effective year outside 2000–2100 | `The effective date is outside the supported range.` |

Blank `effectiveFrom` uses now; blank `source` becomes `"Manual"`.

---

## 11. Stored document snapshots

Documents snapshot prices and rates so later changes never reprice history.

### 11.1 `SalesInvoiceLine` (retail and wholesale invoices)

Fields stored on every line (`prisma/schema.prisma`):

| Field | Meaning |
| --- | --- |
| `description`, `hsnCode`, `quantity` (1), `returnedQty` | Display, HSN and return tracker |
| `grossWeight`, `netWeight`, `stoneWeight` | Piece weights (3 dp) |
| `purity`, `fineness`, `metalType` | Metal identity |
| `metalRate`, `metalValue`, `makingCharge`, `wastageAmount`, `stoneValue`, `otherCharges`, `discount` | Pricing components (2 dp) |
| `taxableValue`, `cgstRate`, `cgstAmount`, `sgstRate`, `sgstAmount`, `igstRate`, `igstAmount`, `lineTotal` | Tax snapshot |
| `costBasis` | Piece `totalCost` at sale time |

Example line object as shown in invoice detail:

```json
{
  "description": "Aura Solitaire Ring (18K)",
  "hsnCode": "7113",
  "quantity": 1,
  "grossWeight": "4.620",
  "netWeight": "4.120",
  "stoneWeight": "0.500",
  "purity": "18K",
  "fineness": 750,
  "metalType": "GOLD",
  "metalRate": "6220.00",
  "metalValue": "25626.40",
  "makingCharge": "4100.22",
  "wastageAmount": "1025.06",
  "stoneValue": "63000.00",
  "otherCharges": "0.00",
  "discount": "0.00",
  "taxableValue": "93751.68",
  "cgstRate": "1.50",
  "cgstAmount": "1406.28",
  "sgstRate": "1.50",
  "sgstAmount": "1406.28",
  "igstRate": "0.00",
  "igstAmount": "0.00",
  "lineTotal": "96564.24",
  "costBasis": "75713.20"
}
```

### 11.2 `SalesInvoice` totals

```json
{
  "invoiceNo": "INV/JB/26-27/0001",
  "channel": "RETAIL",
  "status": "PAID",
  "businessDate": "2026-04-20T07:15:00.000Z",
  "placeOfSupply": "Rajasthan",
  "subtotal": "93751.68",
  "discountTotal": "0.00",
  "taxableValue": "93751.68",
  "cgstTotal": "1406.28",
  "sgstTotal": "1406.28",
  "igstTotal": "0.00",
  "roundOff": "-0.24",
  "grandTotal": "96564.00",
  "amountPaid": "96564.00",
  "creditTotal": "0.00"
}
```

`balanceDue = grandTotal − amountPaid − creditTotal` (computed by `invoiceBalance`).

### 11.3 `SalesOrder` / `SalesOrderLine` (wholesale quotation/order)

Lines carry the same pricing/tax snapshot fields as invoice lines (`grossValue`, `discount`, `discountPct` are represented through the snapshot; `returnedQty` does not exist). Order header fields: `orderNo` (`WS/…`), `channel = WHOLESALE`, `status`, `validUntil`, `expectedDeliveryDate`, `paymentTermsDays`, `subtotal`, `discountTotal`, `taxableValue`, `cgstTotal`, `sgstTotal`, `igstTotal`, `roundOff`, `grandTotal`, `notes`, `createdById`, `approvedById`, `approvedAt`, `completedAt`.

### 11.4 Purchase order and GRN lines

`PurchaseOrderLine` snapshots: `description`, `purity`, `fineness`, `metalType`, `quantity`, `receivedQty`, `estimatedGrossWeight`, `estimatedNetWeight`, `ratePerGram`, `metalValue`, `makingType`, `makingValue`, `makingAmount`, `wastagePct`, `wastageAmount`, `stoneValuePerPiece`, `unitPurchaseValue`, `lineTotal`, `lineTax`, HSN/GST from category at receipt.

`GoodsReceiptLine` stores: `purchaseOrderLineId`, `inventoryItemId`, `description`, `grossWeight`, `netWeight`, `stoneWeight`, `otherDeduction`, `ratePerGram`, `metalCost`, `wastageCost`, `makingCost`, `stoneCost`, `otherCost`, `costPurchase`, `totalCost`, `hallmarkNo`, `huid`, `certificateNo`, `lineTotal`.

### 11.5 Ledger movement lines

A `StockMovement` has `movementNo` (`MV-000001`), `type`, `businessDate`, `referenceType` (`SALES_INVOICE`, `PURCHASE_ORDER`, `STOCK_TRANSFER`, `INVENTORY_ITEM`, `SALES_RETURN`…), `referenceId`, `notes`, `createdById`. Each `StockMovementLine` has `stockObjectId`, `locationId`, `bucket`, `quantityDelta`, plus optional weight/carat deltas and `transferLineId`.

Example — adjustment movement:

```json
{
  "movementNo": "MV-000001",
  "type": "ADJUSTMENT",
  "referenceType": "INVENTORY_ITEM",
  "referenceId": "clx_item_0001",
  "notes": "Available → Quarantine at JB: Stone inspection found a loose prong",
  "lines": [
    { "stockObjectId": "clx_stock_0001", "locationId": "clx_jb_location", "bucket": "AVAILABLE", "quantityDelta": -1 },
    { "stockObjectId": "clx_stock_0001", "locationId": "clx_jb_location", "bucket": "QUARANTINE", "quantityDelta": 1 }
  ]
}
```

### 11.6 Audit metadata examples

| Action | Entity type | Example metadata |
| --- | --- | --- |
| `SALE_CREATED` | `SalesInvoice` | `{"invoiceNo":"INV/JB/26-27/0001","grandTotal":"96564.00","pieces":1}` |
| `GOODS_RECEIPT_POSTED` | `GoodsReceipt` | `{ "grnNo": "GRN/CW/26-27/0001", "itemsCreated": 1, "itemCodes": ["ITM-00001"] }` (shape may vary by action) |
| `RATE_PUBLISHED` | `MetalRate` | `{"metalType":"GOLD","purity":"22K","fineness":916,"ratePerGram":"7625.50","effectiveFrom":"2026-04-18T09:00:00.000Z","source":"MCX opening"}` |
| `STOCK_ADJUSTED` | `InventoryItem` | `{"itemCode":"ITM-00001","movementNo":"MV-000001","fromBucket":"AVAILABLE","toBucket":"QUARANTINE","locationCode":"JB","reason":"..."}` |
| `PARTY_CREATED` | `Party` | `{"name":"Kundan & Sons Jewellers","roles":{"customer":false,"dealer":true,"supplier":true},"city":"Mumbai"}` |
| `TRANSFER_RECEIVED` | `StockTransfer` | counts and completion flag (exact key names are internal; summary text carries the counts) |

Audit rows expose `actorName`, `action`, `entityType`, `entityId`, `summary`, `metadata`, `locationId`, `createdAt`.

---

## 12. Report payloads

Types from `src/lib/reports.ts`; the same objects feed the `/reports` pages and Excel exports.

```ts
interface ReportRange {
  from: Date;
  to: Date;
  locationIds: string[];
  locationLabel: string;
}
```

### 12.1 `SalesReport`

```ts
{
  kind: "sales";
  from: Date;
  to: Date;
  locationLabel: string;
  totals: {
    invoiceCount: number;
    subtotal: number;
    discount: number;
    taxable: number;
    tax: number;
    grandTotal: number;
    collected: number;
    outstanding: number;
    returnsCount: number;
    returnsTotal: number;
    avgTicket: number;
  };
  byDay: Array<{ date: string; count: number; total: number; taxable: number }>;
  byLocation: GroupRow[];
  byChannel: GroupRow[];
  byMetal: Array<{ metal: string; count: number; netWeight: number; taxable: number; total: number }>;
  topDesigns: Array<{ description: string; count: number; netWeight: number; total: number }>;
  paymentMix: Array<{ method: string; count: number; amount: number }>;
  invoices: InvoiceRow[];
}

interface GroupRow {
  label: string;
  count: number;
  taxable: number;
  tax: number;
  total: number;
  secondary?: string;
}

interface InvoiceRow {
  id: string;
  invoiceNo: string;
  date: Date;
  party: string | null;
  location: string;
  channel: string;
  status: string;
  taxableValue: number;
  tax: number;
  grandTotal: number;
  amountPaid: number;
  balance: number;
}
```

`invoices` includes non-cancelled invoices whose `businessDate` is within `[from 00:00, to+1 00:00)`. Report row `balance` is computed as `grandTotal − amountPaid` (clamped at 0) in the row builder; `totals.outstanding` and other aggregates follow the report's own calculations in `reports.ts`.

### 12.2 `InventoryReport`

```ts
{
  kind: "inventory";
  asOf: Date;
  locationLabel: string;
  includeCost: boolean;
  totals: {
    availablePieces: number;
    heldPieces: number;
    unsellablePieces: number;
    totalCostValue: number;
    metalFineWeight: number;
    metalValue: number;
    stoneCarats: number;
    stoneValue: number;
  };
  byBucket: Array<{ bucket: string; pieces: number; costValue: number }>;
  byLocation: Array<{ location: string; available: number; reserved: number; inTransit: number; quarantine: number; other: number; costValue: number }>;
  byCategory: Array<{ category: string; available: number; held: number; netWeight: number; costValue: number }>;
  metalLots: Array<{ lotCode: string; metal: string; purity: string; location: string; bucket: string; netWeight: number; fineWeight: number; value: number }>;
  stoneLots: Array<{ lotCode: string; stone: string; quality: string; location: string; bucket: string; carats: number; value: number }>;
  lowStock: Array<{ design: string; sku: string; category: string; purity: string; available: number; reorderLevel: number; gap: number }>;
}
```

Stock is as of now; the range only scopes locations. When `includeCost = false`, cost/value fields are zeroed and `includeCost` is `false`.

### 12.3 `FinanceReport`

```ts
{
  kind: "finance";
  from: Date;
  to: Date;
  locationLabel: string;
  receivableTotal: number;
  payableTotal: number;
  receivableAgeing: Array<{ bucket: string; count: number; amount: number }>;
  payableAgeing: Array<{ bucket: string; count: number; amount: number }>;
  movements: {
    receipts: number;
    supplierPayments: number;
    refunds: number;
    receiptCount: number;
    supplierPaymentCount: number;
    refundCount: number;
  };
  byMethod: Array<{ method: string; receipts: number; payments: number }>;
  topDebtors: Array<{ party: string; phone: string | null; balance: number; oldestDays: number; invoices: number }>;
  topCreditors: Array<{ party: string; balance: number; oldestDays: number; orders: number }>;
  receipts: Array<{
    paymentNo: string;
    date: Date;
    party: string;
    type: string;
    method: string;
    reference: string | null;
    against: string | null;
    location: string;
    amount: number;
  }>;
}
```

Ageing buckets: `0–30 days`, `31–60 days`, `61–90 days`, `Over 90 days`. Receivable ageing sums invoices in `ISSUED | PARTIALLY_PAID` with positive `grandTotal − amountPaid`. Payable ageing sums POs in `ORDERED | PARTIALLY_RECEIVED | RECEIVED` with positive `totalAmount − amountPaid`.

### 12.4 `GstReport`

```ts
{
  kind: "gst";
  from: Date;
  to: Date;
  locationLabel: string;
  totals: {
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    totalTax: number;
    invoiceValue: number;
    invoices: number;
  };
  byRate: Array<{ rate: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number; invoiceValue: number }>;
  byHsn: Array<{ hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number; invoiceValue: number; quantity: number }>;
  supplies: Array<{
    invoiceNo: string;
    date: Date;
    party: string | null;
    gstin: string | null;
    location: string;
    placeOfSupply: string | null;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    grandTotal: number;
  }>;
}
```

GST figures are aggregated from snapshotted `SalesInvoiceLine` tax rates and amounts of non-cancelled invoices within the period.

### 12.5 Workbook export responses

Covered in [API — Excel export HTTP route](./api.md#5-excel-export-http-route): `200` binary `.xlsx`, `404 { "error": "Unknown report." }`, `403/500 { "error": "<message>" }`. Export filenames:

| Report | Filename |
| --- | --- |
| sales | `aurum-sales-register-{from}-to-{to}.xlsx` |
| inventory | `aurum-stock-valuation-{to}.xlsx` |
| finance | `aurum-receivables-payables-{from}-to-{to}.xlsx` |
| gst | `aurum-gst-summary-{from}-to-{to}.xlsx` |

---

## 13. Generated identifiers and document examples

| Document | Pattern | First example | Notes |
| --- | --- | --- | --- |
| Retail / wholesale invoice | `INV/{LOCATION_CODE}/{FY}/####` | `INV/JB/26-27/0001` | Sequence key `INVOICE:{location.code}:{fy}`; per location, per financial year |
| Wholesale quote/order | `WS/{FY}/####` | `WS/26-27/0001` | Global per financial year |
| Purchase order | `PO/{FY}/####` | `PO/26-27/0001` | Global per financial year |
| Goods receipt | `GRN/{LOCATION_CODE}/{FY}/####` | `GRN/CW/26-27/0001` | Per receiving location |
| Stock transfer | `TR/{FY}/####` | `TR/26-27/0001` | Global per financial year |
| Customer receipt | `RCPT/{FY}/####` | `RCPT/26-27/0001` | Global per financial year |
| Supplier payment | `PAY/{FY}/####` | `PAY/26-27/0001` | Global per financial year |
| Credit note / sales return | `CN/{FY}/####` | `CN/26-27/0001` | Global per financial year |
| Stock movement | `MV-######` | `MV-000001` | 6-digit global sequence |
| Piece item code | `ITM-#####` | `ITM-00001` | 5-digit, unique |
| Piece barcode | `AUR#######` | `AUR0000001` | 7-digit, unique |
| Metal rate | cuid | `clx_rate_0005` | `id` only; no document number |
| Audit entry | cuid | `clx_audit_…` | `id` only |

`FY` is the Indian financial year (`YY-YY`, 1 April – 31 March; e.g. April 2026 → `26-27`). Document numbers are allocated by `nextDocumentNumber()` inside the posting transaction and are never reused after cancellations.

---

## 14. Error message quick index

This index groups the most common error strings returned in `{ ok: false, error }`.

### Authentication and access

- `Enter a valid email address.` · `Enter your password.`
- `That email and password don’t match. Check them and try again.`
- `Too many attempts. Wait a minute and try again.`
- `This account has been suspended. Speak to your administrator.`
- `Session expired.` (location switch)
- `Your session has expired. Please sign in again.`
- `You do not have permission to perform this action.`
- `You do not have permission to confirm wholesale orders.`
- `You do not have permission to dispatch wholesale orders.`
- `You do not have permission to post goods receipts.`
- `You do not have permission to record wholesale receipts.`
- `You do not have permission to grant discounts. Ask a branch manager to approve this sale.`
- `You do not have access to this location.`
- `You do not have access to all locations.`
- `You do not have access to that location.`
- `You do not have access to this transfer.`
- `You do not have access to either location in this transfer.`
- `Only a user with access to the fulfilling location can approve and allocate this transfer.`
- `Only a user at the dispatching location can dispatch this transfer.`
- `Only a user at the destination location can receive this transfer.`
- `Select a location to continue.`
- `No active location is assigned to your account.`
- `Invalid order.` · `Invalid transfer.`

### Stock ledger

- `A stock movement needs at least one line.`
- `One or more stock objects no longer exist.`
- A serialized piece cannot exist in more than one stock state at once.
- Balance cannot go negative (thrown by `postMovement` with object/location/bucket context).
- `A scrapped piece cannot be moved between stock buckets.`

### Validation and common record errors

- `Add at least one line to the purchase order.`
- `Add at least one piece to the bill.`
- `Add at least one piece to the quotation.`
- `Select at least one piece to transfer.`
- `Add at least one received piece.`
- `Select at least one piece to return.`
- `Choose at least one line to receive.`
- `A record with these unique details already exists.`
- `That record no longer exists. Refresh the page and try again.`
- `Some details are missing or in the wrong format. Check the form and try again.`
- `Something went wrong while saving. Nothing was changed — please try again.`
