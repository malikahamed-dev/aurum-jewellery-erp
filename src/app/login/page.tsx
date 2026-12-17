import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { Crest, Wordmark } from "@/components/brand/crest";
import { PieceArt } from "@/components/piece-art";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");
  const { next } = await searchParams;

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      {/* ── Brand panel ───────────────────────────────────────── */}
      <section className="paper-grain relative hidden flex-col justify-between overflow-hidden bg-espresso px-12 py-10 text-[#f7efdf] lg:flex xl:px-16">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.55]"
          style={{
            background:
              "radial-gradient(900px 500px at 12% 8%, rgba(179,138,74,0.22), transparent 60%), radial-gradient(700px 600px at 95% 95%, rgba(108,31,44,0.55), transparent 65%)",
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.045]"
          style={{
            backgroundImage:
              "repeating-linear-gradient(115deg, transparent 0 46px, rgba(255,240,210,0.5) 46px 47px)",
          }}
        />

        <div className="relative">
          <Wordmark tone="light" />
        </div>

        <div className="relative max-w-xl">
          <p className="eyebrow !text-[#d8b982]">Est. 1978 · Jaipur</p>
          <h1 className="mt-4 font-display text-[2.9rem] font-medium leading-[1.06] tracking-[-0.02em] text-[#fbf4e6] xl:text-[3.5rem]">
            Every gram accounted for.
            <br />
            <span className="italic text-[#e2c182]">Every counter in step.</span>
          </h1>
          <p className="mt-5 max-w-md text-[0.95rem] leading-relaxed text-[#e8dcc8]/80">
            One ledger for the counter, the vault and the wholesale desk — from the karigar&apos;s bench to the
            bridal room, without a single loose thread.
          </p>

          <div className="mt-10 flex items-end gap-4">
            <div className="relative">
              <div className="absolute -inset-3 rounded-[1.6rem] border border-[#b38a4a]/30" />
              <PieceArt imageKey="necklace" className="h-36 w-36 shadow-[0_30px_60px_-25px_rgba(0,0,0,0.7)]" rounded="rounded-2xl" />
            </div>
            <div className="relative -ml-1 translate-y-5">
              <PieceArt imageKey="ring" className="h-28 w-28 shadow-[0_30px_60px_-25px_rgba(0,0,0,0.7)]" rounded="rounded-2xl" />
            </div>
            <div className="relative -ml-1 translate-y-1">
              <PieceArt imageKey="earring" className="h-24 w-24 shadow-[0_30px_60px_-25px_rgba(0,0,0,0.7)]" rounded="rounded-2xl" />
            </div>
            <div className="ml-4 hidden pb-2 xl:block">
              <p className="text-[0.68rem] uppercase tracking-[0.2em] text-[#d8b982]/80">The House Collection</p>
              <p className="mt-1 font-display text-[1.05rem] italic text-[#f3e6cf]">Kundan · Polki · 22K Heritage</p>
            </div>
          </div>
        </div>

        <div className="relative flex items-center justify-between border-t border-white/10 pt-5 text-[0.72rem] text-[#d9c9b1]/70">
          <span className="inline-flex items-center gap-2">
            <Crest className="size-4 text-[#b38a4a]" />
            {BRAND.legalName}
          </span>
          <span>{BRAND.address}</span>
        </div>
      </section>

      {/* ── Form panel ────────────────────────────────────────── */}
      <section className="relative flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16 xl:px-24">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-surface/80 to-transparent lg:hidden" />
        <div className="mx-auto w-full max-w-[26rem]">
          <div className="mb-9 lg:hidden">
            <Wordmark />
          </div>
          <p className="eyebrow">The Books Are Open</p>
          <h2 className="mt-2 font-display text-[2rem] font-medium leading-[1.1] text-ink sm:text-[2.3rem]">
            Welcome back to <span className="italic text-oxblood">Aurum</span>.
          </h2>
          <p className="mt-2.5 text-[0.86rem] leading-relaxed text-ink-soft">
            Sign in with your house credentials. Your counters, stock and outstanding dues are waiting.
          </p>

          <div className="mt-8">
            <LoginForm next={next} />
          </div>

          <p className="mt-8 text-center text-[0.72rem] leading-relaxed text-ink-mute">
            Protected by branch-scoped access and an immutable stock ledger.
            <br />
            {BRAND.legalName} · GSTIN {BRAND.gstin}
          </p>
        </div>
      </section>
    </main>
  );
}
