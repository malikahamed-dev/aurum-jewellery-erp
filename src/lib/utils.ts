import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import Decimal from "decimal.js";
import { format, formatDistanceToNowStrict, isValid, parseISO } from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type Numeric = string | number | Decimal | null | undefined;

export function toNumber(value: Numeric): number {
  if (value === null || value === undefined) return 0;
  const n = Number(value.toString());
  return Number.isFinite(n) ? n : 0;
}

export function formatINR(
  value: Numeric,
  options: { decimals?: number; compact?: boolean; symbol?: boolean } = {},
) {
  const { decimals = 2, compact = false, symbol = true } = options;
  const n = toNumber(value);
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const symbolStr = symbol ? "₹" : "";

  if (compact) {
    if (abs >= 1_00_00_000) {
      return `${sign}${symbolStr}${(abs / 1_00_00_000).toFixed(2)} Cr`;
    }
    if (abs >= 1_00_000) {
      return `${sign}${symbolStr}${(abs / 1_00_000).toFixed(2)} L`;
    }
    if (abs >= 1_000) {
      return `${sign}${symbolStr}${(abs / 1_000).toFixed(1)} K`;
    }
  }

  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs);
  return `${sign}${symbolStr}${formatted}`;
}

export function formatNumber(value: Numeric, decimals = 0) {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(toNumber(value));
}

export function formatWeight(value: Numeric, unit: "g" | "ct" = "g", decimals = 3) {
  return `${formatNumber(value, decimals)} ${unit}`;
}

export function formatQty(value: Numeric) {
  return formatNumber(value, 0);
}

export function toDate(value: Date | string): Date {
  return value instanceof Date ? value : parseISO(value);
}

export function formatDate(value: Date | string | null | undefined, pattern = "dd MMM yyyy") {
  if (!value) return "—";
  const d = toDate(value);
  return isValid(d) ? format(d, pattern) : "—";
}

export function formatDateTime(value: Date | string | null | undefined) {
  if (!value) return "—";
  const d = toDate(value);
  return isValid(d) ? format(d, "dd MMM yyyy, h:mm a") : "—";
}

export function timeAgo(value: Date | string | null | undefined) {
  if (!value) return "—";
  const d = toDate(value);
  if (!isValid(d)) return "—";
  return `${formatDistanceToNowStrict(d, { addSuffix: false })} ago`;
}

export function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

/** Human friendly relative label for a date filter chip. */
export function financialYear(date = new Date()) {
  const y = date.getFullYear();
  const m = date.getMonth();
  const start = m >= 3 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}

export function slugify(input: string) {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** yyyy-MM-dd for <input type="date"> values. */
export function toDateInput(value: Date | string | null | undefined) {
  if (!value) return "";
  const d = toDate(value);
  return isValid(d) ? format(d, "yyyy-MM-dd") : "";
}

/** Start of day for a yyyy-MM-dd string (or undefined when blank/invalid). */
export function parseDateInput(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const d = parseISO(value);
  return isValid(d) ? d : undefined;
}

export function formatPct(value: number | string, decimals = 1) {
  const n = toNumber(value);
  return `${n > 0 ? "+" : ""}${n.toFixed(decimals)}%`;
}

export function csvEscape(value: unknown) {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
