import { describe, expect, it } from "vitest";
import {
  computeInvoiceTotals,
  computePricing,
  fineWeight,
  money,
  percentOf,
  round2,
  round3,
  taxExclusiveAmount,
  weight,
  type PricingInput,
} from "@/lib/pricing";
import { dec } from "@/lib/pricing";

const base: PricingInput = {
  netWeight: "10.000",
  ratePerGram: "6842.50",
  makingType: "PERCENT",
  makingValue: "12",
  wastagePct: "0",
  stoneValue: "0",
  otherCharges: "0",
  discount: "0",
  gstRate: "3",
  interState: false,
};

describe("computePricing", () => {
  it("prices a simple gold piece with intra-state CGST/SGST split", () => {
    const p = computePricing(base);
    expect(p.metalValue).toBe("68425.00");
    expect(p.makingCharge).toBe("8211.00");
    expect(p.wastageAmount).toBe("0.00");
    expect(p.grossValue).toBe("76636.00");
    expect(p.taxableValue).toBe("76636.00");
    expect(p.cgstRate).toBe("1.50");
    expect(p.sgstRate).toBe("1.50");
    expect(p.cgstAmount).toBe("1149.54");
    expect(p.sgstAmount).toBe("1149.54");
    expect(p.igstAmount).toBe("0.00");
    expect(p.totalTax).toBe("2299.08");
    expect(p.lineTotal).toBe("78935.08");
  });

  it("uses IGST for inter-state supplies and no CGST/SGST", () => {
    const p = computePricing({ ...base, interState: true });
    expect(p.cgstRate).toBe("0.00");
    expect(p.sgstRate).toBe("0.00");
    expect(p.cgstAmount).toBe("0.00");
    expect(p.sgstAmount).toBe("0.00");
    expect(p.igstRate).toBe("3.00");
    expect(p.igstAmount).toBe("2299.08");
    expect(p.lineTotal).toBe("78935.08");
  });

  it("handles per-gram making, wastage, stone value, other charges and a discount", () => {
    const p = computePricing({
      netWeight: "12.345",
      ratePerGram: "4321.10",
      makingType: "PER_GRAM",
      makingValue: "450",
      wastagePct: "2",
      stoneValue: "1500",
      otherCharges: "250",
      discount: "500",
      gstRate: "3",
      interState: false,
    });
    expect(p.metalValue).toBe("53343.98");
    expect(p.wastageAmount).toBe("1066.88");
    expect(p.makingCharge).toBe("5555.25");
    expect(p.grossValue).toBe("61716.11");
    expect(p.discount).toBe("500.00");
    expect(p.discountPct).toBe("0.81");
    expect(p.taxableValue).toBe("61216.11");
    expect(p.cgstAmount).toBe("918.24");
    expect(p.sgstAmount).toBe("918.24");
    expect(p.totalTax).toBe("1836.48");
    expect(p.lineTotal).toBe("63052.59");
  });

  it("supports flat making charges and zero-GST lines", () => {
    const p = computePricing({
      netWeight: "2.500",
      ratePerGram: "100",
      makingType: "FLAT",
      makingValue: "0",
      wastagePct: "0",
      gstRate: "0",
    });
    expect(p.metalValue).toBe("250.00");
    expect(p.makingCharge).toBe("0.00");
    expect(p.totalTax).toBe("0.00");
    expect(p.cgstRate).toBe("0.00");
    expect(p.lineTotal).toBe("250.00");
  });

  it("keeps decimal precision on repeating fractions", () => {
    // 1.005 × 100.10 = 100.6005 → 100.60 (half-up on the third decimal)
    const p = computePricing({
      netWeight: "1.005",
      ratePerGram: "100.10",
      makingType: "FLAT",
      makingValue: "0",
      wastagePct: "0",
      gstRate: "3",
    });
    expect(p.metalValue).toBe("100.60");
    // 100.60 × 1.5% = 1.509 → 1.51
    expect(p.cgstAmount).toBe("1.51");
    expect(p.lineTotal).toBe("103.62");
  });

  it("rejects negative inputs, oversized tax and discounts above the line value", () => {
    expect(() => computePricing({ ...base, netWeight: "-1" })).toThrow(/negative/);
    expect(() => computePricing({ ...base, ratePerGram: "-1" })).toThrow(/negative/);
    expect(() => computePricing({ ...base, gstRate: "101" })).toThrow(/100%/);
    expect(() => computePricing({ ...base, discount: "-5" })).toThrow(/negative/);
    expect(() => computePricing({ ...base, discount: "999999" })).toThrow(/exceed/);
  });
});

describe("computeInvoiceTotals", () => {
  it("sums rounded lines and rounds the grand total to the nearest rupee", () => {
    const totals = computeInvoiceTotals([
      {
        taxableValue: "61216.11",
        discount: "500.00",
        cgstAmount: "918.24",
        sgstAmount: "918.24",
        igstAmount: "0.00",
        lineTotal: "63052.59",
      },
      {
        taxableValue: "100.00",
        discount: "0.00",
        cgstAmount: "1.50",
        sgstAmount: "1.50",
        igstAmount: "0.00",
        lineTotal: "103.00",
      },
    ]);
    expect(totals.subtotal).toBe("61816.11");
    expect(totals.discountTotal).toBe("500.00");
    expect(totals.taxableValue).toBe("61316.11");
    expect(totals.cgstTotal).toBe("919.74");
    expect(totals.sgstTotal).toBe("919.74");
    expect(totals.igstTotal).toBe("0.00");
    expect(totals.taxTotal).toBe("1839.48");
    expect(totals.grandTotal).toBe("63156.00");
    expect(totals.roundOff).toBe("0.41");
  });

  it("returns zeroed totals for an empty invoice", () => {
    const totals = computeInvoiceTotals([]);
    expect(totals.grandTotal).toBe("0.00");
    expect(totals.taxTotal).toBe("0.00");
    expect(totals.roundOff).toBe("0.00");
  });
});

describe("weight & tax helpers", () => {
  it("computes fine weight from fineness and rounds to 3 places", () => {
    expect(fineWeight("10", 916).toFixed(3)).toBe("9.160");
    expect(fineWeight("12.345", 750).toFixed(3)).toBe("9.259");
    expect(fineWeight(1, 999).toFixed(3)).toBe("0.999");
  });

  it("strips inclusive GST to a tax-exclusive base", () => {
    expect(taxExclusiveAmount("103", 3).toFixed(2)).toBe("100.00");
    expect(taxExclusiveAmount("1000", 0).toFixed(2)).toBe("1000.00");
  });

  it("rounds decimals half-up", () => {
    expect(round2(dec("2.345")).toFixed(2)).toBe("2.35");
    expect(round3(dec("2.3455")).toFixed(3)).toBe("2.346");
    expect(percentOf("500", "12").toFixed(2)).toBe("60.00");
    expect(money(dec("1.005"))).toBe("1.01");
    expect(weight("9.1")).toBe("9.100");
  });
});
