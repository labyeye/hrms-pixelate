import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, HelpCircle, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Line, LineChart, ResponsiveContainer } from "recharts";
import { StatCard } from "@/components/ui/StatCard";

export const C = { blue: "#024BAB", orange: "#FA731C", green: "#00C48C", yellow: "#FACC15", red: "#EF4444", grey: "#94A3B8" };
export const NA = "Not available";

export const time = (d?: string | Date | null) =>
  d ? new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";
export const dateTime = (d?: string | Date | null) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";
export const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
export const shortMonth = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
export const num = (v?: number | null) => (v == null ? NA : v.toLocaleString("en-IN"));
export const ago = (d?: string | null) => {
  if (!d) return "Never";
  const s = Math.max(0, Math.round((Date.now() - +new Date(d)) / 1000));
  return s < 60 ? "Just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`;
};
export const duration = (sec: number) => {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

/** Small explanation for a technical term; works on hover, keyboard focus and tap. */
export function Tip({ text }: { text: string }) {
  return (
    <button type="button" className="group relative inline-flex align-middle ml-1" aria-label={text}>
      <HelpCircle className="w-3.5 h-3.5 text-muted-foreground" />
      <span className="pointer-events-none absolute z-30 left-1/2 -translate-x-1/2 bottom-full mb-1 w-52 bg-white border-2 border-black px-2 py-1.5 text-xs font-medium normal-case tracking-normal text-left text-black opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity">
        {text}
      </span>
    </button>
  );
}

export interface Metric {
  label: string;
  value: number | string | null | undefined;
  icon: LucideIcon;
  color?: string;
  sub?: string;
  to?: string;
  /** History for the mini chart, oldest first. */
  trend?: number[];
}

export function MetricCard({ label, value, icon, color = C.blue, sub, to, trend }: Metric) {
  const navigate = useNavigate();
  return (
    <div className="relative">
      <StatCard label={label} value={value == null ? <span className="text-sm">{NA}</span> : value} icon={icon} color={color} sub={sub} onClick={to ? () => navigate(to) : undefined} className="w-full h-full" />
      {trend && trend.length > 1 && trend.some(Boolean) && (
        <div className="absolute right-3 top-3 w-16 h-7 pointer-events-none" aria-hidden>
          <ResponsiveContainer>
            <LineChart data={trend.map((v) => ({ v }))}>
              <Line dataKey="v" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export function Metrics({ title, items, note }: { title?: string; items: Metric[]; note?: ReactNode }) {
  return (
    <section>
      {title && <h2 className="font-display font-bold text-lg text-black mb-3">{title}</h2>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {items.map((m) => <MetricCard key={m.label} {...m} />)}
      </div>
      {note && <p className="text-xs text-muted-foreground mt-2">{note}</p>}
    </section>
  );
}

export function Panel({ title, hint, action, children, className = "" }: { title: string; hint?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`nb-rise border-2 border-black bg-white p-5 min-w-0 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <h3 className="font-display font-bold text-base text-black">{title}</h3>
          {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;

export function DataTable({ heads, rows, empty = "Nothing to show yet" }: { heads: ReactNode[]; rows: { key: string; cells: ReactNode[] }[]; empty?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-auto max-h-[28rem]">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-white z-10">
          <tr className="border-b-2 border-black">
            {heads.map((h, i) => <th key={i} className="px-2 py-2 text-left text-xs font-bold text-muted-foreground whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-black/10">
              {r.cells.map((c, i) => <td key={i} className={`px-2 py-2 align-top ${i === 0 ? "font-bold text-black" : ""}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const TONES = { good: C.green, warn: C.yellow, bad: C.red, info: C.blue, off: C.grey };
/** Status is always written out; the square of colour only supports the word. */
export function Pill({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 border-2 border-black bg-white px-2 py-0.5 text-xs font-bold text-black whitespace-nowrap">
      <span className="w-2 h-2 border border-black" style={{ background: TONES[tone] }} />
      {children}
    </span>
  );
}

export function Skeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {Array.from({ length: 8 }, (_, i) => <div key={i} className="h-[76px] border-2 border-black/15 bg-white animate-pulse" />)}
      </div>
      <div className="h-64 border-2 border-black/15 bg-white animate-pulse" />
    </div>
  );
}

/** Loading, error and "showing older data" states around a tab. */
export function Loaded<T>({ q, children }: { q: { data?: { data: T; at: string }; error: Error | null; isPending: boolean; refetch: () => unknown }; children: (d: T) => ReactNode }) {
  const retry = <button onClick={() => q.refetch()} className="border-2 border-black bg-white px-3 py-1.5 text-sm font-bold inline-flex items-center gap-1.5"><RefreshCw className="w-4 h-4" /> Try again</button>;
  if (q.isPending) return <Skeleton />;
  if (!q.data)
    return (
      <div className="border-2 border-black bg-white p-10 text-center space-y-3" role="alert">
        <AlertTriangle className="w-8 h-8 mx-auto text-[#EF4444]" />
        <p className="text-sm font-bold text-black">{q.error?.message || "Could not load this section"}</p>
        {retry}
      </div>
    );
  return (
    <div className="space-y-6">
      {q.error && (
        <div className="border-2 border-black bg-[#FACC15]/20 p-3 flex flex-wrap items-center justify-between gap-2 text-sm font-bold" role="alert">
          Could not refresh. These numbers are from {time(q.data.at)}. {retry}
        </div>
      )}
      {children(q.data.data)}
      <p className="text-xs text-muted-foreground">Last updated {new Date(q.data.at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
    </div>
  );
}
