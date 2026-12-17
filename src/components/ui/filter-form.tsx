"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { RotateCcw, Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * GET filter bar that keeps the URL shareable. Selects submit immediately,
 * the search box submits after a short pause.
 */
export function FilterForm({
  children,
  className,
  resetHref,
  searchPlaceholder = "Search…",
  searchName = "q",
  searchDefault = "",
}: {
  children?: React.ReactNode;
  className?: string;
  resetHref?: string;
  searchPlaceholder?: string;
  searchName?: string;
  searchDefault?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const formRef = React.useRef<HTMLFormElement>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const submit = () => formRef.current?.requestSubmit();

  const onChange = (e: React.FormEvent<HTMLFormElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName === "SELECT" || (target instanceof HTMLInputElement && (target.type === "date" || target.type === "month"))) {
      // Reset to page 1 whenever a filter changes.
      const page = formRef.current?.querySelector<HTMLInputElement>('input[name="page"]');
      if (page) page.value = "1";
      submit();
    }
    if (target instanceof HTMLInputElement && target.type === "text" && target.name === searchName) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const page = formRef.current?.querySelector<HTMLInputElement>('input[name="page"]');
        if (page) page.value = "1";
        submit();
      }, 420);
    }
  };

  React.useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return (
    <form
      ref={formRef}
      method="get"
      action={pathname}
      onChange={onChange}
      onSubmit={() => {
        if (timer.current) clearTimeout(timer.current);
      }}
      className={cn("flex flex-wrap items-center gap-2", className)}
    >
      <input type="hidden" name="page" value="1" />
      <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-mute" />
        <input
          type="text"
          name={searchName}
          defaultValue={searchDefault}
          placeholder={searchPlaceholder}
          className="field field-sm !h-9 pl-9"
          autoComplete="off"
        />
      </div>
      {children}
      <button
        type="button"
        onClick={() => {
          formRef.current?.reset();
          router.push(resetHref ?? pathname);
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[0.78rem] font-medium text-ink-mute transition-colors hover:bg-surface-3 hover:text-ink"
        title="Clear filters"
      >
        <RotateCcw className="size-3.5" /> Reset
      </button>
      <noscript>
        <button type="submit" className="field field-sm !h-9">
          Apply
        </button>
      </noscript>
    </form>
  );
}

export function FilterSelect({
  name,
  defaultValue = "",
  children,
  className,
  label,
}: {
  name: string;
  defaultValue?: string;
  children: React.ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <select name={name} defaultValue={defaultValue} className={cn("field field-sm !h-9 w-auto min-w-[8.5rem]", className)} aria-label={label ?? name}>
      {children}
    </select>
  );
}

export function ClearFiltersLink({ href, children = "Clear filters" }: { href: string; children?: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[0.78rem] font-medium text-ink-mute hover:bg-surface-3 hover:text-ink">
      <RotateCcw className="size-3.5" /> {children}
    </Link>
  );
}
