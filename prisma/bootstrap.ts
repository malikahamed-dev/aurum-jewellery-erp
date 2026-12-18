/* eslint-disable no-console */
/**
 * First-run bootstrap for Aurum Jewellery ERP.
 *
 * Prepares a fresh database with the minimum needed to operate:
 * permissions & roles, the owner sign-in, business locations, the product catalogue,
 * the opening metal rate card and the system "Walk-in Customer" record.
 * It creates no demo parties, stock, invoices or payments.
 *
 * Usage:  npm run db:bootstrap
 * The owner credentials can be overridden with OWNER_NAME, OWNER_EMAIL and OWNER_PASSWORD.
 */
import { PrismaClient, type MetalType } from "@prisma/client";
import { hashPassword } from "../src/lib/auth";
import { PERMISSIONS, ROLE_TEMPLATES, permissionsForRole } from "../src/lib/permissions";
import { CATEGORIES, DESIGNS, LOCATIONS, RATES } from "./catalog";

const db = new PrismaClient();

const OWNER_NAME = process.env.OWNER_NAME?.trim() || "Malik Ahamed";
const OWNER_EMAIL = process.env.OWNER_EMAIL?.trim() || "owner@aurum.local";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || "Aurum@2026";

async function bootstrapAccess() {
  for (const p of PERMISSIONS) {
    const [module, ...rest] = p.key.split(".");
    const action = rest.join(".");
    await db.permission.upsert({
      where: { key: p.key },
      update: { module: module!, action, description: p.description },
      create: { key: p.key, module: module!, action, description: p.description },
    });
  }
  const permissions = await db.permission.findMany({ select: { id: true, key: true } });
  const permByKey = new Map(permissions.map((p) => [p.key, p.id]));

  const roleBySlug = new Map<string, { id: string; name: string; slug: string }>();
  for (const t of ROLE_TEMPLATES) {
    const role = await db.role.upsert({
      where: { slug: t.slug },
      update: { name: t.name, description: t.description },
      create: { name: t.name, slug: t.slug, description: t.description, isSystem: true },
    });
    const keys = t.permissions === "*" ? PERMISSIONS.map((p) => p.key) : t.permissions;
    await db.rolePermission.createMany({
      data: keys.map((key) => ({ roleId: role.id, permissionId: permByKey.get(key)! })),
      skipDuplicates: true,
    });
    roleBySlug.set(t.slug, { id: role.id, name: role.name, slug: role.slug });
  }
  return roleBySlug;
}

async function bootstrapLocations() {
  for (const l of LOCATIONS) {
    await db.location.upsert({
      where: { code: l.code },
      update: {
        name: l.name,
        type: l.type,
        branchType: l.branchType,
        address: l.address,
        city: l.city,
        state: l.state,
        pincode: l.pincode,
        phone: l.phone,
        email: l.email,
        gstin: l.gstin,
        managerName: l.managerName,
      },
      create: {
        code: l.code,
        name: l.name,
        type: l.type,
        branchType: l.branchType,
        address: l.address,
        city: l.city,
        state: l.state,
        pincode: l.pincode,
        phone: l.phone,
        email: l.email,
        gstin: l.gstin,
        managerName: l.managerName,
        isPrimary: l.isPrimary,
        status: "ACTIVE",
      },
    });
  }
  return db.location.findMany({ orderBy: { code: "asc" } });
}

