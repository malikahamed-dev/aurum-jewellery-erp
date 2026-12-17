import { prisma } from "@/lib/prisma";

export interface RateQuote {
  metalType: "GOLD" | "SILVER" | "PLATINUM";
  purity: string;
  fineness: number;
  label: string;
  ratePerGram: string;
  previousRate: string | null;
  changeAbs: number;
  changePct: number;
  effectiveFrom: string;
  source: string;
}

const TICKER_SERIES: Array<{ metalType: "GOLD" | "SILVER"; purity: string; label: string }> = [
  { metalType: "GOLD", purity: "22K", label: "Gold 22K" },
  { metalType: "GOLD", purity: "18K", label: "Gold 18K" },
  { metalType: "SILVER", purity: "925", label: "Silver 925" },
];

/**
 * Latest rate per tracked series plus the change against the previous published rate.
 * Reads a bounded window (last 14 days) so this stays cheap on every page render.
 */
export async function getLatestRates(): Promise<RateQuote[]> {
  const since = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000);
  const rows = await prisma.metalRate.findMany({
    where: { effectiveFrom: { gte: since } },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });

  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.metalType}|${row.purity}`;
    const list = grouped.get(key) ?? [];
    if (list.length < 2) list.push(row);
    grouped.set(key, list);
  }

  const quotes: RateQuote[] = [];
  for (const series of TICKER_SERIES) {
    const list = grouped.get(`${series.metalType}|${series.purity}`);
    if (!list?.length) continue;
    const latest = list[0]!;
    const prev = list[1];
    const rate = Number(latest.ratePerGram);
    const previous = prev ? Number(prev.ratePerGram) : null;
    const changeAbs = previous ? rate - previous : 0;
    quotes.push({
      metalType: series.metalType,
      purity: series.purity,
      fineness: latest.fineness,
      label: series.label,
      ratePerGram: latest.ratePerGram.toFixed(2),
      previousRate: prev ? prev.ratePerGram.toFixed(2) : null,
      changeAbs,
      changePct: previous ? (changeAbs / previous) * 100 : 0,
      effectiveFrom: latest.effectiveFrom.toISOString(),
      source: latest.source,
    });
  }
  return quotes;
}

/** Keyed by `${metalType}|${purity}` with the latest rate for pricing previews. */
export async function getLatestRateMap() {
  const rows = await prisma.metalRate.findMany({
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
  const map: Record<string, { ratePerGram: string; fineness: number; effectiveFrom: string }> = {};
  for (const row of rows) {
    const key = `${row.metalType}|${row.purity}`;
    if (!map[key]) {
      map[key] = {
        ratePerGram: row.ratePerGram.toFixed(2),
        fineness: row.fineness,
        effectiveFrom: row.effectiveFrom.toISOString(),
      };
    }
  }
  return map;
}
