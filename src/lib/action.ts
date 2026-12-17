import { Prisma } from "@prisma/client";

export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string };

function isNextControlFlow(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest === "NEXT_NOT_FOUND");
}

/**
 * Wraps a server action so expected business errors come back as `{ ok: false, error }`
 * instead of crashing the client tree. Next.js redirects/notFound are re-thrown untouched.
 */
export async function guard<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (error) {
    if (isNextControlFlow(error)) throw error;
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return { ok: false, error: "A record with these unique details already exists." };
      }
      if (error.code === "P2025") {
        return { ok: false, error: "That record no longer exists. Refresh the page and try again." };
      }
    }
    if (error instanceof Prisma.PrismaClientValidationError) {
      console.error("[action] validation", error.message);
      return { ok: false, error: "Some details are missing or in the wrong format. Check the form and try again." };
    }
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Something went wrong while saving. Nothing was changed — please try again.";
    console.error("[action]", error);
    return { ok: false, error: message };
  }
}
