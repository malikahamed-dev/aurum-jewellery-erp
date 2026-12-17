import { describe, expect, it } from "vitest";
import {
  DISCOUNT_ALLOWANCE_PCT,
  PERMISSIONS,
  PERMISSION_KEYS,
  ROLE_TEMPLATES,
  permissionsForRole,
} from "@/lib/permissions";
import { buildNav } from "@/lib/nav";
import { can, canAny } from "@/lib/auth";

const asUser = (permissions: string[]) => ({ permissions });

describe("permission catalogue", () => {
  it("has unique keys and non-empty descriptions", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of PERMISSIONS) {
      expect(p.description.length).toBeGreaterThan(4);
      expect(p.key).toMatch(/^[a-z]+\.[a-z]+$/);
    }
  });

  it("only references known permission keys from role templates", () => {
    for (const role of ROLE_TEMPLATES) {
      if (role.permissions === "*") continue;
      for (const key of role.permissions) {
        expect(PERMISSION_KEYS, `${role.slug} references unknown permission ${key}`).toContain(key);
      }
      expect(new Set(role.permissions).size).toBe(role.permissions.length);
    }
  });

  it("gives owner every permission and keeps cashiers away from cost and settings", () => {
    expect(permissionsForRole("owner")).toEqual(PERMISSION_KEYS);
    expect(permissionsForRole("super_admin")).toEqual(PERMISSION_KEYS);

    const cashier = permissionsForRole("retail_sales");
    expect(cashier).toContain("pos.use");
    expect(cashier).toContain("sales.create");
    expect(cashier).not.toContain("inventory.cost");
    expect(cashier).not.toContain("settings.manage");
    expect(cashier).not.toContain("finance.payment");
    expect(cashier).not.toContain("audit.view");

    const accountant = permissionsForRole("accountant");
    expect(accountant).toContain("finance.payment");
    expect(accountant).not.toContain("pos.use");
    expect(accountant).not.toContain("inventory.adjust");

    expect(permissionsForRole("does_not_exist")).toEqual([]);
  });

  it("keeps the discount allowance a sane percentage", () => {
    expect(DISCOUNT_ALLOWANCE_PCT).toBeGreaterThan(0);
    expect(DISCOUNT_ALLOWANCE_PCT).toBeLessThanOrEqual(25);
  });
});

describe("can / canAny", () => {
  const cashier = asUser(permissionsForRole("retail_sales"));
  const owner = asUser(permissionsForRole("owner"));

  it("checks a single permission", () => {
    expect(can(cashier, "pos.use")).toBe(true);
    expect(can(cashier, "inventory.cost")).toBe(false);
    expect(can(owner, "anything.at.all")).toBe(false);
  });

  it("checks any-of lists", () => {
    expect(canAny(cashier, ["inventory.cost", "pos.use"])).toBe(true);
    expect(canAny(cashier, ["inventory.cost", "settings.manage"])).toBe(false);
    expect(canAny(owner, ["audit.view", "users.manage"])).toBe(true);
  });
});

describe("navigation gating", () => {
  it("shows only sections a cashier can open", () => {
    const nav = buildNav(permissionsForRole("retail_sales"));
    const hrefs = nav.flatMap((s) => s.items.map((i) => i.href));
    expect(hrefs).toContain("/dashboard");
    expect(hrefs).toContain("/pos");
    expect(hrefs).toContain("/invoices");
    expect(hrefs).toContain("/parties");
    expect(hrefs).toContain("/inventory");
    expect(hrefs).not.toContain("/finance");
    expect(hrefs).not.toContain("/settings");
    expect(hrefs).not.toContain("/audit");
    expect(hrefs).not.toContain("/purchases");
  });

  it("lets an owner see every destination", () => {
    const nav = buildNav(permissionsForRole("owner"));
    const hrefs = nav.flatMap((s) => s.items.map((i) => i.href));
    for (const expected of [
      "/dashboard",
      "/pos",
      "/invoices",
      "/wholesale",
      "/inventory",
      "/inventory/lots",
      "/transfers",
      "/purchases",
      "/parties",
      "/finance",
      "/reports",
      "/settings",
      "/audit",
    ]) {
      expect(hrefs).toContain(expected);
    }
  });

  it("drops sections with no visible items and passes badges through", () => {
    const nav = buildNav(["transfer.view"], { transfers: 3 });
    expect(nav).toHaveLength(1);
    expect(nav[0]!.label).toBe("Stock");
    const transfers = nav[0]!.items.find((i) => i.href === "/transfers");
    expect(transfers?.badge).toBe(3);
    expect(buildNav([])).toEqual([]);
  });
});
