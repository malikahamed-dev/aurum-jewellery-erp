"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, Check, ClipboardCheck, PackageCheck, ShieldAlert, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn, formatWeight } from "@/lib/utils";
import {
  approveTransferAction,
  cancelTransferAction,
  dispatchTransferAction,
  receiveTransferAction,
} from "@/app/actions/transfers";

export interface PendingReceiveLine {
  id: string;
  itemCode: string;
  designName: string;
  purity: string;
  netWeight: string;
}

export function TransferActions({
  transferId,
  transferNo,
  status,
  canApprove,
  canDispatch,
  canReceive,
  canCreate,
  hasFromAccess,
  hasToAccess,
  fromCode,
  toCode,
  pendingLines,
  pendingCount,
}: {
  transferId: string;
  transferNo: string;
  status: string;
  canApprove: boolean;
  canDispatch: boolean;
  canReceive: boolean;
  canCreate: boolean;
  hasFromAccess: boolean;
  hasToAccess: boolean;
  fromCode: string;
  toCode: string;
  pendingLines: PendingReceiveLine[];
  pendingCount: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [busy, setBusy] = React.useState<string | null>(null);

  const approve = () => {
    setBusy("approve");
    startTransition(async () => {
      const res = await approveTransferAction(transferId);
      setBusy(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Transfer ${transferNo} approved. Pieces are now reserved at ${fromCode}.`);
      router.refresh();
    });
  };

  const cancel = () => {
    if (!window.confirm(`Cancel transfer ${transferNo}? ${status === "ALLOCATED" ? "Reserved pieces will be released back to available stock." : "This cannot be undone."}`)) return;
    setBusy("cancel");
    startTransition(async () => {
      const res = await cancelTransferAction(transferId);
      setBusy(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Transfer ${transferNo} cancelled.`);
      router.refresh();
    });
  };

  if (status === "REQUESTED") {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {canApprove && hasFromAccess ? (
            <Button variant="primary" pending={pending && busy === "approve"} disabled={pending} onClick={approve}>
              <ClipboardCheck /> Approve &amp; allocate
            </Button>
          ) : null}
          {canCreate && (hasFromAccess || hasToAccess) ? (
            <Button variant="danger-outline" disabled={pending} onClick={cancel}>
              <Ban /> Cancel request
            </Button>
          ) : null}
        </div>
        <p className="text-[0.74rem] leading-relaxed text-ink-mute">
          {canApprove && hasFromAccess
            ? `Approving reserves ${pendingCount} piece${pendingCount === 1 ? "" : "s"} at ${fromCode} until the transfer is dispatched.`
            : `Awaiting approval by ${fromCode}. You need approval rights at the fulfilling location to allocate this stock.`}
        </p>
      </div>
    );
  }

  if (status === "ALLOCATED") {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {canDispatch && hasFromAccess ? <DispatchDialog transferId={transferId} transferNo={transferNo} fromCode={fromCode} toCode={toCode} /> : null}
          {canCreate && (hasFromAccess || hasToAccess) ? (
            <Button variant="danger-outline" disabled={pending} onClick={cancel}>
              <Ban /> Cancel transfer
            </Button>
          ) : null}
        </div>
        <p className="text-[0.74rem] leading-relaxed text-ink-mute">
          {canDispatch && hasFromAccess
            ? `The pieces are reserved at ${fromCode}. Dispatching moves them into transit — they will not be available at ${toCode} until someone there receives them.`
            : `Reserved and waiting for despatch from ${fromCode}.`}
        </p>
      </div>
    );
  }

  if (status === "DISPATCHED" || status === "PARTIALLY_RECEIVED") {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {canReceive && hasToAccess && pendingLines.length ? (
            <ReceiveDialog transferId={transferId} transferNo={transferNo} fromCode={fromCode} toCode={toCode} lines={pendingLines} />
          ) : null}
        </div>
        {pendingLines.length === 0 ? (
          <p className="text-[0.74rem] text-ink-mute">All dispatched pieces have been accounted for.</p>
        ) : canReceive && hasToAccess ? (
          <p className="text-[0.74rem] leading-relaxed text-ink-mute">
            Stock is in transit and unavailable at {toCode} until received. Accepted pieces become available; rejected pieces are held in quarantine.
          </p>
        ) : (
          <p className="flex items-start gap-2 rounded-lg border border-slateblue-line bg-slateblue-soft/50 px-3 py-2 text-[0.74rem] leading-relaxed text-ink-soft">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
            In transit — awaiting receipt at {toCode}. {pendingCount} piece{pendingCount === 1 ? "" : "s"} to be checked in.
          </p>
        )}
      </div>
    );
  }

  return null;
}

