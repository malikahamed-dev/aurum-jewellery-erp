export interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** Any one of these permissions unlocks the item. */
  permissions?: string[];
  badge?: number;
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export function buildNav(
  permissions: string[],
  badges: { transfers?: number; purchases?: number; invoices?: number } = {},
): NavSection[] {
  const has = (keys?: string[]) => !keys || keys.some((k) => permissions.includes(k));
  const sections: NavSection[] = [
    {
      label: "Overview",
      items: [{ href: "/dashboard", label: "Dashboard", icon: "dashboard", permissions: ["dashboard.view"] }],
    },
    {
      label: "Trade",
      items: [
        { href: "/pos", label: "Point of Sale", icon: "pos", permissions: ["pos.use"] },
        { href: "/invoices", label: "Invoices", icon: "invoices", permissions: ["sales.view"] },
        { href: "/wholesale", label: "Wholesale", icon: "wholesale", permissions: ["wholesale.view"] },
      ],
    },
    {
      label: "Stock",
      items: [
        { href: "/inventory", label: "Inventory", icon: "inventory", permissions: ["inventory.view"] },
        { href: "/inventory/lots", label: "Bullion & stones", icon: "lots", permissions: ["inventory.view"] },
        {
          href: "/transfers",
          label: "Stock transfers",
          icon: "transfers",
          permissions: ["transfer.view"],
          badge: badges.transfers || undefined,
        },
        {
          href: "/purchases",
          label: "Purchasing",
          icon: "purchases",
          permissions: ["purchase.view"],
          badge: badges.purchases || undefined,
        },
      ],
    },
    {
      label: "Relationships",
      items: [{ href: "/parties", label: "Parties", icon: "parties", permissions: ["party.view"] }],
    },
    {
      label: "Finance",
      items: [
        { href: "/finance", label: "Finance", icon: "finance", permissions: ["finance.view"] },
        { href: "/reports", label: "Reports", icon: "reports", permissions: ["report.view"] },
      ],
    },
    {
      label: "Administration",
      items: [
        {
          href: "/settings",
          label: "Settings",
          icon: "settings",
          permissions: ["settings.manage", "rates.manage", "users.manage", "category.manage"],
        },
        { href: "/audit", label: "Audit trail", icon: "audit", permissions: ["audit.view"] },
      ],
    },
  ];
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => has(i.permissions)) }))
    .filter((s) => s.items.length > 0);
}
