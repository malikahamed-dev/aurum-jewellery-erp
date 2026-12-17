"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Minus, PackageCheck, Plus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatINR, cn } from "@/lib/utils";
import { postGoodsReceiptAction, recordSupplierPaymentAction } from "@/app/actions/purchasing";

export interface GrnLineOption {
  id: string;
  description: string;
  purity: string;
  remaining: number;
  estimatedGrossWeight: string;
  ratePerGram: string;
  makingType: "PERCENT" | "PER_GRAM" | "FLAT";
  makingValue: string;
  wastagePct: string;
  stoneValuePerPiece: string;
}

interface PieceDraft {
  key: string;
  grossWeight: string;
  stoneWeight: string;
  otherDeduction: string;
  ratePerGram: string;
  makingCost: string;
  stoneCost: string;
  otherCost: string;
  hallmarkNo: string;
  huid: string;
  certificateNo: string;
}

const num = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const fmt = (n: number, d: number) => n.toFixed(d);

function defaultMaking(line: GrnLineOption, gross: number, stone: number, other: number, rate: number) {
  const net = Math.max(0, gross - stone - other);
  const metal = net * rate;
  if (line.makingType === "PERCENT") return round2((metal * num(line.makingValue)) / 100);
  if (line.makingType === "PER_GRAM") return round2(net * num(line.makingValue));
  return round2(num(line.makingValue));
}

let pieceSeq = 0;
function makePiece(line: GrnLineOption): PieceDraft {
  pieceSeq += 1;
  const gross = round3(num(line.estimatedGrossWeight)) || 0;
  const stone = 0;
  const other = 0;
  const rate = num(line.ratePerGram);
  return {
    key: `grn-piece-${Date.now()}-${pieceSeq}`,
    grossWeight: gross ? fmt(gross, 3) : "",
    stoneWeight: "0.000",
    otherDeduction: "0.000",
    ratePerGram: fmt(rate, 2),
    makingCost: fmt(defaultMaking(line, gross, stone, other, rate), 2),
    stoneCost: fmt(num(line.stoneValuePerPiece), 2),
    otherCost: "0.00",
    hallmarkNo: "",
    huid: "",
    certificateNo: "",
  };
}

function pieceCost(line: GrnLineOption, p: PieceDraft) {
  const gross = num(p.grossWeight);
  const stone = num(p.stoneWeight);
  const other = num(p.otherDeduction);
  const net = round3(gross - stone - other);
  const rate = num(p.ratePerGram);
  const metal = round2(net * rate);
  const wastage = round2((metal * num(line.wastagePct)) / 100);
  const total = round2(metal + wastage + round2(num(p.makingCost)) + round2(num(p.stoneCost)) + round2(num(p.otherCost)));
  return { net, metal, wastage, total };
}

