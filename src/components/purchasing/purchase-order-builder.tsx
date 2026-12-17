"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, ClipboardList, Plus, Trash2 } from "lucide-react";
import { formatINR, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { createPurchaseOrderAction } from "@/app/actions/purchasing";

export interface PoSupplier {
  id: string;
  name: string;
  category: string | null;
  paymentTermsDays: number;
}

export interface PoLocation {
  id: string;
  code: string;
  name: string;
}

export interface PoVariant {
  id: string;
  sku: string;
  designName: string;
  category: string;
  metalType: string;
  purity: string;
  fineness: number;
  makingType: "PERCENT" | "PER_GRAM" | "FLAT";
  makingValue: string;
  wastagePct: string;
  gstRate: string;
  ratePerGram: string;
  avgGross: string | null;
  avgNet: string | null;
}

interface LineDraft {
  key: string;
  variantId: string;
  quantity: string;
  estimatedGrossWeight: string;
  estimatedNetWeight: string;
  ratePerGram: string;
  makingType: "PERCENT" | "PER_GRAM" | "FLAT";
  makingValue: string;
  wastagePct: string;
  stoneValuePerPiece: string;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function calcLine(line: LineDraft, variant: PoVariant | undefined) {
  const net = num(line.estimatedNetWeight);
  const rate = num(line.ratePerGram);
  const metal = round2(net * rate);
  const wastage = round2((metal * num(line.wastagePct)) / 100);
  const making =
    line.makingType === "PERCENT"
      ? round2((metal * num(line.makingValue)) / 100)
      : line.makingType === "PER_GRAM"
        ? round2(net * num(line.makingValue))
        : round2(num(line.makingValue));
  const stone = round2(num(line.stoneValuePerPiece));
  const unit = round2(metal + wastage + making + stone);
  const qty = Math.max(0, Math.floor(num(line.quantity)));
  const lineTotal = round2(unit * qty);
  const gstRate = num(variant?.gstRate ?? "0");
  const tax = round2((lineTotal * gstRate) / 100);
  return { metal, wastage, making, stone, unit, qty, lineTotal, gstRate, tax };
}

function newLine(variants: PoVariant[], first: boolean): LineDraft {
  if (first && variants[0]) {
    const v = variants[0];
    return {
      key: cryptoKey(),
      variantId: v.id,
      quantity: "1",
      estimatedGrossWeight: v.avgGross ?? "",
      estimatedNetWeight: v.avgNet ?? "",
      ratePerGram: v.ratePerGram,
      makingType: v.makingType,
      makingValue: v.makingValue,
      wastagePct: v.wastagePct,
      stoneValuePerPiece: "0",
    };
  }
  return {
    key: cryptoKey(),
    variantId: "",
    quantity: "1",
    estimatedGrossWeight: "",
    estimatedNetWeight: "",
    ratePerGram: "",
    makingType: "PERCENT",
    makingValue: "0",
    wastagePct: "0",
    stoneValuePerPiece: "0",
  };
}

let keyCounter = 0;
function cryptoKey() {
  keyCounter += 1;
  return `po-line-${Date.now()}-${keyCounter}`;
}

export function PurchaseOrderBuilder({
  suppliers,
  locations,
  variants,
  initialLocationId,
  initialSupplierId,
}: {
  suppliers: PoSupplier[];
  locations: PoLocation[];
  variants: PoVariant[];
  initialLocationId: string;
  initialSupplierId?: string;
}) {
  const router = useRouter();
  const [supplierId, setSupplierId] = React.useState(initialSupplierId ?? "");
  const [locationId, setLocationId] = React.useState(initialLocationId);
  const [expectedDate, setExpectedDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [lines, setLines] = React.useState<LineDraft[]>(() => [newLine(variants, true)]);
  const [pending, startTransition] = React.useTransition();

  const variantMap = React.useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);
  const supplier = suppliers.find((s) => s.id === supplierId) ?? null;

  const patchLine = (key: string, patch: Partial<LineDraft>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const changeVariant = (key: string, variantId: string) => {
    const v = variantMap.get(variantId);
    if (!v) {
      patchLine(key, { variantId: "" });
      return;
    }
    patchLine(key, {
      variantId,
      ratePerGram: v.ratePerGram,
      makingType: v.makingType,
      makingValue: v.makingValue,
      wastagePct: v.wastagePct,
      estimatedGrossWeight: v.avgGross ?? "",
      estimatedNetWeight: v.avgNet ?? "",
    });
  };

  const removeLine = (key: string) => setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));

  const computed = lines.map((l) => ({ line: l, variant: variantMap.get(l.variantId), calc: calcLine(l, variantMap.get(l.variantId)) }));
  const subtotal = round2(computed.reduce((s, c) => s + c.calc.lineTotal, 0));
  const taxTotal = round2(computed.reduce((s, c) => s + c.calc.tax, 0));
  const grandTotal = round2(subtotal + taxTotal);
  const totalPieces = computed.reduce((s, c) => s + c.calc.qty, 0);

  const submit = () => {
    if (!supplierId) {
      toast.error("Select the supplier for this order.");
      return;
    }
    if (!locationId) {
      toast.error("Select the receiving location.");
      return;
    }
    for (let i = 0; i < computed.length; i++) {
      const { line, calc } = computed[i]!;
      if (!line.variantId) {
        toast.error(`Line ${i + 1}: choose a design variant.`);
        return;
      }
      if (calc.qty < 1) {
        toast.error(`Line ${i + 1}: quantity must be at least 1.`);
        return;
      }
      const net = num(line.estimatedNetWeight);
      const gross = num(line.estimatedGrossWeight);
      if (net <= 0 || gross < net) {
        toast.error(`Line ${i + 1}: estimated net weight must be positive and cannot exceed gross weight.`);
        return;
      }
      if (num(line.ratePerGram) <= 0) {
        toast.error(`Line ${i + 1}: metal rate per gram must be greater than zero.`);
        return;
      }
    }
    startTransition(async () => {
      const res = await createPurchaseOrderAction({
        supplierId,
        locationId,
        expectedDate: expectedDate || null,
        notes: notes.trim() || undefined,
        lines: computed.map(({ line }) => ({
          variantId: line.variantId,
          quantity: Math.max(1, Math.floor(num(line.quantity))),
          estimatedGrossWeight: num(line.estimatedGrossWeight).toFixed(3),
          estimatedNetWeight: num(line.estimatedNetWeight).toFixed(3),
          ratePerGram: num(line.ratePerGram).toFixed(2),
          makingType: line.makingType,
          makingValue: num(line.makingValue).toFixed(2),
          wastagePct: num(line.wastagePct).toFixed(2),
          stoneValuePerPiece: num(line.stoneValuePerPiece).toFixed(2),
        })),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Purchase order ${res.data.orderNo} placed.`);
      router.push(`/purchases/${res.data.id}`);
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      {/* Header fields */}
      <div className="card p-5">
        <p className="card-eyebrow mb-1">Order details</p>
        <h2 className="mb-4 font-display text-[1.15rem] font-medium text-ink">Supplier &amp; delivery</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="xl:col-span-2">
            <label htmlFor="po-supplier" className="label">
              Supplier
            </label>
            <select id="po-supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="field !h-10">
              <option value="">Select a supplier…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.category ? ` · ${s.category}` : ""}
                </option>
              ))}
            </select>
            {supplier ? (
              <p className="form-hint mt-1.5">
                {supplier.category ?? "Supplier"}
                {supplier.paymentTermsDays > 0 ? ` · payment terms ${supplier.paymentTermsDays} days` : " · payment on delivery"}
              </p>
            ) : (
              <p className="form-hint mt-1.5">Only parties with a supplier profile appear here. Add one from Parties if missing.</p>
            )}
          </div>
          <div>
            <label htmlFor="po-location" className="label">
              Receive into
            </label>
            <select id="po-location" value={locationId} onChange={(e) => setLocationId(e.target.value)} className="field !h-10">
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} · {l.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="po-expected" className="label">
              Expected arrival <span className="font-normal normal-case tracking-normal text-ink-mute">(optional)</span>
            </label>
            <input id="po-expected" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className="field !h-10" />
          </div>
          <div className="md:col-span-2 xl:col-span-4">
            <label htmlFor="po-notes" className="label">
              Notes for the supplier <span className="font-normal normal-case tracking-normal text-ink-mute">(optional)</span>
            </label>
            <input id="po-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Design references, packing instructions, delivery address…" className="field !h-10" />
          </div>
        </div>
      </div>

      {/* Lines */}
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3.5">
          <div>
            <p className="card-eyebrow">Order lines</p>
            <h2 className="font-display text-[1.15rem] font-medium leading-tight text-ink">
              {lines.length} line{lines.length === 1 ? "" : "s"} · {totalPieces} piece{totalPieces === 1 ? "" : "s"}
            </h2>
          </div>
          <Button variant="outline" size="sm" onClick={() => setLines((prev) => [...prev, newLine(variants, false)])} disabled={lines.length >= 40}>
            <Plus /> Add line
          </Button>
        </div>

        <div className="divide-y divide-line/70">
          {computed.map(({ line, variant, calc }, i) => (
            <div key={line.key} className="p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[0.74rem] font-semibold text-ink-soft">
                  <span className="grid size-6 place-items-center rounded-full border border-brass-line bg-brass-soft text-[0.66rem] font-bold text-brass-deep">{i + 1}</span>
                  {variant ? (
                    <span>
                      {variant.designName} <span className="font-normal text-ink-mute">· {variant.sku} · {variant.category}</span>
                    </span>
                  ) : (
                    "Choose a design variant"
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => removeLine(line.key)}
                  disabled={lines.length === 1}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.72rem] font-medium text-ink-mute transition-colors hover:bg-crimson-soft hover:text-crimson disabled:pointer-events-none disabled:opacity-40"
                >
                  <Trash2 className="size-3.5" /> Remove
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8">
                <div className="sm:col-span-2 lg:col-span-4 2xl:col-span-2">
                  <label className="label" htmlFor={`po-variant-${line.key}`}>
                    Design variant
                  </label>
                  <select id={`po-variant-${line.key}`} value={line.variantId} onChange={(e) => changeVariant(line.key, e.target.value)} className="field field-sm !h-9">
                    <option value="">Select variant…</option>
                    {variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.designName} · {v.sku} · {v.purity}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor={`po-qty-${line.key}`}>Qty</label>
                  <input id={`po-qty-${line.key}`} inputMode="numeric" value={line.quantity} onChange={(e) => patchLine(line.key, { quantity: e.target.value.replace(/[^\d]/g, "") })} className="field field-sm num !h-9 text-right" />
                </div>
                <div>
                  <label className="label" htmlFor={`po-gross-${line.key}`}>Est. gross (g)</label>
                  <input id={`po-gross-${line.key}`} inputMode="decimal" value={line.estimatedGrossWeight} onChange={(e) => patchLine(line.key, { estimatedGrossWeight: e.target.value.replace(/[^\d.]/g, "") })} placeholder="0.000" className="field field-sm num !h-9 text-right" />
                </div>
                <div>
                  <label className="label" htmlFor={`po-net-${line.key}`}>Est. net (g)</label>
                  <input id={`po-net-${line.key}`} inputMode="decimal" value={line.estimatedNetWeight} onChange={(e) => patchLine(line.key, { estimatedNetWeight: e.target.value.replace(/[^\d.]/g, "") })} placeholder="0.000" className="field field-sm num !h-9 text-right" />
                </div>
                <div>
                  <label className="label" htmlFor={`po-rate-${line.key}`}>Rate / g (₹)</label>
                  <input id={`po-rate-${line.key}`} inputMode="decimal" value={line.ratePerGram} onChange={(e) => patchLine(line.key, { ratePerGram: e.target.value.replace(/[^\d.]/g, "") })} placeholder="0.00" className="field field-sm num !h-9 text-right" />
                </div>
                <div>
                  <label className="label" htmlFor={`po-mtype-${line.key}`}>Making</label>
                  <select id={`po-mtype-${line.key}`} value={line.makingType} onChange={(e) => patchLine(line.key, { makingType: e.target.value as LineDraft["makingType"] })} className="field field-sm !h-9">
                    <option value="PERCENT">% of metal</option>
                    <option value="PER_GRAM">₹ per gram</option>
                    <option value="FLAT">Flat ₹ / piece</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor={`po-mval-${line.key}`}>
                    {line.makingType === "PERCENT" ? "Making %" : line.makingType === "PER_GRAM" ? "Making ₹/g" : "Making ₹"}
                  </label>
                  <input id={`po-mval-${line.key}`} inputMode="decimal" value={line.makingValue} onChange={(e) => patchLine(line.key, { makingValue: e.target.value.replace(/[^\d.]/g, "") })} className="field field-sm num !h-9 text-right" />
                </div>
                <div>
                  <label className="label" htmlFor={`po-wast-${line.key}`}>Wastage %</label>
                  <input id={`po-wast-${line.key}`} inputMode="decimal" value={line.wastagePct} onChange={(e) => patchLine(line.key, { wastagePct: e.target.value.replace(/[^\d.]/g, "") })} className="field field-sm num !h-9 text-right" />
                </div>
                <div>
                  <label className="label" htmlFor={`po-stone-${line.key}`}>Stone ₹ / pc</label>
                  <input id={`po-stone-${line.key}`} inputMode="decimal" value={line.stoneValuePerPiece} onChange={(e) => patchLine(line.key, { stoneValuePerPiece: e.target.value.replace(/[^\d.]/g, "") })} className="field field-sm num !h-9 text-right" />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border border-dashed border-line bg-surface-2/50 px-3 py-2 text-[0.72rem]">
                <span className="text-ink-mute">Metal <span className="num font-medium text-ink-soft">{formatINR(calc.metal)}</span></span>
                <span className="text-ink-mute">Wastage <span className="num font-medium text-ink-soft">{formatINR(calc.wastage)}</span></span>
                <span className="text-ink-mute">Making <span className="num font-medium text-ink-soft">{formatINR(calc.making)}</span></span>
                <span className="text-ink-mute">Stone <span className="num font-medium text-ink-soft">{formatINR(calc.stone)}</span></span>
                <span className="text-ink-mute">Unit <span className="num font-semibold text-ink">{formatINR(calc.unit)}</span></span>
                <span className="ml-auto inline-flex items-center gap-3">
                  <span className="text-ink-mute">GST {calc.gstRate}% <span className="num font-medium text-ink-soft">{formatINR(calc.tax)}</span></span>
                  <span className="text-ink-mute">Line total <span className="num font-display text-[0.95rem] font-semibold text-oxblood">{formatINR(calc.lineTotal, { decimals: 0 })}</span></span>
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Totals bar */}
      <div className="card sticky bottom-4 z-10 flex flex-col gap-4 px-5 py-4 shadow-[var(--shadow-pop)] lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div>
            <p className="text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Subtotal</p>
            <p className="num text-[0.95rem] font-semibold text-ink">{formatINR(subtotal)}</p>
          </div>
          <div>
            <p className="text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">GST (estimated)</p>
            <p className="num text-[0.95rem] font-semibold text-ink">{formatINR(taxTotal)}</p>
          </div>
          <div>
            <p className="text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Order value</p>
            <p className="num font-display text-[1.4rem] font-semibold leading-tight text-oxblood">{formatINR(grandTotal)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/purchases" className="inline-flex h-10 items-center gap-1.5 rounded-[0.6rem] px-3 text-[0.8rem] font-medium text-ink-mute hover:text-oxblood">
            <ArrowLeft className="size-3.5" /> Cancel
          </Link>
          <Button variant="primary" size="lg" pending={pending} onClick={submit} disabled={variants.length === 0} className={cn("!h-10 min-w-[11rem]")}>
            <ClipboardList /> {pending ? "Placing order…" : "Place purchase order"}
          </Button>
        </div>
      </div>
    </div>
  );
}
