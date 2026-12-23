import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { monitorAPI } from "@/services/api";
import { useMonitor } from "@/hooks/useMonitor";
import { useToast } from "@/hooks/use-toast";
import { dateTime, Empty, Loaded, Panel, Pill } from "./parts";

const LABELS: Record<string, [string, string]> = {
  deviceOfflineMin: ["Device offline after", "minutes without contact"], deviceSyncHours: ["Device not syncing after", "hours without a punch"], failedLogins: ["Suspicious sign-in after", "wrong passwords in 15 minutes"],
  errorRatePct: ["High error rate at", "% of requests failing"], cpuPct: ["High CPU at", "%"], ramPct: ["High memory at", "%"], diskPct: ["Disk almost full at", "%"],
};
const btn = "border-2 border-black px-3 py-1.5 text-xs font-bold disabled:opacity-50";

function Thresholds({ saved, limits, scope }: { saved: Record<string, number>; limits: Record<string, number[]>; scope: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm({}), [scope]);
  const bad = Object.entries(form).some(([k, v]) => v === "" || !(Number(v) >= limits[k][1] && Number(v) <= limits[k][2]));
  const save = async () => {
    setBusy(true);
    try {
      await monitorAPI.saveThresholds(scope, Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v)])));
      await qc.invalidateQueries({ queryKey: ["monitor", "alerts"] });
      setForm({});
      toast({ title: "Thresholds saved", variant: "success" });
    } catch (e: any) {
      toast({ title: "Could not save", description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="When to alert" action={<button className={`${btn} bg-[#024BAB] text-white`} disabled={busy || bad || !Object.keys(form).length} onClick={save}>{busy ? "Saving…" : "Save"}</button>}>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {Object.keys(limits).map((k) => (
          <label key={k} className="text-sm font-bold">{LABELS[k]?.[0] ?? k}
            <span className="flex items-center gap-2 mt-1 font-medium">
              <input type="number" min={limits[k][1]} max={limits[k][2]} value={form[k] ?? saved[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className="w-20 border-2 border-black px-2 py-1.5 text-sm" />
              <span className="text-xs text-muted-foreground">{LABELS[k]?.[1]} ({limits[k][1]} to {limits[k][2]})</span>
            </span>
          </label>
        ))}
      </div>
    </Panel>
  );
}

// ── 10. Alerts ──────────────────────────────────────────────────────────────
export function AlertsTab({ platform }: { platform: boolean }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [scope, setScope] = useState("company");
  const [status, setStatus] = useState("open");
  const [busy, setBusy] = useState("");
  const q = useMonitor("alerts", { scope, status });
  const act = async (id: string, action: "acknowledge" | "resolve") => {
    setBusy(id);
    try {
      await monitorAPI.alertAction(scope, id, action);
      await qc.invalidateQueries({ predicate: (x) => x.queryKey[0] === "monitor" && ["alerts", "overview"].includes(String(x.queryKey[1])) });
    } catch (e: any) {
      toast({ title: "Could not update the alert", description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
    }
  };
  const Toggle = ({ value, set, options }: { value: string; set: (v: string) => void; options: [string, string][] }) => (
    <div className="inline-flex border-2 border-black">{options.map(([k, l]) => <button key={k} aria-pressed={value === k} onClick={() => set(k)} className={`px-4 py-2 text-sm font-bold ${value === k ? "bg-[#024BAB] text-white" : "bg-white"}`}>{l}</button>)}</div>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Toggle value={status} set={setStatus} options={[["open", "Open"], ["history", "History"]]} />
        {platform && <Toggle value={scope} set={setScope} options={[["company", "My organisation"], ["platform", "Server"]]} />}
      </div>
      <Loaded q={q}>
        {(d) => (
          <>
            <Panel title={status === "open" ? "Open alerts" : "Resolved alerts"} hint={status === "open" ? "An alert closes by itself when the problem is gone." : "Kept for 180 days"}>
              {d.alerts.length === 0 ? <Empty>{status === "open" ? "All clear. Nothing needs attention." : "No resolved alerts yet"}</Empty> : (
                <ul className="divide-y divide-black/10">
                  {d.alerts.map((a: any) => (
                    <li key={a.id} className="py-3 flex flex-wrap items-start gap-3">
                      <Pill tone={a.severity === "critical" ? "bad" : a.severity === "warning" ? "warn" : "info"}>{a.severity}</Pill>
                      <div className="min-w-0 flex-1 basis-60">
                        <p className="text-sm font-bold text-black">{a.title}</p>
                        {a.detail && <p className="text-sm text-muted-foreground break-words">{a.detail}</p>}
                        <p className="text-xs text-muted-foreground mt-1">
                          Since {dateTime(a.createdAt)}{a.count > 1 ? ` · ${a.count} times, last ${dateTime(a.lastAt)}` : ""}{a.acknowledgedBy ? ` · Acknowledged by ${a.acknowledgedBy}, ${dateTime(a.acknowledgedAt)}` : ""}
                          {a.resolvedAt ? ` · Resolved ${a.resolvedBy === "auto" ? "automatically" : `by ${a.resolvedBy}`}, ${dateTime(a.resolvedAt)}` : ""}
                        </p>
                      </div>
                      {a.status !== "resolved" && (
                        <div className="flex gap-2">
                          {a.status === "open" && <button className={`${btn} bg-white`} disabled={busy === a.id} onClick={() => act(a.id, "acknowledge")}>Acknowledge</button>}
                          <button className={`${btn} bg-[#024BAB] text-white`} disabled={busy === a.id} onClick={() => act(a.id, "resolve")}>Resolve</button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Thresholds key={scope} saved={d.thresholds} limits={d.limits} scope={scope} />
          </>
        )}
      </Loaded>
    </div>
  );
}
