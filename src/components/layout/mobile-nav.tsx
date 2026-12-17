"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Menu, X } from "lucide-react";
import type { NavSection } from "@/lib/nav";
import { Wordmark } from "@/components/brand/crest";
import { SidebarNav } from "./sidebar-nav";

export function MobileNav({ sections, fy }: { sections: NavSection[]; fy: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger
        className="no-print grid size-9 place-items-center rounded-lg border border-line bg-surface text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink lg:hidden"
        aria-label="Open navigation"
      >
        <Menu className="size-[1.1rem]" />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-espresso-deep/60 backdrop-blur-[2px] lg:hidden" />
        <DialogPrimitive.Content
          aria-describedby=""
          className="paper-grain fixed inset-y-0 left-0 z-50 flex w-[17.5rem] max-w-[86vw] flex-col overflow-y-auto bg-espresso px-4 pb-6 pt-5 text-[#f7efdf] shadow-2xl outline-none lg:hidden"
        >
          <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
          <div className="mb-7 flex items-center justify-between pl-1">
            <Wordmark tone="light" />
            <DialogPrimitive.Close className="grid size-8 place-items-center rounded-full text-[#e8dcc8]/70 hover:bg-white/10 hover:text-white">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>
          <SidebarNav sections={sections} onNavigate={() => setOpen(false)} />
          <div className="mt-auto pt-8 text-[0.68rem] leading-relaxed text-[#d9c9b1]/50">
            Financial year {fy}
            <br />
            Aurum Jewels Pvt. Ltd.
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
