"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from "@/components/ui/dialog";
import { publishRateAction } from "@/app/actions/settings";

const PRESETS: Array<{ metalType: "GOLD" | "SILVER" | "PLATINUM"; purity: string; fineness: string; label: string }> = [
  { metalType: "GOLD", purity: "24K", fineness: "999", label: "Gold 24K · 999" },
  { metalType: "GOLD", purity: "22K", fineness: "916", label: "Gold 22K · 916" },
  { metalType: "GOLD", purity: "18K", fineness: "750", label: "Gold 18K · 750" },
  { metalType: "GOLD", purity: "14K", fineness: "585", label: "Gold 14K · 585" },
  { metalType: "SILVER", purity: "925", fineness: "925", label: "Silver 925 · Sterling" },
  { metalType: "SILVER", purity: "999", fineness: "999", label: "Silver 999 · Fine" },
  { metalType: "PLATINUM", purity: "950", fineness: "950", label: "Platinum 950" },
];

export function PublishRateDialog({ triggerLabel = "Publish new rate" }: { triggerLabel?: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [metalType, setMetalType] = React.useState<"GOLD" | "SILVER" | "PLATINUM">("GOLD");
  const [purity, setPurity] = React.useState("22K");
  const [fineness, setFineness] = React.useState("916");
  const [ratePerGram, setRatePerGram] = React.useState("");
  const [source, setSource] = React.useState("Manual");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setRatePerGram("");
  }, [open]);

  const applyPreset = (label: string) => {
    const p = PRESETS.find((x) => x.label === label);
    if (!p) return;
    setMetalType(p.metalType);
    setPurity(p.purity);
    setFineness(p.fineness);
  };

  const submit = () => {
    setError(null);
    if (!ratePerGram.trim() || Number(ratePerGram) <= 0) {
      setError("Enter a rate per gram greater than zero.");
      return;
    }
    startTransition(async () => {
      const res = await publishRateAction({
        metalType,
        purity,
        fineness: Number(fineness),
        ratePerGram,
        source,
        effectiveFrom: null,
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`${res.data.label} published at ₹${res.data.ratePerGram}/g. New bills will use this rate.`);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary" size="md">
          <Plus /> {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader
          eyebrow="Daily rate card"
          title="Publish a metal rate"
          description="Rates are append-only — publishing never rewrites history. The latest effective rate for each metal and purity is used to price new sales, and every invoice keeps its own rate snapshot."
        />
        <DialogBody className="space-y-4">
          <div>
            <label htmlFor="pr-preset" className="label">
              Quick preset
            </label>
            <select
              id="pr-preset"
              className="field"
              value={PRESETS.find((p) => p.metalType === metalType && p.purity === purity && p.fineness === fineness)?.label ?? ""}
              onChange={(e) => applyPreset(e.target.value)}
            >
              <option value="">Custom purity</option>
              {PRESETS.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="pr-metal" className="label">
                Metal
              </label>
              <select id="pr-metal" value={metalType} onChange={(e) => setMetalType(e.target.value as typeof metalType)} className="field">
                <option value="GOLD">Gold</option>
                <option value="SILVER">Silver</option>
                <option value="PLATINUM">Platinum</option>
              </select>
            </div>
            <div>
              <label htmlFor="pr-purity" className="label">
                Purity label
              </label>
              <input id="pr-purity" value={purity} onChange={(e) => setPurity(e.target.value)} placeholder="22K" className="field" />
            </div>
            <div>
              <label htmlFor="pr-fineness" className="label">
                Fineness
              </label>
              <input
                id="pr-fineness"
                inputMode="numeric"
                value={fineness}
                onChange={(e) => setFineness(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="916"
                className="field num text-right"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1.3fr_1fr]">
            <div>
              <label htmlFor="pr-rate" className="label">
                Rate per gram (₹) <span className="text-oxblood">*</span>
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[0.8rem] text-ink-mute">₹</span>
                <input
                  id="pr-rate"
                  inputMode="decimal"
                  value={ratePerGram}
                  onChange={(e) => setRatePerGram(e.target.value.replace(/[^\d.]/g, ""))}
                  placeholder="6,842.00"
                  className="field num !pl-7 text-right"
                  autoFocus
                />
              </div>
            </div>
            <div>
              <label htmlFor="pr-source" className="label">
                Source
              </label>
              <input id="pr-source" value={source} onChange={(e) => setSource(e.target.value)} placeholder="MCX, IBJA, Manual…" className="field" />
            </div>
          </div>
          <div className="flex items-start gap-2.5 rounded-xl border border-brass-line bg-brass-soft/40 px-3.5 py-2.5 text-[0.72rem] leading-relaxed text-ink-soft">
            <TrendingUp className="mt-0.5 size-3.5 shrink-0 text-brass-deep" />
            <span>Effective immediately. Already-issued invoices, wholesale orders and purchase orders keep the rates they were agreed at.</span>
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
            {pending ? "Publishing…" : "Publish rate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
