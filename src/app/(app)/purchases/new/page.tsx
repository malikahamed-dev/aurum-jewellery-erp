import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePermission, getActiveLocation, getAllowedLocations } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getLatestRateMap } from "@/services/rates";
import { PageHeader } from "@/components/ui/page-header";
import {
  PurchaseOrderBuilder,
  type PoLocation,
  type PoSupplier,
  type PoVariant,
} from "@/components/purchasing/purchase-order-builder";

export const metadata = { title: "New purchase order" };

export default async function NewPurchaseOrderPage() {
  const user = await requirePermission("purchase.create");
  const [allowed, active, suppliersRaw, variantsRaw, rateMap, weightStats] = await Promise.all([
    getAllowedLocations(user),
    getActiveLocation(user, { allowAll: false }),
    prisma.party.findMany({
      where: { supplierProfile: { isNot: null } },
      include: { supplierProfile: true },
      orderBy: { name: "asc" },
    }),
    prisma.productVariant.findMany({
      where: { design: { isActive: true } },
      include: { design: { include: { category: true } } },
      orderBy: [{ design: { name: "asc" } }, { sku: "asc" }],
    }),
    getLatestRateMap(),
    prisma.inventoryItem.groupBy({
      by: ["variantId"],
      where: { lifecycleStatus: "IN_STOCK" },
      _avg: { grossWeight: true, netWeight: true },
    }),
  ]);

  const activeId = active.mode === "single" ? active.location.id : (allowed[0]?.id ?? "");
  const locations: PoLocation[] = allowed
    .map((l) => ({ id: l.id, code: l.code, name: l.name }))
    .sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId));

  const suppliers: PoSupplier[] = suppliersRaw
    .filter((s) => s.supplierProfile)
    .map((s) => ({
      id: s.id,
      name: s.name,
      category: s.supplierProfile?.category ?? null,
      paymentTermsDays: s.supplierProfile?.paymentTermsDays ?? 0,
    }));

  const avgByVariant = new Map(
    weightStats.map((w) => [
      w.variantId,
      {
        gross: w._avg.grossWeight ? w._avg.grossWeight.toFixed(3) : null,
        net: w._avg.netWeight ? w._avg.netWeight.toFixed(3) : null,
      },
    ]),
  );

  const variants: PoVariant[] = variantsRaw.map((v) => {
    const rate = rateMap[`${v.metalType}|${v.purity}`];
    const avg = avgByVariant.get(v.id);
    return {
      id: v.id,
      sku: v.sku,
      designName: v.design.name,
      category: v.design.category.name,
      metalType: v.metalType,
      purity: v.purity,
      fineness: v.fineness,
      makingType: v.makingType,
      makingValue: v.makingValue.toFixed(2),
      wastagePct: v.wastagePct.toFixed(2),
      gstRate: v.design.category.gstRate.toFixed(2),
      ratePerGram: rate?.ratePerGram ?? "",
      avgGross: avg?.gross ?? null,
      avgNet: avg?.net ?? null,
    };
  });

  return (
    <div className="animate-rise">
      <Link
        href="/purchases"
        className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood"
      >
        <ChevronLeft className="size-3.5" /> Purchases
      </Link>
      <PageHeader
        eyebrow="Supply chain"
        title="New purchase order"
        description="Order pieces from a supplier. Rates prefill from the latest published metal rate and can be overridden for the deal. Stock enters inventory only when a goods receipt is posted."
      />
      {locations.length === 0 ? (
        <div className="card p-8 text-center text-[0.85rem] text-ink-soft">No active locations are available to you.</div>
      ) : suppliers.length === 0 ? (
        <div className="card p-8 text-center text-[0.85rem] text-ink-soft">
          No suppliers exist yet.{" "}
          <Link href="/parties" className="font-semibold text-oxblood hover:underline">
            Add a supplier from Parties
          </Link>{" "}
          first.
        </div>
      ) : (
        <PurchaseOrderBuilder
          suppliers={suppliers}
          locations={locations}
          variants={variants}
          initialLocationId={activeId}
        />
      )}
    </div>
  );
}
