import { Area, Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDown, ArrowUp, Clock, Cpu, Database, Gauge, HardDrive, MemoryStick, Radio, Timer, Wifi, XCircle } from "lucide-react";
import { useMonitor } from "@/hooks/useMonitor";
import { NbTooltip } from "@/components/ui/ChartCard";
import { C, DataTable, dateTime, duration, Empty, Loaded, Metrics, NA, num, Panel, Pill, time, Tip } from "./parts";

const STATE: Record<string, [any, string]> = { operational: ["good", "Operational"], degraded: ["warn", "Degraded"], down: ["bad", "Down"], not_configured: ["off", "Not configured"] };
const axis = { tick: { fontSize: 11, fontWeight: 600 }, tickLine: false } as const;
const ms = (v?: number | null) => (v == null ? "—" : `${num(v)} ms`);

function Traffic({ rows, label }: { rows: any[]; label: (at: string) => string }) {
  if (!rows.length) return <Empty>No requests recorded yet</Empty>;
  return (
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={rows.map((r) => ({ ...r, label: label(r.at) }))} margin={{ left: -10, right: -10 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" minTickGap={24} {...axis} /><YAxis yAxisId="n" allowDecimals={false} {...axis} /><YAxis yAxisId="ms" orientation="right" {...axis} />
        <Tooltip content={<NbTooltip />} />
        <Bar yAxisId="n" dataKey="requests" name="Requests" fill={C.blue} /><Bar yAxisId="n" dataKey="errors" name="Server errors" fill={C.red} />
        <Area yAxisId="ms" dataKey="avgMs" name="Average ms" stroke={C.orange} fill="none" strokeWidth={2} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

// ── 7. Application performance ──────────────────────────────────────────────
export function PerformanceTab() {
  const q = useMonitor("platform", undefined, 10);
  return (
    <Loaded q={q}>
      {(d) => {
        const s = d.server;
        const hot = (v: number, limit: number) => (v >= limit ? C.red : C.green);
        return (
          <>
            <Panel title="Services" hint="Whole platform, all organisations. Only platform administrators see this page.">
              <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {d.services.map((x: any) => <li key={x.name} className="border-2 border-black p-3 flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-sm font-bold">{x.name}</p><p className="text-xs text-muted-foreground">{x.note}</p></div><Pill tone={STATE[x.state][0]}>{STATE[x.state][1]}</Pill></li>)}
              </ul>
            </Panel>
            <Metrics title="Server" items={[
              { label: "CPU", value: `${s.cpuHostPct}%`, icon: Cpu, color: hot(s.cpuHostPct, d.limits.cpuPct), sub: `${s.cpuCores} cores, load ${s.loadAvg.join(" / ")}` },
              { label: "Memory", value: `${d.server.ramPct}%`, icon: MemoryStick, color: hot(d.server.ramPct, d.limits.ramPct), sub: `${num(Math.round(s.memory.systemFreeMb))} MB free` },
              { label: "Disk", value: d.server.diskPct == null ? null : `${d.server.diskPct}%`, icon: HardDrive, color: hot(d.server.diskPct ?? 0, d.limits.diskPct), sub: s.disk ? `${s.disk.freeGb} GB free` : undefined },
              { label: "Uptime", value: duration(s.processUptimeSec), icon: Clock, sub: `Host up ${duration(s.hostUptimeSec)}` },
              { label: "Network in", value: d.network?.rxKbps == null ? null : `${num(d.network.rxKbps)} kbps`, icon: ArrowDown, sub: d.network ? "Since the last reading" : "Linux servers only" },
              { label: "Network out", value: d.network?.txKbps == null ? null : `${num(d.network.txKbps)} kbps`, icon: ArrowUp, sub: d.network ? "Since the last reading" : "Linux servers only" },
              { label: "Live connections", value: d.sockets, icon: Wifi, color: C.green, sub: "Open Live Metrics pages" },
              { label: "Event-loop delay", value: `${s.eventLoopLagMs} ms`, icon: Gauge, color: s.eventLoopLagMs > 100 ? C.red : C.green, sub: "Over 100 ms: Node is overloaded" },
            ]} />
            <Panel title="Last hour" hint="Bars: requests per minute. Line: average response time."><Traffic rows={d.minutes} label={(a) => time(a)} /></Panel>
            <Panel title="Processes (PM2)">
              {d.pm2 ? <DataTable heads={["Process", "Status", "Restarts", "Up since", "Memory", "CPU"]} rows={d.pm2.map((x: any, i: number) => ({ key: `${x.name}${i}`, cells: [x.name, <Pill tone={x.status === "online" ? "good" : "bad"}>{x.status}</Pill>, x.restarts, dateTime(new Date(x.upSince)), `${x.memoryMb} MB`, `${x.cpu}%`] }))} /> : <Empty>{NA}: the server is not running under PM2, or PM2 cannot be read by it</Empty>}
              <p className="text-xs text-muted-foreground mt-3">This process: Node {s.node}, pid {s.pid}, {s.memory.rssMb} MB in use, heap {s.memory.heapUsedMb} of {s.memory.heapTotalMb} MB.</p>
            </Panel>
          </>
        );
      }}
    </Loaded>
  );
}

// ── 8. API and database ─────────────────────────────────────────────────────
const Percentiles = () => <Tip text="P95: 95 of 100 requests finished within this time. P99: 99 of 100. They show the slow cases an average hides." />;
function Timings({ rows, db = false }: { rows: any[]; db?: boolean }) {
  return (
    <DataTable empty="Nothing in the last hour" heads={[db ? "Collection and command" : "Endpoint", "Calls", "Average", <>P95<Percentiles /></>, "P99", ...(db ? ["Failed"] : ["4xx", "5xx"])]}
      rows={rows.map((r) => ({ key: r.name, cells: [<span className="break-all">{r.name}</span>, num(r.calls), ms(r.avgMs), ms(r.p95), ms(r.p99), ...(db ? [r.failed] : [r.c4, r.c5])] }))} />
  );
}
export function ApiTab() {
  const q = useMonitor("platform", undefined, 10);
  return (
    <Loaded q={q}>
      {(d) => {
        const a = d.api, b = d.db, m = d.server.mongo;
        return (
          <>
            <Metrics title="API, last hour" items={[
              { label: "Requests", value: a.hour.calls, icon: Radio, sub: `${a.rpm} per minute now` },
              { label: "Average response", value: a.hour.avgMs == null ? null : `${a.hour.avgMs} ms`, icon: Timer, color: C.orange },
              { label: "P95 / P99", value: a.hour.p95 == null ? null : `${a.hour.p95} / ${a.hour.p99} ms`, icon: Gauge, color: C.orange },
              { label: "Failed (5xx)", value: a.hour.c5, icon: XCircle, color: a.hour.c5 ? C.red : C.green, sub: `${a.errorPct}% of requests, ${a.hour.c4} client errors` },
            ]} note={`Endpoint timings are kept in memory for one hour and start again when the server restarts. Counting since ${time(a.since)}.`} />
            <Panel title="Last 24 hours" hint="Bars: requests per hour. Line: average response time."><Traffic rows={d.hours} label={(x) => time(x)} /></Panel>
            <div className="grid xl:grid-cols-2 gap-4">
              <Panel title="Most used endpoints"><Timings rows={a.busiest} /></Panel>
              <Panel title="Slowest endpoints" hint="Called at least 3 times"><Timings rows={a.slowest} /></Panel>
              <Panel title="Failing endpoints"><Timings rows={a.failing} /></Panel>
              <Panel title="Status codes">
                {a.status.length ? <div className="flex flex-wrap gap-2">{a.status.map((x: any) => <Pill key={x.code} tone={x.code >= 500 ? "bad" : x.code >= 400 ? "warn" : "good"}>{x.code}: {num(x.n)}</Pill>)}</div> : <Empty>No requests yet</Empty>}
              </Panel>
            </div>
            <Metrics title="Database, last hour" items={[
              { label: "Commands", value: b.hour.calls, icon: Database, sub: m.state },
              { label: "Average / P95", value: b.hour.avgMs == null ? null : `${b.hour.avgMs} / ${b.hour.p95} ms`, icon: Timer, color: C.orange },
              { label: "Failed", value: b.hour.failed, icon: XCircle, color: b.hour.failed ? C.red : C.green, sub: b.lastError ? `${b.lastError.message}, ${time(b.lastError.at)}` : undefined },
              { label: "Connections", value: b.connections?.current, icon: Wifi, sub: b.connections ? `${num(b.connections.available)} free` : "Database user may not read this" },
              { label: "Data size", value: m.db ? `${m.db.dataMb} MB` : null, icon: HardDrive, sub: m.db ? `${num(m.db.documents)} documents, ${m.db.indexMb} MB indexes` : undefined },
            ]} />
            <div className="grid xl:grid-cols-2 gap-4">
              <Panel title="Busiest queries"><Timings db rows={b.busiest} /></Panel>
              <Panel title="Slowest queries" hint="Run at least 3 times"><Timings db rows={b.slowest} /></Panel>
            </div>
            <Panel title="Slow queries" hint={`Every query over ${b.slowMs} ms. Only the collection and command are kept, never the values searched for.`}>
              <DataTable empty="No slow queries since the last restart" heads={["Collection", "Command", "Took", "Time"]} rows={b.slow.map((x: any, i: number) => ({ key: `${x.at}${i}`, cells: [x.collection, x.command, ms(x.ms), dateTime(x.at)] }))} />
            </Panel>
          </>
        );
      }}
    </Loaded>
  );
}
