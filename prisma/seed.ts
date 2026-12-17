/* eslint-disable no-console */
/**
 * Development seed for Aurum Jewellery ERP.
 * Stock is created through the ledger and trading documents go through the same services the UI uses,
 * with business dates backdated so the dashboard and reports have a realistic sixty-day history.
 */
import { PrismaClient, type MetalType } from "@prisma/client";
import { hashPassword, type SessionLocation, type SessionUser } from "../src/lib/auth";
import { writeAudit } from "../src/lib/audit";
import { BRAND } from "../src/lib/brand";
import { postMovement, type LedgerLineInput, type Tx } from "../src/lib/ledger";
import { computePricing } from "../src/lib/pricing";
import { PERMISSIONS, ROLE_TEMPLATES, permissionsForRole } from "../src/lib/permissions";
import { nextDocumentNumber } from "../src/lib/sequence";
import { financialYear } from "../src/lib/utils";
import { createPurchaseOrder, postGoodsReceipt } from "../src/services/purchasing";
import { recordPayment } from "../src/services/sales";
import {
  approveAndAllocateTransfer,
  cancelTransfer,
  createTransfer,
  dispatchTransfer,
  receiveTransfer,
} from "../src/services/transfers";
import {
  SEED_CATEGORIES,
  SEED_DESIGNS,
  SEED_LOCATIONS,
  SEED_PARTIES,
  SEED_RATES,
  SEED_USERS,
  type SeedMetal,
  type SeedStone,
} from "./seed-catalog";
import {
  DAY,
  daysAgo,
  mulberry32,
  pickWeighted,
  round,
  type Pace,
  type PieceInfo,
  type RatePoint,
  type SeedContext,
  type SeedLocation,
  type SeedUserKey,
  type VariantInfo,
} from "./seed-types";
import { runTrade } from "./seed-trade";

const db = new PrismaClient();
const PASSWORD = "Aurum@2026";
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const HUID_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// ───────────────────────────── small helpers ─────────────────────────────

function makeHuid(rng: () => number, used: Set<string>) {
  for (;;) {
    let s = "";
    for (let i = 0; i < 6; i++) s += HUID_CHARS[Math.floor(rng() * HUID_CHARS.length)];
    if (!used.has(s)) {
      used.add(s);
      return s;
    }
  }
}

/** Latest rate at or before `date` (falls back to the earliest known rate). */
function rateAt(rates: RatePoint[], metalType: SeedMetal, purity: string, date: Date): number {
  const series = rates.filter((r) => r.metalType === metalType && r.purity === purity);
  if (!series.length) throw new Error(`No rate series for ${metalType} ${purity}`);
  let chosen = series[0]!;
  for (const r of series) {
    if (r.effectiveFrom.getTime() <= date.getTime()) chosen = r;
    else break;
  }
  return chosen.ratePerGram;
}

