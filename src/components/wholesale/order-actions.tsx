"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, CheckCircle2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  cancelWholesaleOrderAction,
  confirmWholesaleOrderAction,
  dispatchWholesaleOrderAction,
} from "@/app/actions/wholesale";

export function WholesaleActions({
  orderId,
  orderNo,
  status,
  canApprove,
  canDispatch,
  canCreate,
  grandTotalLabel,
}: {
  orderId: string;
  orderNo: string;
  status: string;
  canApprove: boolean;
  canDispatch: boolean;
  canCreate: boolean;
  grandTotalLabel: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [action, setAction] = React.useState<string | null>(null);

  const run = <T,>(
    key: string,
    fn: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>,
    success: (data: T) => string,
  ) => {
    setAction(key);
    startTransition(async () => {
      const res = await fn();
      setAction(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(success(res.data));
      router.refresh();
    });
  };

  if (status === "QUOTATION") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {canApprove ? (
          <Button
            variant="primary"
            pending={pending && action === "confirm"}
            disabled={pending}
            onClick={() =>
              run(
                "confirm",
                () => confirmWholesaleOrderAction(orderId),
                () => `Order ${orderNo} confirmed. The quoted pieces are now reserved.`,
              )
            }
          >
            <CheckCircle2 /> Confirm order
          </Button>
        ) : (
          <span className="text-[0.76rem] text-ink-mute">Awaiting confirmation by a manager.</span>
        )}
        {canCreate ? (
          <Button
            variant="danger-outline"
            disabled={pending}
            onClick={() => {
              if (!window.confirm(`Cancel quotation ${orderNo}? This cannot be undone.`)) return;
              run(
                "cancel",
                () => cancelWholesaleOrderAction(orderId),
                () => `Quotation ${orderNo} cancelled.`,
              );
            }}
          >
            <Ban /> Cancel quotation
          </Button>
        ) : null}
      </div>
    );
  }

  if (status === "CONFIRMED") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {canDispatch ? (
          <Button
            variant="primary"
            pending={pending && action === "dispatch"}
            disabled={pending}
            onClick={() => {
              if (
                !window.confirm(
                  `Dispatch order ${orderNo} for ${grandTotalLabel}? A tax invoice will be raised and the reserved pieces will leave stock.`,
                )
              )
                return;
              run(
                "dispatch",
                () => dispatchWholesaleOrderAction(orderId),
                (data) => `Dispatched on invoice ${data.invoiceNo}.`,
              );
            }}
          >
            <Truck /> Dispatch &amp; raise invoice
          </Button>
        ) : (
          <span className="text-[0.76rem] text-ink-mute">Reserved and ready — awaiting despatch by the wholesale desk.</span>
        )}
        {canCreate ? (
          <Button
            variant="danger-outline"
            disabled={pending}
            onClick={() => {
              if (!window.confirm(`Cancel confirmed order ${orderNo}? The reserved pieces will be released back to available stock.`)) return;
              run(
                "cancel",
                () => cancelWholesaleOrderAction(orderId),
                () => `Order ${orderNo} cancelled and stock released.`,
              );
            }}
          >
            <Ban /> Cancel &amp; release stock
          </Button>
        ) : null}
      </div>
    );
  }

  return null;
}
