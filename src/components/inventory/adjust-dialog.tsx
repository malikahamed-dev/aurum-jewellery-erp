"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from "@/components/ui/dialog";
import { adjustPieceAction } from "@/app/actions/inventory";
import { ADJUSTABLE_BUCKETS, BUCKET_LABEL, type AdjustableBucket } from "@/components/inventory/labels";

export function AdjustDialog({
  itemId,
  itemCode,
  designName,
  locationId,
  locationCode,
  currentBucket,
}: {
  itemId: string;
  itemCode: string;
  designName: string;
  locationId: string;
  locationCode: string;
  currentBucket: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const fromBucket = (ADJUSTABLE_BUCKETS as readonly string[]).includes(currentBucket)
    ? (currentBucket as AdjustableBucket)
    : null;
  const targets = ADJUSTABLE_BUCKETS.filter((b) => b !== fromBucket);
  const [toBucket, setToBucket] = React.useState<AdjustableBucket | "">(targets[0] ?? "");
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (!open) return;
    setToBucket(targets[0] ?? "");
    setReason("");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = () => {
    setError(null);
    if (!fromBucket) {
      setError("This piece is held in a bucket that cannot be adjusted here (reserved or in transit).");
      return;
    }
    if (!toBucket) {
      setError("Choose the bucket to move this piece into.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Give a short reason for the adjustment.");
      return;
    }
    startTransition(async () => {
      const res = await adjustPieceAction({
        itemId,
        locationId,
        fromBucket,
        toBucket,
        reason: reason.trim(),
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`${itemCode} moved to ${BUCKET_LABEL[toBucket]} · ${res.data.movementNo}`);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full" disabled={!fromBucket}>
          <ArrowLeftRight /> Adjust stock bucket
        </Button>
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader
          eyebrow={`${itemCode} · ${locationCode}`}
          title="Move piece between buckets"
          description={`${designName} is currently in ${BUCKET_LABEL[currentBucket] ?? currentBucket}. Each move is posted as an immutable ADJUSTMENT movement on the stock ledger.`}
        />
        <DialogBody className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 px-3.5 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">From</p>
              <p className="mt-0.5 text-[0.84rem] font-semibold text-ink">{fromBucket ? BUCKET_LABEL[fromBucket] : currentBucket}</p>
            </div>
            <ArrowLeftRight className="size-4 shrink-0 text-brass-deep" />
            <div className="min-w-0 flex-1">
              <label htmlFor="adj-to" className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">
                To
              </label>
              <select
                id="adj-to"
                value={toBucket}
                onChange={(e) => setToBucket(e.target.value as AdjustableBucket)}
                className="field field-sm mt-1 !h-9"
              >
                {targets.map((b) => (
                  <option key={b} value={b}>
                    {BUCKET_LABEL[b]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="adj-reason" className="label">
              Reason
            </label>
            <textarea
              id="adj-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={280}
              placeholder="e.g. Stone loose — sent for tightening; polish and rhodium; returned from repair, checked and sound…"
              className="field"
            />
            <p className="form-hint mt-1">Recorded against the movement and in the audit trail. Minimum 3 characters.</p>
          </div>
          <div className="rounded-lg border border-dashed border-line px-3 py-2 text-[0.72rem] leading-relaxed text-ink-mute">
            Only pieces in <strong className="font-semibold text-ink-soft">Available</strong>, <strong className="font-semibold text-ink-soft">Quarantine</strong>,{" "}
            <strong className="font-semibold text-ink-soft">Damaged</strong> or <strong className="font-semibold text-ink-soft">At repair</strong> can be adjusted. Reserved and in-transit
            stock is controlled by transfers and sales.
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
            Post adjustment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
