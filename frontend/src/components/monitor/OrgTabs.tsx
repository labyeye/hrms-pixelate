import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlertTriangle, CalendarCheck, CalendarClock, CalendarDays, CheckCircle2, Clock, DoorOpen, Fingerprint, IndianRupee, KeyRound, LogIn, LogOut, Percent, PlaneTakeoff,
  Radio, RefreshCcw, ScanFace, ShieldAlert, ShieldX, Timer, UserCheck, UserPlus, Users, UserX, Wallet, Wifi, WifiOff, XCircle,
} from "lucide-react";
import { useMonitor } from "@/hooks/useMonitor";
import { NbTooltip } from "@/components/ui/ChartCard";
import { formatCurrency } from "@/lib/utils";
import { ago, C, DataTable, dateTime, duration, Empty, Loaded, Metrics, NA, num, Panel, Pill, shortDay, shortMonth, time, Tip } from "./parts";

const axis = { tick: { fontSize: 11, fontWeight: 600 }, tickLine: false } as const;
const field = "border-2 border-black bg-white px-3 py-2 text-sm font-medium min-w-0";
const day = (date: string) => new Date(date).toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
const SERIES = [["present", "Present", C.green], ["late", "Late", C.yellow], ["half_day", "Half day", C.orange], ["on_leave", "On leave", C.blue], ["absent", "Absent", C.red]] as const;

