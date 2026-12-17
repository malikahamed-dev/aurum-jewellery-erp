"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, UserPlus } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  EMPTY_PARTY_FORM,
  PRICE_TIER_LABEL,
  PRICE_TIERS,
  partyToFormValues,
  type PartyFormParty,
  type PartyFormValues,
  type PriceTier,
} from "@/components/parties/party-form";
import { createPartyAction, updatePartyAction } from "@/app/actions/parties";

export function PartyDialog({
  mode,
  party,
  triggerLabel,
  triggerVariant = "primary",
  triggerSize = "md",
  defaultRole,
  triggerClassName,
}: {
  mode: "create" | "edit";
  party?: PartyFormParty;
  triggerLabel?: string;
  triggerVariant?: ButtonProps["variant"];
  triggerSize?: ButtonProps["size"];
  defaultRole?: "customer" | "dealer" | "supplier";
  triggerClassName?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [values, setValues] = React.useState<PartyFormValues>(() => {
    if (mode === "edit" && party) return partyToFormValues(party);
    return {
      ...EMPTY_PARTY_FORM,
      isCustomer: defaultRole === "customer",
      isDealer: defaultRole === "dealer",
      isSupplier: defaultRole === "supplier",
    };
  });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === "edit" && party) {
      setValues(partyToFormValues(party));
    } else {
      setValues({
        ...EMPTY_PARTY_FORM,
        isCustomer: defaultRole === "customer",
        isDealer: defaultRole === "dealer",
        isSupplier: defaultRole === "supplier",
      });
    }
  }, [open, mode, party, defaultRole]);

  const set = <K extends keyof PartyFormValues>(key: K, value: PartyFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const submit = () => {
    setError(null);
    if (!values.name.trim()) {
      setError("Enter the party’s name.");
      return;
    }
    if (!values.isCustomer && !values.isDealer && !values.isSupplier) {
      setError("Select at least one role — customer, dealer or supplier.");
      return;
    }
    startTransition(async () => {
      const res =
        mode === "edit" && party
          ? await updatePartyAction(party.id, values)
          : await createPartyAction(values);
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(
        mode === "edit" ? `“${values.name.trim()}” updated.` : `“${values.name.trim()}” added to your parties.`,
      );
      setOpen(false);
      router.refresh();
      if (mode === "create") router.push(`/parties/${res.data.id}`);
    });
  };

  const roles: Array<{ key: "isCustomer" | "isDealer" | "isSupplier"; label: string; hint: string }> = [
    { key: "isCustomer", label: "Customer", hint: "Retail buyer — invoices, receipts & returns" },
    { key: "isDealer", label: "Dealer", hint: "Wholesale buyer — trade terms & credit" },
    { key: "isSupplier", label: "Supplier", hint: "Purchase orders, goods receipts & payments" },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={triggerVariant} size={triggerSize} className={triggerClassName}>
          {mode === "edit" ? <Pencil /> : defaultRole ? <UserPlus /> : <Plus />}
          {triggerLabel ?? (mode === "edit" ? "Edit party" : "New party")}
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader
          eyebrow={mode === "edit" ? "Party record" : "Directory"}
          title={mode === "edit" ? `Edit ${party?.name ?? "party"}` : "Add a party"}
          description="One record can be a customer, dealer, supplier — or several at once. Each role keeps its own trade settings."
        />
        <DialogBody className="space-y-5">
          <div>
            <span className="label">Roles</span>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
              {roles.map((r) => {
                const active = values[r.key];
                return (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => set(r.key, !active)}
                    className={cn(
                      "rounded-xl border px-3 py-2.5 text-left transition-colors",
                      active ? "border-oxblood-line bg-oxblood-soft/60 ring-1 ring-oxblood/20" : "border-line bg-surface hover:border-brass",
                    )}
                    aria-pressed={active}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className={cn("text-[0.82rem] font-semibold", active ? "text-oxblood-deep" : "text-ink")}>{r.label}</span>
                      <span className={cn("grid size-4 place-items-center rounded-[4px] border text-[0.6rem] text-white", active ? "border-oxblood bg-oxblood" : "border-line-strong bg-white text-transparent")} aria-hidden>
                        ✓
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[0.68rem] leading-snug text-ink-mute">{r.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pf-type" className="label">
                Party type
              </label>
              <select id="pf-type" value={values.type} onChange={(e) => set("type", e.target.value as PartyFormValues["type"])} className="field">
                <option value="INDIVIDUAL">Individual</option>
                <option value="BUSINESS">Business / firm</option>
              </select>
            </div>
            <div>
              <label htmlFor="pf-name" className="label">
                Name <span className="text-oxblood">*</span>
              </label>
              <input id="pf-name" value={values.name} onChange={(e) => set("name", e.target.value)} placeholder="Full name or firm name" className="field" autoFocus />
            </div>
            <div>
              <label htmlFor="pf-phone" className="label">
                Phone
              </label>
              <input id="pf-phone" value={values.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98…" className="field" />
            </div>
            <div>
              <label htmlFor="pf-email" className="label">
                Email
              </label>
              <input id="pf-email" type="email" value={values.email} onChange={(e) => set("email", e.target.value)} placeholder="Optional" className="field" />
            </div>
            <div>
              <label htmlFor="pf-gstin" className="label">
                GSTIN
              </label>
              <input id="pf-gstin" value={values.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} placeholder="Optional · 15 characters" maxLength={20} className="field num" />
            </div>
            <div>
              <label htmlFor="pf-pan" className="label">
                PAN
              </label>
              <input id="pf-pan" value={values.pan} onChange={(e) => set("pan", e.target.value.toUpperCase())} placeholder="Optional" maxLength={20} className="field num" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="pf-address" className="label">
                Address
              </label>
              <textarea id="pf-address" value={values.address} onChange={(e) => set("address", e.target.value)} rows={2} placeholder="Street, area, landmark" className="field" />
            </div>
            <div>
              <label htmlFor="pf-city" className="label">
                City
              </label>
              <input id="pf-city" value={values.city} onChange={(e) => set("city", e.target.value)} className="field" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pf-state" className="label">
                  State
                </label>
                <input id="pf-state" value={values.state} onChange={(e) => set("state", e.target.value)} className="field" />
              </div>
              <div>
                <label htmlFor="pf-pin" className="label">
                  PIN
                </label>
                <input id="pf-pin" value={values.pincode} onChange={(e) => set("pincode", e.target.value)} className="field num" />
              </div>
            </div>
          </div>

          {values.isCustomer ? (
            <fieldset className="rounded-xl border border-line bg-surface-2/45 px-4 py-3.5">
              <legend className="px-1 text-[0.66rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Customer terms</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pf-cust-limit" className="label">
                    Credit limit (₹)
                  </label>
                  <input id="pf-cust-limit" inputMode="decimal" value={values.customerCreditLimit} onChange={(e) => set("customerCreditLimit", e.target.value.replace(/[^\d.]/g, ""))} className="field num text-right" />
                </div>
                <div>
                  <label htmlFor="pf-cust-days" className="label">
                    Credit days
                  </label>
                  <input id="pf-cust-days" inputMode="numeric" value={values.customerCreditDays} onChange={(e) => set("customerCreditDays", e.target.value.replace(/[^\d]/g, ""))} className="field num text-right" />
                </div>
              </div>
            </fieldset>
          ) : null}

          {values.isDealer ? (
            <fieldset className="rounded-xl border border-line bg-surface-2/45 px-4 py-3.5">
              <legend className="px-1 text-[0.66rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Dealer / wholesale terms</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="pf-firm" className="label">
                    Firm name
                  </label>
                  <input id="pf-firm" value={values.dealerFirmName} onChange={(e) => set("dealerFirmName", e.target.value)} placeholder="e.g. Shreeji Jewellers" className="field" />
                </div>
                <div>
                  <label htmlFor="pf-tier" className="label">
                    Price tier
                  </label>
                  <select id="pf-tier" value={values.dealerPriceTier} onChange={(e) => set("dealerPriceTier", e.target.value as PriceTier)} className="field">
                    {PRICE_TIERS.map((t) => (
                      <option key={t} value={t}>
                        {PRICE_TIER_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="pf-disc" className="label">
                    Trade discount (%)
                  </label>
                  <input id="pf-disc" inputMode="decimal" value={values.dealerDiscountPct} onChange={(e) => set("dealerDiscountPct", e.target.value.replace(/[^\d.]/g, ""))} className="field num text-right" />
                </div>
                <div>
                  <label htmlFor="pf-deal-limit" className="label">
                    Credit limit (₹)
                  </label>
                  <input id="pf-deal-limit" inputMode="decimal" value={values.dealerCreditLimit} onChange={(e) => set("dealerCreditLimit", e.target.value.replace(/[^\d.]/g, ""))} className="field num text-right" />
                </div>
                <div>
                  <label htmlFor="pf-deal-days" className="label">
                    Credit days
                  </label>
                  <input id="pf-deal-days" inputMode="numeric" value={values.dealerCreditDays} onChange={(e) => set("dealerCreditDays", e.target.value.replace(/[^\d]/g, ""))} className="field num text-right" />
                </div>
              </div>
            </fieldset>
          ) : null}

          {values.isSupplier ? (
            <fieldset className="rounded-xl border border-line bg-surface-2/45 px-4 py-3.5">
              <legend className="px-1 text-[0.66rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">Supplier terms</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pf-sup-cat" className="label">
                    Category / speciality
                  </label>
                  <input id="pf-sup-cat" value={values.supplierCategory} onChange={(e) => set("supplierCategory", e.target.value)} placeholder="e.g. Gold casting, Kundan setting" className="field" />
                </div>
                <div>
                  <label htmlFor="pf-sup-terms" className="label">
                    Payment terms (days)
                  </label>
                  <input id="pf-sup-terms" inputMode="numeric" value={values.supplierPaymentTermsDays} onChange={(e) => set("supplierPaymentTermsDays", e.target.value.replace(/[^\d]/g, ""))} className="field num text-right" />
                </div>
              </div>
            </fieldset>
          ) : null}

          <div>
            <label htmlFor="pf-notes" className="label">
              Notes
            </label>
            <textarea id="pf-notes" value={values.notes} onChange={(e) => set("notes", e.target.value)} rows={2} placeholder="Preferences, references, delivery instructions…" className="field" />
          </div>

          {error ? (
            <p role="alert" className="rounded-lg border border-crimson-line bg-crimson-soft/60 px-3 py-2 text-[0.78rem] text-crimson">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" pending={pending} onClick={submit}>
            {pending ? "Saving…" : mode === "edit" ? "Save changes" : "Add party"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
