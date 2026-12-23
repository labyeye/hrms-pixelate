import { useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Pause, Play, RefreshCw } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { MonitorContext, useLiveUpdates, useMonitor } from "@/hooks/useMonitor";
import { ActivityTab, AttendanceTab, DevicesTab, LeaveTab, OverviewTab, PayrollTab, SecurityTab } from "@/components/monitor/OrgTabs";
import { ApiTab, PerformanceTab } from "@/components/monitor/PlatformTabs";
import { AlertsTab } from "@/components/monitor/AlertsTab";
import { Pill, Skeleton } from "@/components/monitor/parts";

const TABS: { id: string; label: string; needs?: "platform" | "payroll" | "security" }[] = [
  { id: "overview", label: "Overview" },
  { id: "activity", label: "Employee Activity" },
  { id: "attendance", label: "Attendance" },
  { id: "devices", label: "Biometric & Devices" },
  { id: "leave", label: "Leave" },
  { id: "payroll", label: "Payroll", needs: "payroll" },
  { id: "performance", label: "App Performance", needs: "platform" },
  { id: "api", label: "API & Database", needs: "platform" },
  { id: "security", label: "Security & Audit", needs: "security" },
  { id: "alerts", label: "Alerts" },
];
const INTERVAL_KEY = "nesthr:monitor:interval";
const INTERVALS = [15, 30, 60, 300];
const savedInterval = () => {
  try {
    const v = Number(localStorage.getItem(INTERVAL_KEY));
    return INTERVALS.includes(v) ? v : 60;
  } catch {
    return 60;
  }
};

// On a phone the tab strip scrolls sideways: keep the open tab visible.
const showTab = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "center" });

function Body() {
  const [params, setParams] = useSearchParams();
  const access = useMonitor<Record<"platform" | "payroll" | "security", boolean>>("access", undefined, 3600);
  if (access.isPending) return <Skeleton />;
  const can = access.data?.data;
  const tabs = TABS.filter((t) => !t.needs || can?.[t.needs]);
  const tab = tabs.find((t) => t.id === params.get("tab"))?.id ?? "overview";
  const platform = !!can?.platform;
  return (
    <>
      <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
        <div role="tablist" aria-label="Live metrics sections" className="inline-flex border-2 border-black bg-white">
          {tabs.map((t) => (
            <button key={t.id} role="tab" ref={tab === t.id ? showTab : undefined} aria-selected={tab === t.id} onClick={() => setParams({ tab: t.id })}
              className={`px-4 py-2 text-sm font-bold whitespace-nowrap border-r-2 border-black last:border-r-0 transition-colors ${tab === t.id ? "bg-[#024BAB] text-white" : "bg-white text-black hover:bg-[#024BAB]/5"}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" key={tab}>
        {tab === "overview" && <OverviewTab platform={platform} />}
        {tab === "activity" && <ActivityTab />}
        {tab === "attendance" && <AttendanceTab />}
        {tab === "devices" && <DevicesTab />}
        {tab === "leave" && <LeaveTab />}
        {tab === "payroll" && <PayrollTab />}
        {tab === "performance" && <PerformanceTab />}
        {tab === "api" && <ApiTab />}
        {tab === "security" && <SecurityTab />}
        {tab === "alerts" && <AlertsTab platform={platform} />}
      </div>
    </>
  );
}

function Live() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [paused, setPaused] = useState(false);
  const [intervalSec, setIntervalSec] = useState(savedInterval);
  const state = useLiveUpdates(paused, (a) => toast({ title: a.title, description: a.severity === "critical" ? "Critical alert" : "New alert" }));
  const busy = useIsFetching({ queryKey: ["monitor"] }) > 0;
  const btn = "border-2 border-black bg-white px-3 py-2 text-sm font-bold inline-flex items-center gap-1.5";
  const pickInterval = (v: number) => {
    setIntervalSec(v);
    try {
      localStorage.setItem(INTERVAL_KEY, String(v));
    } catch {
      /* storage blocked: the choice lasts until the page closes */
    }
  };
  return (
    <MonitorContext.Provider value={{ paused, intervalSec }}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-display font-bold text-2xl text-black">Live Metrics</h2>
            <span aria-live="polite">
              <Pill tone={state === "live" ? "good" : state === "paused" ? "off" : "warn"}>{state === "live" ? "Live" : state === "paused" ? "Paused" : "Connecting"}</Pill>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Refresh interval" value={intervalSec} onChange={(e) => pickInterval(Number(e.target.value))} disabled={paused} className={`${btn} disabled:opacity-50`}>
              {INTERVALS.map((s) => <option key={s} value={s}>Refresh every {s < 60 ? `${s} s` : `${s / 60} min`}</option>)}
            </select>
            <button className={btn} onClick={() => { if (paused) qc.invalidateQueries({ queryKey: ["monitor"] }); setPaused(!paused); }}>{paused ? <><Play className="w-4 h-4" /> Resume</> : <><Pause className="w-4 h-4" /> Pause</>}</button>
            <button className={btn} onClick={() => qc.invalidateQueries({ queryKey: ["monitor"] })}><RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} /> Refresh</button>
          </div>
        </div>
        <Body />
      </div>
    </MonitorContext.Provider>
  );
}

export default function LiveMetricsPage() {
  const { user } = useAuth();
  // The API refuses everyone else too; this only avoids showing them a page of errors.
  if (!user || !["super_admin", "hr_manager"].includes(user.role)) return <Navigate to="/" replace />;
  return <AppLayout title="Live Metrics"><Live /></AppLayout>;
}
