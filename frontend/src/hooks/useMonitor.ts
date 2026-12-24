import { createContext, useContext, useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { getToken, monitorAPI } from "@/services/api";

/** Settings shared by every tab of the Live Metrics page. */
export const MonitorContext = createContext({ paused: false, intervalSec: 60 });

export type LiveState = "live" | "connecting" | "paused";

/** Which parts of the page depend on which server topic. */
const READS: Record<string, string[]> = {
  attendance: ["overview", "attendance", "devices"],
  employees: ["overview", "attendance"],
  leave: ["overview", "leave"],
  payroll: ["payroll"],
  devices: ["devices"],
  security: ["security", "audit"],
  alerts: ["alerts", "overview"],
  activity: ["activity"],
};

/**
 * Live connection. The server only says what changed; the matching queries (and only those) are then read again.
 * socket.io reconnects by itself; whatever was missed while offline is read again on reconnect.
 */
export function useLiveUpdates(paused: boolean, onAlert: (a: { severity: string; title: string }) => void): LiveState {
  const qc = useQueryClient();
  const [state, setState] = useState<LiveState>("connecting");
  const alertRef = useRef(onAlert);
  alertRef.current = onAlert;
  useEffect(() => {
    if (paused) {
      setState("paused");
      return;
    }
    setState("connecting");
    const refresh = (names?: string[]) =>
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "monitor" && (!names || names.includes(String(q.queryKey[1]))) });
    const socket = io(new URL(import.meta.env.VITE_API_URL, location.href).origin, {
      path: "/api/socket",
      transports: ["websocket", "polling"],
      auth: (cb) => cb({ token: getToken() }), // read on every attempt: the token can change after a password update
    });
    let dropped = false;
    socket.on("connect", () => {
      setState("live");
      if (dropped) refresh();
      dropped = false;
    });
    socket.on("disconnect", (why) => {
      dropped = true;
      setState("connecting");
      // The server closes the socket when access changes; ask again, and it will refuse if access is really gone.
      if (why === "io server disconnect") socket.connect();
    });
    socket.on("connect_error", () => setState("connecting"));
    socket.on("monitor:changed", (m: { topics: string[] }) => refresh(m.topics.flatMap((t) => READS[t] ?? [])));
    socket.on("monitor:alert", (a) => alertRef.current(a));
    return () => {
      socket.disconnect();
    };
  }, [paused, qc]);
  return state;
}

/** One live block of data: refreshed by socket messages, by the chosen interval, and by the Refresh button. */
export function useMonitor<T = any>(name: string, params?: Record<string, string>, everySec?: number) {
  const { paused, intervalSec } = useContext(MonitorContext);
  return useQuery<{ data: T; at: string } & Record<string, any>>({
    queryKey: ["monitor", name, params ?? {}],
    queryFn: () => monitorAPI.get(name, params),
    refetchInterval: paused ? false : (everySec ?? intervalSec) * 1000,
    placeholderData: keepPreviousData,
  });
}
