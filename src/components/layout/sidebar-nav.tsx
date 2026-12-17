"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavSection } from "@/lib/nav";
import { NavIcon } from "./nav-icon";

function isActive(pathname: string, href: string) {
  if (href === "/inventory") {
    return pathname === "/inventory" || (pathname.startsWith("/inventory/") && !pathname.startsWith("/inventory/lots"));
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav({
  sections,
  onNavigate,
}: {
  sections: NavSection[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-5" aria-label="Primary">
      {sections.map((section) => (
        <div key={section.label}>
          <p className="mb-1.5 px-3 text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-[#d8b982]/55">
            {section.label}
          </p>
          <div className="flex flex-col gap-0.5">
            {section.items.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  data-active={active}
                  className="nav-link"
                  onClick={onNavigate}
                >
                  <NavIcon name={item.icon} className="size-[1.05rem] opacity-80" />
                  <span className="flex-1">{item.label}</span>
                  {item.badge ? (
                    <span className="grid h-[1.15rem] min-w-[1.15rem] place-items-center rounded-full bg-brass px-1 text-[0.62rem] font-bold text-[#231410]">
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
