import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[0.68rem] font-semibold tracking-[0.02em] leading-[1.35]",
  {
    variants: {
      tone: {
        neutral: "border-line bg-surface-2 text-ink-soft",
        oxblood: "border-oxblood-line bg-oxblood-soft text-oxblood-deep",
        brass: "border-brass-line bg-brass-soft text-brass-deep",
        moss: "border-moss-line bg-moss-soft text-moss",
        ochre: "border-ochre-line bg-ochre-soft text-ochre",
        slate: "border-slateblue-line bg-slateblue-soft text-slateblue",
        crimson: "border-crimson-line bg-crimson-soft text-crimson",
        violet: "border-transparent bg-violet-soft text-violet-ink",
        outline: "border-line-strong bg-transparent text-ink-soft",
        solid: "border-transparent bg-ink text-[#f8f1e4]",
      },
      size: {
        sm: "px-1.5 py-0 text-[0.62rem] uppercase tracking-[0.08em]",
        md: "px-2 py-0.5 text-[0.68rem]",
        lg: "px-2.5 py-0.5 text-[0.74rem]",
      },
    },
    defaultVariants: { tone: "neutral", size: "md" },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone, size }), className)} {...props} />;
}

const STATUS_MAP: Record<string, { label: string; tone: BadgeProps["tone"]; dot?: string }> = {
  // invoices
  ISSUED: { label: "Issued", tone: "ochre", dot: "bg-ochre" },
  PARTIALLY_PAID: { label: "Part paid", tone: "slate", dot: "bg-slateblue" },
  PAID: { label: "Paid", tone: "moss", dot: "bg-moss" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  // orders
  QUOTATION: { label: "Quotation", tone: "brass", dot: "bg-brass" },
  CONFIRMED: { label: "Confirmed", tone: "slate" },
  DISPATCHED: { label: "Dispatched", tone: "violet" },
  COMPLETED: { label: "Completed", tone: "moss" },
  // transfers
  REQUESTED: { label: "Requested", tone: "ochre" },
  ALLOCATED: { label: "Allocated", tone: "slate" },
  PARTIALLY_RECEIVED: { label: "Part received", tone: "brass" },
  // purchase orders
  DRAFT: { label: "Draft", tone: "neutral" },
  ORDERED: { label: "Ordered", tone: "ochre" },
  RECEIVED: { label: "Received", tone: "moss" },
  // buckets
  AVAILABLE: { label: "Available", tone: "moss", dot: "bg-moss" },
  RESERVED: { label: "Reserved", tone: "slate", dot: "bg-slateblue" },
  IN_TRANSIT: { label: "In transit", tone: "violet", dot: "bg-violet-ink" },
  QUARANTINE: { label: "Quarantine", tone: "ochre", dot: "bg-ochre" },
  DAMAGED: { label: "Damaged", tone: "crimson" },
  WIP: { label: "WIP", tone: "brass" },
  AT_REPAIR: { label: "At repair", tone: "slate" },
  // lifecycle
  IN_STOCK: { label: "In stock", tone: "moss" },
  SOLD: { label: "Sold", tone: "neutral" },
  RETURNED: { label: "Returned", tone: "ochre" },
  SCRAPPED: { label: "Scrapped", tone: "crimson" },
  // misc
  ACTIVE: { label: "Active", tone: "moss" },
  INACTIVE: { label: "Inactive", tone: "neutral" },
  SUSPENDED: { label: "Suspended", tone: "crimson" },
  RETAIL: { label: "Retail", tone: "oxblood" },
  WHOLESALE: { label: "Wholesale", tone: "brass" },
  CUSTOMER_RECEIPT: { label: "Customer receipt", tone: "moss" },
  SUPPLIER_PAYMENT: { label: "Supplier payment", tone: "slate" },
  REFUND: { label: "Refund", tone: "crimson" },
  POSTED: { label: "Posted", tone: "moss" },
  VOID: { label: "Void", tone: "neutral" },
  CENTRAL_WAREHOUSE: { label: "Central warehouse", tone: "oxblood" },
  BRANCH: { label: "Branch", tone: "neutral" },
};

export function statusLabel(status: string) {
  return STATUS_MAP[status]?.label ?? status.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export function StatusBadge({
  status,
  size = "md",
  dot = false,
  className,
}: {
  status: string;
  size?: BadgeProps["size"];
  dot?: boolean;
  className?: string;
}) {
  const entry = STATUS_MAP[status] ?? { label: status.replaceAll("_", " "), tone: "neutral" as const };
  return (
    <Badge tone={entry.tone} size={size} className={className}>
      {dot ? <span className={cn("size-1.5 rounded-full", entry.dot ?? "bg-current")} aria-hidden /> : null}
      {statusLabel(status)}
    </Badge>
  );
}
