import { redirect } from "next/navigation";
import {
  Building2,
  Coins,
  Info,
  Layers,
  MapPin,
  Percent,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react";
import type { MetalRate } from "@prisma/client";
import { formatINR, formatDate, formatDateTime, initials, cn, toNumber } from "@/lib/utils";
import { requireUser, can, canAny } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { PublishRateDialog } from "@/components/settings/publish-rate-dialog";
import { metalLabel, metalTone } from "@/components/inventory/labels";

export const metadata = { title: "Settings" };

const SETTINGS_PERMS = ["settings.manage", "rates.manage", "users.manage", "category.manage"];

export default async function SettingsPage() {
  const user = await requireUser();
  if (!canAny(user, SETTINGS_PERMS)) redirect("/dashboard?denied=1");

  const canRates = can(user, "rates.manage");
  const canUsers = can(user, "users.manage");
  const canSettings = can(user, "settings.manage");
  const canCategory = can(user, "category.manage");

  const [rates, locations, users, roles, categories, sequences] = await Promise.all([
    prisma.metalRate.findMany({ orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }] }),
    prisma.location.findMany({
      orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
      include: { _count: { select: { users: true, stockBalances: true } } },
    }),
    canUsers
      ? prisma.user.findMany({
          orderBy: { name: "asc" },
          include: { role: true, locations: { include: { location: { select: { code: true } } } } },
        })
      : Promise.resolve([]),
    canUsers
      ? prisma.role.findMany({
          orderBy: { name: "asc" },
          include: { _count: { select: { users: true, permissions: true } }, permissions: { include: { permission: true } } },
        })
      : Promise.resolve([]),
    prisma.category.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { designs: true } } },
    }),
    prisma.documentSequence.findMany({ orderBy: { key: "asc" } }),
  ]);

  // Latest rate per metal + purity (effective in the past or now).
  const now = new Date();
  const latestMap = new Map<string, (typeof rates)[number]>();
  for (const r of rates) {
    if (r.effectiveFrom.getTime() > now.getTime()) continue;
    const key = `${r.metalType}|${r.purity}`;
    if (!latestMap.has(key)) latestMap.set(key, r);
  }
  const latestRates = [...latestMap.values()].sort((a, b) => a.metalType.localeCompare(b.metalType) || a.purity.localeCompare(b.purity));
  const history = rates.slice(0, 14);

  const gold22 = latestMap.get("GOLD|22K");
  const gold24 = latestMap.get("GOLD|24K") ?? latestMap.get("GOLD|999");
  const silver = latestMap.get("SILVER|925") ?? [...latestMap.values()].find((r) => r.metalType === "SILVER");

  const totalPermissions = roles.reduce((s, r) => s + r._count.permissions, 0);
  const activeUsers = users.filter((u) => u.status === "ACTIVE").length;

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="Administration"
        title="Settings"
        description="Rate card, locations, people and the tax configuration that powers pricing and invoices. Every change is recorded in the audit trail."
        actions={canRates ? <PublishRateDialog /> : null}
      />

      {/* Rate snapshot strip */}
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <RateTile label="Gold 22K · 916" rate={gold22} tone="brass" />
        <RateTile label="Gold 24K · 999" rate={gold24} tone="ochre" />
        <RateTile label="Silver 925" rate={silver} tone="slate" />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-5">
          {/* Metal rates */}
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="Pricing inputs"
              title="Metal rate card"
              subtitle="The latest effective rate for each metal and purity. Invoices snapshot the rate they were billed at, so publishing a new rate only affects future documents."
            />
            {latestRates.length === 0 ? (
              <p className="border-t border-line px-5 py-8 text-center text-[0.78rem] text-ink-mute">No rates published yet.</p>
            ) : (
              <div className="table-scroll border-t border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Metal &amp; purity</th>
                      <th className="th-center">Fineness</th>
                      <th className="th-right">Rate per gram</th>
                      <th>Effective from</th>
                      <th>Source</th>
                      <th className="th-right">Per 10 g</th>
                    </tr>
                  </thead>
                  <tbody>
                    {latestRates.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <Badge tone={metalTone(r.metalType)} size="sm">
                            {metalLabel(r.metalType)} {r.purity}
                          </Badge>
                        </td>
                        <td className="num td-center text-ink-soft">{r.fineness}</td>
                        <td className="num td-right font-semibold text-ink">{formatINR(r.ratePerGram)}</td>
                        <td className="whitespace-nowrap text-ink-soft">{formatDateTime(r.effectiveFrom)}</td>
                        <td className="text-ink-soft">{r.source}</td>
                        <td className="num td-right text-ink-soft">{formatINR(toNumber(r.ratePerGram) * 10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {history.length > 0 ? (
              <details className="group border-t border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[0.78rem] font-medium text-ink-soft transition-colors hover:bg-surface-2/50">
                  <span className="inline-flex items-center gap-2">
                    <TrendingUp className="size-3.5 text-brass-deep" /> Recent rate publications
                    <span className="num rounded-full bg-surface-3 px-1.5 text-[0.64rem] font-bold text-ink-mute">{history.length}</span>
                  </span>
                  <span className="text-[0.7rem] text-ink-mute group-open:hidden">Show history</span>
                  <span className="hidden text-[0.7rem] text-ink-mute group-open:inline">Hide</span>
                </summary>
                <div className="table-scroll border-t border-line">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Published</th>
                        <th>Rate</th>
                        <th className="th-right">Per gram</th>
                        <th>Effective from</th>
                        <th>Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((r) => (
                        <tr key={r.id}>
                          <td className="whitespace-nowrap text-ink-mute">{formatDateTime(r.createdAt)}</td>
                          <td>
                            <Badge tone={metalTone(r.metalType)} size="sm">
                              {metalLabel(r.metalType)} {r.purity}
                            </Badge>
                          </td>
                          <td className="num td-right font-semibold text-ink">{formatINR(r.ratePerGram)}</td>
                          <td className="whitespace-nowrap text-ink-soft">{formatDateTime(r.effectiveFrom)}</td>
                          <td className="text-ink-soft">{r.source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ) : null}
          </Card>

          {/* Locations */}
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="Network"
              title="Locations"
              subtitle="The central warehouse and branches that hold stock, raise invoices and run transfers."
            />
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Location</th>
                    <th>Type</th>
                    <th>City / State</th>
                    <th>GSTIN</th>
                    <th className="th-center">Team</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {locations.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <span
                            className={cn(
                              "grid size-8 shrink-0 place-items-center rounded-lg border text-[0.66rem] font-bold tracking-wider",
                              l.isPrimary ? "border-oxblood-line bg-oxblood-soft text-oxblood" : "border-line bg-surface-2 text-ink-soft",
                            )}
                          >
                            {l.code}
                          </span>
                          <div>
                            <p className="font-semibold text-ink">{l.name}</p>
                            <p className="text-[0.68rem] text-ink-mute">
                              {l.isPrimary ? "Primary location" : l.branchType ? `${l.branchType.charAt(0)}${l.branchType.slice(1).toLowerCase()} branch` : "Branch"}
                              {l.managerName ? ` · ${l.managerName}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <Badge tone={l.type === "CENTRAL_WAREHOUSE" ? "slate" : "brass"} size="sm">
                          {l.type === "CENTRAL_WAREHOUSE" ? "Warehouse" : "Branch"}
                        </Badge>
                      </td>
                      <td className="text-ink-soft">{[l.city, l.state].filter(Boolean).join(", ") || "—"}</td>
                      <td className="num text-[0.74rem] text-ink-soft">{l.gstin ?? "—"}</td>
                      <td className="num td-center text-ink-soft">{l._count.users}</td>
                      <td>
                        <StatusBadge status={l.status} size="sm" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Team & roles */}
          {canUsers ? (
            <Card className="overflow-hidden">
              <CardHeader
                eyebrow="Access control"
                title="Team & roles"
                subtitle="Role-based access is enforced on the server for every page and action. Location scoping narrows each person to the branches they work at."
              />
              <div className="table-scroll border-t border-line">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Person</th>
                      <th>Role</th>
                      <th>Locations</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <span className="grid size-8 shrink-0 place-items-center rounded-full border border-line bg-surface-2 font-display text-[0.7rem] font-semibold text-ink-soft">
                              {initials(u.name)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-ink">{u.name}</p>
                              <p className="truncate text-[0.68rem] text-ink-mute">{u.email}</p>
                            </div>
                          </div>
                        </td>
                        <td>
                          <Badge tone={u.role.slug === "owner" ? "oxblood" : "neutral"} size="sm">
                            {u.role.name}
                          </Badge>
                        </td>
                        <td>
                          {u.allLocations ? (
                            <span className="text-[0.74rem] text-ink-soft">All locations</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {u.locations.map((ul) => (
                                <span key={ul.locationId} className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[0.64rem] font-bold tracking-wider text-ink-soft">
                                  {ul.location.code}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td>
                          <StatusBadge status={u.status} size="sm" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-line bg-surface-2/30 px-4 py-3">
                <p className="mb-2 text-[0.66rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">
                  {roles.length} roles · {totalPermissions} permission grants
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {roles.map((r) => (
                    <span
                      key={r.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[0.72rem] text-ink-soft"
                      title={r.permissions.map((p) => p.permission.key).join(", ")}
                    >
                      <ShieldCheck className="size-3 text-brass-deep" />
                      <span className="font-medium text-ink">{r.name}</span>
                      <span className="num text-[0.66rem] text-ink-mute">
                        {r._count.permissions} perms · {r._count.users} user{r._count.users === 1 ? "" : "s"}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            </Card>
          ) : null}

          {/* Catalog & tax config */}
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="Tax & catalog"
              title="Categories, HSN & GST"
              subtitle="Every category carries its own HSN code and GST rate. New invoices read the rate from the category at the time of billing."
            />
            <div className="table-scroll border-t border-line">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>HSN</th>
                    <th className="th-right">GST rate</th>
                    <th className="th-right">Designs</th>
                    <th>Tax treatment</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <p className="font-semibold text-ink">{c.name}</p>
                        {c.description ? <p className="mt-0.5 max-w-[22rem] truncate text-[0.68rem] text-ink-mute">{c.description}</p> : null}
                      </td>
                      <td className="num text-ink-soft">{c.hsnCode}</td>
                      <td className="num td-right font-semibold text-ink">{toNumber(c.gstRate).toFixed(2).replace(/\.00$/, "")}%</td>
                      <td className="num td-right text-ink-soft">{c._count.designs}</td>
                      <td className="text-[0.74rem] text-ink-soft">CGST {toNumber(c.gstRate) / 2}% + SGST {toNumber(c.gstRate) / 2}% intra-state · IGST {toNumber(c.gstRate)}% inter-state</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-5">
          <Card>
            <CardHeader eyebrow="Tax configuration" title="Starter GST settings" />
            <CardBody className="space-y-3 pt-1 text-[0.76rem] leading-relaxed text-ink-soft">
              <div className="flex items-start gap-2.5 rounded-xl border border-ochre-line bg-ochre-soft/40 px-3.5 py-3">
                <Info className="mt-0.5 size-3.5 shrink-0 text-ochre" />
                <p>
                  The workspace ships with a <strong className="font-semibold text-ink">3% default GST rate</strong> split as CGST 1.5% + SGST 1.5% for intra-state supplies and IGST 3% for inter-state supplies. HSN defaults to <span className="num">7113</span>.
                </p>
              </div>
              <p>
                These are starter defaults, not tax advice. Confirm the applicable rates, HSN classifications and place-of-supply rules for your business with a qualified tax advisor before issuing live invoices or filing returns.
              </p>
              <p>Each category can carry its own HSN and rate, and every invoice line stores the rates and amounts it was billed at.</p>
            </CardBody>
          </Card>

          {canSettings && sequences.length > 0 ? (
            <Card>
              <CardHeader eyebrow="Numbering" title="Document sequences" subtitle="The next number each document type will take." />
              <CardBody className="pt-1">
                <dl className="divide-y divide-line/70 text-[0.78rem]">
                  {sequences.map((s) => (
                    <div key={s.key} className="flex items-center justify-between gap-3 py-2">
                      <dt className="text-ink-mute">{s.key.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</dt>
                      <dd className="num font-semibold text-ink">
                        {s.prefix}-{String(s.nextNumber).padStart(5, "0")}
                      </dd>
                    </div>
                  ))}
                </dl>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader eyebrow="How it fits together" title="System rules" />
            <CardBody className="pt-1">
              <ul className="space-y-3 text-[0.76rem] leading-relaxed text-ink-soft">
                <Rule icon={Coins} title="Rate snapshots">
                  Invoices, wholesale orders and purchase orders store the metal rate and making charges they were priced at.
                </Rule>
                <Rule icon={MapPin} title="Location scoping">
                  Stock, sales and transfers are tied to a location. The location switcher in the top bar narrows every screen.
                </Rule>
                <Rule icon={Layers} title="Immutable ledger">
                  Stock only moves through ledger postings. Corrections are new movements, never edits to history.
                </Rule>
                <Rule icon={Percent} title="No negative stock">
                  Sales, transfers and adjustments verify AVAILABLE stock inside the same transaction before posting.
                </Rule>
              </ul>
            </CardBody>
          </Card>

          <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-surface-2/50 px-4 py-3.5 text-[0.72rem] leading-relaxed text-ink-mute">
            <Users className="mt-0.5 size-3.5 shrink-0 text-brass-deep" />
            <span>
              {activeUsers > 0 ? `${activeUsers} active team member${activeUsers === 1 ? "" : "s"} across ${locations.length} location${locations.length === 1 ? "" : "s"}. ` : ""}
              Role templates and permissions live in the permission catalogue (`src/lib/permissions.ts`) and every privileged action is written to the audit trail.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function RateTile({
  label,
  rate,
  tone,
}: {
  label: string;
  rate?: Pick<MetalRate, "ratePerGram" | "effectiveFrom" | "purity" | "fineness"> | null;
  tone: "brass" | "ochre" | "slate";
}) {
  const toneClass =
    tone === "brass"
      ? "border-brass-line bg-brass-soft/50 text-brass-deep"
      : tone === "ochre"
        ? "border-ochre-line bg-ochre-soft/50 text-ochre"
        : "border-slateblue-line bg-slateblue-soft/50 text-slateblue";
  return (
    <div className="card flex items-center justify-between gap-3 px-4 py-3.5">
      <div>
        <p className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">{label}</p>
        <p className="num mt-1 font-display text-[1.45rem] font-semibold leading-none text-ink">
          {rate ? formatINR(rate.ratePerGram) : "—"}
          <span className="ml-1 text-[0.68rem] font-normal text-ink-mute">/ g</span>
        </p>
        <p className="mt-1.5 text-[0.68rem] text-ink-mute">{rate ? `Effective ${formatDate(rate.effectiveFrom, "dd MMM, HH:mm")}` : "Not published yet"}</p>
      </div>
      <span className={cn("grid size-9 place-items-center rounded-xl border", toneClass)}>
        <TrendingUp className="size-4" />
      </span>
    </div>
  );
}

function Rule({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-brass-deep">
        <Icon className="size-3" />
      </span>
      <span>
        <strong className="block text-[0.78rem] font-semibold text-ink">{title}</strong>
        {children}
      </span>
    </li>
  );
}
