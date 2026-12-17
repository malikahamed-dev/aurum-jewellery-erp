"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSession, destroySession, getSessionUser, getAllowedLocations, verifyPassword, LOCATION_COOKIE } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { cookies } from "next/headers";

export interface LoginState {
  error?: string;
  email?: string;
}

const schema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
  next: z.string().optional(),
});

const attempts = new Map<string, { count: number; resetAt: number }>();

export async function loginAction(_prev: LoginState | undefined, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details.", email: String(formData.get("email") ?? "") };
  }
  const { email, password, next } = parsed.data;

  const throttle = attempts.get(email);
  if (throttle && throttle.count >= 8 && throttle.resetAt > Date.now()) {
    return { error: "Too many attempts. Wait a minute and try again.", email };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const valid = user ? await verifyPassword(user.passwordHash, password) : false;

  if (!user || !valid) {
    const current = throttle && throttle.resetAt > Date.now() ? throttle : { count: 0, resetAt: Date.now() + 60_000 };
    current.count += 1;
    attempts.set(email, current);
    return { error: "That email and password don’t match. Check them and try again.", email };
  }
  if (user.status !== "ACTIVE") {
    return { error: "This account has been suspended. Speak to your administrator.", email };
  }

  attempts.delete(email);
  await createSession(user.id);
  await prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });

  const cookieStore = await cookies();
  cookieStore.delete(LOCATION_COOKIE);
  await writeAudit(prisma, {
    actor: { id: user.id, name: user.name },
    action: "SIGNED_IN",
    entityType: "User",
    entityId: user.id,
    summary: `${user.name} signed in`,
  });

  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  redirect(safeNext);
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function switchLocationAction(locationId: string | "all"): Promise<{ ok: boolean; error?: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Session expired." };
  const store = await cookies();

  if (locationId === "all") {
    if (!user.allLocations) return { ok: false, error: "You do not have access to all locations." };
    store.set(LOCATION_COOKIE, "all", { httpOnly: false, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
    return { ok: true };
  }

  const allowed = await getAllowedLocations(user);
  if (!allowed.some((l) => l.id === locationId)) {
    return { ok: false, error: "You do not have access to that location." };
  }
  store.set(LOCATION_COOKIE, locationId, { httpOnly: false, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { ok: true };
}
