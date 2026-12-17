"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BadgeCheck,
  Banknote,
  Gem,
  Lock,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { computeInvoiceTotals, computePricing, type PricingBreakdown } from "@/lib/pricing";
import { formatINR, formatWeight, cn, initials } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PieceArt } from "@/components/piece-art";
import { createRetailInvoiceAction } from "@/app/actions/sales";

export interface PosPiece {
  id: string;
  itemCode: string;
  barcode: string;
  designName: string;
  collection: string | null;
  category: string;
  imageKey: string | null;
  metalType: string;
  purity: string;
  fineness: number;
  netWeight: string;
  grossWeight: string;
  stoneWeight: string;
  stoneValue: string;
  stoneSummary: string | null;
  makingType: "PERCENT" | "PER_GRAM" | "FLAT";
  makingValue: string;
  wastagePct: string;
  gstRate: string;
  hsnCode: string;
  ratePerGram: string;
}

export interface PosCustomer {
  id: string;
  name: string;
  phone: string | null;
  state: string | null;
  gstin: string | null;
  creditLimit: string;
  creditDays: number;
}

type Method = "CASH" | "UPI" | "CARD" | "BANK_TRANSFER" | "CHEQUE";

const METHODS: Array<{ value: Method; label: string }> = [
  { value: "UPI", label: "UPI" },
  { value: "CARD", label: "Card" },
  { value: "CASH", label: "Cash" },
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "CHEQUE", label: "Cheque" },
];

interface PayRow {
  key: string;
  method: Method;
  amount: string;
  reference: string;
}

interface LineState {
  id: string;
  discount: string;
}

function priceLine(piece: PosPiece, discount: string, interState: boolean) {
  return computePricing({
    netWeight: piece.netWeight,
    ratePerGram: piece.ratePerGram,
    makingType: piece.makingType,
    makingValue: piece.makingValue,
    wastagePct: piece.wastagePct,
    stoneValue: piece.stoneValue,
    otherCharges: "0",
    discount,
    gstRate: piece.gstRate,
    interState,
  });
}

