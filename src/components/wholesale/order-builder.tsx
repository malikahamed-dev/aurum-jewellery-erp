"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  BadgeCheck,
  ChevronRight,
  Gem,
  MapPin,
  Plus,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { computeInvoiceTotals, computePricing } from "@/lib/pricing";
import { formatINR, formatWeight, cn, toDateInput } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PieceArt } from "@/components/piece-art";
import { createWholesaleOrderAction } from "@/app/actions/wholesale";

export interface WsPiece {
  id: string;
  itemCode: string;
  designName: string;
  category: string;
  imageKey: string | null;
  metalType: string;
  purity: string;
  netWeight: string;
  grossWeight: string;
  stoneValue: string;
  makingType: "PERCENT" | "PER_GRAM" | "FLAT";
  makingValue: string;
  wastagePct: string;
  gstRate: string;
  ratePerGram: string;
}

export interface WsLocation {
  id: string;
  code: string;
  name: string;
  state: string | null;
}

export interface WsDealer {
  id: string;
  name: string;
  firmName: string | null;
  city: string | null;
  state: string | null;
  gstin: string | null;
  discountPct: string;
  creditLimit: string;
  creditDays: number;
  priceTier: string;
}

const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function pricePiece(piece: WsPiece, discountPct: number, interState: boolean) {
  const base = computePricing({
    netWeight: piece.netWeight,
    ratePerGram: piece.ratePerGram,
    makingType: piece.makingType,
    makingValue: piece.makingValue,
    wastagePct: piece.wastagePct,
    stoneValue: piece.stoneValue,
    otherCharges: "0",
    discount: "0",
    gstRate: piece.gstRate,
    interState,
  });
  const dealerDiscount = roundMoney((Number(base.grossValue) * discountPct) / 100);
  return computePricing({
    netWeight: piece.netWeight,
    ratePerGram: piece.ratePerGram,
    makingType: piece.makingType,
    makingValue: piece.makingValue,
    wastagePct: piece.wastagePct,
    stoneValue: piece.stoneValue,
    otherCharges: "0",
    discount: dealerDiscount.toFixed(2),
    gstRate: piece.gstRate,
    interState,
  });
}

