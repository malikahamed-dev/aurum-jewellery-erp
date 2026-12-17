import type { MakingType, MetalType } from "@prisma/client";
import type { SessionUser } from "../src/lib/auth";
import type { SeedMaking, SeedMetal, SeedStone } from "./seed-catalog";

export type Pace = "fast" | "medium" | "slow";

export interface VariantInfo {
  id: string;
  sku: string;
  designName: string;
  categoryName: string;
  categoryId: string;
  designId: string;
  metalType: SeedMetal;
  purity: string;
  fineness: number;
  size: string | null;
  gstRate: string;
  imageKey: string;
  makingType: SeedMaking;
  makingValue: string;
  wastagePct: string;
  pace: Pace;
  netMin: number;
  netMax: number;
  stones: SeedStone[];
}

export interface RatePoint {
  metalType: SeedMetal;
  purity: string;
  fineness: number;
  ratePerGram: number;
  effectiveFrom: Date;
  source: string;
}

export interface PieceInfo {
  id: string;
  itemCode: string;
  barcode: string;
  locationCode: string;
  variantSku: string;
  designName: string;
  categoryName: string;
  metalType: SeedMetal;
  purity: string;
  fineness: number;
  gstRate: string;
  size: string | null;
  netWeight: string;
  grossWeight: string;
  stoneWeight: string;
  stoneValue: string;
  makingType: SeedMaking;
  makingValue: string;
  wastagePct: string;
  imageKey: string;
  pace: Pace;
}

export type SeedUserKey =
  | "owner"
  | "warehouse"
  | "branch"
  | "cashier"
  | "wholesale"
  | "accounts"
  | "purchase"
  | "ahmedabad";

export interface SeedLocation {
  id: string;
  code: string;
  name: string;
  state: string | null;
  type: "CENTRAL_WAREHOUSE" | "BRANCH";
}

export interface SeedContext {
  users: Record<SeedUserKey, SessionUser>;
  locations: Record<string, SeedLocation>;
  locationByCode: Record<string, SeedLocation>;
  /** Available stock pool per location code. */
  pools: Record<string, PieceInfo[]>;
  /** Every piece ever created, keyed by stock object id. */
  piecesById: Map<string, PieceInfo>;
  variants: Map<string, VariantInfo>;
  rates: RatePoint[];
  partyIds: Record<string, string>;
  rng: () => number;
}

export const LOCATION_CODES = ["CW", "JB", "MUM", "AHM"] as const;

/** Deterministic PRNG so the demo data is stable between resets. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function round(value: number, dp: number) {
  const f = 10 ** dp;
  return Math.round((value + Number.EPSILON) * f) / f;
}

export const DAY = 24 * 60 * 60 * 1000;

/** Date `days` ago at a given local hour/minute. */
export function daysAgo(days: number, hour = 12, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export function pickWeighted<T>(items: T[], weight: (item: T) => number, rng: () => number): T {
  const weights = items.map(weight);
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i]!;
    if (roll <= 0) return items[i]!;
  }
  return items[items.length - 1]!;
}

export type { MakingType, MetalType, SeedMaking, SeedMetal };
