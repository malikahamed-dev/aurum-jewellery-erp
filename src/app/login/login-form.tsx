"use client";

import * as React from "react";
import { useActionState, useState } from "react";
import { Eye, EyeOff, Loader2, ArrowRight } from "lucide-react";
import { loginAction, type LoginState } from "@/app/actions/auth";
import { cn } from "@/lib/utils";

export function LoginForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState<LoginState | undefined, FormData>(loginAction, undefined);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);

  return (
    <div className="w-full">
      <form action={formAction} className="space-y-4" key={state?.error ?? "form"}>
        <input type="hidden" name="next" value={next ?? ""} />
        <div>
          <label htmlFor="email" className="label">
            Work email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={cn("field h-11", state?.error && "field-error")}
            placeholder="you@yourfirm.com"
          />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="password" className="label">
              Password
            </label>
          </div>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={show ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={cn("field h-11 pr-11", state?.error && "field-error")}
              placeholder="Enter your password"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="absolute right-1 top-1 grid size-9 place-items-center rounded-lg text-ink-mute transition-colors hover:bg-surface-3 hover:text-ink"
              aria-label={show ? "Hide password" : "Show password"}
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        {state?.error ? (
          <div role="alert" className="rounded-xl border border-crimson-line bg-crimson-soft/70 px-3.5 py-2.5 text-[0.8rem] leading-relaxed text-crimson">
            {state.error}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={pending}
          className="group inline-flex h-11 w-full items-center justify-center gap-2 rounded-[0.65rem] bg-oxblood px-5 text-[0.88rem] font-medium text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_10px_22px_-12px_rgba(108,31,44,0.75)] transition-all hover:bg-oxblood-deep active:translate-y-px disabled:opacity-60"
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : null}
          {pending ? "Opening the books…" : "Enter Aurum"}
          {!pending ? <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" /> : null}
        </button>
      </form>
    </div>
  );
}
