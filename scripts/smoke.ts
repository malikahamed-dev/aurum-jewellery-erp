import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";

// Load .env when DATABASE_URL is not already provided by the shell.
if (!process.env.DATABASE_URL && fs.existsSync(".env")) {
  process.loadEnvFile(".env");
}

import { prisma } from "../src/lib/prisma";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";

async function main() {
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");

  const owner = await prisma.user.findUniqueOrThrow({ where: { email: process.env.OWNER_EMAIL ?? "owner@aurum.local" } });
  await prisma.session.create({ data: { tokenHash, userId: owner.id, expiresAt: new Date(Date.now() + 86_400_000) } });

  // Detail pages are exercised whenever matching records exist; a freshly bootstrapped database has none yet.
  const [invoice, order, transfer, po, item, party] = await Promise.all([
    prisma.salesInvoice.findFirst({ where: { status: { not: "CANCELLED" } }, orderBy: { businessDate: "desc" }, select: { id: true } }),
    prisma.salesOrder.findFirst({ orderBy: { createdAt: "desc" }, select: { id: true } }),
    prisma.stockTransfer.findFirst({ orderBy: { createdAt: "desc" }, select: { id: true } }),
    prisma.purchaseOrder.findFirst({ orderBy: { orderDate: "desc" }, select: { id: true } }),
    prisma.inventoryItem.findFirst({ orderBy: { createdAt: "desc" }, select: { id: true } }),
    prisma.party.findFirst({ orderBy: { createdAt: "desc" }, select: { id: true } }),
  ]);

  const routes: Array<[string, string]> = [
    ["GET", "/login"],
    ["GET", "/dashboard"],
    ["GET", "/pos"],
    ["GET", "/invoices"],
    ["GET", "/invoices?status=ISSUED"],
    ...(invoice ? ([["GET", `/invoices/${invoice.id}`]] as Array<[string, string]>) : []),
    ["GET", "/wholesale"],
    ["GET", "/wholesale?status=CONFIRMED"],
    ["GET", "/wholesale/new"],
    ...(order ? ([["GET", `/wholesale/${order.id}`]] as Array<[string, string]>) : []),
    ["GET", "/transfers"],
    ["GET", "/transfers/new"],
    ...(transfer ? ([["GET", `/transfers/${transfer.id}`]] as Array<[string, string]>) : []),
    ["GET", "/purchases"],
    ["GET", "/purchases/new"],
    ...(po ? ([["GET", `/purchases/${po.id}`]] as Array<[string, string]>) : []),
    ["GET", "/inventory"],
    ["GET", "/inventory?view=low"],
    ["GET", "/inventory/lots"],
    ["GET", "/inventory/lots?kind=metal"],
    ["GET", "/inventory/lots?kind=stone"],
    ...(item ? ([["GET", `/inventory/${item.id}`]] as Array<[string, string]>) : []),
    ["GET", "/parties"],
    ["GET", "/parties?role=dealer"],
    ...(party ? ([["GET", `/parties/${party.id}`]] as Array<[string, string]>) : []),
    ["GET", "/finance"],
    ["GET", "/finance?tab=payables"],
    ["GET", "/finance?tab=payments"],
    ["GET", "/reports"],
    ["GET", "/reports?tab=inventory"],
    ["GET", "/reports?tab=finance"],
    ["GET", "/reports?tab=gst"],
    ["GET", "/api/export/sales"],
    ["GET", "/api/export/inventory"],
    ["GET", "/api/export/finance"],
    ["GET", "/api/export/gst"],
    ["GET", "/settings"],
    ["GET", "/audit"],
    ["GET", "/audit?entity=SalesInvoice"],
    ["GET", "/nonexistent-route-xyz"],
  ];

  const cookie = `aurum_session=${token}; aurum_location=all`;
  let failures = 0;

  console.log(`Records present for detail routes: ${[invoice, order, transfer, po, item, party].filter(Boolean).length}/6`);

  for (const [method, path] of routes) {
    const started = Date.now();
    try {
      const res = await fetch(BASE + path, {
        method,
        headers: { Cookie: cookie },
        redirect: "manual",
      });
      const ms = Date.now() - started;
      const ct = res.headers.get("content-type") ?? "";
      let body = "";
      if (ct.includes("text") || ct.includes("json")) body = await res.text();
      else await res.arrayBuffer();
      const bad = res.status >= 500 || (ct.includes("text/html") && /Application error|Internal Server Error|__next_error__/i.test(body));
      const expected404 = path.includes("nonexistent");
      const ok = expected404
        ? res.status === 404 || res.status === 200
        : path === "/login"
          ? [200, 307, 308].includes(res.status)
          : !bad && res.status < 400;
      if (!ok) failures += 1;
      console.log(`${ok ? "OK  " : "FAIL"} ${String(res.status).padEnd(3)} ${String(ms).padStart(5)}ms ${path}${ct.includes("spreadsheet") ? " [xlsx " + (res.headers.get("content-length") ?? "?") + "B]" : ""}`);
    } catch (error) {
      failures += 1;
      console.log(`FAIL ERR   ${path} — ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  await prisma.session.deleteMany({ where: { tokenHash } });
  await prisma.$disconnect();
  console.log(failures === 0 ? "\nALL ROUTES OK" : `\n${failures} ROUTE(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