const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function PosTerminal({
  pieces,
  customers,
  location,
  canDiscount,
  initialAddId,
  salesperson,
}: {
  pieces: PosPiece[];
  customers: PosCustomer[];
  location: { id: string; code: string; name: string; state: string | null };
  canDiscount: boolean;
  initialAddId?: string;
  salesperson: string;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("ALL");
  const [metal, setMetal] = React.useState("ALL");
  const [cart, setCart] = React.useState<LineState[]>([]);
  const [customerId, setCustomerId] = React.useState("");
  const [payments, setPayments] = React.useState<PayRow[]>([
    { key: "pay-1", method: "UPI", amount: "", reference: "" },
  ]);
  const [autoPay, setAutoPay] = React.useState(true);
  const [notes, setNotes] = React.useState("");
  const [pending, startTransition] = React.useTransition();
  const payCounter = React.useRef(1);
  const addedInitial = React.useRef(false);

  const pieceMap = React.useMemo(() => new Map(pieces.map((p) => [p.id, p])), [pieces]);
  const categories = React.useMemo(() => [...new Set(pieces.map((p) => p.category))].sort(), [pieces]);
  const metals = React.useMemo(() => [...new Set(pieces.map((p) => p.metalType))].sort(), [pieces]);

  const addPiece = React.useCallback(
    (id: string, quiet = false) => {
      const piece = pieceMap.get(id);
      if (!piece) return;
      let already = false;
      setCart((prev) => {
        if (prev.some((l) => l.id === id)) {
          already = true;
          return prev;
        }
        return [...prev, { id, discount: "0" }];
      });
      if (already) {
        if (!quiet) toast.info(`${piece.designName} is already on this bill.`);
        return;
      }
      if (!quiet) toast.success(`${piece.designName} added to the bill.`);
    },
    [pieceMap],
  );

  React.useEffect(() => {
    if (addedInitial.current) return;
    addedInitial.current = true;
    if (initialAddId) {
      if (pieceMap.has(initialAddId)) {
        addPiece(initialAddId);
        router.replace("/pos");
      } else {
        toast.error("That piece isn’t available at this location. Check the location switcher.");
      }
    }
  }, [initialAddId, pieceMap, addPiece, router]);

  const customer = customers.find((c) => c.id === customerId) ?? null;
  const interState = Boolean(
    customer?.gstin &&
      customer.state &&
      location.state &&
      customer.state.trim().toLowerCase() !== location.state.trim().toLowerCase(),
  );

  const priced = React.useMemo(() => {
    const rows: Array<{ line: LineState; piece: PosPiece; breakdown: PricingBreakdown }> = [];
    for (const line of cart) {
      const piece = pieceMap.get(line.id);
      if (!piece) continue;
      const base = priceLine(piece, "0", interState);
      const maxDiscount = Number(base.grossValue);
      const requested = Math.max(0, Number(line.discount) || 0);
      const discount = Math.min(requested, maxDiscount);
      const breakdown = discount === requested ? priceLine(piece, String(discount), interState) : base;
      rows.push({ line, piece, breakdown });
    }
    return rows;
  }, [cart, pieceMap, interState]);

  const totals = React.useMemo(() => computeInvoiceTotals(priced.map((p) => p.breakdown)), [priced]);
  const grand = Number(totals.grandTotal);
  const totalPieces = priced.length;

  React.useEffect(() => {
    if (!autoPay) return;
    setPayments((prev) => {
      if (prev.length !== 1) return prev;
      const nextAmount = grand > 0 ? grand.toFixed(2) : "";
      if (prev[0]!.amount === nextAmount) return prev;
      return [{ ...prev[0]!, amount: nextAmount }];
    });
  }, [grand, autoPay]);

  const paid = roundMoney(
    payments.reduce((sum, p) => sum + (Number(p.amount) > 0 ? roundMoney(Number(p.amount)) : 0), 0),
  );
  const balance = roundMoney(grand - paid);
  const isWalkIn = !customer;
  const creditDue = !isWalkIn && balance > 0.005;

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return pieces.filter((p) => {
      if (category !== "ALL" && p.category !== category) return false;
      if (metal !== "ALL" && p.metalType !== metal) return false;
      if (!q) return true;
      return `${p.designName} ${p.itemCode} ${p.barcode} ${p.category} ${p.purity} ${p.collection ?? ""}`.toLowerCase().includes(q);
    });
  }, [pieces, query, category, metal]);

  const inCart = React.useMemo(() => new Set(cart.map((l) => l.id)), [cart]);

  const setLineDiscount = (id: string, value: string) => {
    const cleaned = value.replace(/[^\d.]/g, "");
    setCart((prev) => prev.map((l) => (l.id === id ? { ...l, discount: cleaned } : l)));
  };

  const removeLine = (id: string) => setCart((prev) => prev.filter((l) => l.id !== id));

  const updatePayment = (key: string, patch: Partial<PayRow>) =>
    setPayments((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const addPaymentRow = () => {
    payCounter.current += 1;
    setAutoPay(false);
    setPayments((prev) => [...prev, { key: `pay-${payCounter.current}`, method: "CASH", amount: "", reference: "" }]);
  };

  const useExactAmount = () => {
    setAutoPay(true);
    setPayments((prev) => [{ ...prev[0]!, amount: grand > 0 ? grand.toFixed(2) : "" }]);
  };

  const submit = () => {
    if (!priced.length) {
      toast.error("Add at least one piece to the bill.");
      return;
    }
    const cleanPayments = payments
      .map((p) => ({ method: p.method, amount: roundMoney(Number(p.amount) || 0), reference: p.reference.trim() || undefined }))
      .filter((p) => p.amount > 0);
    const paidNow = roundMoney(cleanPayments.reduce((s, p) => s + p.amount, 0));
    if (paidNow > grand + 0.005) {
      toast.error("Payments exceed the invoice total. Adjust the amounts.");
      return;
    }
    if (isWalkIn && Math.abs(grand - paidNow) > 0.005) {
      toast.error("Walk-in sales must be paid in full. Select a customer to record a credit sale.");
      return;
    }
    startTransition(async () => {
      const res = await createRetailInvoiceAction({
        partyId: customer ? customer.id : null,
        lines: priced.map((p) => ({
          stockObjectId: p.piece.id,
          discount: Number(p.breakdown.discount) > 0 ? p.breakdown.discount : "0",
        })),
        payments: cleanPayments.map((p) => ({ ...p, amount: p.amount.toFixed(2) })),
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Invoice ${res.data.invoiceNo} posted for ${formatINR(res.data.grandTotal, { decimals: 0 })}.`);
      setCart([]);
      router.push(`/invoices/${res.data.id}?created=1`);
      router.refresh();
    });
  };

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23.5rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
      {/* ── Catalogue ─────────────────────────────────────── */}
      <section className="min-w-0">
        <div className="card-flat sticky top-[4.25rem] z-20 mb-4 flex flex-col gap-3 bg-surface/95 p-3 backdrop-blur sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-mute" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search design, item code, barcode or purity…"
              className="field !h-10 pl-9"
              autoComplete="off"
              aria-label="Search available pieces"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-ink-mute hover:bg-surface-3 hover:text-ink"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <select value={metal} onChange={(e) => setMetal(e.target.value)} className="field field-sm !h-10 w-[7.5rem]" aria-label="Metal">
              <option value="ALL">All metals</option>
              {metals.map((m) => (
                <option key={m} value={m}>
                  {m.charAt(0) + m.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
            <span className="hidden shrink-0 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[0.72rem] font-medium text-ink-soft sm:inline-flex">
              {filtered.length} of {pieces.length} pieces
            </span>
          </div>
        </div>

        <div className="scroll-slim -mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
          <button
            type="button"
            onClick={() => setCategory("ALL")}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-[0.76rem] font-medium transition-colors",
              category === "ALL"
                ? "border-oxblood bg-oxblood text-[#fdf6ec]"
                : "border-line bg-surface text-ink-soft hover:border-brass hover:text-ink",
            )}
          >
            All designs
          </button>
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-[0.76rem] font-medium transition-colors",
                category === c
                  ? "border-oxblood bg-oxblood text-[#fdf6ec]"
                  : "border-line bg-surface text-ink-soft hover:border-brass hover:text-ink",
              )}
            >
              {c}
            </button>
          ))}
        </div>

        {pieces.length === 0 ? (
          <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
            <span className="mb-4 grid size-14 place-items-center rounded-full border border-brass-line bg-brass-soft/60 text-brass-deep">
              <Gem className="size-6" />
            </span>
            <h3 className="font-display text-[1.3rem] font-medium text-ink">The counter tray is empty</h3>
            <p className="mt-2 max-w-sm text-[0.84rem] leading-relaxed text-ink-soft">
              No pieces are available at {location.name}. Switch to another branch using the location switcher above, or
              request a stock transfer from the warehouse.
            </p>
            <Button variant="outline" className="mt-5" onClick={() => router.push("/transfers")}>
              Go to stock transfers
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
            <Search className="mb-3 size-6 text-ink-faint" />
            <p className="font-display text-[1.1rem] font-medium text-ink">No pieces match “{query}”</p>
            <p className="mt-1 text-[0.8rem] text-ink-mute">Try a different design name, code or clear the filters.</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => {
                setQuery("");
                setCategory("ALL");
                setMetal("ALL");
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3">
            {filtered.map((p) => {
              const added = inCart.has(p.id);
              const breakdown = priceLine(p, "0", false);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addPiece(p.id)}
                  className={cn(
                    "group relative flex flex-col overflow-hidden rounded-2xl border bg-surface text-left shadow-[var(--shadow-card)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-pop)]",
                    added ? "border-oxblood ring-1 ring-oxblood/30" : "border-line hover:border-brass-line",
                  )}
                >
                  <div className="relative">
                    <PieceArt imageKey={p.imageKey} className="aspect-[5/4] w-full" rounded="rounded-none" />
                    <span className="absolute left-2.5 top-2.5 rounded-full border border-white/50 bg-[#fbf8f2]/85 px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-[0.1em] text-ink-soft backdrop-blur">
                      {p.category}
                    </span>
                    {added ? (
                      <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-oxblood px-2 py-0.5 text-[0.62rem] font-semibold text-[#fdf6ec] shadow-sm">
                        <BadgeCheck className="size-3" /> In bill
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-1 flex-col p-3">
                    <p className="line-clamp-1 font-display text-[0.98rem] font-medium leading-tight text-ink">{p.designName}</p>
                    <p className="mt-1 truncate text-[0.68rem] text-ink-mute">
                      {p.itemCode} · {p.purity} · {formatWeight(p.netWeight, "g", 2)}
                    </p>
                    <div className="mt-3 flex items-end justify-between gap-2">
                      <div>
                        <p className="text-[0.58rem] font-semibold uppercase tracking-[0.12em] text-ink-mute">Est. total</p>
                        <p className="num font-display text-[1.02rem] font-semibold leading-tight text-ink">
                          {formatINR(breakdown.lineTotal, { decimals: 0 })}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "grid size-8 shrink-0 place-items-center rounded-full border transition-colors",
                          added
                            ? "border-oxblood bg-oxblood text-[#fdf6ec]"
                            : "border-line-strong bg-surface text-ink-soft group-hover:border-oxblood group-hover:bg-oxblood group-hover:text-[#fdf6ec]",
                        )}
                        aria-hidden
                      >
                        {added ? <Minus className="size-4" /> : <Plus className="size-4" />}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <p className="mt-4 flex items-center gap-1.5 text-[0.7rem] text-ink-mute">
          <Lock className="size-3" />
          Indicative totals include GST at the applicable category rate. The final price is computed on the server when the bill is posted.
        </p>
      </section>

      {/* ── Bill panel ────────────────────────────────────── */}
      <aside className="card sticky top-[4.75rem] flex max-h-[calc(100vh-5.75rem)] flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-line bg-surface-2/60 px-4 py-3">
          <div>
            <p className="card-eyebrow">Current bill</p>
            <p className="mt-0.5 font-display text-[1.08rem] font-medium leading-tight text-ink">
              {totalPieces ? `${totalPieces} piece${totalPieces === 1 ? "" : "s"} on the tray` : "Counter tray"}
            </p>
          </div>
          <div className="text-right">
            <span className="inline-flex items-center rounded-md border border-brass-line bg-brass-soft px-1.5 py-0.5 text-[0.64rem] font-bold tracking-wider text-brass-deep">
              {location.code}
            </span>
            <p className="mt-1 text-[0.64rem] text-ink-mute">Billed by {salesperson.split(" ")[0]}</p>
          </div>
        </div>

        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto">
          {/* Customer */}
          <div className="border-b border-line px-4 py-3.5">
            <label htmlFor="pos-customer" className="label">
              Customer
            </label>
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-mute" />
              <select
                id="pos-customer"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="field field-sm !h-9 pl-8"
              >
                <option value="">Walk-in customer · paid in full</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.phone ? ` · ${c.phone}` : ""}
                  </option>
                ))}
              </select>
            </div>
            {customer ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[0.68rem]">
                <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 font-medium text-ink-soft">
                  <span className="grid size-4 place-items-center rounded-full bg-oxblood text-[0.52rem] font-bold text-[#fdf6ec]">
                    {initials(customer.name)}
                  </span>
                  {customer.name}
                </span>
                {customer.state ? (
                  <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-ink-mute">{customer.state}</span>
                ) : null}
                {interState ? (
                  <span className="rounded-full border border-slateblue-line bg-slateblue-soft px-2 py-0.5 font-medium text-slateblue">IGST · inter-state</span>
                ) : null}
                {Number(customer.creditLimit) > 0 ? (
                  <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-ink-mute">
                    Limit {formatINR(customer.creditLimit, { compact: true, decimals: 1 })}
                  </span>
                ) : null}
              </div>
            ) : (
              <p className="form-hint mt-1.5">Walk-in bills must be settled in full. Choose a customer to leave a balance on credit.</p>
            )}
          </div>

          {/* Lines */}
          {priced.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-5 py-9 text-center">
              <span className="mb-3 grid size-11 place-items-center rounded-full border border-line bg-surface-2 text-ink-mute">
                <ShoppingBag className="size-5" />
              </span>
              <p className="text-[0.82rem] font-semibold text-ink">Nothing on the tray yet</p>
              <p className="mt-1 max-w-[15rem] text-[0.72rem] leading-relaxed text-ink-mute">
                Tap a piece from the collection to start building the bill.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-line/70">
              {priced.map(({ line, piece, breakdown }) => (
                <li key={line.id} className="px-4 py-3">
                  <div className="flex items-start gap-2.5">
                    <PieceArt imageKey={piece.imageKey} className="size-11" rounded="rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[0.82rem] font-semibold leading-tight text-ink">{piece.designName}</p>
                      <p className="mt-0.5 truncate text-[0.68rem] text-ink-mute">
                        {piece.itemCode} · {piece.purity} · {formatWeight(piece.netWeight, "g", 2)}
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        {canDiscount ? (
                          <>
                            <span className="text-[0.66rem] text-ink-mute">Disc ₹</span>
                            <input
                              inputMode="decimal"
                              value={line.discount === "0" ? "" : line.discount}
                              onChange={(e) => setLineDiscount(line.id, e.target.value)}
                              placeholder="0"
                              className="field field-sm num !h-7 w-[4.75rem] !px-2 text-right text-[0.74rem]"
                              aria-label={`Discount for ${piece.designName}`}
                            />
                            {Number(breakdown.discount) > 0 ? (
                              <span className="num text-[0.64rem] font-medium text-moss">−{breakdown.discountPct}%</span>
                            ) : null}
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[0.64rem] text-ink-faint">
                            <Lock className="size-2.5" /> No discount access
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="num text-[0.84rem] font-semibold text-ink">{formatINR(breakdown.lineTotal, { decimals: 0 })}</p>
                      <p className="num text-[0.62rem] text-ink-mute">incl. {formatINR(breakdown.totalTax, { decimals: 0 })} GST</p>
                      <button
                        type="button"
                        onClick={() => removeLine(line.id)}
                        className="mt-1 inline-flex items-center gap-0.5 text-[0.66rem] font-medium text-ink-mute transition-colors hover:text-crimson"
                        aria-label={`Remove ${piece.designName}`}
                      >
                        <Trash2 className="size-3" /> Remove
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Totals */}
          {priced.length ? (
            <div className="border-t border-line px-4 py-3.5">
              <dl className="space-y-1.5 text-[0.78rem]">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Gross value</dt>
                  <dd className="num text-ink-soft">{formatINR(totals.subtotal)}</dd>
                </div>
                {Number(totals.discountTotal) > 0 ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-moss">Discount</dt>
                    <dd className="num text-moss">−{formatINR(totals.discountTotal)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-mute">Taxable value</dt>
                  <dd className="num text-ink-soft">{formatINR(totals.taxableValue)}</dd>
                </div>
                {Number(totals.igstTotal) > 0 ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-mute">IGST</dt>
                    <dd className="num text-ink-soft">{formatINR(totals.igstTotal)}</dd>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-mute">CGST</dt>
                      <dd className="num text-ink-soft">{formatINR(totals.cgstTotal)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-mute">SGST</dt>
                      <dd className="num text-ink-soft">{formatINR(totals.sgstTotal)}</dd>
                    </div>
                  </>
                )}
                {Number(totals.roundOff) !== 0 ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-mute">Round off</dt>
                    <dd className="num text-ink-soft">{totals.roundOff}</dd>
                  </div>
                ) : null}
              </dl>
              <div className="mt-3 flex items-end justify-between gap-2 border-t border-dashed border-line-strong pt-3">
                <div>
                  <p className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Grand total</p>
                  <p className="text-[0.66rem] text-ink-mute">Inclusive of GST</p>
                </div>
                <p className="num font-display text-[1.6rem] font-semibold leading-none text-oxblood">
                  {formatINR(totals.grandTotal, { decimals: 0 })}
                </p>
              </div>
            </div>
          ) : null}
        </div>

        {/* Payment + submit */}
        {priced.length ? (
          <div className="border-t border-line bg-surface-2/45 px-4 py-3.5">
            <div className="mb-2 flex items-center justify-between">
              <p className="label !mb-0">Payment</p>
              <div className="flex items-center gap-2">
                {!autoPay ? (
                  <button type="button" onClick={useExactAmount} className="text-[0.68rem] font-semibold text-oxblood hover:underline">
                    Use exact amount
                  </button>
                ) : null}
                {payments.length < 4 ? (
                  <button
                    type="button"
                    onClick={addPaymentRow}
                    className="inline-flex items-center gap-0.5 text-[0.68rem] font-semibold text-ink-soft hover:text-oxblood"
                  >
                    <Plus className="size-3" /> Split
                  </button>
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              {payments.map((p, i) => (
                <div key={p.key} className="rounded-xl border border-line bg-surface p-2">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={p.method}
                      onChange={(e) => updatePayment(p.key, { method: e.target.value as Method })}
                      className="field field-sm !h-8 w-[7.6rem] shrink-0 text-[0.76rem]"
                      aria-label={`Payment ${i + 1} method`}
                    >
                      {METHODS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <div className="relative min-w-0 flex-1">
                      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[0.72rem] text-ink-mute">₹</span>
                      <input
                        inputMode="decimal"
                        value={p.amount}
                        onChange={(e) => {
                          setAutoPay(false);
                          updatePayment(p.key, { amount: e.target.value.replace(/[^\d.]/g, "") });
                        }}
                        className="field field-sm num !h-8 pl-6 text-right text-[0.78rem] font-semibold"
                        placeholder="0.00"
                        aria-label={`Payment ${i + 1} amount`}
                      />
                    </div>
                    {payments.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setPayments((prev) => prev.filter((x) => x.key !== p.key))}
                        className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-mute hover:bg-crimson-soft hover:text-crimson"
                        aria-label="Remove payment row"
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  {p.method !== "CASH" ? (
                    <input
                      value={p.reference}
                      onChange={(e) => updatePayment(p.key, { reference: e.target.value })}
                      className="field field-sm !h-7 mt-1.5 text-[0.72rem]"
                      placeholder={p.method === "CHEQUE" ? "Cheque no. / bank" : p.method === "UPI" ? "UPI reference (optional)" : "Reference (optional)"}
                      aria-label={`Payment ${i + 1} reference`}
                    />
                  ) : null}
                </div>
              ))}
            </div>

            <div className="mt-2.5 flex items-center justify-between rounded-lg bg-surface px-2.5 py-2 text-[0.76rem]">
              {balance > 0.005 ? (
                <>
                  <span className="font-medium text-ochre">{isWalkIn ? "Balance due" : "On credit"}</span>
                  <span className="num font-semibold text-ochre">{formatINR(balance)}</span>
                </>
              ) : balance < -0.005 ? (
                <>
                  <span className="font-medium text-crimson">Overpaid by</span>
                  <span className="num font-semibold text-crimson">{formatINR(Math.abs(balance))}</span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 font-medium text-moss">
                    <BadgeCheck className="size-3.5" /> Fully settled
                  </span>
                  <span className="num font-semibold text-moss">{formatINR(paid)}</span>
                </>
              )}
            </div>

            {creditDue ? (
              <p className="mt-1.5 text-[0.68rem] leading-snug text-ochre">
                {formatINR(balance)} will be recorded as outstanding against {customer?.name}.
              </p>
            ) : null}

            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Bill note (optional)"
              className="field field-sm !h-8 mt-2.5 text-[0.76rem]"
              aria-label="Bill note"
            />

            <Button
              variant="primary"
              size="lg"
              pending={pending}
              onClick={submit}
              disabled={!priced.length || (isWalkIn && Math.abs(balance) > 0.005) || balance < -0.005}
              className="mt-3 w-full !h-11 justify-between !px-4"
            >
              <span className="inline-flex items-center gap-2">
                <Banknote className="size-4" />
                {pending ? "Posting the bill…" : "Complete sale"}
              </span>
              <span className="num font-semibold">{formatINR(totals.grandTotal, { decimals: 0 })}</span>
            </Button>
            <p className="mt-1.5 text-center text-[0.64rem] text-ink-mute">
              {isWalkIn && Math.abs(balance) > 0.005
                ? "Collect the full amount to post a walk-in bill."
                : "Stock is deducted and the invoice is snapshotted on posting."}
            </p>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
