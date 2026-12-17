import Link from "next/link";
import { ChevronLeft, Coins, Gem, Layers, Scale } from "lucide-react";
import { requirePermission, getActiveLocation, getAllowedLocations, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatINR, formatWeight, formatDate, toNumber, cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { metalLabel, metalTone } from "@/components/inventory/labels";

export const metadata = { title: "Metal & stone lots" };

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function LotsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, sp] = await Promise.all([requirePermission("inventory.view"), searchParams]);
  const [active, allowed] = await Promise.all([getActiveLocation(user, { allowAll: true }), getAllowedLocations(user)]);
  const activeId = active.mode === "single" ? active.location.id : null;
  const scopeIds = activeId ? [activeId] : allowed.map((l) => l.id);
  const seeCost = can(user, "inventory.cost");
  const kindFilter = one(sp.kind) === "metal" ? "metal" : one(sp.kind) === "stone" ? "stone" : "all";

  const objects = await prisma.stockObject.findMany({
    where: {
      kind: { in: ["METAL_LOT", "STONE_LOT"] },
      balances: { some: { locationId: { in: scopeIds }, quantity: { gt: 0 } } },
    },
    include: {
      metalLot: true,
      stoneLot: true,
      balances: {
        where: { locationId: { in: scopeIds }, quantity: { gt: 0 } },
        include: { location: { select: { code: true, name: true } } },
        orderBy: { bucket: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const metalLots = objects.filter((o) => o.metalLot);
  const stoneLots = objects.filter((o) => o.stoneLot);
  const totalFine = metalLots.reduce((s, o) => s + o.balances.filter((b) => b.bucket === "AVAILABLE").reduce((x, b) => x + toNumber(b.fineWeight), 0), 0);
  const totalCarats = stoneLots.reduce((s, o) => s + o.balances.filter((b) => b.bucket === "AVAILABLE").reduce((x, b) => x + toNumber(b.carats), 0), 0);
  const metalValue = metalLots.reduce((s, o) => s + o.balances.filter((b) => b.bucket === "AVAILABLE").reduce((x, b) => x + toNumber(b.netWeight) * toNumber(o.metalLot!.costPerGram), 0), 0);
  const stoneValue = stoneLots.reduce((s, o) => s + o.balances.filter((b) => b.bucket === "AVAILABLE").reduce((x, b) => x + toNumber(b.carats) * toNumber(o.stoneLot!.costPerCarat), 0), 0);

  const chips = [
    { key: "all", label: "All lots", count: metalLots.length + stoneLots.length },
    { key: "metal", label: "Metal lots", count: metalLots.length },
    { key: "stone", label: "Stone lots", count: stoneLots.length },
  ];

  return (
    <div className="animate-rise">
      <Link href="/inventory" className="mb-4 inline-flex items-center gap-1 text-[0.76rem] font-medium text-ink-mute transition-colors hover:text-oxblood">
        <ChevronLeft className="size-3.5" /> Inventory
      </Link>
      <PageHeader
        eyebrow={active.mode === "single" ? `Bullion & loose stones · ${active.location.name}` : "Bullion & loose stones · all locations"}
        title="Metal & stone lots"
        description="Bulk stock that is not a serialized piece — bullion lots tracked by fine weight and loose stone parcels tracked by carat. Balances come straight from the stock ledger."
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface-2/60 p-1 text-[0.72rem]">
            {chips.map((c) => (
              <Link
                key={c.key}
                href={c.key === "all" ? "/inventory/lots" : `/inventory/lots?kind=${c.key}`}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 font-medium transition-colors",
                  kindFilter === c.key ? "bg-surface text-oxblood shadow-sm" : "text-ink-mute hover:text-ink",
                )}
              >
                {c.label} <span className="num opacity-70">{c.count}</span>
              </Link>
            ))}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Available fine metal" value={formatWeight(totalFine, "g", 3)} icon={Scale} accent="brass" hint={`${metalLots.length} metal lot${metalLots.length === 1 ? "" : "s"} on hand`} />
        <StatCard label="Available stone weight" value={formatWeight(totalCarats, "ct", 3)} icon={Gem} accent="slate" hint={`${stoneLots.length} stone lot${stoneLots.length === 1 ? "" : "s"} on hand`} />
        {seeCost ? (
          <>
            <StatCard label="Metal at cost" value={formatINR(metalValue, { compact: true, decimals: 2 })} icon={Coins} accent="moss" hint="Available lots × lot cost per gram" />
            <StatCard label="Stones at cost" value={formatINR(stoneValue, { compact: true, decimals: 2 })} icon={Layers} accent="oxblood" hint="Available lots × lot cost per carat" />
          </>
        ) : (
          <>
            <StatCard label="Metal lots" value={String(metalLots.length)} icon={Coins} accent="moss" hint="All buckets in view" />
            <StatCard label="Stone lots" value={String(stoneLots.length)} icon={Layers} accent="oxblood" hint="All buckets in view" />
          </>
        )}
      </div>

      {kindFilter !== "stone" ? (
        <Card className="mt-5 overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
            <div>
              <p className="card-eyebrow">Bullion</p>
              <h2 className="font-display text-[1.1rem] font-medium leading-tight text-ink">Metal lots</h2>
            </div>
            <Badge tone="brass" size="sm">{metalLots.length} lots</Badge>
          </div>
          {metalLots.length === 0 ? (
            <EmptyState icon={Scale} title="No metal lots in view" description="Bulk metal lots let you hold bullion or scrap metal by fine weight alongside serialized pieces." />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lot</th>
                    <th>Metal / purity</th>
                    <th>Holding location &amp; bucket</th>
                    <th className="th-right">Net weight</th>
                    <th className="th-right">Fine weight</th>
                    {seeCost ? <th className="th-right">Cost / g</th> : null}
                    {seeCost ? <th className="th-right">Value at cost</th> : null}
                    <th>Acquired</th>
                  </tr>
                </thead>
                <tbody>
                  {metalLots.map((o) => {
                    const lot = o.metalLot!;
                    return (
                      <tr key={o.id}>
                        <td>
                          <p className="num font-semibold text-ink">{lot.lotCode}</p>
                          <p className="mt-0.5 max-w-[14rem] truncate text-[0.69rem] text-ink-mute">{lot.notes ?? "Metal lot"}</p>
                        </td>
                        <td>
                          <Badge tone={metalTone(lot.metalType)} size="sm">
                            {metalLabel(lot.metalType)} {lot.purity}
                          </Badge>
                          <span className="mt-0.5 block text-[0.66rem] text-ink-mute">Fineness {lot.fineness}</span>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1.5">
                            {o.balances.map((b) => (
                              <span key={b.id} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-2/70 px-1.5 py-0.5 text-[0.66rem] text-ink-soft" title={b.location.name}>
                                <span className="font-bold tracking-wider text-ink-soft">{b.location.code}</span>
                                <StatusBadge status={b.bucket} size="sm" />
                                <span className="num font-semibold text-ink">{formatWeight(b.netWeight, "g", 3)}</span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="num td-right whitespace-nowrap font-medium text-ink">{formatWeight(o.balances.reduce((s, b) => s + toNumber(b.netWeight), 0), "g", 3)}</td>
                        <td className="num td-right whitespace-nowrap text-ink-soft">{formatWeight(o.balances.reduce((s, b) => s + toNumber(b.fineWeight), 0), "g", 3)}</td>
                        {seeCost ? <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(lot.costPerGram)}</td> : null}
                        {seeCost ? <td className="num td-right whitespace-nowrap font-semibold text-ink">{formatINR(o.balances.reduce((s, b) => s + toNumber(b.netWeight) * toNumber(lot.costPerGram), 0))}</td> : null}
                        <td className="whitespace-nowrap text-ink-soft">{formatDate(lot.acquiredAt, "dd MMM yyyy")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {kindFilter !== "metal" ? (
        <Card className={cn("overflow-hidden", kindFilter !== "stone" && "mt-5")}>
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
            <div>
              <p className="card-eyebrow">Loose stones</p>
              <h2 className="font-display text-[1.1rem] font-medium leading-tight text-ink">Stone lots</h2>
            </div>
            <Badge tone="slate" size="sm">{stoneLots.length} lots</Badge>
          </div>
          {stoneLots.length === 0 ? (
            <EmptyState icon={Gem} title="No stone lots in view" description="Loose stone lots track parcels of diamonds, coloured stones and melee by carat weight and quality grade." />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lot</th>
                    <th>Stone</th>
                    <th>Quality</th>
                    <th>Holding location &amp; bucket</th>
                    <th className="th-right">Carats</th>
                    {seeCost ? <th className="th-right">Cost / ct</th> : null}
                    {seeCost ? <th className="th-right">Value at cost</th> : null}
                    <th>Acquired</th>
                  </tr>
                </thead>
                <tbody>
                  {stoneLots.map((o) => {
                    const lot = o.stoneLot!;
                    return (
                      <tr key={o.id}>
                        <td>
                          <p className="num font-semibold text-ink">{lot.lotCode}</p>
                          <p className="mt-0.5 max-w-[14rem] truncate text-[0.69rem] text-ink-mute">{lot.certificateNo ? `Cert. ${lot.certificateNo}` : (lot.notes ?? "Stone lot")}</p>
                        </td>
                        <td className="font-medium text-ink">
                          {lot.stoneType}
                          {lot.shape ? <span className="block text-[0.68rem] font-normal text-ink-mute">{lot.shape}</span> : null}
                        </td>
                        <td className="text-[0.74rem] text-ink-soft">{[lot.color, lot.clarity, lot.cut].filter(Boolean).join(" · ") || "—"}</td>
                        <td>
                          <div className="flex flex-wrap gap-1.5">
                            {o.balances.map((b) => (
                              <span key={b.id} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-2/70 px-1.5 py-0.5 text-[0.66rem] text-ink-soft" title={b.location.name}>
                                <span className="font-bold tracking-wider text-ink-soft">{b.location.code}</span>
                                <StatusBadge status={b.bucket} size="sm" />
                                <span className="num font-semibold text-ink">{formatWeight(b.carats, "ct", 3)}</span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="num td-right whitespace-nowrap font-medium text-ink">{formatWeight(o.balances.reduce((s, b) => s + toNumber(b.carats), 0), "ct", 3)}</td>
                        {seeCost ? <td className="num td-right whitespace-nowrap text-ink-soft">{formatINR(lot.costPerCarat)}</td> : null}
                        {seeCost ? <td className="num td-right whitespace-nowrap font-semibold text-ink">{formatINR(o.balances.reduce((s, b) => s + toNumber(b.carats) * toNumber(lot.costPerCarat), 0))}</td> : null}
                        <td className="whitespace-nowrap text-ink-soft">{formatDate(lot.acquiredAt, "dd MMM yyyy")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {metalLots.length === 0 && stoneLots.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-line bg-surface-2/40 px-5 py-4 text-[0.78rem] leading-relaxed text-ink-mute">
          Lots are created when bullion or loose stones are taken into stock. Lots in <strong className="font-semibold text-ink-soft">RESERVED</strong>, <strong className="font-semibold text-ink-soft">IN_TRANSIT</strong> or <strong className="font-semibold text-ink-soft">QUARANTINE</strong> remain visible here with their ledger bucket.
        </div>
      ) : null}
    </div>
  );
}