function StackedDays({ data, label }: { data: any[]; label: (k: string) => string }) {
  if (!data.length) return <Empty>No attendance recorded in this period</Empty>;
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data.map((d) => ({ ...d, label: label(d.key) }))} margin={{ left: -18, right: 8 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" {...axis} />
        <YAxis allowDecimals={false} {...axis} />
        <Tooltip content={<NbTooltip />} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {SERIES.map(([k, name, color]) => <Bar key={k} dataKey={k} name={name} stackId="a" fill={color} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}

function Split({ rows, unit = "" }: { rows: { name: string; value: number }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <Empty>Nothing recorded yet</Empty>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.name} className="text-sm">
          <div className="flex justify-between gap-2 font-medium"><span className="truncate capitalize">{r.name}</span><span className="tabular-nums font-bold">{unit === "₹" ? formatCurrency(r.value) : `${num(r.value)}${unit}`}</span></div>
          <div className="h-2.5 border border-black bg-white mt-1"><div className="h-full bg-[#024BAB] transition-[width] duration-500" style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

// ── 1. Overview ─────────────────────────────────────────────────────────────
export function OverviewTab({ platform }: { platform: boolean }) {
  const q = useMonitor("overview");
  return (
    <Loaded q={q}>
      {(d) => {
        const e = d.employees, t = d.today;
        const attended = (x: any) => x.present + x.late + x.halfDay;
        const yesterday = d.week.at(-2);
        const vs = (now: number, before?: number) => (before ? `${now >= before ? "+" : ""}${Math.round(((now - before) / before) * 100)}% vs yesterday` : undefined);
        const split = [["Present", t.present, C.green], ["Late", t.late, C.yellow], ["Half day", t.halfDay, C.orange], ["On leave", t.onLeave, C.blue], ["Absent", t.absent, C.red], ["Not marked yet", t.notMarked, C.grey]]
          .map(([name, value, fill]) => ({ name, value, fill })).filter((x) => x.value) as { name: string; value: number; fill: string }[];
        return (
          <>
            <Metrics title="Employees" items={[
              { label: "Total employees", value: e.total, icon: Users, to: "/employees" },
              { label: "Active", value: e.active, icon: UserCheck, color: C.green, to: "/employees" },
              { label: "Inactive", value: e.inactive, icon: UserX, color: C.grey, sub: "Inactive, exited or on long leave", to: "/employees" },
              { label: "Online now", value: e.online, icon: Wifi, color: C.orange, sub: "Used NestHR in the last 10 min", to: "/live-metrics?tab=activity" },
              { label: "Working now", value: e.working, icon: Clock, sub: "Checked in, not yet out", to: "/attendance" },
              { label: "New this month", value: e.newThisMonth, icon: UserPlus, color: C.orange, to: "/employees" },
            ]} />
            <Metrics title="Today's attendance" items={[
              { label: "Came in today", value: t.attended, icon: CheckCircle2, color: C.green, sub: vs(t.attended, yesterday && attended(yesterday)) ?? "On time, late and half day", trend: d.week.map(attended), to: "/live-metrics?tab=attendance" },
              { label: "Absent", value: t.absent, icon: XCircle, color: C.red, trend: d.week.map((x: any) => x.absent), sub: t.notMarked ? `${t.notMarked} not marked yet` : undefined, to: "/attendance?status=absent" },
              { label: "Late arrivals", value: t.late, icon: Timer, color: C.yellow, trend: d.week.map((x: any) => x.late), sub: vs(t.late, yesterday?.late), to: "/attendance?status=late" },
              { label: "Left early", value: t.earlyDepartures, icon: LogOut, color: C.orange, to: "/attendance?status=early_leaving" },
              { label: "Checked in now", value: t.checkedIn, icon: LogIn, to: "/attendance" },
              { label: "On leave", value: t.onLeave, icon: CalendarDays, trend: d.week.map((x: any) => x.onLeave), to: "/attendance?status=on_leave" },
              { label: "Attendance rate", value: `${t.rate}%`, icon: Percent, color: C.green, sub: "On time ÷ active, as on the Dashboard", to: "/live-metrics?tab=attendance" },
              { label: "Open alerts", value: d.openAlerts, icon: AlertTriangle, color: d.openAlerts ? C.red : C.grey, to: "/live-metrics?tab=alerts" },
            ]} />
            <div className="grid lg:grid-cols-3 gap-4">
              <Panel title="Today at a glance" hint="Active employees by status">
                {split.length ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <PieChart>
                      <Pie data={split} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} stroke="#000" strokeWidth={2}>{split.map((x) => <Cell key={x.name} fill={x.fill} />)}</Pie>
                      <Tooltip content={<NbTooltip />} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : <Empty>No active employees yet</Empty>}
              </Panel>
              <Panel title="Arrivals and departures today" hint="Punches per hour, IST" className="lg:col-span-2">
                <ResponsiveContainer width="100%" height={260}>
                  <AreaChart data={d.hours.map((h: any) => ({ ...h, label: `${h.hour}:00` }))} margin={{ left: -18, right: 8 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="label" interval={2} {...axis} /><YAxis allowDecimals={false} {...axis} />
                    <Tooltip content={<NbTooltip />} /><Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area dataKey="in" name="Check-ins" stroke={C.green} fill={C.green} fillOpacity={0.2} strokeWidth={2} />
                    <Area dataKey="out" name="Check-outs" stroke={C.orange} fill={C.orange} fillOpacity={0.2} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </Panel>
            </div>
            <Panel title="Last 7 days"><StackedDays data={d.week.map((x: any) => ({ ...x, key: x.date, half_day: x.halfDay, on_leave: x.onLeave }))} label={day} /></Panel>
            <Panel title="System">
              <div className="flex flex-wrap gap-2">
                <Pill tone="good">NestHR server: operational</Pill>
                <Pill tone={d.service.database === "operational" ? "good" : "bad"}>Database: {d.service.database}</Pill>
              </div>
              {platform ? <PlatformSummary /> : null}
            </Panel>
          </>
        );
      }}
    </Loaded>
  );
}
function PlatformSummary() {
  const q = useMonitor("platform", undefined, 15);
  const d = q.data?.data;
  if (!d) return <p className="text-sm text-muted-foreground mt-3">{q.error ? q.error.message : "Loading server numbers…"}</p>;
  const series = d.minutes;
  return (
    <div className="mt-4">
      <Metrics items={[
        { label: "Requests per minute", value: d.api.rpm, icon: Radio, trend: series.map((m: any) => m.requests), sub: "Average of 5 min", to: "/live-metrics?tab=api" },
        { label: "Average response", value: d.api.hour.avgMs == null ? null : `${d.api.hour.avgMs} ms`, icon: Timer, color: C.orange, trend: series.map((m: any) => m.avgMs), to: "/live-metrics?tab=api" },
        { label: "Failed requests", value: d.api.hour.c5, icon: XCircle, color: d.api.hour.c5 ? C.red : C.green, sub: "Server errors, last hour", to: "/live-metrics?tab=api" },
        { label: "Live connections", value: d.sockets, icon: Wifi, color: C.green, sub: "Socket.IO", to: "/live-metrics?tab=performance" },
        { label: "Server uptime", value: duration(d.server.processUptimeSec), icon: Clock, to: "/live-metrics?tab=performance" },
      ]} note="Whole platform, all organisations. Only platform administrators see this." />
    </div>
  );
}

// ── 2. Employee activity ────────────────────────────────────────────────────
const KINDS: Record<string, string> = {
  login: "Signed in", logout: "Signed out", check_in: "Checked in", check_out: "Checked out", attendance_edit: "Attendance edited", correction: "Correction request",
  leave_applied: "Applied for leave", leave_approved: "Leave approved", leave_rejected: "Leave rejected", leave_cancelled: "Leave cancelled", profile: "Profile updated",
  employee_new: "Employee added", employee_status: "Status changed", payroll: "Payroll", admin: "Admin action",
};
const toneOf = (s?: string) => (!s ? "off" : /reject|fail|absent/.test(s) ? "bad" : /pending|late|half/.test(s) ? "warn" : "good") as "off" | "bad" | "warn" | "good";
export function ActivityTab() {
  const [f, setF] = useState({ q: "", kind: "", department: "", status: "", date: "" });
  const [text, setText] = useState("");
  const [page, setPage] = useState(1);
  const set = (k: string, v: string) => { setF((x) => ({ ...x, [k]: v })); setPage(1); };
  useEffect(() => { const t = setTimeout(() => { setF((x) => ({ ...x, q: text })); setPage(1); }, 300); return () => clearTimeout(t); }, [text]);
  const depts = useMonitor<string[]>("departments").data?.data ?? [];
  const q = useMonitor<any[]>("activity", Object.fromEntries(Object.entries({ ...f, page: String(page) }).filter(([, v]) => v)));
  const statuses: string[] = q.data?.statuses ?? [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <input className={`${field} col-span-2 lg:col-span-1`} placeholder="Name or employee ID" aria-label="Name or employee ID" value={text} onChange={(e) => setText(e.target.value)} />
        <select className={field} aria-label="Activity" value={f.kind} onChange={(e) => set("kind", e.target.value)}><option value="">All activity</option>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className={field} aria-label="Department" value={f.department} onChange={(e) => set("department", e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d}>{d}</option>)}</select>
        <select className={field} aria-label="Status" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">Any status</option>{statuses.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}</select>
        <input className={field} type="date" aria-label="Date" value={f.date} onChange={(e) => set("date", e.target.value)} />
      </div>
      <Loaded q={q as any}>
        {(rows: any[]) => (
          <Panel title={f.date ? `Activity on ${shortDay(f.date)}` : "Today, as it happens"} hint={`${num(q.data?.total)} events`}>
            {rows.length === 0 ? <Empty>No activity matches these filters</Empty> : (
              <ul className="divide-y divide-black/10">
                {rows.map((e) => {
                  const img = e.employee && q.data?.avatars?.[e.employee];
                  return (
                    <li key={e.id} className="py-3 flex items-center gap-3">
                      {img ? <img src={img} alt="" className="w-9 h-9 object-cover border-2 border-black shrink-0" /> : <span className="w-9 h-9 border-2 border-black bg-[#024BAB] text-white text-sm font-bold flex items-center justify-center shrink-0">{(e.name || "?")[0].toUpperCase()}</span>}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-black"><span className="font-bold">{e.name}</span> · {KINDS[e.kind] ?? e.kind}{e.detail && <span className="text-muted-foreground"> · {e.detail}</span>}</p>
                        <p className="text-xs text-muted-foreground truncate">{[e.code, e.department, e.source, e.by && e.by !== e.name && `by ${e.by}`].filter(Boolean).join(" · ")}</p>
                      </div>
                      {e.status && <span className="hidden sm:block"><Pill tone={toneOf(e.status)}>{e.status.replace(/_/g, " ")}</Pill></span>}
                      <time className="text-xs font-bold tabular-nums shrink-0" dateTime={e.at}>{time(e.at)}</time>
                    </li>
                  );
                })}
              </ul>
            )}
            {(q.data?.pages ?? 1) > 1 && (
              <div className="flex items-center justify-end gap-2 pt-3 text-sm font-bold">
                <button className={field} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                {page} of {q.data?.pages}
                <button className={field} disabled={page >= (q.data?.pages ?? 1)} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            )}
          </Panel>
        )}
      </Loaded>
    </div>
  );
}

// ── 3. Attendance ───────────────────────────────────────────────────────────
const clock = (m?: number | null) => (m == null ? "—" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`);
export function AttendanceTab() {
  const q = useMonitor("attendance");
  const [span, setSpan] = useState<"daily" | "weekly" | "monthly">("daily");
  return (
    <Loaded q={q}>
      {(d) => {
        const t = d.today;
        return (
          <>
            <Metrics items={[
              { label: "Attendance rate", value: `${t.rate}%`, icon: Percent, color: C.green, sub: "On time ÷ active employees" },
              { label: "Came in", value: t.attended, icon: UserCheck, color: C.green, sub: `${t.present} on time, ${t.halfDay} half day`, to: "/attendance?status=present" },
              { label: "Absent", value: t.absent, icon: UserX, color: C.red, to: "/attendance?status=absent" },
              { label: "Late", value: t.late, icon: Timer, color: C.yellow, to: "/attendance?status=late" },
              { label: "Left early", value: t.early, icon: LogOut, color: C.orange, to: "/attendance?status=early_leaving" },
              { label: "Not checked out yet", value: t.checkedIn, icon: DoorOpen, sub: `${t.checkedOut} have left`, to: "/attendance" },
              { label: "Incomplete days", value: t.incomplete, icon: AlertTriangle, color: t.incomplete ? C.red : C.grey, sub: "No check-out, last 7 days" },
              { label: "On leave", value: t.onLeave, icon: CalendarDays, to: "/attendance?status=on_leave" },
            ]} />
            <Panel title="Attendance trend" action={
              <div className="inline-flex border-2 border-black">{(["daily", "weekly", "monthly"] as const).map((s) => <button key={s} aria-pressed={span === s} onClick={() => setSpan(s)} className={`px-3 py-1.5 text-xs font-bold capitalize ${span === s ? "bg-[#024BAB] text-white" : "bg-white"}`}>{s}</button>)}</div>
            }>
              <StackedDays data={d[span]} label={span === "monthly" ? shortMonth : shortDay} />
              {span === "weekly" && <p className="text-xs text-muted-foreground">Each bar is the week starting on that Monday.</p>}
            </Panel>
            <div className="grid lg:grid-cols-2 gap-4">
              <Panel title="First in, last out" hint="Last 14 days, IST">
                {d.clocks.length ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <LineChart data={d.clocks.map((c: any) => ({ ...c, label: shortDay(c.day) }))} margin={{ left: -6, right: 8 }}>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" {...axis} /><YAxis domain={["dataMin - 30", "dataMax + 30"]} tickFormatter={clock} {...axis} />
                      <Tooltip formatter={(v: number) => clock(v)} contentStyle={{ border: "2px solid #000", borderRadius: 0, fontSize: 12 }} /><Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line dataKey="first" name="First check-in" stroke={C.green} strokeWidth={2} dot={false} />
                      <Line dataKey="avgIn" name="Average check-in" stroke={C.blue} strokeWidth={2} dot={false} strokeDasharray="4 3" />
                      <Line dataKey="last" name="Last check-out" stroke={C.orange} strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                ) : <Empty>No check-ins in the last 14 days</Empty>}
              </Panel>
              <Panel title="How people marked in today"><Split rows={d.methods} /></Panel>
            </div>
            <Panel title="Departments today" hint="Branch-wise attendance is not available: employees have no branch in NestHR.">
              <DataTable heads={["Department", "Came in", "Late", "Absent", "On leave", "Share"]} rows={d.departments.map((x: any) => ({ key: x.department, cells: [x.department, `${x.attended} of ${x.active}`, x.late, x.absent, x.onLeave, `${x.rate ?? 0}%`] }))} />
            </Panel>
            <div className="grid lg:grid-cols-2 gap-4">
              <Panel title="Punches as they happen">
                <DataTable empty="No punches yet today" heads={["Employee", "Department", "Event", "Through", "Time"]} rows={d.punches.map((x: any) => ({ key: x.id, cells: [x.name, x.department, <Pill tone={x.kind === "check_in" ? "good" : "warn"}>{x.kind === "check_in" ? "In" : "Out"}</Pill>, x.source ?? "—", time(x.at)] }))} />
              </Panel>
              <Panel title="Never checked out" hint="Last 7 days. Correct these before payroll.">
                <DataTable empty="Every day is complete" heads={["Employee", "Department", "Day", "Checked in"]} rows={d.incomplete.map((x: any) => ({ key: x.id, cells: [x.name, x.department, shortDay(x.day), time(x.checkIn)] }))} />
              </Panel>
            </div>
          </>
        );
      }}
    </Loaded>
  );
}

// ── 4. Devices ──────────────────────────────────────────────────────────────
const CONNECTION: Record<string, [any, string]> = { online: ["good", "Online"], offline: ["bad", "Offline"], never: ["off", "Never connected"], no_heartbeat: ["info", "No heartbeat"] };
const SYNC: Record<string, [any, string]> = { ok: ["good", "Syncing"], stale: ["warn", "No recent punches"], error: ["bad", "Sync failed"], none: ["off", "No punches yet"], not_tracked: ["off", "Not tracked"] };
export function DevicesTab() {
  const q = useMonitor("devices");
  return (
    <Loaded q={q}>
      {(d) => {
        const t = d.totals;
        return (
          <>
            <Metrics items={[
              { label: "Registered devices", value: t.registered, icon: Fingerprint, to: "/biometric" },
              { label: "Online", value: t.online, icon: Wifi, color: C.green, sub: `Seen in the last ${d.thresholds.deviceOfflineMin} min` },
              { label: "Offline", value: t.offline, icon: WifiOff, color: t.offline ? C.red : C.grey },
              { label: "Need attention", value: t.issues, icon: AlertTriangle, color: t.issues ? C.yellow : C.grey, sub: "Never connected or not syncing" },
              { label: "Last punch received", value: t.lastSync ? ago(t.lastSync) : "Never", icon: RefreshCcw },
              { label: "Punches received", value: t.events, icon: Radio, color: C.green, sub: "Last 30 days" },
              { label: "Failed punches", value: t.failed, icon: XCircle, color: t.failed ? C.red : C.grey, sub: "Unknown person or not saved" },
              { label: "Sync errors", value: t.errors, icon: ShieldX, color: t.errors ? C.red : C.grey, sub: "Last 30 days" },
              { label: "Face check-ins today", value: t.face, icon: ScanFace, color: C.orange },
              { label: "Fingerprint check-ins today", value: t.fingerprint, icon: Fingerprint },
              { label: "Pending punches", value: t.pending, icon: Clock, color: C.grey, sub: "Devices do not report this" },
            ]} />
            <Panel title="Devices" hint={<>Online means the device is talking to NestHR. Syncing means its punches are arriving. A device can be one without the other.</>}>
              <DataTable empty="No devices registered. Add one on the Biometric page."
                heads={["Device", "Serial number", "Location", <>Connection<Tip text="Machines check in every few seconds. Tablets and kiosks only contact NestHR when someone punches, so they have no heartbeat." /></>, "Attendance sync", "Last contact", "Last punch", "Received", "Failed", <>Commands<Tip text="Instructions, such as a new employee, waiting for the device to collect them." /></>, "Error"]}
                rows={d.devices.map((x: any) => ({ key: x.id, cells: [
                  <span>{x.name}<span className="block text-xs font-normal text-muted-foreground">{x.model ?? x.link}</span></span>, x.serial ?? "—", x.location ?? "—",
                  <Pill tone={CONNECTION[x.connection][0]}>{CONNECTION[x.connection][1]}</Pill>, <Pill tone={SYNC[x.sync][0]}>{SYNC[x.sync][1]}</Pill>,
                  <span title={dateTime(x.lastSeenAt)}>{ago(x.lastSeenAt)}</span>, <span title={dateTime(x.lastPunchAt)}>{x.sync === "not_tracked" ? "—" : ago(x.lastPunchAt)}</span>,
                  x.events == null ? "—" : num(x.events), x.failed == null ? "—" : num(x.failed), x.commandsWaiting == null ? "—" : `${x.commandsWaiting} waiting${x.commandsFailed ? `, ${x.commandsFailed} failed` : ""}`,
                  x.error ? <span className="text-[#B91C1C]">{x.error.message}<span className="block text-xs">{dateTime(x.error.at)}</span></span> : "None",
                ] }))} />
            </Panel>
            <Panel title="Device messages" hint="Latest contact from ADMS machines (/iclock)">
              <DataTable empty="No machine has contacted NestHR in the last 30 days" heads={["Message", "Serial number", "Result", "Time"]} rows={d.recent.map((x: any) => ({ key: x.id, cells: [x.summary ?? x.event, x.serial, <Pill tone={x.status === "ok" ? "good" : x.status === "warn" ? "warn" : "bad"}>{x.status === "ok" ? "OK" : x.status === "warn" ? "Warning" : "Error"}</Pill>, dateTime(x.at)] }))} />
            </Panel>
          </>
        );
      }}
    </Loaded>
  );
}

// ── 5. Leave ────────────────────────────────────────────────────────────────
export function LeaveTab() {
  const q = useMonitor("leave");
  const cells = (x: any) => [x.name, x.department, <span className="capitalize">{x.type.replace(/_/g, " ")}</span>, x.from === x.to ? shortDay(x.from) : `${shortDay(x.from)} to ${shortDay(x.to)}`, x.days];
  return (
    <Loaded q={q}>
      {(d) => {
        const t = d.totals;
        const h = t.avgApprovalHours;
        return (
          <>
            <Metrics items={[
              { label: "Waiting for approval", value: t.pending, icon: CalendarClock, color: t.pending ? C.yellow : C.grey, to: "/leave?status=pending" },
              { label: "Approved this year", value: t.approved, icon: CalendarCheck, color: C.green, to: "/leave?status=approved" },
              { label: "Rejected this year", value: t.rejected, icon: XCircle, color: C.red, to: "/leave?status=rejected" },
              { label: "On leave today", value: t.onLeave, icon: CalendarDays },
              { label: "Upcoming", value: t.upcoming, icon: PlaneTakeoff, color: C.orange, sub: "Next 30 days" },
              { label: "Average approval time", value: h == null ? null : h < 48 ? `${h} h` : `${(h / 24).toFixed(1)} days`, icon: Timer, sub: "Last 6 months" },
            ]} />
            <div className="grid lg:grid-cols-3 gap-4">
              <Panel title="Requests per month" className="lg:col-span-1">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={d.trend.map((x: any) => ({ ...x, label: shortMonth(x.month) }))} margin={{ left: -22 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" /><XAxis dataKey="label" {...axis} /><YAxis allowDecimals={false} {...axis} /><Tooltip content={<NbTooltip />} /><Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="approved" name="Approved" stackId="a" fill={C.green} /><Bar dataKey="rejected" name="Rejected" stackId="a" fill={C.red} /><Bar dataKey="pending" name="Waiting" stackId="a" fill={C.yellow} />
                  </BarChart>
                </ResponsiveContainer>
              </Panel>
              <Panel title="By leave type" hint="Approved days this year"><Split rows={d.types.map((x: any) => ({ name: x.name, value: x.days }))} unit=" d" /></Panel>
              <Panel title="By department" hint="Approved days this year"><Split rows={d.departments.map((x: any) => ({ name: x.name, value: x.days }))} unit=" d" /></Panel>
            </div>
            <Panel title="Latest requests and decisions" action={<Link to="/leave" className="text-sm font-bold underline">Open Leave</Link>}>
              <DataTable heads={["Employee", "Department", "Type", "Dates", "Days", "Status", "Updated"]} rows={d.recent.map((x: any) => ({ key: x.id, cells: [...cells(x), <Pill tone={toneOf(x.status)}>{x.status}</Pill>, dateTime(x.at)] }))} />
            </Panel>
            <div className="grid lg:grid-cols-2 gap-4">
              <Panel title="On leave today"><DataTable empty="Nobody is on leave today" heads={["Employee", "Department", "Type", "Dates", "Days"]} rows={d.onLeave.map((x: any) => ({ key: x.id, cells: cells(x) }))} /></Panel>
              <Panel title="Coming up"><DataTable empty="No approved leave in the next 30 days" heads={["Employee", "Department", "Type", "Dates", "Days"]} rows={d.upcoming.map((x: any) => ({ key: x.id, cells: cells(x) }))} /></Panel>
            </div>
          </>
        );
      }}
    </Loaded>
  );
}

// ── 6. Payroll ──────────────────────────────────────────────────────────────
const RUN: Record<string, string> = { not_started: "Not started", draft: "Draft", processed: "Processed, not paid", partly_paid: "Partly paid", paid: "Paid" };
export function PayrollTab() {
  const q = useMonitor("payroll");
  const month = (p: { month: number; year: number }) => shortMonth(`${p.year}-${String(p.month).padStart(2, "0")}`);
  return (
    <Loaded q={q}>
      {(d) => (
        <>
          <Metrics title={d.period ? `Latest payroll: ${month(d.period)}` : "Payroll"} items={[
            { label: "Total payroll", value: formatCurrency(d.net), icon: IndianRupee, color: C.green, trend: d.trend.map((x: any) => x.net), to: "/payroll" },
            { label: "Status", value: RUN[d.state], icon: CheckCircle2, to: "/payroll" },
            { label: "Employees included", value: d.included, icon: Users, sub: `${d.active} active now` },
            { label: "Not included", value: d.missing, icon: UserX, color: d.missing ? C.yellow : C.grey, sub: "Active, without a payslip" },
            { label: "Salaries to pay", value: d.unpaid.n, icon: Wallet, color: d.unpaid.n ? C.orange : C.grey, sub: formatCurrency(d.unpaid.net), to: "/payroll" },
            { label: "Salaries paid", value: d.paid.n, icon: CheckCircle2, color: C.green, sub: formatCurrency(d.paid.net) },
            { label: "Successful runs", value: d.runs.ok, icon: RefreshCcw, color: C.green, sub: "Last 6 months" },
            { label: "Failed runs", value: d.runs.failed, icon: XCircle, color: d.runs.failed ? C.red : C.grey, sub: "Last 6 months" },
          ]} note="Payroll runs are counted from the day this page was added." />
          <div className="grid lg:grid-cols-3 gap-4">
            <Panel title="Net payroll by month" className="lg:col-span-2">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={d.trend.map((x: any) => ({ label: month(x), net: x.net }))} margin={{ left: 6 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" /><XAxis dataKey="label" {...axis} /><YAxis tickFormatter={(v) => (v >= 1e5 ? `${(v / 1e5).toFixed(1)}L` : `${Math.round(v / 1000)}k`)} {...axis} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={{ border: "2px solid #000", borderRadius: 0, fontSize: 12 }} /><Bar dataKey="net" name="Net pay" fill={C.blue} />
                </BarChart>
              </ResponsiveContainer>
            </Panel>
            <Panel title="By department"><Split rows={d.departments.map((x: any) => ({ name: x.name, value: x.net }))} unit="₹" /></Panel>
          </div>
          <Panel title="Payroll activity"><DataTable empty="No payroll activity recorded yet" heads={["Action", "For", "By", "Time"]} rows={d.recent.map((x: any) => ({ key: x.id, cells: [x.action.replace("payroll.", "").replace(/_/g, " ").replace(/^./, (c: string) => c.toUpperCase()), x.month ? month(x) : "—", x.by ?? "—", dateTime(x.at)] }))} /></Panel>
        </>
      )}
    </Loaded>
  );
}

// ── 9. Security ─────────────────────────────────────────────────────────────
export function SecurityTab() {
  const q = useMonitor("security");
  const [text, setText] = useState("");
  const [f, setF] = useState({ q: "", startDate: "", endDate: "", page: 1 });
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, q: text, page: 1 })), 300); return () => clearTimeout(t); }, [text]);
  const logs = useMonitor<any[]>("audit", Object.fromEntries(Object.entries({
    q: f.q, startDate: f.startDate && `${f.startDate}T00:00:00+05:30`, endDate: f.endDate && `${f.endDate}T23:59:59+05:30`, page: String(f.page), limit: "20",
  }).filter(([, v]) => v)));
  const pair = (x: { week: number; day: number }) => `${x.day} in the last 24 h`;
  return (
    <Loaded q={q}>
      {(d) => {
        const t = d.totals;
        const card = (label: string, x: any, icon: any, alarming = false) => ({ label, value: x.week, icon, color: alarming && x.week ? C.red : C.blue, sub: pair(x) });
        return (
          <>
            <Metrics title="Last 7 days" items={[
              card("Failed sign-ins", t.failedLogins, KeyRound, true), card("Accounts locked", t.lockouts, ShieldX, true),
              { label: "Suspicious sign-in alerts", value: t.suspicious, icon: ShieldAlert, color: t.suspicious ? C.red : C.grey, to: "/live-metrics?tab=alerts" },
              card("Access refused", t.forbidden, ShieldX, true), { label: "On several devices", value: t.multiSession, icon: Users, color: C.orange, sub: "People, last 24 h" },
              card("Admin changes", t.admin, CheckCircle2), card("Attendance edits", t.attendanceEdits, Clock), card("Payroll changes", t.payrollEdits, IndianRupee), card("Employee record changes", t.employeeEdits, UserCheck), card("Role changes", t.roleChanges, ShieldAlert),
            ]} note="Failed sign-ins, refused access, payroll and role changes are recorded from the day this page was added." />
            <div className="grid lg:grid-cols-2 gap-4">
              <Panel title="Accounts with failed sign-ins"><DataTable empty="No failed sign-ins in the last 7 days" heads={["Account", "Failures", "Addresses", "Last"]} rows={d.failed.map((x: any) => ({ key: x.id, cells: [<span>{x.name ?? x.email}<span className="block text-xs font-normal text-muted-foreground">{x.email}</span></span>, x.n, x.addresses, dateTime(x.last)] }))} /></Panel>
              <Panel title="Signed in on several devices"><DataTable empty="Nobody used more than one device today" heads={["Person", "Sessions", "Devices", "Last active"]} rows={d.sessions.map((x: any) => ({ key: x.id, cells: [x.name ?? x.email, x.n, x.devices.join(", "), dateTime(x.last)] }))} /></Panel>
            </div>
            <Panel title="Audit log" hint={logs.data ? `${num(logs.data.total)} records` : undefined} action={
              <div className="flex flex-wrap gap-2">
                <input className={field} placeholder="User, action, record or IP" aria-label="Search the audit log" value={text} onChange={(e) => setText(e.target.value)} />
                <input className={field} type="date" aria-label="From" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value, page: 1 })} />
                <input className={field} type="date" aria-label="To" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value, page: 1 })} />
              </div>
            }>
              {logs.error ? <Empty>{logs.error.message}</Empty> : (
                <DataTable empty={logs.isPending ? "Loading…" : "No records match"} heads={["User", "Action", "Record", "IP address", "Time"]} rows={(logs.data?.data ?? []).map((x: any) => ({ key: x._id, cells: [
                  x.userName ?? x.user?.name ?? x.userEmail ?? "—", x.action.replace(/[._]/g, " "),
                  [x.entity, x.details?.employeeName ?? x.details?.name ?? x.details?.route].filter(Boolean).join(": ") + (x.details?.from && x.details?.to ? ` (${x.details.from} to ${x.details.to})` : ""), x.ip || NA, dateTime(x.createdAt)] }))} />
              )}
              {(logs.data?.pages ?? 1) > 1 && <div className="flex items-center justify-end gap-2 pt-3 text-sm font-bold"><button className={field} disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>Previous</button>{f.page} of {logs.data?.pages}<button className={field} disabled={f.page >= (logs.data?.pages ?? 1)} onClick={() => setF({ ...f, page: f.page + 1 })}>Next</button></div>}
            </Panel>
          </>
        );
      }}
    </Loaded>
  );
}
