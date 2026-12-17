"use client";

import Link from "next/link";
import { ChevronDown, LogOut, Settings, UserRound } from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { logoutAction } from "@/app/actions/auth";
import { initials } from "@/lib/utils";

export function UserMenu({ user }: { user: Pick<SessionUser, "name" | "email" | "designation" | "role"> }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group flex h-10 items-center gap-2 rounded-xl border border-transparent px-1.5 transition-colors hover:border-line hover:bg-surface"
          aria-label="Account menu"
        >
          <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-oxblood to-oxblood-deep font-display text-[0.8rem] font-semibold text-[#f8ecd9] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
            {initials(user.name)}
          </span>
          <span className="hidden text-left leading-tight xl:block">
            <span className="block max-w-[9rem] truncate text-[0.78rem] font-semibold text-ink">{user.name}</span>
            <span className="block max-w-[9rem] truncate text-[0.64rem] text-ink-mute">{user.role.name}</span>
          </span>
          <ChevronDown className="hidden size-3.5 text-ink-mute xl:block" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <DropdownMenuLabel className="!normal-case !tracking-normal">
          <span className="block font-display text-[1rem] font-medium text-ink">{user.name}</span>
          <span className="mt-0.5 block truncate text-[0.72rem] font-normal text-ink-mute">{user.email}</span>
          <span className="mt-2 inline-flex items-center rounded-full border border-brass-line bg-brass-soft px-2 py-0.5 text-[0.64rem] font-semibold text-brass-deep">
            {user.role.name}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <UserRound /> My access & profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            const form = document.getElementById("aurum-logout") as HTMLFormElement | null;
            form?.requestSubmit();
          }}
          className="!text-crimson [&_svg]:!text-crimson"
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
      <form id="aurum-logout" action={logoutAction} className="hidden" />
    </DropdownMenu>
  );
}
