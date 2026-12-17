import { requirePermission, getActiveLocation, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getLatestRateMap } from "@/services/rates";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { PosTerminal, type PosPiece, type PosCustomer } from "@/components/sales/pos-terminal";

export const metadata = { title: "Point of Sale" };

export default async function PosPage({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const [user, params] = await Promise.all([requirePermission("pos.use"), searchParams]);
  const active = await getActiveLocation(user, { allowAll: false });
  const location = active.mode === "single" ? active.location : null;
  if (!location) {
    return (
      <div className="card p-8 text-center text-[0.85rem] text-ink-soft">
        Select a location from the top bar to open the counter.
      </div>
    );
  }

  const [balances, rateMap, customers] = await Promise.all([
    prisma.stockBalance.findMany({
      where: {
        locationId: location.id,
        bucket: "AVAILABLE",
        quantity: { gt: 0 },
        stockObject: { kind: "PIECE", item: { lifecycleStatus: "IN_STOCK" } },
      },
      include: {
        stockObject: {
          include: {
            item: {
              include: {
                variant: { include: { design: { include: { category: true } } } },
              },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    getLatestRateMap(),
    prisma.party.findMany({
      where: { customerProfile: { isNot: null }, name: { not: "Walk-in Customer" } },
      include: { customerProfile: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const pieces: PosPiece[] = [];
  for (const b of balances) {
    const item = b.stockObject.item;
    if (!item) continue;
    const rate = rateMap[`${item.metalType}|${item.purity}`];
    if (!rate) continue;
    const design = item.variant.design;
    pieces.push({
      id: item.id,
      itemCode: item.itemCode,
      barcode: item.barcode,
      designName: design.name,
      collection: design.collection,
      category: design.category.name,
      imageKey: item.imageKey ?? design.imageKey,
      metalType: item.metalType,
      purity: item.purity,
      fineness: item.fineness,
      netWeight: item.netWeight.toFixed(3),
      grossWeight: item.grossWeight.toFixed(3),
      stoneWeight: item.stoneWeight.toFixed(3),
      stoneValue: item.stoneValue.toFixed(2),
      stoneSummary: item.variant.stoneSummary,
      makingType: item.variant.makingType,
      makingValue: item.variant.makingValue.toFixed(2),
      wastagePct: item.variant.wastagePct.toFixed(2),
      gstRate: design.category.gstRate.toFixed(2),
      hsnCode: design.category.hsnCode,
      ratePerGram: rate.ratePerGram,
    });
  }
  pieces.sort((a, b) => a.designName.localeCompare(b.designName) || a.itemCode.localeCompare(b.itemCode));

  const customerList: PosCustomer[] = customers.map((c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    state: c.state,
    gstin: c.gstin,
    creditLimit: c.customerProfile?.creditLimit.toFixed(2) ?? "0.00",
    creditDays: c.customerProfile?.creditDays ?? 0,
  }));

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow={`Point of Sale · ${location.name} · ${formatDate(new Date(), "d MMM yyyy")}`}
        title="The counter"
        description="Compose a bill from the pieces on hand. Rates, GST and stock are snapshotted at the moment you post the invoice."
        actions={
          <div className="hidden items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-right sm:flex">
            <div>
              <p className="text-[0.6rem] font-semibold uppercase tracking-[0.12em] text-ink-mute">Pieces available here</p>
              <p className="num text-[0.86rem] font-semibold text-ink">{pieces.length} ready to sell</p>
            </div>
          </div>
        }
      />
      <PosTerminal
        pieces={pieces}
        customers={customerList}
        location={{ id: location.id, code: location.code, name: location.name, state: location.state }}
        canDiscount={can(user, "sales.discount")}
        initialAddId={params.add}
        salesperson={user.name}
      />
    </div>
  );
}