async function resetDatabase() {
  const tables = await db.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE '\\_prisma%'
  `;
  if (!tables.length) return;
  const list = tables.map((t) => `"${t.tablename}"`).join(", ");
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

// ───────────────────────────── identity, locations, catalog ─────────────────────────────

async function seedPermissionsAndRoles() {
  await db.permission.createMany({
    data: PERMISSIONS.map((p) => {
      const [module, ...rest] = p.key.split(".");
      return { key: p.key, module: module!, action: rest.join("."), description: p.description };
    }),
  });
  const allPermissions = await db.permission.findMany();
  const permByKey = new Map(allPermissions.map((p) => [p.key, p.id]));
  const roleBySlug = new Map<string, { id: string; name: string; slug: string }>();

  for (const t of ROLE_TEMPLATES) {
    const role = await db.role.create({
      data: { name: t.name, slug: t.slug, description: t.description, isSystem: true },
    });
    const keys = t.permissions === "*" ? PERMISSIONS.map((p) => p.key) : t.permissions;
    await db.rolePermission.createMany({
      data: keys.map((key) => ({ roleId: role.id, permissionId: permByKey.get(key)! })),
    });
    roleBySlug.set(t.slug, { id: role.id, name: role.name, slug: role.slug });
  }
  return roleBySlug;
}

function toSessionLocation(l: {
  id: string;
  code: string;
  name: string;
  type: "CENTRAL_WAREHOUSE" | "BRANCH";
  branchType: "RETAIL" | "WHOLESALE" | "HYBRID" | null;
  city: string | null;
  status: "ACTIVE" | "INACTIVE";
  isPrimary: boolean;
  gstin: string | null;
  state: string | null;
}): SessionLocation {
  return {
    id: l.id,
    code: l.code,
    name: l.name,
    type: l.type,
    branchType: l.branchType,
    city: l.city,
    status: l.status,
    isPrimary: l.isPrimary,
    gstin: l.gstin,
    state: l.state,
  };
}

async function seedUsersAndLocations() {
  for (const l of SEED_LOCATIONS) {
    await db.location.create({
      data: {
        code: l.code,
        name: l.name,
        type: l.type,
        branchType: l.branchType,
        address: l.address,
        city: l.city,
        state: l.state,
        pincode: l.pincode,
        phone: l.phone,
        email: l.email,
        gstin: l.gstin,
        managerName: l.managerName,
        isPrimary: l.isPrimary,
        status: "ACTIVE",
      },
    });
  }
  const locations = await db.location.findMany({ orderBy: { code: "asc" } });
  const byCode: Record<string, SeedLocation> = {};
  for (const l of locations) byCode[l.code] = { id: l.id, code: l.code, name: l.name, state: l.state, type: l.type };

  const passwordHash = await hashPassword(PASSWORD);
  const roleBySlug = await seedPermissionsAndRoles();
  const users = {} as Record<SeedUserKey, SessionUser>;

  for (const u of SEED_USERS) {
    const role = roleBySlug.get(u.role)!;
    const assigned = u.allLocations
      ? locations.map((l) => toSessionLocation(l))
      : locations.filter((l) => (u.locationCodes as readonly string[]).includes(l.code)).map((l) => toSessionLocation(l));
    const user = await db.user.create({
      data: {
        name: u.name,
        email: u.email,
        passwordHash,
        phone: u.phone,
        designation: u.designation,
        roleId: role.id,
        allLocations: u.allLocations,
        locations: {
          create: locations
            .filter((l) => (u.locationCodes as readonly string[]).includes(l.code))
            .map((l) => ({ locationId: l.id })),
        },
      },
    });
    const key = u.email.split("@")[0] as SeedUserKey;
    users[key] = {
      id: user.id,
      name: user.name,
      email: user.email,
      designation: user.designation,
      role,
      permissions: permissionsForRole(u.role),
      allLocations: u.allLocations,
      locations: assigned,
    };
  }
  return { users, byCode };
}

async function seedCatalog() {
  const categories = new Map<string, { id: string; name: string; gstRate: string }>();
  for (const c of SEED_CATEGORIES) {
    const created = await db.category.create({
      data: {
        name: c.name,
        slug: c.slug,
        hsnCode: c.hsnCode,
        gstRate: c.gstRate,
        description: c.description,
      },
    });
    categories.set(c.name, { id: created.id, name: created.name, gstRate: created.gstRate.toString() });
  }

  const variants = new Map<string, VariantInfo>();
  for (const d of SEED_DESIGNS) {
    const category = categories.get(d.category)!;
    const first = d.variants[0]!;
    const design = await db.productDesign.create({
      data: {
        code: d.code,
        name: d.name,
        categoryId: category.id,
        collection: d.collection,
        description: d.description,
        imageKey: d.imageKey,
        makingType: first.makingType,
        makingValue: first.makingValue,
        wastagePct: first.wastagePct,
      },
    });
    for (const v of d.variants) {
      const created = await db.productVariant.create({
        data: {
          designId: design.id,
          sku: v.sku,
          metalType: v.metalType,
          purity: v.purity,
          fineness: v.fineness,
          size: v.size ?? null,
          stoneSummary: v.stoneSummary ?? null,
          makingType: v.makingType,
          makingValue: v.makingValue,
          wastagePct: v.wastagePct,
          reorderLevel: v.reorderLevel,
        },
      });
      variants.set(v.sku, {
        id: created.id,
        sku: v.sku,
        designName: d.name,
        categoryName: d.category,
        categoryId: category.id,
        designId: design.id,
        metalType: v.metalType,
        purity: v.purity,
        fineness: v.fineness,
        size: v.size ?? null,
        gstRate: category.gstRate,
        imageKey: d.imageKey,
        makingType: v.makingType,
        makingValue: v.makingValue,
        wastagePct: v.wastagePct,
        pace: v.pace,
        netMin: v.netMin,
        netMax: v.netMax,
        stones: v.stones ?? [],
      });
    }
  }
  return variants;
}

function buildRateHistory(): RatePoint[] {
  const rng = mulberry32(20260416);
  const history: RatePoint[] = [];
  for (let d = 70; d >= 0; d--) {
    const dayIndex = 70 - d;
    const effectiveFrom = daysAgo(d, 10, 30);
    const macro = 1 + 0.026 * Math.sin(dayIndex / 8.4 + 0.4) + 0.00058 * dayIndex;
    const anchorJitter = 1 + (rng() - 0.5) * 0.005;
    const anchor = SEED_RATES[0]!.base * macro * anchorJitter;
    for (const spec of SEED_RATES) {
      let rate: number;
      if (spec.metalType === "GOLD") {
        const jitter = spec.purity === "24K" ? 1 : 1 + (rng() - 0.5) * 0.002;
        rate = spec.purity === "24K" ? anchor : anchor * (spec.fineness / 999) * jitter;
      } else {
        rate = spec.base * macro * (1 + (rng() - 0.5) * 0.006 * spec.volatility);
      }
      const value = spec.metalType === "SILVER" ? round(rate, 2) : Math.round(rate / 5) * 5;
      history.push({
        metalType: spec.metalType,
        purity: spec.purity,
        fineness: spec.fineness,
        ratePerGram: value,
        effectiveFrom,
        source: d === 0 ? "Agency indicative" : "Manual",
      });
    }
  }
  return history;
}

async function seedRates(rates: RatePoint[]) {
  await db.metalRate.createMany({
    data: rates.map((r) => ({
      metalType: r.metalType as MetalType,
      purity: r.purity,
      fineness: r.fineness,
      ratePerGram: r.ratePerGram.toFixed(2),
      effectiveFrom: r.effectiveFrom,
      source: r.source,
    })),
  });
}

async function seedParties() {
  const ids: Record<string, string> = {};
  for (const p of SEED_PARTIES) {
    const party = await db.party.create({
      data: {
        type: p.type,
        name: p.name,
        phone: p.phone,
        email: p.email ?? null,
        gstin: p.gstin ?? null,
        pan: p.pan ?? null,
        address: p.address,
        city: p.city,
        state: p.state,
        pincode: p.pincode,
        notes: p.notes ?? null,
        customerProfile: p.customer ? { create: { ...p.customer } } : undefined,
        dealerProfile: p.dealer ? { create: { ...p.dealer } } : undefined,
        supplierProfile: p.supplier ? { create: { ...p.supplier } } : undefined,
      },
    });
    ids[p.key] = party.id;
  }
  return ids;
}

// ───────────────────────────── opening stock & lots ─────────────────────────────

const LOCATION_WEIGHTS: Record<Pace, Array<[string, number]>> = {
  slow: [["CW", 0.3], ["MUM", 0.48], ["JB", 0.12], ["AHM", 0.1]],
  medium: [["CW", 0.34], ["JB", 0.28], ["MUM", 0.16], ["AHM", 0.22]],
  fast: [["CW", 0.32], ["JB", 0.3], ["MUM", 0.14], ["AHM", 0.24]],
};

async function seedOpeningStock(
  variants: Map<string, VariantInfo>,
  rates: RatePoint[],
  owner: SessionUser,
  byCode: Record<string, SeedLocation>,
) {
  const rng = mulberry32(771903);
  const pools: Record<string, PieceInfo[]> = { CW: [], JB: [], MUM: [], AHM: [] };
  const piecesById = new Map<string, PieceInfo>();

  // Count per variant: a floor for every design, the rest by turnover pace.
  const list = [...variants.values()];
  const MIN = 7;
  const TOTAL = 336;
  const paceWeight: Record<Pace, number> = { fast: 5, medium: 2.6, slow: 1.4 };
  const totalW = list.reduce((a, v) => a + paceWeight[v.pace], 0);
  const remaining = TOTAL - MIN * list.length;
  const raw = list.map((v) => ({ sku: v.sku, exact: (paceWeight[v.pace] / totalW) * remaining, count: MIN }));
  let assigned = 0;
  for (const r of raw) {
    r.count += Math.floor(r.exact);
    assigned += Math.floor(r.exact);
  }
  raw.sort((a, b) => (b.exact % 1) - (a.exact % 1));
  for (let i = 0; i < remaining - assigned; i++) raw[i % raw.length]!.count += 1;
  const bag: string[] = [];
  for (const r of raw) for (let i = 0; i < r.count; i++) bag.push(r.sku);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j]!, bag[i]!];
  }

  const usedHuid = new Set<string>();
  const linesByLocation: Record<string, LedgerLineInput[]> = { CW: [], JB: [], MUM: [], AHM: [] };
  const lotLinesByLocation: Record<string, LedgerLineInput[]> = { CW: [], JB: [], MUM: [], AHM: [] };

  await db.$transaction(
    async (tx) => {
      for (const sku of bag) {
        const v = variants.get(sku)!;
        const net = round(v.netMin + rng() * (v.netMax - v.netMin), 3);
        const stoneRows = v.stones.map((s: SeedStone) => {
          const carats = round(s.caratMin + rng() * (s.caratMax - s.caratMin), 3);
          return { ...s, carats, value: round2(round(carats * s.valuePerCarat, 2)) };
        });
        const totalCarats = stoneRows.reduce((a, s) => a + s.carats, 0);
        const stoneWeight = round(totalCarats * 0.2, 3);
        const stoneValue = round2(stoneRows.reduce((a, s) => a + s.value, 0));
        const gross = round(net + stoneWeight, 3);

        const acquiredAt = daysAgo(64 + Math.floor(rng() * 11), 11, 15 + Math.floor(rng() * 30));
        const rate = rateAt(rates, v.metalType, v.purity, acquiredAt);
        const pricing = computePricing({
          netWeight: net.toFixed(3),
          ratePerGram: String(rate),
          makingType: v.makingType,
          makingValue: v.makingValue,
          wastagePct: v.wastagePct,
          stoneValue: stoneValue.toFixed(2),
          gstRate: v.gstRate,
        });
        const costPurchase = round2(Number(pricing.metalValue) + Number(pricing.wastageAmount));
        const costMaking = round2(Number(pricing.makingCharge));
        const costStone = round2(Number(pricing.stoneValue));
        const totalCost = round2(costPurchase + costMaking + costStone);

        const locationCode = pickWeighted(LOCATION_WEIGHTS[v.pace], (w) => w[1], rng)[0];
        const itemCode = await nextDocumentNumber(tx, "ITEM_CODE", "ITM-", 5);
        const barcode = await nextDocumentNumber(tx, "ITEM_BARCODE", "AUR", 7);
        const isGold = v.metalType === "GOLD";
        const staged = isGold
          ? { hallmarkNo: `BIS-${String(100000 + Math.floor(rng() * 899999))}`, huid: makeHuid(rng, usedHuid) }
          : { hallmarkNo: null, huid: null };
        const certificateNo =
          stoneRows.some((s) => s.stoneType === "Diamond" && s.carats >= 0.3)
            ? `IGI-${String(40000000 + Math.floor(rng() * 9999999))}`
            : null;

        const object = await tx.stockObject.create({
          data: {
            kind: "PIECE",
            item: {
              create: {
                itemCode,
                barcode,
                variantId: v.id,
                metalType: v.metalType,
                purity: v.purity,
                fineness: v.fineness,
                grossWeight: gross.toFixed(3),
                netWeight: net.toFixed(3),
                stoneWeight: stoneWeight.toFixed(3),
                otherDeduction: "0.000",
                stoneValue: stoneValue.toFixed(2),
                hallmarkNo: staged.hallmarkNo,
                huid: staged.huid,
                certificateNo,
                imageKey: v.imageKey,
                costPurchase: costPurchase.toFixed(2),
                costMaking: costMaking.toFixed(2),
                costStone: costStone.toFixed(2),
                costOther: "0.00",
                totalCost: totalCost.toFixed(2),
                acquiredAt,
                lifecycleStatus: "IN_STOCK",
                stones: {
                  create: stoneRows.map((s) => ({
                    stoneType: s.stoneType,
                    quantity: 1,
                    caratWeight: s.carats.toFixed(3),
                    color: s.color ?? null,
                    clarity: s.clarity ?? null,
                    cut: s.cut ?? null,
                    certificateNo: s.stoneType === "Diamond" && s.carats >= 0.3 ? certificateNo : null,
                    value: s.value.toFixed(2),
                  })),
                },
              },
            },
          },
        });

        const piece: PieceInfo = {
          id: object.id,
          itemCode,
          barcode,
          locationCode,
          variantSku: v.sku,
          designName: v.designName,
          categoryName: v.categoryName,
          metalType: v.metalType,
          purity: v.purity,
          fineness: v.fineness,
          gstRate: v.gstRate,
          size: v.size,
          netWeight: net.toFixed(3),
          grossWeight: gross.toFixed(3),
          stoneWeight: stoneWeight.toFixed(3),
          stoneValue: stoneValue.toFixed(2),
          makingType: v.makingType,
          makingValue: v.makingValue,
          wastagePct: v.wastagePct,
          imageKey: v.imageKey,
          pace: v.pace,
        };
        pools[locationCode]!.push(piece);
        piecesById.set(piece.id, piece);
        linesByLocation[locationCode]!.push({
          stockObjectId: piece.id,
          locationId: byCode[locationCode]!.id,
          bucket: "AVAILABLE",
          quantityDelta: 1,
        });
      }

      // ── Bullion and loose stone lots ──
      async function addMetalLot(input: {
        locationCode: string;
        lotCode: string;
        metalType: "GOLD" | "SILVER";
        purity: string;
        fineness: number;
        netWeight: number;
        costPerGram: number;
        acquiredDaysAgo: number;
        notes: string;
      }) {
        const fine = round((input.netWeight * input.fineness) / 1000, 3);
        const totalCost = round2(round(input.netWeight * input.costPerGram, 2));
        const object = await tx.stockObject.create({
          data: {
            kind: "METAL_LOT",
            metalLot: {
              create: {
                lotCode: input.lotCode,
                metalType: input.metalType,
                purity: input.purity,
                fineness: input.fineness,
                costPerGram: input.costPerGram.toFixed(2),
                totalCost: totalCost.toFixed(2),
                acquiredAt: daysAgo(input.acquiredDaysAgo, 10, 45),
                notes: input.notes,
              },
            },
          },
        });
        lotLinesByLocation[input.locationCode]!.push({
          stockObjectId: object.id,
          locationId: byCode[input.locationCode]!.id,
          bucket: "AVAILABLE",
          quantityDelta: 1,
          netWeightDelta: input.netWeight.toFixed(3),
          fineWeightDelta: fine.toFixed(3),
        });
      }

      async function addStoneLot(input: {
        locationCode: string;
        lotCode: string;
        stoneType: string;
        shape: string;
        color: string;
        clarity: string;
        cut: string;
        certificateNo: string | null;
        carats: number;
        costPerCarat: number;
        acquiredDaysAgo: number;
        notes: string;
      }) {
        const totalCost = round2(round(input.carats * input.costPerCarat, 2));
        const object = await tx.stockObject.create({
          data: {
            kind: "STONE_LOT",
            stoneLot: {
              create: {
                lotCode: input.lotCode,
                stoneType: input.stoneType,
                shape: input.shape,
                color: input.color,
                clarity: input.clarity,
                cut: input.cut,
                certificateNo: input.certificateNo,
                costPerCarat: input.costPerCarat.toFixed(2),
                totalCost: totalCost.toFixed(2),
                acquiredAt: daysAgo(input.acquiredDaysAgo, 10, 45),
                notes: input.notes,
              },
            },
          },
        });
        lotLinesByLocation[input.locationCode]!.push({
          stockObjectId: object.id,
          locationId: byCode[input.locationCode]!.id,
          bucket: "AVAILABLE",
          quantityDelta: 1,
          caratsDelta: input.carats.toFixed(3),
        });
      }

      const openDate = daysAgo(50, 10, 45);
      const r22 = rateAt(rates, "GOLD", "22K", openDate);
      const r24 = rateAt(rates, "GOLD", "24K", openDate);
      const r925 = rateAt(rates, "SILVER", "925", openDate);

      await addMetalLot({ locationCode: "CW", lotCode: "AU-995-500", metalType: "GOLD", purity: "995", fineness: 995, netWeight: 500, costPerGram: r24 * 0.997, acquiredDaysAgo: 55, notes: "995 fine gold bullion bar, 500 g. Refiner certificate on file." });
      await addMetalLot({ locationCode: "CW", lotCode: "AU-916-250", metalType: "GOLD", purity: "22K", fineness: 916, netWeight: 250, costPerGram: r22, acquiredDaysAgo: 30, notes: "22K refinery lot awaiting casting allocation." });
      await addMetalLot({ locationCode: "CW", lotCode: "AG-999-5000", metalType: "SILVER", purity: "999", fineness: 999, netWeight: 5000, costPerGram: r925 * 1.07, acquiredDaysAgo: 45, notes: "999 silver grain, 5 kg lot for silversmith job-work." });
      await addMetalLot({ locationCode: "JB", lotCode: "AU-916-120", metalType: "GOLD", purity: "22K", fineness: 916, netWeight: 120, costPerGram: r22 * 1.004, acquiredDaysAgo: 40, notes: "Branch counter lot for repair and sizing top-ups." });
      await addMetalLot({ locationCode: "AHM", lotCode: "AG-925-2000", metalType: "SILVER", purity: "925", fineness: 925, netWeight: 2000, costPerGram: r925 * 1.09, acquiredDaysAgo: 35, notes: "925 silver stock for silver article orders." });
      await addMetalLot({ locationCode: "MUM", lotCode: "AU-916-300", metalType: "GOLD", purity: "22K", fineness: 916, netWeight: 300, costPerGram: r22 * 1.002, acquiredDaysAgo: 50, notes: "Wholesale desk metal lot for dealer exchanges." });

      await addStoneLot({ locationCode: "CW", lotCode: "DIA-MELEE-12", stoneType: "Diamond", shape: "Round", color: "F–G", clarity: "VS", cut: "Brilliant", certificateNo: "HRD-24811", carats: 12.4, costPerCarat: 44000, acquiredDaysAgo: 58, notes: "Melee parcel, 0.008–0.02 ct stones, sieve sizes +000 to +002." });
      await addStoneLot({ locationCode: "CW", lotCode: "EMR-ZAM-38", stoneType: "Emerald", shape: "Oval", color: "Green", clarity: "Translucent", cut: "Faceted", certificateNo: null, carats: 38.5, costPerCarat: 4200, acquiredDaysAgo: 52, notes: "Zambian emerald parcel for pendant production." });
      await addStoneLot({ locationCode: "CW", lotCode: "POLKI-55", stoneType: "Polki Diamond", shape: "Uncut", color: "White", clarity: "SI–I", cut: "Uncut", certificateNo: null, carats: 55, costPerCarat: 7200, acquiredDaysAgo: 48, notes: "Uncut polki parcel, graded lots." });
      await addStoneLot({ locationCode: "CW", lotCode: "RUBY-BRM-22", stoneType: "Ruby", shape: "Oval", color: "Pigeon red", clarity: "Opaque", cut: "Cabochon", certificateNo: null, carats: 22, costPerCarat: 4600, acquiredDaysAgo: 44, notes: "Burmese ruby cabochons for temple jewellery." });
      await addStoneLot({ locationCode: "JB", lotCode: "DIA-MELEE-3", stoneType: "Diamond", shape: "Round", color: "F–G", clarity: "VS", cut: "Brilliant", certificateNo: "HRD-24902", carats: 3.2, costPerCarat: 45000, acquiredDaysAgo: 38, notes: "Counter melee box for solitaire settings and repairs." });
      await addStoneLot({ locationCode: "MUM", lotCode: "EMR-ZAM-18", stoneType: "Emerald", shape: "Pear", color: "Green", clarity: "Translucent", cut: "Faceted", certificateNo: null, carats: 18, costPerCarat: 3900, acquiredDaysAgo: 42, notes: "Wholesale emerald drops parcel." });

      for (const code of ["CW", "JB", "MUM", "AHM"] as const) {
        const loc = byCode[code]!;
        const lines = [...linesByLocation[code]!, ...lotLinesByLocation[code]!];
        if (!lines.length) continue;
        const movement = await postMovement(tx, {
          type: "OPENING",
          businessDate: daysAgo(62, 18, 0),
          createdById: owner.id,
          referenceType: "OPENING",
          referenceId: loc.id,
          notes: "Opening stock migration — signed go-live count",
          lines,
        });
        await writeAudit(tx, {
          actor: owner,
          action: "OPENING_STOCK_POSTED",
          entityType: "StockMovement",
          entityId: movement.id,
          locationId: loc.id,
          summary: `Opening stock posted at ${loc.name}: ${linesByLocation[code]!.length} piece(s) and ${lotLinesByLocation[code]!.length} lot(s)`,
        });
      }
    },
    { maxWait: 15_000, timeout: 180_000 },
  );

  return { pools, piecesById };
}

// ───────────────────────────── purchases ─────────────────────────────

interface PurchaseCtx {
  users: Record<SeedUserKey, SessionUser>;
  byCode: Record<string, SeedLocation>;
  variants: Map<string, VariantInfo>;
  rates: RatePoint[];
  partyIds: Record<string, string>;
  pools: Record<string, PieceInfo[]>;
  piecesById: Map<string, PieceInfo>;
  rng: () => number;
}

async function ingestGrnPieces(tx: Tx, ctx: PurchaseCtx, grnId: string, locationCode: string) {
  const lines = await tx.goodsReceiptLine.findMany({
    where: { grnId },
    include: { item: { include: { variant: { include: { design: { include: { category: true } } } } } } },
  });
  const added: PieceInfo[] = [];
  for (const line of lines) {
    if (!line.item) continue;
    const v = ctx.variants.get(line.item.variant.sku)!;
    const piece: PieceInfo = {
      id: line.item.id,
      itemCode: line.item.itemCode,
      barcode: line.item.barcode,
      locationCode,
      variantSku: v.sku,
      designName: v.designName,
      categoryName: v.categoryName,
      metalType: line.item.metalType,
      purity: line.item.purity,
      fineness: line.item.fineness,
      gstRate: line.item.variant.design.category.gstRate.toString(),
      size: v.size,
      netWeight: line.item.netWeight.toString(),
      grossWeight: line.item.grossWeight.toString(),
      stoneWeight: line.item.stoneWeight.toString(),
      stoneValue: line.item.stoneValue.toString(),
      makingType: v.makingType,
      makingValue: v.makingValue,
      wastagePct: v.wastagePct,
      imageKey: v.imageKey,
      pace: v.pace,
    };
    ctx.pools[locationCode]!.push(piece);
    ctx.piecesById.set(piece.id, piece);
    added.push(piece);
  }
  return added;
}

async function seedPurchases(ctx: PurchaseCtx) {
  const { variants: V, users, byCode, partyIds } = ctx;
  const usedHuid = new Set<string>();
  const fy = financialYear();
  const poPath = (n: number) => `PO/${fy}/${String(n).padStart(4, "0")}`;

  async function placePo(input: {
    number: number;
    supplierKey: string;
    locationCode: string;
    orderDate: Date;
    expectedDate: Date;
    notes: string;
    lines: Array<{ sku: string; quantity: number; estNet: number; estStoneGrams?: number; estStoneValue?: number }>;
  }) {
    const loc = byCode[input.locationCode]!;
    const created = await createPurchaseOrder(
      {
        supplierId: partyIds[input.supplierKey]!,
        locationId: loc.id,
        expectedDate: input.expectedDate,
        notes: input.notes,
        lines: input.lines.map((l) => {
          const v = V.get(l.sku)!;
          const estStoneGrams = l.estStoneGrams ?? 0;
          return {
            variantId: v.id,
            quantity: l.quantity,
            estimatedGrossWeight: (l.estNet + estStoneGrams).toFixed(3),
            estimatedNetWeight: l.estNet.toFixed(3),
            ratePerGram: String(rateAt(ctx.rates, v.metalType, v.purity, input.orderDate)),
            makingType: v.makingType,
            makingValue: v.makingValue,
            wastagePct: v.wastagePct,
            stoneValuePerPiece: (l.estStoneValue ?? 0).toFixed(2),
          };
        }),
      },
      users.purchase,
    );
    await db.purchaseOrder.update({
      where: { id: created.id },
      data: { orderDate: input.orderDate, createdAt: input.orderDate },
    });
    return db.purchaseOrder.findUniqueOrThrow({ where: { id: created.id }, include: { lines: true } });
  }

  async function paySupplier(poId: string, fraction: number, daysAgoPaid: number, reference: string) {
    const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: poId } });
    const amount = round2(Number(po.totalAmount) * fraction);
    const paidAt = daysAgo(daysAgoPaid, 12, 40);
    const payment = await recordSupplierPayment(po, amount, paidAt, reference, po.locationId);
    await db.payment.update({ where: { id: payment.id }, data: { createdAt: paidAt } });
  }

  async function recordSupplierPayment(
    po: { id: string; locationId: string },
    amount: number,
    paidAt: Date,
    reference: string,
    _locationId: string,
  ) {
    return recordPayment(
      {
        type: "SUPPLIER_PAYMENT",
        purchaseOrderId: po.id,
        amount: amount.toFixed(2),
        method: "BANK_TRANSFER",
        reference,
        paymentDate: paidAt,
        notes: "Supplier settlement",
      },
      users.accounts,
      po.locationId,
    );
  }

  // ── PO 1: Kundan Refiners → Central Warehouse (fully received, part paid) ──
  {
    const orderDate = daysAgo(18, 11, 0);
    const po = await placePo({
      number: 1,
      supplierKey: "kundan",
      locationCode: "CW",
      orderDate,
      expectedDate: daysAgo(10, 12, 0),
      notes: "Season replenishment: comfort bands, rope chains and two Rani haars.",
      lines: [
        { sku: "RNG-BND-22K", quantity: 6, estNet: 5.7 },
        { sku: "CHN-ROP-22K", quantity: 4, estNet: 12.6 },
        { sku: "NCK-RAN-22K", quantity: 2, estNet: 43.2, estStoneGrams: 0.72, estStoneValue: 7920 },
      ],
    });
    const lineFor = (sku: string) => {
      const line = po.lines.find((l) => l.description.includes(sku));
      if (!line) throw new Error(`PO line for ${sku} missing`);
      return line;
    };
    const receivedDate = daysAgo(12, 15, 10);
    const bands = [5.62, 5.48, 6.1, 5.34, 5.92, 6.24];
    const chains = [12.4, 13.1, 11.8, 12.86];
    const haars = [
      { net: 42.6, ct: 3.4 },
      { net: 46.8, ct: 3.9 },
    ];
    const grn = await postGoodsReceipt(
      {
        purchaseOrderId: po.id,
        receivedDate,
        supplierInvoiceNo: "KR/26-27/0412",
        supplierInvoiceDate: daysAgo(11, 12, 0),
        notes: "Checked against packing list. Two haars weighed with stones.",
        lines: [
          ...bands.map((net, i) => ({
            purchaseOrderLineId: lineFor("RNG-BND-22K").id,
            grossWeight: net.toFixed(3),
            netWeight: net.toFixed(3),
            stoneWeight: "0.000",
            hallmarkNo: `BIS-${210100 + i}`,
            huid: makeHuid(ctx.rng, usedHuid),
          })),
          ...chains.map((net, i) => ({
            purchaseOrderLineId: lineFor("CHN-ROP-22K").id,
            grossWeight: net.toFixed(3),
            netWeight: net.toFixed(3),
            stoneWeight: "0.000",
            hallmarkNo: `BIS-${210200 + i}`,
            huid: makeHuid(ctx.rng, usedHuid),
          })),
          ...haars.map((h, i) => ({
            purchaseOrderLineId: lineFor("NCK-RAN-22K").id,
            grossWeight: (h.net + round(h.ct * 0.2, 3)).toFixed(3),
            netWeight: h.net.toFixed(3),
            stoneWeight: round(h.ct * 0.2, 3).toFixed(3),
            stoneCost: (h.ct * 2200).toFixed(2),
            hallmarkNo: `BIS-${210300 + i}`,
            huid: makeHuid(ctx.rng, usedHuid),
          })),
        ],
      },
      users.purchase,
    );
    await db.goodsReceipt.update({
      where: { id: grn.id },
      data: { createdAt: receivedDate, postedAt: receivedDate, supplierInvoiceDate: daysAgo(11, 12, 0) },
    });
    await ingestGrnPieces(db as unknown as Tx, ctx, grn.id, "CW");
    await paySupplier(po.id, 0.6, 10, "NEFT-KR-88412");
  }

  // ── PO 2: Surat Diamond Supply → Central Warehouse (partially received) ──
  {
    const orderDate = daysAgo(26, 12, 0);
    const po = await placePo({
      number: 2,
      supplierKey: "surat",
      locationCode: "CW",
      orderDate,
      expectedDate: daysAgo(20, 12, 0),
      notes: "Certified diamond pieces. One pair of drop studs is still awaited.",
      lines: [
        { sku: "RNG-AUR-18K", quantity: 3, estNet: 3.7, estStoneGrams: 0.084, estStoneValue: 63000 },
        { sku: "ERG-DRP-18K", quantity: 3, estNet: 4.2, estStoneGrams: 0.16, estStoneValue: 54400 },
        { sku: "BNG-TEN-18K", quantity: 2, estNet: 10.6, estStoneGrams: 0.54, estStoneValue: 124200 },
      ],
    });
    const lineFor = (sku: string) => {
      const line = po.lines.find((l) => l.description.includes(sku));
      if (!line) throw new Error(`PO line for ${sku} missing`);
      return line;
    };
    const receivedDate = daysAgo(22, 16, 0);
    const rows = [
      { sku: "RNG-AUR-18K", net: 3.62, ct: 0.42, vpc: 150000 },
      { sku: "RNG-AUR-18K", net: 3.88, ct: 0.44, vpc: 150000 },
      { sku: "ERG-DRP-18K", net: 4.1, ct: 0.78, vpc: 68000 },
      { sku: "ERG-DRP-18K", net: 4.34, ct: 0.82, vpc: 68000 },
      { sku: "BNG-TEN-18K", net: 10.2, ct: 2.58, vpc: 46000 },
      { sku: "BNG-TEN-18K", net: 11.1, ct: 2.84, vpc: 46000 },
    ];
    const grn = await postGoodsReceipt(
      {
        purchaseOrderId: po.id,
        receivedDate,
        supplierInvoiceNo: "SDS/26-27/0188",
        supplierInvoiceDate: daysAgo(21, 12, 0),
        notes: "Six pieces received with IGI certificates. Balance one pair of drop studs pending.",
        lines: rows.map((r, i) => ({
          purchaseOrderLineId: lineFor(r.sku).id,
          grossWeight: (r.net + round(r.ct * 0.2, 3)).toFixed(3),
          netWeight: r.net.toFixed(3),
          stoneWeight: round(r.ct * 0.2, 3).toFixed(3),
          stoneCost: (r.ct * r.vpc).toFixed(2),
          hallmarkNo: r.sku === "BNG-TEN-18K" ? `BIS-${220100 + i}` : undefined,
          huid: r.sku === "BNG-TEN-18K" ? makeHuid(ctx.rng, usedHuid) : undefined,
          certificateNo: `IGI-${5100000 + i * 137}`,
        })),
      },
      users.purchase,
    );
    await db.goodsReceipt.update({
      where: { id: grn.id },
      data: { createdAt: receivedDate, postedAt: receivedDate, supplierInvoiceDate: daysAgo(21, 12, 0) },
    });
    await ingestGrnPieces(db as unknown as Tx, ctx, grn.id, "CW");
    await paySupplier(po.id, 0.4, 16, "RTGS-SDS-2210");
  }

  // ── PO 3, 4, 5: open orders awaiting delivery ──
  await placePo({
    number: 3,
    supplierKey: "artisan",
    locationCode: "JB",
    orderDate: daysAgo(6, 12, 30),
    expectedDate: daysAgo(-6, 12, 0),
    notes: "Silver festive range for the Johari Bazaar counter.",
    lines: [
      { sku: "BNG-FIL-925", quantity: 8, estNet: 48 },
      { sku: "SLV-GAN-925", quantity: 4, estNet: 84 },
      { sku: "SLV-PAY-925", quantity: 6, estNet: 66 },
    ],
  });
  await placePo({
    number: 4,
    supplierKey: "kundan",
    locationCode: "CW",
    orderDate: daysAgo(2, 11, 0),
    expectedDate: daysAgo(-5, 12, 0),
    notes: "Kadas and pearl jhumkas for the wedding season.",
    lines: [
      { sku: "BNG-RAJ-22K", quantity: 3, estNet: 32 },
      { sku: "ERG-NOR-22K", quantity: 4, estNet: 12.4, estStoneGrams: 0.32, estStoneValue: 6720 },
    ],
  });
  await placePo({
    number: 5,
    supplierKey: "artisan",
    locationCode: "MUM",
    orderDate: daysAgo(4, 12, 0),
    expectedDate: daysAgo(-8, 12, 0),
    notes: "Silver gifting stock for the Mumbai wholesale desk.",
    lines: [
      { sku: "SLV-GAN-925", quantity: 4, estNet: 84 },
      { sku: "BNG-FIL-925", quantity: 6, estNet: 48 },
    ],
  });
  console.log(`  purchase orders: ${poPath(1)} … ${poPath(5)}`);
}

// ───────────────────────────── transfers ─────────────────────────────

function takePieces(
  ctx: SeedContext,
  locationCode: string,
  count: number,
  mode: "fast" | "heavy" | "mixed" = "mixed",
): PieceInfo[] {
  const pool = ctx.pools[locationCode]!;
  const chosen: PieceInfo[] = [];
  const weightOf = (p: PieceInfo) => {
    if (mode === "fast") return p.pace === "fast" ? 6 : p.pace === "medium" ? 2.5 : 0.4;
    if (mode === "heavy") return p.pace === "slow" ? 6 : p.pace === "medium" ? 3 : 0.5;
    return p.pace === "medium" ? 3 : p.pace === "fast" ? 2.5 : 1.4;
  };
  for (let i = 0; i < count; i++) {
    const piece = pickWeighted(pool, weightOf, ctx.rng);
    const idx = pool.indexOf(piece);
    pool.splice(idx, 1);
    chosen.push(piece);
  }
  return chosen;
}

async function seedTransfers(ctx: SeedContext) {
  const { users, locationByCode: byCode } = ctx;
  const fy = financialYear();

  async function backdateTransfer(
    id: string,
    dates: { requestedAt: Date; approvedAt?: Date; dispatchedAt?: Date; receivedAt?: Date; cancelled?: Date },
  ) {
    await db.stockTransfer.update({
      where: { id },
      data: {
        requestedAt: dates.requestedAt,
        createdAt: dates.requestedAt,
        ...(dates.approvedAt ? { approvedAt: dates.approvedAt } : {}),
        ...(dates.dispatchedAt ? { dispatchedAt: dates.dispatchedAt } : {}),
        ...(dates.receivedAt ? { receivedAt: dates.receivedAt } : {}),
      },
    });
    const movements = await db.stockMovement.findMany({
      where: { referenceType: "STOCK_TRANSFER", referenceId: id },
      select: { id: true, type: true },
    });
    for (const m of movements) {
      if (!dates.cancelled && !dates.approvedAt && !dates.dispatchedAt) continue;
      const date =
        m.type === "TRANSFER_RECEIVE" || m.type === "TRANSFER_REJECT"
          ? (dates.receivedAt ?? dates.dispatchedAt ?? dates.requestedAt)
          : m.type === "TRANSFER_DISPATCH"
            ? (dates.dispatchedAt ?? dates.approvedAt ?? dates.requestedAt)
            : (dates.cancelled ?? dates.approvedAt ?? dates.requestedAt);
      await db.stockMovement.update({ where: { id: m.id }, data: { businessDate: date, postedAt: date } });
    }
  }

  function moveToPool(pieceIds: string[], toCode: string) {
    for (const id of pieceIds) {
      const piece = ctx.piecesById.get(id)!;
      piece.locationCode = toCode;
      ctx.pools[toCode]!.push(piece);
    }
  }

  interface Plan {
    from: string;
    to: string;
    pieces: PieceInfo[];
    actor: SeedUserKey;
    receiver: SeedUserKey;
    requestedDaysAgo: number;
    approvedDaysAgo?: number;
    dispatchedDaysAgo?: number;
    receivedDaysAgo?: number;
    mode: "fast" | "heavy" | "mixed";
    carrier?: string;
    trackingNo?: string;
    notes: string;
    complete?: boolean;
    cancel?: boolean;
  }

  const plans: Plan[] = [
    { from: "CW", to: "JB", pieces: [], actor: "warehouse", receiver: "branch", requestedDaysAgo: 9, approvedDaysAgo: 8, dispatchedDaysAgo: 7, receivedDaysAgo: 6, mode: "fast", carrier: "Blue Dart Aviation", trackingNo: "BD884120931", notes: "Counter replenishment for the weekend bridal rush.", complete: true },
    { from: "CW", to: "MUM", pieces: [], actor: "warehouse", receiver: "wholesale", requestedDaysAgo: 15, approvedDaysAgo: 14, dispatchedDaysAgo: 13, receivedDaysAgo: 11, mode: "heavy", carrier: "Sequel Logistics", trackingNo: "SQL-447120", notes: "Wholesale display stock — bridal necklaces and heavy kadas.", complete: true },
    { from: "CW", to: "AHM", pieces: [], actor: "warehouse", receiver: "ahmedabad", requestedDaysAgo: 20, approvedDaysAgo: 19, dispatchedDaysAgo: 18, receivedDaysAgo: 16, mode: "mixed", carrier: "Safexpress", trackingNo: "SF-22019483", notes: "Ahmedabad CG Road counter launch assortment.", complete: true },
    { from: "CW", to: "JB", pieces: [], actor: "warehouse", receiver: "branch", requestedDaysAgo: 5, approvedDaysAgo: 5, dispatchedDaysAgo: 4, receivedDaysAgo: 3, mode: "mixed", carrier: "Blue Dart Aviation", trackingNo: "BD884120977", notes: "Wedding consignment. Third box is arriving separately.", complete: false },
    { from: "CW", to: "AHM", pieces: [], actor: "warehouse", receiver: "ahmedabad", requestedDaysAgo: 2, approvedDaysAgo: 2, dispatchedDaysAgo: 1, mode: "fast", carrier: "Safexpress", trackingNo: "SF-22019620", notes: "Diamond studs and mangalsutra top-up." },
    { from: "CW", to: "MUM", pieces: [], actor: "warehouse", receiver: "wholesale", requestedDaysAgo: 1, approvedDaysAgo: 1, mode: "heavy", notes: "Awaiting pickup by Sequel Logistics." },
    { from: "JB", to: "AHM", pieces: [], actor: "branch", receiver: "ahmedabad", requestedDaysAgo: 1, mode: "fast", notes: "Ahmedabad requested fast-moving silver and 18K studs." },
    { from: "JB", to: "CW", pieces: [], actor: "branch", receiver: "warehouse", requestedDaysAgo: 4, approvedDaysAgo: 3, dispatchedDaysAgo: undefined, mode: "mixed", notes: "Cancelled — pieces were re-allocated to the Ahmedabad request instead.", cancel: true },
  ];

  let counter = 0;
  const summary: string[] = [];
  for (const plan of plans) {
    counter += 1;
    const from = byCode[plan.from]!;
    const to = byCode[plan.to]!;
    const pieces = takePieces(ctx, plan.from, plan.mode === "fast" ? 4 : plan.mode === "heavy" ? 3 : 3, plan.mode);
    // keep batch sizes: completed mixed transfers carry four pieces, others three
    plan.pieces = pieces;

    const created = await createTransfer(
      {
        fromLocationId: from.id,
        toLocationId: to.id,
        stockObjectIds: pieces.map((p) => p.id),
        notes: plan.notes,
      },
      users[plan.actor],
    );
    const requestedAt = daysAgo(plan.requestedDaysAgo, 11, 20 + counter);
    const dates: { requestedAt: Date; approvedAt?: Date; dispatchedAt?: Date; receivedAt?: Date; cancelled?: Date } = { requestedAt };

    if (plan.approvedDaysAgo !== undefined) {
      await approveAndAllocateTransfer(created.id, users[plan.actor]);
      dates.approvedAt = daysAgo(plan.approvedDaysAgo, 12, 5 + counter);
    }
    if (plan.cancel) {
      await cancelTransfer(created.id, users[plan.actor]);
      dates.cancelled = daysAgo(2, 16, 10);
      await backdateTransfer(created.id, dates);
      for (const p of pieces) ctx.pools[plan.from]!.push(p);
      summary.push(`${created.transferNo} cancelled`);
      continue;
    }
    if (plan.dispatchedDaysAgo !== undefined) {
      await dispatchTransfer(created.id, users[plan.actor], { carrier: plan.carrier, trackingNo: plan.trackingNo });
      dates.dispatchedAt = daysAgo(plan.dispatchedDaysAgo, 17, 10 + counter);
    }
    if (plan.receivedDaysAgo !== undefined) {
      const lines = await db.stockTransferLine.findMany({ where: { transferId: created.id } });
      const receiveLines = plan.complete ? lines : lines.slice(0, lines.length - 1);
      await receiveTransfer(
        created.id,
        users[plan.receiver],
        receiveLines.map((l) => ({ lineId: l.id, decision: "ACCEPT" as const })),
      );
      dates.receivedAt = daysAgo(plan.receivedDaysAgo, 12, 40 + counter);
      moveToPool(
        receiveLines.map((l) => l.stockObjectId),
        plan.to,
      );
    }
    await backdateTransfer(created.id, dates);
    summary.push(`${created.transferNo} ${plan.from}→${plan.to} (${pieces.length} pcs)`);
  }
  console.log(`  transfers: ${summary.length} documents (${counter} numbered)`);
  return summary;
}

// ───────────────────────────── main ─────────────────────────────

async function main() {
  const startedAt = Date.now();
  console.log("Aurum seed — resetting database");
  await resetDatabase();

  console.log("Seeding identity, locations and catalog");
  const { users, byCode } = await seedUsersAndLocations();
  const variants = await seedCatalog();
  const rates = buildRateHistory();
  await seedRates(rates);
  const partyIds = await seedParties();

  console.log("Posting opening stock and lots");
  const rng = mulberry32(112358);
  const { pools, piecesById } = await seedOpeningStock(variants, rates, users.owner, byCode);

  const ctx: SeedContext = { users, locations: {}, locationByCode: byCode, pools, piecesById, variants, rates, partyIds, rng };
  for (const code of Object.keys(byCode)) ctx.locations[code] = ctx.locationByCode[code]!;

  console.log("Creating purchase orders and goods receipts");
  await seedPurchases({ users, byCode, variants, rates, partyIds, pools, piecesById, rng });

  console.log("Running transfers through request → allocation → dispatch → receipt");
  await seedTransfers(ctx);

  console.log("Trading: retail, wholesale, receipts and returns");
  await runTrade(ctx);

  const counts = await Promise.all([
    db.inventoryItem.count(),
    db.stockBalance.groupBy({ by: ["bucket"], _count: { _all: true } }),
    db.salesInvoice.count(),
    db.salesOrder.count(),
    db.payment.count(),
    db.auditLog.count(),
  ]);
  console.log("Done in", ((Date.now() - startedAt) / 1000).toFixed(1), "s");
  console.log("  pieces:", counts[0]);
  console.log("  balances:", JSON.stringify(counts[1].map((b) => ({ [b.bucket]: b._count._all }))));
  console.log("  invoices:", counts[2], "wholesale orders:", counts[3], "payments:", counts[4], "audit rows:", counts[5]);
  console.log(`  ${BRAND.name} sign-in: owner@aurum.local / ${PASSWORD}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
