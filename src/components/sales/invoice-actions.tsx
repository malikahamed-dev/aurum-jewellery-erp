"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Banknote, Printer, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { formatINR, cn } from "@/lib/utils";
import { createSalesReturnAction, recordInvoiceReceiptAction } from "@/app/actions/sales";

const METHODS = [
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "UPI", label: "UPI" },
  { value: "CHEQUE", label: "Cheque" },
  { value: "CARD", label: "Card" },
  { value: "CASH", label: "Cash" },
] as const;

type Method = (typeof METHODS)[number]["value"];

export function PrintButton({ label = "Print invoice" }: { label?: string }) {
  return (
    <Button variant="outline" size="md" onClick={() => window.print()} className="no-print">
      <Printer /> {label}
    </Button>
  );
}

export function RecordReceiptDialog({
  invoiceId,
  invoiceNo,
  customerName,
  balance,
  today,
}: {
  invoiceId: string;
  invoiceNo: string;
  customerName: string;
  balance: string;
  today: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [amount, setAmount] = React.useState(balance);
  const [method, setMethod] = React.useState<Method>("BANK_TRANSFER");
  const [reference, setReference] = React.useState("");
  const [paymentDate, setPaymentDate] = React.useState(today);
  const [notes, setNotes] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (open) {
      setAmount(balance);
      setReference("");
      setNotes("");
      setPaymentDate(today);
      setError(null);
    }
  }, [open, balance, today]);

  const submit = () => {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (n > Number(balance) + 0.005) {
      setError(`Amount cannot exceed the outstanding balance of ${formatINR(balance)}.`);
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await recordInvoiceReceiptAction({
        invoiceId,
        amount: n.toFixed(2),
        method,
        reference: reference.trim() || undefined,
        paymentDate,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`Receipt ${res.data.paymentNo} recorded for ${formatINR(n.toFixed(2))}.`);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="brass" size="md" className="no-print">
          <Banknote /> Record receipt
        </Button>
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader
          eyebrow={`Against ${invoiceNo}`}
          title="Record a customer receipt"
          description={`${customerName} · outstanding ${formatINR(balance)}`}
        />
        <DialogBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="receipt-amount" className="label">
                Amount received
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[0.85rem] text-ink-mute">₹</span>
                <input
                  id="receipt-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
                  className={cn("field num !h-11 pl-7 text-[1rem] font-semibold", error && "field-error")}
                />
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <button type="button" onClick={() => setAmount(balance)} className="text-[0.7rem] font-semibold text-oxblood hover:underline">
                  Full balance {formatINR(balance)}
                </button>
                <span className="text-ink-faint">·</span>
                <button
                  type="button"
                  onClick={() => setAmount((Number(balance) / 2).toFixed(2))}
                  className="text-[0.7rem] font-semibold text-ink-mute hover:text-oxblood hover:underline"
                >
                  Half
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="receipt-method" className="label">
                Mode
              </label>
              <select id="receipt-method" value={method} onChange={(e) => setMethod(e.target.value as Method)} className="field">
                {METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="receipt-date" className="label">
                Receipt date
              </label>
              <input id="receipt-date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="field" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="receipt-ref" className="label">
                Reference <span className="font-normal normal-case tracking-normal text-ink-mute">(optional)</span>
              </label>
              <input
                id="receipt-ref"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="UTR / cheque no."
                className="field"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="receipt-notes" className="label">
                Note <span className="font-normal normal-case tracking-normal text-ink-mute">(optional)</span>
              </label>
              <input id="receipt-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="field" placeholder="Part settlement against invoice" />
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
            Post receipt
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface ReturnableLine {
  id: string;
  description: string;
  lineTotal: string;
  returned: boolean;
}

export function ReturnDialog({
  invoiceId,
  invoiceNo,
  lines,
}: {
  invoiceId: string;
  invoiceNo: string;
  lines: ReturnableLine[];
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [restock, setRestock] = React.useState(true);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (open) {
      setSelected(new Set());
      setRestock(true);
      setReason("");
      setError(null);
    }
  }, [open]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const credit = lines.filter((l) => selected.has(l.id)).reduce((s, l) => s + Number(l.lineTotal), 0);

  const submit = () => {
    if (!selected.size) {
      setError("Select at least one piece to return.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await createSalesReturnAction({
        invoiceId,
        invoiceLineIds: [...selected],
        restock,
        reason: reason.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`Credit note ${res.data.returnNo} issued for ${formatINR(res.data.total)}.`);
      setOpen(false);
      router.refresh();
    });
  };

  if (!lines.length) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="md" className="no-print">
          <RotateCcw /> Sales return
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader
          eyebrow={`Against ${invoiceNo}`}
          title="Process a sales return"
          description="Choose the pieces that came back. A credit note is issued and stock is posted in the same transaction."
        />
        <DialogBody className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-line">
            {lines.map((l) => {
              const checked = selected.has(l.id);
              return (
                <label
                  key={l.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 border-b border-line/70 px-3.5 py-3 last:border-b-0 transition-colors",
                    checked ? "bg-brass-soft/40" : "hover:bg-surface-2/60",
                  )}
                >
                  <Checkbox checked={checked} onCheckedChange={() => toggle(l.id)} aria-label={`Return ${l.description}`} />
                  <span className="min-w-0 flex-1 text-[0.83rem] font-medium text-ink">{l.description}</span>
                  <span className="num shrink-0 text-[0.83rem] font-semibold text-ink">{formatINR(l.lineTotal)}</span>
                </label>
              );
            })}
          </div>

          <div>
            <p className="label">What happens to the piece?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setRestock(true)}
                className={cn(
                  "rounded-xl border px-3.5 py-3 text-left transition-all",
                  restock ? "border-moss-line bg-moss-soft/70 ring-1 ring-moss/20" : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <span className="block text-[0.82rem] font-semibold text-ink">Restock for sale</span>
                <span className="mt-0.5 block text-[0.72rem] leading-snug text-ink-soft">Inspected and returned to AVAILABLE at this branch.</span>
              </button>
              <button
                type="button"
                onClick={() => setRestock(false)}
                className={cn(
                  "rounded-xl border px-3.5 py-3 text-left transition-all",
                  !restock ? "border-ochre-line bg-ochre-soft/70 ring-1 ring-ochre/20" : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <span className="block text-[0.82rem] font-semibold text-ink">Hold in quarantine</span>
                <span className="mt-0.5 block text-[0.72rem] leading-snug text-ink-soft">Needs repair or checking — not available to sell.</span>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="return-reason" className="label">
              Reason <span className="font-normal normal-case tracking-normal text-ink-mute">(optional)</span>
            </label>
            <textarea
              id="return-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              className="field"
              placeholder="Size exchange, stone loose, customer changed mind…"
            />
          </div>

          {error ? (
            <p role="alert" className="rounded-lg border border-crimson-line bg-crimson-soft/60 px-3 py-2 text-[0.78rem] text-crimson">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter className="sm:justify-between">
          <div className="text-left">
            <p className="text-[0.66rem] font-semibold uppercase tracking-[0.12em] text-ink-mute">Credit note value</p>
            <p className="num font-display text-[1.2rem] font-semibold text-oxblood">{formatINR(credit)}</p>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="primary" pending={pending} onClick={submit} disabled={!selected.size}>
              Issue credit note
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
