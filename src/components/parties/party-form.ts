/** Shared, serialisable shapes for the party create/edit form (safe for client and server). */

export const PRICE_TIERS = ["STANDARD", "PREFERRED", "PREMIER"] as const;
export type PriceTier = (typeof PRICE_TIERS)[number];

export const PRICE_TIER_LABEL: Record<PriceTier, string> = {
  STANDARD: "Standard",
  PREFERRED: "Preferred",
  PREMIER: "Premier",
};

export interface PartyFormValues {
  type: "INDIVIDUAL" | "BUSINESS";
  name: string;
  phone: string;
  email: string;
  gstin: string;
  pan: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  notes: string;
  isCustomer: boolean;
  isDealer: boolean;
  isSupplier: boolean;
  customerCreditLimit: string;
  customerCreditDays: string;
  dealerFirmName: string;
  dealerPriceTier: PriceTier;
  dealerDiscountPct: string;
  dealerCreditLimit: string;
  dealerCreditDays: string;
  supplierCategory: string;
  supplierPaymentTermsDays: string;
}

export const EMPTY_PARTY_FORM: PartyFormValues = {
  type: "INDIVIDUAL",
  name: "",
  phone: "",
  email: "",
  gstin: "",
  pan: "",
  address: "",
  city: "",
  state: "",
  pincode: "",
  notes: "",
  isCustomer: false,
  isDealer: false,
  isSupplier: false,
  customerCreditLimit: "0",
  customerCreditDays: "0",
  dealerFirmName: "",
  dealerPriceTier: "STANDARD",
  dealerDiscountPct: "0",
  dealerCreditLimit: "0",
  dealerCreditDays: "0",
  supplierCategory: "",
  supplierPaymentTermsDays: "0",
};

/** Plain object passed from server pages to the client dialog. */
export interface PartyFormParty {
  id: string;
  type: "INDIVIDUAL" | "BUSINESS";
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  pan: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  notes: string | null;
  customerProfile: { creditLimit: string; creditDays: number } | null;
  dealerProfile: {
    firmName: string | null;
    priceTier: string;
    discountPct: string;
    creditLimit: string;
    creditDays: number;
  } | null;
  supplierProfile: { category: string | null; paymentTermsDays: number } | null;
}

function plainNumber(value: string) {
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : "0";
}

function normaliseTier(value: string | undefined): PriceTier {
  return (PRICE_TIERS as readonly string[]).includes(value ?? "") ? (value as PriceTier) : "STANDARD";
}

export function partyToFormValues(party: PartyFormParty): PartyFormValues {
  return {
    type: party.type,
    name: party.name,
    phone: party.phone ?? "",
    email: party.email ?? "",
    gstin: party.gstin ?? "",
    pan: party.pan ?? "",
    address: party.address ?? "",
    city: party.city ?? "",
    state: party.state ?? "",
    pincode: party.pincode ?? "",
    notes: party.notes ?? "",
    isCustomer: Boolean(party.customerProfile),
    isDealer: Boolean(party.dealerProfile),
    isSupplier: Boolean(party.supplierProfile),
    customerCreditLimit: party.customerProfile ? plainNumber(party.customerProfile.creditLimit) : "0",
    customerCreditDays: party.customerProfile ? String(party.customerProfile.creditDays) : "0",
    dealerFirmName: party.dealerProfile?.firmName ?? "",
    dealerPriceTier: normaliseTier(party.dealerProfile?.priceTier),
    dealerDiscountPct: party.dealerProfile ? plainNumber(party.dealerProfile.discountPct) : "0",
    dealerCreditLimit: party.dealerProfile ? plainNumber(party.dealerProfile.creditLimit) : "0",
    dealerCreditDays: party.dealerProfile ? String(party.dealerProfile.creditDays) : "0",
    supplierCategory: party.supplierProfile?.category ?? "",
    supplierPaymentTermsDays: party.supplierProfile ? String(party.supplierProfile.paymentTermsDays) : "0",
  };
}
