import Decimal from "decimal.js";

/**
 * Jewellery pricing engine — pure, decimal-safe, shared by server and client previews.
 * All inputs and outputs are decimal strings so no value passes through a JS float.
 */

export type MakingType = "PERCENT" | "PER_GRAM" | "FLAT";

export interface PricingInput {
  netWeight: string;
  ratePerGram: string;
  makingType: MakingType;
  makingValue: string;
  wastagePct: string;
  stoneValue?: string;
  otherCharges?: string;
  discount?: string;
  gstRate: string;
  interState?: boolean;
}

export interface PricingBreakdown {
  metalValue: string;
  wastageAmount: string;
  makingCharge: string;
  stoneValue: string;
  otherCharges: string;
  grossValue: string;
  discount: string;
  discountPct: string;
  taxableValue: string;
  cgstRate: string;
  cgstAmount: string;
  sgstRate: string;
  sgstAmount: string;
  igstRate: string;
  igstAmount: string;
  totalTax: string;
  lineTotal: string;
}

export const ZERO = "0.00";

export function dec(value: string | number | Decimal | null | undefined) {
  return new Decimal(value ?? 0);
}

export function round2(value: Decimal) {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function round3(value: Decimal) {
  return value.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function money(value: Decimal) {
  return round2(value).toFixed(2);
}

export function weight(value: Decimal | string | number) {
  return round3(dec(value)).toFixed(3);
}

export function fineWeight(netWeight: string | number | Decimal, fineness: number | string) {
  return round3(dec(netWeight).mul(dec(fineness)).div(1000));
}

export function computePricing(input: PricingInput): PricingBreakdown {
  const netWeight = dec(input.netWeight);
  const rate = dec(input.ratePerGram);
  const makingValue = dec(input.makingValue);
  const wastagePct = dec(input.wastagePct);
  const gstRate = dec(input.gstRate);
  const stoneValue = round2(dec(input.stoneValue));
  const otherCharges = round2(dec(input.otherCharges));

  if ([netWeight, rate, makingValue, wastagePct, gstRate, stoneValue, otherCharges].some((v) => v.isNegative())) {
    throw new Error("Pricing inputs cannot be negative.");
  }
  if (gstRate.gt(100)) throw new Error("Tax rate cannot exceed 100%.");

  const metalValue = round2(netWeight.mul(rate));
  const wastageAmount = round2(metalValue.mul(wastagePct).div(100));

  let makingCharge: Decimal;
  if (input.makingType === "PERCENT") {
    makingCharge = round2(metalValue.mul(makingValue).div(100));
  } else if (input.makingType === "PER_GRAM") {
    makingCharge = round2(netWeight.mul(makingValue));
  } else {
    makingCharge = round2(makingValue);
  }

  const grossValue = round2(
    metalValue.plus(wastageAmount).plus(makingCharge).plus(stoneValue).plus(otherCharges),
  );

  const discount = round2(dec(input.discount));
  if (discount.isNegative()) throw new Error("Discount cannot be negative.");
  if (discount.gt(grossValue)) throw new Error("Discount cannot exceed the line value.");
  if (grossValue.isZero() && !discount.isZero()) throw new Error("Discount cannot exceed the line value.");

  const discountPct = grossValue.isZero()
    ? dec(0)
    : round2(discount.div(grossValue).mul(100));

  const taxableValue = round2(grossValue.minus(discount));

  let cgstRate = dec(0);
  let cgstAmount = dec(0);
  let sgstRate = dec(0);
  let sgstAmount = dec(0);
  let igstRate = dec(0);
  let igstAmount = dec(0);

  if (gstRate.gt(0)) {
    if (input.interState) {
      igstRate = gstRate;
      igstAmount = round2(taxableValue.mul(igstRate).div(100));
    } else {
      cgstRate = gstRate.div(2);
      sgstRate = gstRate.div(2);
      cgstAmount = round2(taxableValue.mul(cgstRate).div(100));
      sgstAmount = round2(taxableValue.mul(sgstRate).div(100));
    }
  }

  const totalTax = round2(cgstAmount.plus(sgstAmount).plus(igstAmount));
  const lineTotal = round2(taxableValue.plus(totalTax));

  return {
    metalValue: money(metalValue),
    wastageAmount: money(wastageAmount),
    makingCharge: money(makingCharge),
    stoneValue: money(stoneValue),
    otherCharges: money(otherCharges),
    grossValue: money(grossValue),
    discount: money(discount),
    discountPct: round2(discountPct).toFixed(2),
    taxableValue: money(taxableValue),
    cgstRate: round2(cgstRate).toFixed(2),
    cgstAmount: money(cgstAmount),
    sgstRate: round2(sgstRate).toFixed(2),
    sgstAmount: money(sgstAmount),
    igstRate: round2(igstRate).toFixed(2),
    igstAmount: money(igstAmount),
    totalTax: money(totalTax),
    lineTotal: money(lineTotal),
  };
}

export interface TotalsLine {
  taxableValue: string;
  discount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  lineTotal: string;
}

export interface InvoiceTotals {
  subtotal: string;
  discountTotal: string;
  taxableValue: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundOff: string;
  grandTotal: string;
}

/** Sums already-rounded invoice lines and rounds the grand total to the nearest rupee. */
export function computeInvoiceTotals(lines: TotalsLine[]): InvoiceTotals {
  let subtotal = dec(0);
  let discountTotal = dec(0);
  let taxableValue = dec(0);
  let cgstTotal = dec(0);
  let sgstTotal = dec(0);
  let igstTotal = dec(0);
  let lineTotal = dec(0);

  for (const line of lines) {
    subtotal = subtotal.plus(dec(line.taxableValue)).plus(dec(line.discount));
    discountTotal = discountTotal.plus(dec(line.discount));
    taxableValue = taxableValue.plus(dec(line.taxableValue));
    cgstTotal = cgstTotal.plus(dec(line.cgstAmount));
    sgstTotal = sgstTotal.plus(dec(line.sgstAmount));
    igstTotal = igstTotal.plus(dec(line.igstAmount));
    lineTotal = lineTotal.plus(dec(line.lineTotal));
  }

  const grandTotal = lineTotal.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const roundOff = round2(grandTotal.minus(lineTotal));

  return {
    subtotal: money(subtotal),
    discountTotal: money(discountTotal),
    taxableValue: money(taxableValue),
    cgstTotal: money(cgstTotal),
    sgstTotal: money(sgstTotal),
    igstTotal: money(igstTotal),
    taxTotal: money(cgstTotal.plus(sgstTotal).plus(igstTotal)),
    roundOff: money(roundOff),
    grandTotal: money(grandTotal),
  };
}

/** Tax-inclusive base after stripping tax (used for purchase cost calculations). */
export function taxExclusiveAmount(inclusive: string | number | Decimal, gstRate: string | number | Decimal) {
  const rate = dec(gstRate);
  return round2(dec(inclusive).mul(100).div(rate.plus(100)));
}

export function percentOf(value: string | number | Decimal, pct: string | number | Decimal) {
  return round2(dec(value).mul(dec(pct)).div(100));
}