export function GrnDialog({
  purchaseOrderId,
  orderNo,
  lines,
}: {
  purchaseOrderId: string;
  orderNo: string;
  lines: GrnLineOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [receivedDate, setReceivedDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [supplierInvoiceNo, setSupplierInvoiceNo] = React.useState("");
  const [supplierInvoiceDate, setSupplierInvoiceDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [counts, setCounts] = React.useState<Record<string, number>>({});
  const [pieces, setPieces] = React.useState<Record<string, PieceDraft[]>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (!open) return;
    setReceivedDate(new Date().toISOString().slice(0, 10));
    setSupplierInvoiceNo("");
    setSupplierInvoiceDate("");
    setNotes("");
    setError(null);
    // Default to receiving every remaining piece with the ordered weights.
    const c: Record<string, number> = {};
    const p: Record<string, PieceDraft[]> = {};
    for (const l of lines) {
      c[l.id] = l.remaining;
      p[l.id] = Array.from({ length: l.remaining }, () => makePiece(l));
    }
    setCounts(c);
    setPieces(p);
  }, [open, lines]);

  const lineMap = React.useMemo(() => new Map(lines.map((l) => [l.id, l])), [lines]);

  const setCount = (line: GrnLineOption, next: number) => {
    const clamped = Math.max(0, Math.min(line.remaining, next));
    setCounts((prev) => ({ ...prev, [line.id]: clamped }));
    setPieces((prev) => {
      const current = prev[line.id] ?? [];
      if (clamped <= current.length) return { ...prev, [line.id]: current.slice(0, clamped) };
      const extra = Array.from({ length: clamped - current.length }, () => makePiece(line));
      return { ...prev, [line.id]: [...current, ...extra] };
    });
  };

  const patchPiece = (lineId: string, key: string, patch: Partial<PieceDraft>) =>
    setPieces((prev) => ({
      ...prev,
      [lineId]: (prev[lineId] ?? []).map((p) => (p.key === key ? { ...p, ...patch } : p)),
    }));

  const refreshMaking = (lineId: string, key: string, next: Partial<PieceDraft>, all: PieceDraft[]) => {
    const line = lineMap.get(lineId);
    if (!line) return;
    const merged = { ...all.find((p) => p.key === key)!, ...next };
    const making = defaultMaking(line, num(merged.grossWeight), num(merged.stoneWeight), num(merged.otherDeduction), num(merged.ratePerGram));
    patchPiece(lineId, key, { ...next, makingCost: fmt(making, 2) });
  };

  const totalPieces = lines.reduce((s, l) => s + (counts[l.id] ?? 0), 0);
  const totalValue = lines.reduce(
    (s, l) => s + (pieces[l.id] ?? []).reduce((x, p) => x + pieceCost(l, p).total, 0),
    0,
  );

  const submit = () => {
    setError(null);
    const out: Parameters<typeof postGoodsReceiptAction>[0]["lines"] = [];
    for (const l of lines) {
      const list = pieces[l.id] ?? [];
      const n = counts[l.id] ?? 0;
      if (n > 0 && list.length !== n) {
        setError(`Piece count for “${l.description}” is out of sync. Reopen the dialog.`);
        return;
      }
      for (let i = 0; i < n; i++) {
        const p = list[i]!;
        const gross = round3(num(p.grossWeight));
        const stone = round3(num(p.stoneWeight));
        const other = round3(num(p.otherDeduction));
        const net = round3(gross - stone - other);
        if (net <= 0) {
          setError(`${l.description} — piece ${i + 1}: gross weight must exceed stone and other deductions.`);
          return;
        }
        if (gross > round3(num(l.estimatedGrossWeight) * 1.25)) {
          setError(`${l.description} — piece ${i + 1}: gross weight is more than 25% above the ordered estimate.`);
          return;
        }
        if (num(p.ratePerGram) <= 0) {
          setError(`${l.description} — piece ${i + 1}: rate per gram must be greater than zero.`);
          return;
        }
        out.push({
          purchaseOrderLineId: l.id,
          grossWeight: fmt(gross, 3),
          netWeight: fmt(net, 3),
          stoneWeight: fmt(stone, 3),
          otherDeduction: fmt(other, 3),
          ratePerGram: fmt(num(p.ratePerGram), 2),
          makingCost: fmt(round2(num(p.makingCost)), 2),
          stoneCost: fmt(round2(num(p.stoneCost)), 2),
          otherCost: fmt(round2(num(p.otherCost)), 2),
          hallmarkNo: p.hallmarkNo.trim() || undefined,
          huid: p.huid.trim() || undefined,
          certificateNo: p.certificateNo.trim() || undefined,
        });
      }
    }
    if (!out.length) {
      setError("Choose at least one piece to receive.");
      return;
    }
    startTransition(async () => {
      const res = await postGoodsReceiptAction({
        purchaseOrderId,
        receivedDate: receivedDate || null,
        supplierInvoiceNo: supplierInvoiceNo.trim() || undefined,
        supplierInvoiceDate: supplierInvoiceDate || null,
        notes: notes.trim() || undefined,
        lines: out,
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`${res.data.grnNo} posted — ${res.data.itemsCreated} piece${res.data.itemsCreated === 1 ? "" : "s"} added to stock.`);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <PackageCheck /> Receive goods
        </Button>
      </DialogTrigger>
      <DialogContent size="xl">
        <DialogHeader
          eyebrow={`Goods receipt · ${orderNo}`}
          title="Post a goods receipt"
          description="Weigh each piece as it arrives. Net metal weight is gross minus stone and other deductions. Posting creates serialized pieces in available stock at the receiving location."
        />
        <DialogBody className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="grn-date" className="label">
                Received on
              </label>
              <input id="grn-date" type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="grn-inv" className="label">
                Supplier invoice no.
              </label>
              <input id="grn-inv" value={supplierInvoiceNo} onChange={(e) => setSupplierInvoiceNo(e.target.value)} placeholder="Optional" className="field" />
            </div>
            <div>
              <label htmlFor="grn-inv-date" className="label">
                Supplier invoice date
              </label>
              <input id="grn-inv-date" type="date" value={supplierInvoiceDate} onChange={(e) => setSupplierInvoiceDate(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="grn-notes" className="label">
                Receipt note
              </label>
              <input id="grn-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" className="field" />
            </div>
          </div>

          <div className="space-y-4">
            {lines.map((l) => {
              const count = counts[l.id] ?? 0;
              const list = pieces[l.id] ?? [];
              const lineTotal = list.reduce((s, p) => s + pieceCost(l, p).total, 0);
              return (
                <div key={l.id} className="overflow-hidden rounded-xl border border-line">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-2/60 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[0.84rem] font-semibold text-ink">{l.description}</p>
                      <p className="mt-0.5 text-[0.69rem] text-ink-mute">
                        {l.purity} · ordered {l.remaining} outstanding · est. {l.estimatedGrossWeight} g gross · rate {formatINR(l.ratePerGram)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[0.72rem] text-ink-mute">Receiving</span>
                      <div className="flex items-center rounded-lg border border-line bg-surface">
                        <button
                          type="button"
                          onClick={() => setCount(l, count - 1)}
                          disabled={count <= 0}
                          className="grid size-8 place-items-center text-ink-soft hover:text-oxblood disabled:opacity-30"
                          aria-label="One fewer piece"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span className="num w-8 text-center text-[0.84rem] font-semibold text-ink">{count}</span>
                        <button
                          type="button"
                          onClick={() => setCount(l, count + 1)}
                          disabled={count >= l.remaining}
                          className="grid size-8 place-items-center text-ink-soft hover:text-oxblood disabled:opacity-30"
                          aria-label="One more piece"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                      <span className="num w-24 text-right text-[0.78rem] font-semibold text-ink">{formatINR(lineTotal)}</span>
                    </div>
                  </div>

                  {count > 0 ? (
                    <div className="divide-y divide-line/70">
                      {list.map((p, idx) => {
                        const c = pieceCost(l, p);
                        return (
                          <div key={p.key} className="space-y-3 px-4 py-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[0.72rem] font-semibold text-ink-soft">
                                <span className="grid size-5 place-items-center rounded-full bg-brass-soft text-[0.62rem] font-bold text-brass-deep">{idx + 1}</span>
                                Piece {idx + 1}
                              </span>
                              <span className="num text-[0.74rem] text-ink-mute">
                                Net <span className="font-semibold text-ink">{fmt(c.net, 3)} g</span> · landed cost{" "}
                                <span className="font-semibold text-oxblood">{formatINR(c.total)}</span>
                              </span>
                            </div>
                            <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-4 xl:grid-cols-7">
                              <div>
                                <label className="label text-[0.62rem]">Gross (g)</label>
                                <input
                                  inputMode="decimal"
                                  value={p.grossWeight}
                                  onChange={(e) => {
                                    const v = e.target.value.replace(/[^\d.]/g, "");
                                    refreshMaking(l.id, p.key, { grossWeight: v }, list);
                                  }}
                                  className="field field-sm num !h-9 text-right"
                                />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">Stone (g)</label>
                                <input
                                  inputMode="decimal"
                                  value={p.stoneWeight}
                                  onChange={(e) => {
                                    const v = e.target.value.replace(/[^\d.]/g, "");
                                    refreshMaking(l.id, p.key, { stoneWeight: v }, list);
                                  }}
                                  className="field field-sm num !h-9 text-right"
                                />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">Other ded. (g)</label>
                                <input
                                  inputMode="decimal"
                                  value={p.otherDeduction}
                                  onChange={(e) => {
                                    const v = e.target.value.replace(/[^\d.]/g, "");
                                    refreshMaking(l.id, p.key, { otherDeduction: v }, list);
                                  }}
                                  className="field field-sm num !h-9 text-right"
                                />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">Net (g)</label>
                                <input value={c.net > 0 ? fmt(c.net, 3) : "—"} readOnly tabIndex={-1} className="field field-sm num !h-9 bg-surface-2/70 text-right text-ink-soft" />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">Rate / g (₹)</label>
                                <input
                                  inputMode="decimal"
                                  value={p.ratePerGram}
                                  onChange={(e) => {
                                    const v = e.target.value.replace(/[^\d.]/g, "");
                                    refreshMaking(l.id, p.key, { ratePerGram: v }, list);
                                  }}
                                  className="field field-sm num !h-9 text-right"
                                />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">Making (₹)</label>
                                <input
                                  inputMode="decimal"
                                  value={p.makingCost}
                                  onChange={(e) => patchPiece(l.id, p.key, { makingCost: e.target.value.replace(/[^\d.]/g, "") })}
                                  className="field field-sm num !h-9 text-right"
                                />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">Stone value (₹)</label>
                                <input
                                  inputMode="decimal"
                                  value={p.stoneCost}
                                  onChange={(e) => patchPiece(l.id, p.key, { stoneCost: e.target.value.replace(/[^\d.]/g, "") })}
                                  className="field field-sm num !h-9 text-right"
                                />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">Other cost (₹)</label>
                                <input
                                  inputMode="decimal"
                                  value={p.otherCost}
                                  onChange={(e) => patchPiece(l.id, p.key, { otherCost: e.target.value.replace(/[^\d.]/g, "") })}
                                  className="field field-sm num !h-9 text-right"
                                />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">Hallmark no.</label>
                                <input value={p.hallmarkNo} onChange={(e) => patchPiece(l.id, p.key, { hallmarkNo: e.target.value })} placeholder="Optional" className="field field-sm !h-9" />
                              </div>
                              <div>
                                <label className="label text-[0.62rem]">HUID</label>
                                <input value={p.huid} onChange={(e) => patchPiece(l.id, p.key, { huid: e.target.value.toUpperCase() })} placeholder="6-char" maxLength={12} className="field field-sm num !h-9" />
                              </div>
                              <div className="col-span-2">
                                <label className="label text-[0.62rem]">Certificate no.</label>
                                <input value={p.certificateNo} onChange={(e) => patchPiece(l.id, p.key, { certificateNo: e.target.value })} placeholder="Optional" className="field field-sm !h-9" />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="px-4 py-3 text-[0.74rem] text-ink-mute">Not receiving this line on this receipt.</div>
                  )}
                </div>
              );
            })}
          </div>

          {error ? (
            <p role="alert" className="rounded-lg border border-crimson-line bg-crimson-soft/60 px-3 py-2 text-[0.78rem] text-crimson">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter className="sm:justify-between">
          <div className="text-left text-[0.76rem] text-ink-mute">
            <span className="num font-semibold text-ink">{totalPieces} piece{totalPieces === 1 ? "" : "s"}</span> · landed cost{" "}
            <span className="num font-semibold text-ink">{formatINR(totalValue)}</span>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="primary" pending={pending} onClick={submit} disabled={totalPieces === 0}>
              Post goods receipt
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PAY_METHODS = [
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "CHEQUE", label: "Cheque" },
  { value: "UPI", label: "UPI" },
  { value: "CASH", label: "Cash" },
  { value: "CARD", label: "Card" },
] as const;

export function SupplierPaymentDialog({
  purchaseOrderId,
  orderNo,
  supplierName,
  balance,
}: {
  purchaseOrderId: string;
  orderNo: string;
  supplierName: string;
  balance: number;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [amount, setAmount] = React.useState("");
  const [method, setMethod] = React.useState<string>("BANK_TRANSFER");
  const [reference, setReference] = React.useState("");
  const [paymentDate, setPaymentDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (!open) return;
    setAmount(balance > 0 ? balance.toFixed(2) : "");
    setMethod("BANK_TRANSFER");
    setReference("");
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setNotes("");
    setError(null);
  }, [open, balance]);

  const submit = () => {
    setError(null);
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a payment amount greater than zero.");
      return;
    }
    if (value > balance + 0.005) {
      setError(`Payment cannot exceed the outstanding balance of ${formatINR(balance)}.`);
      return;
    }
    startTransition(async () => {
      const res = await recordSupplierPaymentAction({
        purchaseOrderId,
        amount: value.toFixed(2),
        method: method as (typeof PAY_METHODS)[number]["value"],
        reference: reference.trim() || undefined,
        paymentDate: paymentDate || undefined,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`Payment of ${formatINR(value)} recorded against ${orderNo}.`);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={balance <= 0.5}>
          <Wallet /> Record payment
        </Button>
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader
          eyebrow={orderNo}
          title="Pay supplier"
          description={`Record money paid to ${supplierName} against this purchase order. Outstanding balance is ${formatINR(balance)}.`}
        />
        <DialogBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sp-amount" className="label">
                Amount (₹)
              </label>
              <input
                id="sp-amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
                className="field num text-right"
              />
            </div>
            <div>
              <label htmlFor="sp-date" className="label">
                Payment date
              </label>
              <input id="sp-date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="field" />
            </div>
            <div>
              <label htmlFor="sp-method" className="label">
                Method
              </label>
              <select id="sp-method" value={method} onChange={(e) => setMethod(e.target.value)} className="field">
                {PAY_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sp-ref" className="label">
                Reference / UTR / cheque no.
              </label>
              <input id="sp-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className="field" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="sp-notes" className="label">
                Notes
              </label>
              <textarea id="sp-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Optional" className="field" />
            </div>
          </div>
          {error ? (
            <p role="alert" className="rounded-lg border border-crimson-line bg-crimson-soft/60 px-3 py-2 text-[0.78rem] text-crimson">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" pending={pending} onClick={submit}>
            Record payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
