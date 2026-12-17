import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {Icon ? (
        <div className="mb-3 grid size-11 place-items-center rounded-full border border-brass-line bg-brass-soft/60 text-brass-deep">
          <Icon className="size-5" />
        </div>
      ) : null}
      <p className="font-display text-[1.05rem] font-medium text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-[0.8rem] leading-relaxed text-ink-mute">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
