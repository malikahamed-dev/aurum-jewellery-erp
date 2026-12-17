import type { BadgeProps } from "@/components/ui/badge";
import { formatINR, formatNumber, toNumber } from "@/lib/utils";

export type Tone = NonNullable<BadgeProps["tone"]>;

export const METAL_LABEL: Record<string, string> = {
  GOLD: "Gold",
  SILVER: "Silver",
  PLATINUM: "Platinum",
};

export function metalLabel(metal: string) {
  return METAL_LABEL[metal] ?? metal.charAt(0) + metal.slice(1).toLowerCase();
}

export function metalTone(metal: string): Tone {
  if (metal === "GOLD") return "brass";
  if (metal === "SILVER") return "slate";
  if (metal === "PLATINUM") return "neutral";
  return "neutral";
}

/** Human label for a variant's making charge rule (PERCENT / PER_GRAM / FLAT). */
export function makingLabel(type: string, value: string | number) {
  const n = toNumber(value);
  if (type === "PERCENT") return `${formatNumber(n, n % 1 === 0 ? 0 : 2)}% of metal`;
  if (type === "PER_GRAM") return `${formatINR(n, { decimals: n % 1 === 0 ? 0 : 2 })}/g`;
  return formatINR(n, { decimals: n % 1 === 0 ? 0 : 2 });
}

export function makingShort(type: string, value: string | number) {
  const n = toNumber(value);
  if (type === "PERCENT") return `${formatNumber(n, n % 1 === 0 ? 0 : 2)}%`;
  if (type === "PER_GRAM") return `₹${formatNumber(n, n % 1 === 0 ? 0 : 2)}/g`;
  return formatINR(n, { decimals: n % 1 === 0 ? 0 : 2 });
}

export function humanise(value: string) {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
}

export const ADJUSTABLE_BUCKETS = ["AVAILABLE", "QUARANTINE", "DAMAGED", "AT_REPAIR"] as const;
export type AdjustableBucket = (typeof ADJUSTABLE_BUCKETS)[number];

export const BUCKET_LABEL: Record<string, string> = {
  AVAILABLE: "Available",
  RESERVED: "Reserved",
  IN_TRANSIT: "In transit",
  QUARANTINE: "Quarantine",
  DAMAGED: "Damaged",
  WIP: "Work in progress",
  AT_REPAIR: "At repair",
};

export function bucketLabel(bucket: string) {
  return BUCKET_LABEL[bucket] ?? humanise(bucket);
}
