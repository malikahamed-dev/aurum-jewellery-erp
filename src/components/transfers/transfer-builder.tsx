"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, ArrowLeftRight, ArrowRight, Gem, Search, X } from "lucide-react";
import { formatWeight, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PieceArt } from "@/components/piece-art";
import { createTransferAction } from "@/app/actions/transfers";

export interface TransferPiece {
  id: string;
  itemCode: string;
  sku: string;
  designName: string;
  category: string;
  imageKey: string | null;
  metalType: string;
  purity: string;
  netWeight: string;
  grossWeight: string;
}

export interface TransferLocationOption {
  id: string;
  code: string;
  name: string;
  city: string | null;
  type: string;
}

export function TransferBuilder({
  locations,
  sourceIds,
  piecesByLocation,
  initialFromId,
}: {
  locations: TransferLocationOption[];
  sourceIds: string[];
  piecesByLocation: Record<string, TransferPiece[]>;
  initialFromId: string;
}) {
  const router = useRouter();
  const sourceLocations = React.useMemo(() => locations.filter((l) => sourceIds.includes(l.id)), [locations, sourceIds]);
  const [fromId, setFromId] = React.useState(
    piecesByLocation[initialFromId]?.length
      ? initialFromId
      : (sourceLocations.find((l) => (piecesByLocation[l.id]?.length ?? 0) > 0)?.id ?? sourceLocations[0]?.id ?? initialFromId),
  );
  const [toId, setToId] = React.useState("");
  const [selected, setSelected] = React.useState<string[]>([]);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("ALL");
  const [notes, setNotes] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  const pieces = React.useMemo(() => piecesByLocation[fromId] ?? [], [piecesByLocation, fromId]);
  const pieceMap = React.useMemo(() => new Map(pieces.map((p) => [p.id, p])), [pieces]);
  const categories = React.useMemo(() => [...new Set(pieces.map((p) => p.category))].sort(), [pieces]);

  React.useEffect(() => {
    setSelected((prev) => prev.filter((id) => pieceMap.has(id)));
  }, [pieceMap]);
  React.useEffect(() => {
    setQuery("");
    setCategory("ALL");
  }, [fromId]);

  const destinations = React.useMemo(() => locations.filter((l) => l.id !== fromId), [locations, fromId]);
  React.useEffect(() => {
    if (toId === fromId || !destinations.some((d) => d.id === toId)) {
      setToId(destinations[0]?.id ?? "");
    }
  }, [destinations, fromId, toId]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return pieces.filter((p) => {
      if (category !== "ALL" && p.category !== category) return false;
      if (!q) return true;
      return `${p.designName} ${p.itemCode} ${p.sku} ${p.category} ${p.purity}`.toLowerCase().includes(q);
    });
  }, [pieces, query, category]);

  const selectedPieces = selected.map((id) => pieceMap.get(id)).filter((p): p is TransferPiece => Boolean(p));
  const totalNet = selectedPieces.reduce((s, p) => s + Number(p.netWeight), 0);
  const selectedSet = React.useMemo(() => new Set(selected), [selected]);
  const from = locations.find((l) => l.id === fromId);
  const to = locations.find((l) => l.id === toId);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = () => {
    if (!fromId || !toId) {
      toast.error("Choose both the source and destination locations.");
      return;
    }
    if (fromId === toId) {
      toast.error("Source and destination must be different.");
      return;
    }
    if (!selected.length) {
      toast.error("Select at least one piece to transfer.");
      return;
    }
    startTransition(async () => {
      const res = await createTransferAction({
        fromLocationId: fromId,
        toLocationId: toId,
        stockObjectIds: selected,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Transfer ${res.data.transferNo} requested.`);
      router.push(`/transfers/${res.data.id}`);
      router.refresh();
    });
  };

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="min-w-0 space-y-5">
        <div className="card p-5">
          <p className="card-eyebrow mb-1">Step 1</p>
          <h2 className="mb-4 font-display text-[1.1rem] font-medium text-ink">Route &amp; purpose</h2>
          <div className="grid gap-4 md:grid-cols-[1fr_auto_1fr] md:items-end">
            <div>
              <label htmlFor="tr-from" className="label">
                Move from
              </label>
              <select id="tr-from" value={fromId} onChange={(e) => setFromId(e.target.value)} className="field !h-10">
                {sourceLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} · {l.name} ({piecesByLocation[l.id]?.length ?? 0})
                  </option>
                ))}
              </select>
            </div>
            <div className="hidden pb-1.5 md:grid md:place-items-center">
              <span className="grid size-10 place-items-center rounded-full border border-brass-line bg-brass-soft text-brass-deep">
                <ArrowRight className="size-4" />
              </span>
            </div>
            <div>
              <label htmlFor="tr-to" className="label">
                Send to
              </label>
              <select id="tr-to" value={toId} onChange={(e) => setToId(e.target.value)} className="field !h-10">
                {destinations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} · {l.name}
                    {l.city ? ` · ${l.city}` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-4">
            <label htmlFor="tr-notes" className="label">
              Note for the receiving branch <span className="font-normal normal-case tracking-normal text-ink-mute">(optional)</span>
            </label>
            <input
              id="tr-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Bridal season replenishment, customer hold, exhibition stock…"
              className="field !h-10"
            />
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="card-eyebrow">Step 2</p>
              <h2 className="font-display text-[1.1rem] font-medium leading-tight text-ink">
                Choose pieces <span className="font-sans text-[0.76rem] font-normal text-ink-mute">available at {from?.code ?? "source"}</span>
              </h2>
            </div>
            <div className="relative sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-mute" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search design, code…"
                className="field field-sm !h-9 pl-8"
                aria-label="Search pieces"
              />
            </div>
          </div>

          <div className="scroll-slim flex gap-1.5 overflow-x-auto border-b border-line px-4 py-2.5">
            <button
              type="button"
              onClick={() => setCategory("ALL")}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-[0.72rem] font-medium transition-colors",
                category === "ALL" ? "border-oxblood bg-oxblood text-[#fdf6ec]" : "border-line bg-surface text-ink-soft hover:border-brass",
              )}
            >
              All ({pieces.length})
            </button>
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={cn(
                  "shrink-0 rounded-full border px-2.5 py-1 text-[0.72rem] font-medium transition-colors",
                  category === c ? "border-oxblood bg-oxblood text-[#fdf6ec]" : "border-line bg-surface text-ink-soft hover:border-brass",
                )}
              >
                {c}
              </button>
            ))}
          </div>

          {pieces.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <span className="mb-3 grid size-12 place-items-center rounded-full border border-line bg-surface-2 text-ink-mute">
                <Gem className="size-5" />
              </span>
              <p className="font-display text-[1.05rem] text-ink">No available stock at this location</p>
              <p className="mt-1 max-w-sm text-[0.8rem] text-ink-mute">Choose another source. Only AVAILABLE pieces at your accessible locations can be requested.</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-6 py-12 text-center text-[0.82rem] text-ink-mute">Nothing matches “{query}”.</div>
          ) : (
            <ul className="scroll-slim max-h-[32rem] divide-y divide-line/70 overflow-y-auto">
              {filtered.map((p) => {
                const checked = selectedSet.has(p.id);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => toggle(p.id)}
                      className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors", checked ? "bg-brass-soft/45" : "hover:bg-surface-2/70")}
                    >
                      <span
                        className={cn(
                          "grid size-[18px] shrink-0 place-items-center rounded-[5px] border text-[#fdf6ec] transition-colors",
                          checked ? "border-oxblood bg-oxblood" : "border-line-strong bg-white text-transparent",
                        )}
                        aria-hidden
                      >
                        ✓
                      </span>
                      <PieceArt imageKey={p.imageKey} className="size-10" rounded="rounded-lg" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.83rem] font-semibold text-ink">{p.designName}</span>
                        <span className="mt-0.5 block truncate text-[0.69rem] text-ink-mute">
                          {p.itemCode} · {p.sku} · {p.purity}
                        </span>
                      </span>
                      <span className="num shrink-0 text-right text-[0.8rem] font-medium text-ink-soft">{formatWeight(p.netWeight, "g", 3)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <aside className="card sticky top-[4.75rem] flex max-h-[calc(100vh-5.75rem)] flex-col overflow-hidden">
        <div className="border-b border-line bg-surface-2/60 px-4 py-3">
          <p className="card-eyebrow">Transfer request</p>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="inline-flex items-center rounded-md border border-line bg-surface px-1.5 py-0.5 text-[0.68rem] font-bold tracking-wider text-ink-soft">{from?.code ?? "—"}</span>
            <ArrowLeftRight className="size-3.5 text-brass-deep" />
            <span className="inline-flex items-center rounded-md border border-oxblood-line bg-oxblood-soft px-1.5 py-0.5 text-[0.68rem] font-bold tracking-wider text-oxblood">{to?.code ?? "—"}</span>
            <span className="ml-auto text-[0.7rem] text-ink-mute">{selected.length} selected</span>
          </div>
        </div>
        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto">
          {selectedPieces.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-5 py-10 text-center">
              <span className="mb-3 grid size-11 place-items-center rounded-full border border-line bg-surface-2 text-ink-mute">
                <Gem className="size-5" />
              </span>
              <p className="text-[0.82rem] font-semibold text-ink">No pieces selected</p>
              <p className="mt-1 max-w-[15rem] text-[0.72rem] leading-relaxed text-ink-mute">Pick pieces from the list. The source branch approves and dispatches them.</p>
            </div>
          ) : (
            <ul className="divide-y divide-line/70">
              {selectedPieces.map((p) => (
                <li key={p.id} className="flex items-center gap-2.5 px-4 py-2.5">
                  <PieceArt imageKey={p.imageKey} className="size-9" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.8rem] font-semibold text-ink">{p.designName}</p>
                    <p className="truncate text-[0.66rem] text-ink-mute">
                      {p.itemCode} · {formatWeight(p.netWeight, "g", 3)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggle(p.id)}
                    className="grid size-6 place-items-center rounded-md text-ink-mute hover:bg-crimson-soft hover:text-crimson"
                    aria-label={`Remove ${p.designName}`}
                  >
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-t border-line bg-surface-2/45 px-4 py-3.5">
          <div className="mb-3 flex items-center justify-between text-[0.76rem]">
            <span className="text-ink-mute">Pieces</span>
            <span className="num font-semibold text-ink">{selectedPieces.length}</span>
          </div>
          <div className="mb-3 flex items-center justify-between text-[0.76rem]">
            <span className="text-ink-mute">Total net weight</span>
            <span className="num font-semibold text-ink">{formatWeight(totalNet, "g", 3)}</span>
          </div>
          <Button variant="primary" size="lg" pending={pending} onClick={submit} disabled={!selected.length || !toId} className="w-full !h-11">
            {pending ? "Requesting…" : "Request transfer"}
          </Button>
          <p className="mt-2 text-center text-[0.66rem] leading-relaxed text-ink-mute">
            Stock stays available at {from?.code ?? "source"} until the request is approved and reserved. It only becomes available at {to?.code ?? "destination"} once received.
          </p>
          <Link href="/transfers" className="mt-2.5 inline-flex items-center gap-1 text-[0.72rem] font-medium text-ink-mute hover:text-oxblood">
            <ArrowLeft className="size-3" /> Back to transfers
          </Link>
        </div>
      </aside>
    </div>
  );
}
