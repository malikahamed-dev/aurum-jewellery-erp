"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const sizeClass = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  "2xl": "max-w-6xl",
} as const;

// Radix warns when a dialog has no description at all. DialogHeader reports
// whether it rendered one so description-less dialogs can opt out cleanly.
const DialogDescriptionContext = React.createContext<((present: boolean) => void) | null>(null);

export function DialogContent({
  className,
  children,
  size = "md",
  hideClose = false,
}: {
  className?: string;
  children: React.ReactNode;
  size?: keyof typeof sizeClass;
  hideClose?: boolean;
}) {
  const [hasDescription, setHasDescription] = React.useState(false);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-espresso-deep/55 backdrop-blur-[2px] data-[state=open]:animate-[fadeIn_0.15s_ease]" />
      <DialogPrimitive.Content
        aria-describedby={hasDescription ? undefined : ""}
        className={cn(
          "fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-pop)] outline-none data-[state=open]:animate-rise",
          sizeClass[size],
          className,
        )}
      >
        <DialogDescriptionContext.Provider value={setHasDescription}>{children}</DialogDescriptionContext.Provider>
        {hideClose ? null : (
          <DialogPrimitive.Close className="absolute right-3.5 top-3.5 z-10 grid size-8 place-items-center rounded-full text-ink-mute transition-colors hover:bg-surface-3 hover:text-ink">
            <X className="size-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({
  title,
  description,
  eyebrow,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  eyebrow?: React.ReactNode;
  className?: string;
}) {
  const reportDescription = React.useContext(DialogDescriptionContext);
  const present = description !== undefined && description !== null && description !== false;
  React.useEffect(() => {
    reportDescription?.(present);
  }, [reportDescription, present]);

  return (
    <div className={cn("border-b border-line px-5 pb-4 pt-5 pr-12", className)}>
      {eyebrow ? <p className="card-eyebrow mb-1">{eyebrow}</p> : null}
      <DialogPrimitive.Title className="font-display text-[1.2rem] font-medium leading-tight text-ink">
        {title}
      </DialogPrimitive.Title>
      {description ? (
        <DialogPrimitive.Description className="mt-1 text-[0.8rem] leading-relaxed text-ink-mute">
          {description}
        </DialogPrimitive.Description>
      ) : null}
    </div>
  );
}

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("scroll-slim min-h-0 flex-1 overflow-y-auto px-5 py-4", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex flex-col-reverse gap-2 border-t border-line bg-surface-2/60 px-5 py-3.5 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}
