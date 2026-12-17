"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Building2, Check, ChevronDown, Globe2, MapPin } from "lucide-react";
import type { ActiveLocation, LocationLite } from "@/lib/auth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { switchLocationAction } from "@/app/actions/auth";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export function LocationSwitcher({
  active,
  locations,
  allLocations,
}: {
  active: ActiveLocation;
  locations: LocationLite[];
  allLocations: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  const select = (value: string) => {
    startTransition(async () => {
      const res = await switchLocationAction(value);
      if (!res.ok) {
        toast.error(res.error ?? "Could not switch location.");
        return;
      }
      router.refresh();
    });
  };

  const currentId = active.mode === "all" ? "all" : active.location.id;
  const label = active.mode === "all" ? "All locations" : active.location.name;
  const sub =
    active.mode === "all"
      ? `${locations.length} locations in view`
      : `${active.location.code} · ${active.location.city ?? active.location.state ?? "India"}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending}
          className={cn(
            "group flex h-10 max-w-[16rem] items-center gap-2.5 rounded-xl border border-line bg-surface px-2.5 text-left transition-all hover:border-line-strong hover:bg-surface-2 disabled:opacity-60",
          )}
          aria-label="Switch active location"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-oxblood-soft text-oxblood">
            {active.mode === "all" ? <Globe2 className="size-4" /> : <MapPin className="size-4" />}
          </span>
          <span className="hidden min-w-0 leading-tight sm:block">
            <span className="block truncate text-[0.8rem] font-semibold text-ink">{label}</span>
            <span className="block truncate text-[0.65rem] text-ink-mute">{sub}</span>
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-ink-mute transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        <DropdownMenuLabel>Working location</DropdownMenuLabel>
        {allLocations ? (
          <DropdownMenuItem onSelect={() => select("all")} className="items-start gap-2.5 py-2">
            <Globe2 className="mt-0.5 !text-oxblood" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[0.82rem] font-semibold">
                All locations
                {currentId === "all" ? <Check className="size-3.5 !text-brass-deep" /> : null}
              </span>
              <span className="mt-0.5 block text-[0.7rem] leading-snug text-ink-mute">
                Consolidated view across every counter and the warehouse
              </span>
            </span>
          </DropdownMenuItem>
        ) : null}
        {allLocations ? <DropdownMenuSeparator /> : null}
        {locations.map((l) => (
          <DropdownMenuItem key={l.id} onSelect={() => select(l.id)} className="items-start gap-2.5 py-2">
            {l.type === "CENTRAL_WAREHOUSE" ? (
              <Building2 className="mt-0.5 !text-ink-mute" />
            ) : (
              <MapPin className="mt-0.5 !text-ink-mute" />
            )}
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[0.82rem] font-semibold">
                <span className="truncate">{l.name}</span>
                <span className="rounded border border-line bg-surface-2 px-1 py-px text-[0.6rem] font-bold tracking-wider text-ink-mute">
                  {l.code}
                </span>
                {currentId === l.id ? <Check className="size-3.5 !text-brass-deep" /> : null}
              </span>
              <span className="mt-0.5 block truncate text-[0.7rem] text-ink-mute">
                {l.city ?? l.state ?? "India"}
                {l.branchType ? ` · ${l.branchType.charAt(0)}${l.branchType.slice(1).toLowerCase()}` : " · Warehouse"}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