export function WholesaleOrderBuilder({
  locations,
  initialLocationId,
  piecesByLocation,
  dealers,
}: {
  locations: WsLocation[];
  initialLocationId: string;
  piecesByLocation: Record<string, WsPiece[]>;
  dealers: WsDealer[];
}) {
  const router = useRouter();
  const [locationId, setLocationId] = React.useState(initialLocationId);
  const [dealerId, setDealerId] = React.useState("");
  const [selected, setSelected] = React.useState<string[]>([]);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("ALL");
  const [validUntil, setValidUntil] = React.useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return toDateInput(d);
  });
  const [expectedDeliveryDate, setExpectedDeliveryDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  const location = locations.find((l) => l.id === locationId) ?? locations[0];
  const dealer = dealers.find((d) => d.id === dealerId) ?? null;
  const pieces = React.useMemo(() => piecesByLocation[locationId] ?? [], [piecesByLocation, locationId]);
  const pieceMap = React.useMemo(() => new Map(pieces.map((p) => [p.id, p])), [pieces]);

  const categories = React.useMemo(() => [...new Set(pieces.map((p) => p.category))].sort(), [pieces]);

  // Pieces selected at another location cannot be carried over.
  React.useEffect(() => {
    setSelected((prev) => prev.filter((id) => pieceMap.has(id)));
  }, [pieceMap]);

  React.useEffect(() => {
    setQuery("");
    setCategory("ALL");
  }, [locationId]);

  const interState = Boolean(
    dealer?.gstin &&
      dealer.state &&
      location?.state &&
      dealer.state.trim().toLowerCase() !== location.state.trim().toLowerCase(),
  );
  const discountPct = Number(dealer?.discountPct ?? 0);

  const priced = React.useMemo(
    () =>
      selected
        .map((id) => pieceMap.get(id))
        .filter((p): p is WsPiece => Boolean(p))
        .map((piece) => ({ piece, breakdown: pricePiece(piece, discountPct, interState) })),
    [selected, pieceMap, discountPct, interState],
  );
  const totals = React.useMemo(() => computeInvoiceTotals(priced.map((p) => p.breakdown)), [priced]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return pieces.filter((p) => {
      if (category !== "ALL" && p.category !== category) return false;
      if (!q) return true;
      return `${p.designName} ${p.itemCode} ${p.category} ${p.purity}`.toLowerCase().includes(q);
    });
  }, [pieces, query, category]);

  const selectedSet = React.useMemo(() => new Set(selected), [selected]);

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = () => {
    if (!dealerId) {
      toast.error("Select the dealer this quotation is for.");
      return;
    }
    if (!selected.length) {
      toast.error("Add at least one piece to the quotation.");
      return;
    }
    startTransition(async () => {
      const res = await createWholesaleOrderAction({
        locationId,
        partyId: dealerId,
        stockObjectIds: selected,
        validUntil: validUntil || null,
        expectedDeliveryDate: expectedDeliveryDate || null,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Quotation ${res.data.orderNo} prepared for ${dealer?.name ?? "the dealer"}.`);
      router.push(`/wholesale/${res.data.id}`);
      router.refresh();
    });
  };

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23.5rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
      {/* ── Left: selection canvas ─────────────────────────────── */}
      <div className="min-w-0 space-y-5">
        <div className="card p-5">
          <div className="mb-4 flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-full border border-brass-line bg-brass-soft text-[0.7rem] font-bold text-brass-deep">1</span>
            <h2 className="font-display text-[1.1rem] font-medium text-ink">The house &amp; the dealer</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="ws-dealer" className="label">
                Dealer
              </label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-mute" />
                <select
                  id="ws-dealer"
                  value={dealerId}
                  onChange={(e) => setDealerId(e.target.value)}
                  className="field !h-10 pl-8"
                >
                  <option value="">Select a dealer…</option>
                  {dealers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                      {d.firmName ? ` · ${d.firmName}` : ""}
                      {d.city ? ` · ${d.city}` : ""}
                    </option>
                  ))}
                </select>
              </div>
              {dealer ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[0.68rem]">
                  <span className="rounded-full border border-brass-line bg-brass-soft px-2 py-0.5 font-semibold text-brass-deep">
                    {dealer.priceTier} dealer · {discountPct}% trade discount
                  </span>
                  <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-ink-soft">
                    Credit {dealer.creditDays} days
                  </span>
                  <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-ink-soft">
                    Limit {formatINR(dealer.creditLimit, { compact: true, decimals: 1 })}
                  </span>
                  {dealer.state ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-ink-soft">
                      <MapPin className="size-2.5" /> {dealer.state}
                      {interState ? " · IGST" : ""}
                    </span>
                  ) : null}
                </div>
              ) : (
                <p className="form-hint mt-1.5">Trade discount and credit terms are applied from the dealer’s profile.</p>
              )}
            </div>
            <div>
              <label htmlFor="ws-location" className="label">
                Issue from location
              </label>
              <select
                id="ws-location"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="field !h-10"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} · {l.name}
                  </option>
                ))}
              </select>
              <p className="form-hint mt-1.5">
                {pieces.length} piece{pieces.length === 1 ? "" : "s"} available to quote from here. Stock stays available until the order is confirmed.
              </p>
            </div>
            <div>
              <label htmlFor="ws-valid" className="label">
                Quotation valid until
              </label>
              <input
                id="ws-valid"
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="field !h-10"
              />
              <p className="form-hint mt-1.5">Metal rates are re-checked on confirmation; expired quotes must be reissued.</p>
            </div>
            <div>
              <label htmlFor="ws-delivery" className="label">
                Expected delivery <span className="font-normal normal-case tracking-normal text-ink-mute">(optional)</span>
              </label>
              <input
                id="ws-delivery"
                type="date"
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                className="field !h-10"
              />
            </div>
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="card-eyebrow">Step 2</p>
              <h2 className="font-display text-[1.1rem] font-medium leading-tight text-ink">Choose the pieces</h2>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1 sm:w-56">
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
              <p className="font-display text-[1.05rem] text-ink">No stock at this location</p>
              <p className="mt-1 max-w-sm text-[0.8rem] text-ink-mute">Pick another source location, or transfer pieces into this branch first.</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-6 py-12 text-center text-[0.82rem] text-ink-mute">No pieces match “{query}”.</div>
          ) : (
            <ul className="scroll-slim max-h-[34rem] divide-y divide-line/70 overflow-y-auto">
              {filtered.map((p) => {
                const checked = selectedSet.has(p.id);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => toggle(p.id)}
                      className={cn(
                        "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
                        checked ? "bg-brass-soft/45" : "hover:bg-surface-2/70",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-[18px] shrink-0 place-items-center rounded-[5px] border transition-colors",
                          checked ? "border-oxblood bg-oxblood text-[#fdf6ec]" : "border-line-strong bg-white",
                        )}
                        aria-hidden
                      >
                        {checked ? <BadgeCheck className="size-3.5" /> : null}
                      </span>
                      <PieceArt imageKey={p.imageKey} className="size-10" rounded="rounded-lg" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.83rem] font-semibold text-ink">{p.designName}</span>
                        <span className="mt-0.5 block truncate text-[0.69rem] text-ink-mute">
                          {p.itemCode} · {p.category} · {p.purity} · {formatWeight(p.netWeight, "g", 2)}
                        </span>
                      </span>
                      <span className="num shrink-0 text-right">
                        <span className="block text-[0.82rem] font-semibold text-ink">
                          {formatINR(pieceMap.get(p.id) ? pricePiece(p, discountPct, interState).lineTotal : 0, { decimals: 0 })}
                        </span>
                        {discountPct > 0 ? (
                          <span className="block text-[0.64rem] text-brass-deep">less {discountPct}% trade</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* ── Right: quotation pad ───────────────────────────────── */}
      <aside className="card sticky top-[4.75rem] flex max-h-[calc(100vh-5.75rem)] flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-line bg-surface-2/60 px-4 py-3">
          <div>
            <p className="card-eyebrow">Quotation pad</p>
            <p className="mt-0.5 font-display text-[1.08rem] font-medium leading-tight text-ink">
              {priced.length ? `${priced.length} piece${priced.length === 1 ? "" : "s"} quoted` : "Nothing selected yet"}
            </p>
          </div>
          {location ? (
            <span className="inline-flex items-center rounded-md border border-brass-line bg-brass-soft px-1.5 py-0.5 text-[0.64rem] font-bold tracking-wider text-brass-deep">
              {location.code}
            </span>
          ) : null}
        </div>

        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto">
          {priced.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-5 py-10 text-center">
              <span className="mb-3 grid size-11 place-items-center rounded-full border border-line bg-surface-2 text-ink-mute">
                <Plus className="size-5" />
              </span>
              <p className="text-[0.82rem] font-semibold text-ink">Select pieces from the left</p>
              <p className="mt-1 max-w-[15rem] text-[0.72rem] leading-relaxed text-ink-mute">
                Each piece is priced from today’s metal rate with the dealer’s trade discount applied.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-line/70">
              {priced.map(({ piece, breakdown }) => (
                <li key={piece.id} className="flex items-start gap-2.5 px-4 py-2.5">
                  <PieceArt imageKey={piece.imageKey} className="size-9" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.8rem] font-semibold text-ink">{piece.designName}</p>
                    <p className="truncate text-[0.66rem] text-ink-mute">
                      {piece.itemCode} · {formatWeight(piece.netWeight, "g", 2)} · {piece.purity}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="num text-[0.8rem] font-semibold text-ink">{formatINR(breakdown.lineTotal, { decimals: 0 })}</p>
                    {Number(breakdown.discount) > 0 ? (
                      <p className="num text-[0.62rem] text-moss">−{formatINR(breakdown.discount, { decimals: 0 })}</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => toggle(piece.id)}
                    className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-ink-mute transition-colors hover:bg-crimson-soft hover:text-crimson"
                    aria-label={`Remove ${piece.designName}`}
                  >
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-line bg-surface-2/45 px-4 py-3.5">
          {priced.length ? (
            <>
              <dl className="mb-3 space-y-1 text-[0.76rem]">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Gross value</dt>
                  <dd className="num text-ink-soft">{formatINR(totals.subtotal)}</dd>
                </div>
                {Number(totals.discountTotal) > 0 ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-moss">Trade discount</dt>
                    <dd className="num text-moss">−{formatINR(totals.discountTotal)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Taxable value</dt>
                  <dd className="num text-ink-soft">{formatINR(totals.taxableValue)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">{interState ? "IGST" : "CGST + SGST"}</dt>
                  <dd className="num text-ink-soft">{formatINR(totals.taxTotal)}</dd>
                </div>
              </dl>
              <div className="flex items-end justify-between gap-2 border-t border-dashed border-line-strong pt-2.5">
                <div>
                  <p className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Quotation total</p>
                  <p className="text-[0.64rem] text-ink-mute">Indicative · rates confirmed at billing</p>
                </div>
                <p className="num font-display text-[1.5rem] font-semibold leading-none text-oxblood">
                  {formatINR(totals.grandTotal, { decimals: 0 })}
                </p>
              </div>
            </>
          ) : null}

          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Note for the dealer or counter (optional)"
            className="field field-sm !h-9 mt-3 text-[0.76rem]"
            aria-label="Quotation note"
          />

          <Button
            variant="primary"
            size="lg"
            pending={pending}
            onClick={submit}
            disabled={!priced.length || !dealerId}
            className="mt-3 w-full !h-11 justify-between !px-4"
          >
            <span className="inline-flex items-center gap-2">
              Prepare quotation
              {pending ? null : <ChevronRight className="size-4" />}
            </span>
            <span className="num font-semibold">{formatINR(totals.grandTotal, { decimals: 0 })}</span>
          </Button>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[0.68rem]">
            <Link href="/wholesale" className="inline-flex items-center gap-1 font-medium text-ink-mute hover:text-oxblood">
              <ArrowLeft className="size-3" /> Back to order book
            </Link>
            <span className="text-ink-mute">Stock is not blocked by a quotation</span>
          </div>
        </div>
      </aside>
    </div>
  );
}
