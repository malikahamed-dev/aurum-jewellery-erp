import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { prisma } from "./prisma";

export const SESSION_COOKIE = "aurum_session";
export const LOCATION_COOKIE = "aurum_location";
const SESSION_DAYS = 7;

export interface SessionLocation {
  id: string;
  code: string;
  name: string;
  type: "CENTRAL_WAREHOUSE" | "BRANCH";
  branchType: "RETAIL" | "WHOLESALE" | "HYBRID" | null;
  city: string | null;
  status: "ACTIVE" | "INACTIVE";
  isPrimary: boolean;
  gstin: string | null;
  state: string | null;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  designation: string | null;
  role: { id: string; name: string; slug: string };
  permissions: string[];
  allLocations: boolean;
  locations: SessionLocation[];
}

export type LocationLite = Pick<
  SessionLocation,
  "id" | "code" | "name" | "type" | "branchType" | "city" | "gstin" | "state" | "isPrimary"
>;

export type ActiveLocation = { mode: "all" } | { mode: "single"; location: LocationLite };

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function hashPassword(password: string) {
  return hash(password, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    outputLen: 32,
  });
}

export async function verifyPassword(passwordHash: string, password: string) {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: { tokenHash: sha256(token), userId, expiresAt },
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  }
  store.delete(SESSION_COOKIE);
}

/** Resolved once per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: {
      user: {
        include: {
          role: { include: { permissions: { include: { permission: true } } } },
          locations: {
            include: { location: true },
            orderBy: { location: { name: "asc" } },
          },
        },
      },
    },
  });

  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now() || session.user.status !== "ACTIVE") {
    return null;
  }

  const u = session.user;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    designation: u.designation,
    role: { id: u.role.id, name: u.role.name, slug: u.role.slug },
    permissions: u.role.permissions.map((rp) => rp.permission.key),
    allLocations: u.allLocations,
    locations: u.locations
      .filter((ul) => ul.location.status === "ACTIVE")
      .map((ul) => ({
        id: ul.location.id,
        code: ul.location.code,
        name: ul.location.name,
        type: ul.location.type,
        branchType: ul.location.branchType,
        city: ul.location.city,
        status: ul.location.status,
        isPrimary: ul.location.isPrimary,
        gstin: ul.location.gstin,
        state: ul.location.state,
      })),
  };
});

export function can(user: Pick<SessionUser, "permissions">, permission: string) {
  return user.permissions.includes(permission);
}

export function canAny(user: Pick<SessionUser, "permissions">, permissions: string[]) {
  return permissions.some((p) => user.permissions.includes(p));
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

/** Page-level guard. Redirects rather than throwing so navigation stays graceful. */
export async function requirePermission(permission: string): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user, permission)) redirect("/dashboard?denied=1");
  return user;
}

/** Server-action guard. Throws a domain error that the action wrapper turns into a toast. */
export async function authorize(permission?: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new Error("Your session has expired. Please sign in again.");
  if (permission && !can(user, permission)) {
    throw new Error("You do not have permission to perform this action.");
  }
  return user;
}

export async function getAllowedLocations(user: SessionUser): Promise<LocationLite[]> {
  const map = (l: SessionLocation): LocationLite => ({
    id: l.id,
    code: l.code,
    name: l.name,
    type: l.type,
    branchType: l.branchType,
    city: l.city,
    gstin: l.gstin,
    state: l.state,
    isPrimary: l.isPrimary,
  });

  if (!user.allLocations) return user.locations.map(map);

  const all = await prisma.location.findMany({
    where: { status: "ACTIVE" },
    orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
  });
  return all.map((l) => map(l as SessionLocation));
}

export function assertLocationAccess(user: SessionUser, locationId: string) {
  if (user.allLocations) return;
  if (!user.locations.some((l) => l.id === locationId)) {
    throw new Error("You do not have access to this location.");
  }
}

/**
 * Resolves the location context from the cookie. Dashboard-style reads may use "all"
 * for users with all-location access; operational screens ask for a concrete location.
 */
export async function getActiveLocation(
  user: SessionUser,
  options: { allowAll?: boolean } = {},
): Promise<ActiveLocation> {
  const { allowAll = true } = options;
  const allowed = await getAllowedLocations(user);
  const store = await cookies();
  const cookieValue = store.get(LOCATION_COOKIE)?.value;

  // Consolidated users land on the group view until they explicitly pick a location.
  if (allowAll && user.allLocations && (cookieValue === "all" || !cookieValue)) {
    return { mode: "all" };
  }

  if (cookieValue && cookieValue !== "all") {
    const match = allowed.find((l) => l.id === cookieValue);
    if (match) return { mode: "single", location: match };
  }

  // Prefer a primary location, then the first allowed.
  const fallback = allowed.find((l) => l.isPrimary) ?? allowed[0];
  if (!fallback) {
    throw new Error("No active location is assigned to your account.");
  }
  return { mode: "single", location: fallback };
}

/** For mutations and operational screens, always returns one concrete location. */
export async function requireActiveLocation(user: SessionUser): Promise<LocationLite> {
  const active = await getActiveLocation(user, { allowAll: false });
  if (active.mode === "all") throw new Error("Select a location to continue.");
  return active.location;
}

/** Cookie location if it is valid and allowed, otherwise the fallback. */
export function accessibleLocationIds(user: SessionUser, allAllowed: LocationLite[]) {
  return user.allLocations ? allAllowed.map((l) => l.id) : allowedIdsFromUser(user);
}

function allowedIdsFromUser(user: SessionUser) {
  return user.locations.map((l) => l.id);
}