async function bootstrapCatalog() {
  const categories = new Map<string, string>();
  for (const c of CATEGORIES) {
    const row = await db.category.upsert({
      where: { slug: c.slug },
      update: { name: c.name, hsnCode: c.hsnCode, gstRate: c.gstRate, description: c.description },
      create: { name: c.name, slug: c.slug, hsnCode: c.hsnCode, gstRate: c.gstRate, description: c.description },
    });
    categories.set(c.name, row.id);
  }

  let variantCount = 0;
  for (const d of DESIGNS) {
    const categoryId = categories.get(d.category);
    if (!categoryId) throw new Error(`Unknown category "${d.category}" on design ${d.code}`);
    const first = d.variants[0]!;
    const design = await db.productDesign.upsert({
      where: { code: d.code },
      update: {
        name: d.name,
        categoryId,
        collection: d.collection,
        description: d.description,
        imageKey: d.imageKey,
        makingType: first.makingType,
        makingValue: first.makingValue,
        wastagePct: first.wastagePct,
      },
      create: {
        code: d.code,
        name: d.name,
        categoryId,
        collection: d.collection,
        description: d.description,
        imageKey: d.imageKey,
        makingType: first.makingType,
        makingValue: first.makingValue,
        wastagePct: first.wastagePct,
      },
    });
    for (const v of d.variants) {
      await db.productVariant.upsert({
        where: { sku: v.sku },
        update: {
          designId: design.id,
          metalType: v.metalType,
          purity: v.purity,
          fineness: v.fineness,
          size: v.size ?? null,
          stoneSummary: v.stoneSummary ?? null,
          makingType: v.makingType,
          makingValue: v.makingValue,
          wastagePct: v.wastagePct,
          reorderLevel: v.reorderLevel,
        },
        create: {
          designId: design.id,
          sku: v.sku,
          metalType: v.metalType,
          purity: v.purity,
          fineness: v.fineness,
          size: v.size ?? null,
          stoneSummary: v.stoneSummary ?? null,
          makingType: v.makingType,
          makingValue: v.makingValue,
          wastagePct: v.wastagePct,
          reorderLevel: v.reorderLevel,
        },
      });
      variantCount += 1;
    }
  }
  return { categoryCount: categories.size, designCount: DESIGNS.length, variantCount };
}

async function bootstrapRates() {
  const existing = await db.metalRate.count();
  if (existing > 0) return 0;
  await db.metalRate.createMany({
    data: RATES.map((r) => ({
      metalType: r.metalType as MetalType,
      purity: r.purity,
      fineness: r.fineness,
      ratePerGram: r.ratePerGram.toFixed(2),
      effectiveFrom: new Date(),
      source: "Opening rate card",
    })),
  });
  return RATES.length;
}

async function bootstrapOwner(roleSlug: string, locationIds: string[]) {
  const existing = await db.user.findUnique({ where: { email: OWNER_EMAIL } });
  if (existing) return { created: false, id: existing.id };
  const role = await db.role.findUniqueOrThrow({ where: { slug: roleSlug } });
  const passwordHash = await hashPassword(OWNER_PASSWORD);
  const user = await db.user.create({
    data: {
      name: OWNER_NAME,
      email: OWNER_EMAIL,
      passwordHash,
      designation: "Owner",
      roleId: role.id,
      allLocations: true,
      locations: { create: locationIds.map((locationId) => ({ locationId })) },
    },
  });
  return { created: true, id: user.id };
}

async function bootstrapWalkIn() {
  const existing = await db.party.findFirst({ where: { name: "Walk-in Customer" } });
  if (existing) return false;
  await db.party.create({ data: { type: "INDIVIDUAL", name: "Walk-in Customer", notes: "System record for counter sales without a named customer." } });
  return true;
}

async function main() {
  console.log("Aurum bootstrap — preparing a clean workspace");
  const roleBySlug = await bootstrapAccess();
  const locations = await bootstrapLocations();
  const catalog = await bootstrapCatalog();
  const ratesAdded = await bootstrapRates();
  const owner = await bootstrapOwner("owner", locations.map((l) => l.id));
  const walkIn = await bootstrapWalkIn();

  const ownerRole = roleBySlug.get("owner");
  console.log(`  permissions: ${PERMISSIONS.length}, roles: ${ROLE_TEMPLATES.length}, owner grants: ${permissionsForRole(ownerRole?.slug ?? "owner").length}`);
  console.log(`  locations: ${locations.length} (${locations.map((l) => l.code).join(", ")})`);
  console.log(`  catalogue: ${catalog.categoryCount} categories, ${catalog.designCount} designs, ${catalog.variantCount} variants`);
  console.log(`  opening rates published: ${ratesAdded}`);
  console.log(`  walk-in customer: ${walkIn ? "created" : "already present"}`);
  console.log(`  owner sign-in: ${owner.created ? "created" : "already present"} — ${OWNER_EMAIL}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