function DispatchDialog({
  transferId,
  transferNo,
  fromCode,
  toCode,
}: {
  transferId: string;
  transferNo: string;
  fromCode: string;
  toCode: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [carrier, setCarrier] = React.useState("");
  const [trackingNo, setTrackingNo] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (open) {
      setCarrier("");
      setTrackingNo("");
      setNotes("");
      setError(null);
    }
  }, [open]);

  const submit = () => {
    setError(null);
    startTransition(async () => {
      const res = await dispatchTransferAction(transferId, {
        carrier: carrier.trim() || undefined,
        trackingNo: trackingNo.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`Transfer ${transferNo} dispatched. Stock is now in transit.`);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <Truck /> Dispatch transfer
        </Button>
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader
          eyebrow={`${fromCode} → ${toCode}`}
          title={`Dispatch ${transferNo}`}
          description="Record who is carrying the parcel. This moves the reserved pieces into transit."
        />
        <DialogBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="tr-carrier" className="label">
                Carrier / courier
              </label>
              <input
                id="tr-carrier"
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
                placeholder="e.g. BlueDart, insured hand carry"
                className="field"
              />
            </div>
            <div>
              <label htmlFor="tr-tracking" className="label">
                Tracking / docket no.
              </label>
              <input id="tr-tracking" value={trackingNo} onChange={(e) => setTrackingNo(e.target.value)} placeholder="Optional" className="field" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="tr-dispatch-notes" className="label">
                Dispatch note
              </label>
              <textarea
                id="tr-dispatch-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Sealed pouch count, security escort, expected arrival…"
                className="field"
              />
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
            Dispatch to {toCode}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReceiveDialog({
  transferId,
  transferNo,
  fromCode,
  toCode,
  lines,
}: {
  transferId: string;
  transferNo: string;
  fromCode: string;
  toCode: string;
  lines: PendingReceiveLine[];
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [choices, setChoices] = React.useState<Record<string, "ACCEPT" | "REJECT">>({});
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (open) {
      const initial: Record<string, "ACCEPT" | "REJECT"> = {};
      for (const l of lines) initial[l.id] = "ACCEPT";
      setChoices(initial);
      setError(null);
    }
  }, [open, lines]);

  const accepted = lines.filter((l) => choices[l.id] !== "REJECT").length;
  const rejected = lines.length - accepted;

  const submit = () => {
    // Only send pending lines the user has decided on; every pending line defaults to ACCEPT.
    const decisions = lines.map((l) => ({ lineId: l.id, decision: choices[l.id] ?? ("ACCEPT" as const) }));
    if (!decisions.length) {
      setError("There are no pending lines to receive.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await receiveTransferAction(transferId, decisions);
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(
        res.data.completed
          ? `Transfer ${transferNo} received: ${res.data.accepted} accepted, ${res.data.rejected} quarantined.`
          : `Part of transfer ${transferNo} received: ${res.data.accepted} accepted, ${res.data.rejected} quarantined. The rest remains in transit.`,
      );
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <PackageCheck /> Receive transfer
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader
          eyebrow={`${fromCode} → ${toCode}`}
          title={`Receive ${transferNo}`}
          description="Check each piece against the parcel. Accepted pieces become available here; rejected pieces are placed in quarantine."
        />
        <DialogBody className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-line">
            {lines.map((l) => {
              const choice = choices[l.id] ?? "ACCEPT";
              return (
                <div key={l.id} className="flex flex-col gap-2.5 border-b border-line/70 px-3.5 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-[0.83rem] font-semibold text-ink">{l.designName}</p>
                    <p className="mt-0.5 text-[0.69rem] text-ink-mute">
                      <span className="num">{l.itemCode}</span> · {l.purity} · {formatWeight(l.netWeight, "g", 3)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface-2/60 p-1">
                    <button
                      type="button"
                      onClick={() => setChoices((prev) => ({ ...prev, [l.id]: "ACCEPT" }))}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[0.72rem] font-semibold transition-colors",
                        choice === "ACCEPT" ? "bg-moss text-white shadow-sm" : "text-ink-soft hover:text-ink",
                      )}
                    >
                      <Check className="size-3.5" /> Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => setChoices((prev) => ({ ...prev, [l.id]: "REJECT" }))}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[0.72rem] font-semibold transition-colors",
                        choice === "REJECT" ? "bg-ochre text-white shadow-sm" : "text-ink-soft hover:text-ink",
                      )}
                    >
                      <X className="size-3.5" /> Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-2 text-[0.74rem] sm:grid-cols-2">
            <div className="rounded-xl border border-moss-line bg-moss-soft/50 px-3 py-2.5">
              <span className="font-semibold text-moss">{accepted} accepted</span>
              <span className="text-ink-soft"> → AVAILABLE at {toCode}</span>
            </div>
            <div className="rounded-xl border border-ochre-line bg-ochre-soft/50 px-3 py-2.5">
              <span className="font-semibold text-ochre">{rejected} rejected</span>
              <span className="text-ink-soft"> → QUARANTINE at {toCode}</span>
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
            Post receipt · {accepted + rejected} piece{accepted + rejected === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
