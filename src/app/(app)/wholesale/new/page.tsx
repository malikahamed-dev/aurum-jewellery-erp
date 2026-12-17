import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePermission, getActiveLocation, getAllowedLocations } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getLatestRateMap } from "@/services/rates";
import { PageHeader } from "@/components/ui/page-header";
import {
  WholesaleOrderBuilder,
  type WsDealer,
  type WsLocation,
  type WsPiece,
} from "@/components/wholesale/order-builder";

export const metadata = { title: "New wholesale quotation" };

export default async function NewWholesalePage() {
  const user = await requirePermission("wholesale.create");
  const [allowed, active, dealersRaw, rateMap] = await Promise.all([
    getAllowedLocations(user),
    getActiveLocation(user, { allowAll: false }),
    prisma.party.findMany({
      where: { dealerProfile: { isNot: null } },
      include: { dealerProfile: true },
      orderBy: { name: "asc" },
    }),
    getLatestRateMap(),
  ]);

  const activeId = active.mode === "single" ? active.location.id : (allowed[0]?.id ?? "");
  const locations: WsLocation[] = allowed.map((l) => ({ id: l.id, code: l.code, name: l.name, state: l.state }));
  // Primary / warehouse first so the default source is predictable.
  locations.sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId));

  const balances = await prisma.stockBalance.findMany({
    where: {
      locationId: { in: locations.map((l) => l.id) },
      bucket: "AVAILABLE",
      quantity: { gt: 0 },
      stockObject: { kind: "PIECE", item: { lifecycleStatus: "IN_STOCK" } },
    },
    include: {
      stockObject: {
        include: {
          item: {
            include: { variant: { include: { design: { include: { category: true } } } } },
          },
        },
      },
    },
  });

  const piecesByLocation: Record<string, WsPiece[]> = {};
  for (const loc of locations) piecesByLocation[loc.id] = [];
  for (const b of balances) {
    const item = b.stockObject.item;
    if (!item) continue;
    const rate = rateMap[`${item.metalType}|${item.purity}`];
    if (!rate || !piecesByLocation[b.locationId]) continue;
    const design = item.variant.design;
    piecesByLocation[b.locationId]!.push({
      id: item.id,
      itemCode: item.itemCode,
      designName: design.name,
      category: design.category.name,
      imageKey: item.imageKey ?? design.imageKey,
      metalType: item.metalType,
      purity: item.purity,
      netWeight: item.netWeight.toFixed(3),
      grossWeight: item.grossWeight.toFixed(3),
      stoneValue: item.stoneValue.toFixed(2),
      makingType: item.variant.makingType,
      makingValue: item.variant.makingValue.toFixed(2),
      wastagePct: item.variant.wastagePct.toFixed(2),
      gstRate: design.category.gstRate.toFixed(2),
      ratePerGram: rate.ratePerGram,
    });
  }
  for (const list of Object.values(piecesByLocation)) {
    list.sort((a, b) => a.designName.localeCompare(b.designName) || a.itemCode.localeCompare(b.itemCode));
  }

  const dealers: WsDealer[] = dealersRaw
    .filter((d) => d.dealerProfile)
    .map((d) => ({
      id: d.id,
      name: d.name,
      firmName: d.dealerProfile?.firmName ?? null,
      city: d.city,
      state: d.state,
      gstin: d.gstin,
      discountPct: d.dealerProfile!.discountPct.toFixed(2),
      creditLimit: d.dealerProfile!.creditLimit.toFixed(2),
      creditDays: d.dealerProfile!.creditDays,
      priceTier: d.dealerProfile!.priceTier,
    }));

  return (
    <div className="animate-rise">
      <Link
        href="/wholesale"
        className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood"
      >
        <ChevronLeft className="size-3.5" /> Wholesale order book
      </Link>
      <PageHeader
        eyebrow="Wholesale desk"
        title="Prepare a quotation"
        description="Pick the dealer, then choose pieces from the vault or a branch. The dealer’s trade terms are applied and the quote holds for a week unless you change it."
      />
      {locations.length === 0 ? (
        <div className="card p-8 text-center text-[0.85rem] text-ink-soft">No active locations are available to you.</div>
      ) : (
        <WholesaleOrderBuilder
          locations={locations}
          initialLocationId={activeId}
          piecesByLocation={piecesByLocation}
          dealers={dealers}
        />
      )}
    </div>
  );
}
