import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePermission, getActiveLocation, getAllowedLocations } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/page-header";
import {
  TransferBuilder,
  type TransferLocationOption,
  type TransferPiece,
} from "@/components/transfers/transfer-builder";

export const metadata = { title: "Request transfer" };

export default async function NewTransferPage() {
  const user = await requirePermission("transfer.create");
  const [allowed, active, allActive] = await Promise.all([
    getAllowedLocations(user),
    getActiveLocation(user, { allowAll: false }),
    prisma.location.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, code: true, name: true, city: true, type: true },
      orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
    }),
  ]);

  const allowedIds = allowed.map((l) => l.id);
  const balances = await prisma.stockBalance.findMany({
    where: {
      locationId: { in: allowedIds },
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
  });

  const piecesByLocation: Record<string, TransferPiece[]> = {};
  for (const l of allActive) piecesByLocation[l.id] = [];
  for (const b of balances) {
    const item = b.stockObject.item;
    if (!item || !piecesByLocation[b.locationId]) continue;
    const design = item.variant.design;
    piecesByLocation[b.locationId]!.push({
      id: item.id,
      itemCode: item.itemCode,
      sku: item.variant.sku,
      designName: design.name,
      category: design.category.name,
      imageKey: item.imageKey ?? design.imageKey,
      metalType: item.metalType,
      purity: item.purity,
      netWeight: item.netWeight.toFixed(3),
      grossWeight: item.grossWeight.toFixed(3),
    });
  }
  for (const list of Object.values(piecesByLocation)) {
    list.sort((a, b) => a.designName.localeCompare(b.designName) || a.itemCode.localeCompare(b.itemCode));
  }

  const allLocations: TransferLocationOption[] = allActive.map((l) => ({
    id: l.id,
    code: l.code,
    name: l.name,
    city: l.city,
    type: l.type,
  }));
  const sourceLocations = allLocations.filter((l) => allowedIds.includes(l.id));
  const initialFromId = active.mode === "single" ? active.location.id : (sourceLocations[0]?.id ?? "");

  return (
    <div className="animate-rise">
      <Link href="/transfers" className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood">
        <ChevronLeft className="size-3.5" /> Stock transfers
      </Link>
      <PageHeader
        eyebrow="Stock movement"
        title="Request a transfer"
        description="Pick the pieces, choose where they are going, and the fulfilling branch or warehouse will approve and dispatch them."
      />
      {sourceLocations.length === 0 ? (
        <div className="card p-8 text-center text-[0.85rem] text-ink-soft">You do not have access to any active location.</div>
      ) : (
        <TransferBuilder
          locations={allLocations}
          sourceIds={allowedIds}
          piecesByLocation={piecesByLocation}
          initialFromId={initialFromId}
        />
      )}
    </div>
  );
}
