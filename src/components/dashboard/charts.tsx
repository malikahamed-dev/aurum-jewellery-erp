"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatINR } from "@/lib/utils";

export interface TrendPoint {
  label: string;
  full: string;
  retail: number;
  wholesale: number;
}

function compactINR(n: number) {
  if (n >= 1_00_00_000) return `₹${(n / 1_00_00_000).toFixed(1)}Cr`;
  if (n >= 1_00_000) return `₹${(n / 1_00_000).toFixed(1)}L`;
  if (n >= 1_000) return `₹${Math.round(n / 1_000)}K`;
  return `₹${n}`;
}

export function SalesTrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 6, left: -8, bottom: 0 }}>
          <defs>
            <linearGradient id="gradRetail" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6c1f2c" stopOpacity={0.34} />
              <stop offset="100%" stopColor="#6c1f2c" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="gradWholesale" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#b38a4a" stopOpacity={0.4} />
              <stop offset="100%" stopColor="#b38a4a" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#e4dac9" strokeDasharray="3 5" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#8a7a6c" }}
            interval="preserveStartEnd"
            minTickGap={18}
            dy={6}
          />
          <YAxis
            tickFormatter={(v: number) => compactINR(v)}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#8a7a6c" }}
            width={54}
          />
          <Tooltip
            cursor={{ stroke: "#cfc1aa", strokeWidth: 1, strokeDasharray: "4 4" }}
            contentStyle={{
              background: "#fbf8f2",
              border: "1px solid #cfc1aa",
              borderRadius: 12,
              boxShadow: "0 18px 38px -22px rgba(34,25,22,.45)",
              fontSize: 12,
              padding: "10px 12px",
            }}
            labelFormatter={(_label: unknown, payload: ReadonlyArray<{ payload?: { full?: string } }>) =>
              payload?.[0]?.payload?.full ?? ""
            }
            formatter={(value: unknown, name: unknown) => [
              formatINR(Number(value), { decimals: 0 }),
              name === "retail" ? "Retail" : "Wholesale",
            ]}
          />
          <Area type="monotone" dataKey="retail" stackId="1" stroke="#6c1f2c" strokeWidth={2} fill="url(#gradRetail)" activeDot={{ r: 4, strokeWidth: 2, stroke: "#fbf8f2" }} />
          <Area type="monotone" dataKey="wholesale" stackId="1" stroke="#b38a4a" strokeWidth={2} fill="url(#gradWholesale)" activeDot={{ r: 4, strokeWidth: 2, stroke: "#fbf8f2" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface MixSlice {
  name: string;
  value: number;
}

const MIX_COLORS = ["#6c1f2c", "#b38a4a", "#2f6249", "#3a556a", "#96601a", "#5a4770", "#8a7a6c"];

export function CategoryMixChart({ data }: { data: MixSlice[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative h-[186px] w-[186px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={86} paddingAngle={2} stroke="none">
              {data.map((entry, i) => (
                <Cell key={entry.name} fill={MIX_COLORS[i % MIX_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                background: "#fbf8f2",
                border: "1px solid #cfc1aa",
                borderRadius: 12,
                fontSize: 12,
              }}
              formatter={(value, name) => [formatINR(Number(value), { decimals: 0 }), name]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-ink-mute">30 days</span>
          <span className="num font-display text-[1.15rem] font-medium text-ink">{formatINR(total, { compact: true, decimals: 0 })}</span>
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-2.5">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2.5 text-[0.8rem]">
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: MIX_COLORS[i % MIX_COLORS.length] }} />
            <span className="min-w-0 flex-1 truncate text-ink-soft">{d.name}</span>
            <span className="num font-semibold text-ink">{total ? ((d.value / total) * 100).toFixed(0) : 0}%</span>
          </li>
        ))}
        {!data.length ? <li className="text-[0.8rem] text-ink-mute">No sales in this period.</li> : null}
      </ul>
    </div>
  );
}
