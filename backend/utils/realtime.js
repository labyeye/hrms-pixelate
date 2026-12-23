// Live updates for the Live Metrics page (Socket.IO).
// The server never pushes HR data: it only says WHICH part changed, and the page asks the normal, permission-checked API.
//   monitor:changed  { topics: [...], at }     to one company's room
//   monitor:alert    { id, severity, title }   to one company's room, or to the platform room
const isPlatformAdmin = (user) =>
  !!user && user.role === "super_admin" &&
  (process.env.PLATFORM_ADMIN_USER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean).includes(String(user._id));
const MONITOR_ROLES = ["super_admin", "hr_manager"];

let io = null;
const listeners = [];
const waiting = new Map(); // company -> Set(topics)

// Tell everyone watching `company` that these topics have new data. Bursts are merged into one message per second.
function changed(company, ...topics) {
  if (!company) return;
  const id = String(company);
  for (const f of listeners) f(id);
  if (!io) return;
  const set = waiting.get(id);
  if (set) return topics.forEach((t) => set.add(t));
  waiting.set(id, new Set(topics));
  setTimeout(() => {
    const all = [...waiting.get(id)];
    waiting.delete(id);
    for (const f of listeners) f(id);
    io.to(`c:${id}`).emit("monitor:changed", { topics: all, at: Date.now() });
  }, 1000).unref();
}
const alertRaised = (company, alert) =>
  io?.to(company ? `c:${company}` : "platform").emit("monitor:alert", { id: String(alert._id), severity: alert.severity, title: alert.title });

// Runs the real `protect` middleware, so sockets obey the same token, session, terms and deactivation rules as the API.
const authenticate = (token) =>
  new Promise((resolve, reject) => {
    const { protect } = require("../middleware/auth");
    const req = { headers: { authorization: `Bearer ${token}` }, originalUrl: "/api/monitor", ip: "" };
    const res = { status: () => res, json: (b) => reject(new Error(b?.message || "Not authorized")) };
    protect(req, res, (err) => (err ? reject(err) : resolve(req.user)));
  });
const mayWatch = (u) => u?.company && MONITOR_ROLES.includes(u.role);

function attach(server, origins) {
  const { Server } = require("socket.io");
  io = new Server(server, { path: "/api/socket", cors: { origin: origins, credentials: true }, maxHttpBufferSize: 1e4 });
  io.use(async (socket, next) => {
    try {
      const user = await authenticate(String(socket.handshake.auth?.token || ""));
      if (!mayWatch(user)) return next(new Error("forbidden"));
      socket.data = { company: String(user.company), platform: isPlatformAdmin(user) };
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });
  io.on("connection", (socket) => {
    socket.join(`c:${socket.data.company}`);
    if (socket.data.platform) socket.join("platform");
    // Signed out, demoted or deactivated while watching: cut the connection within 5 minutes.
    const recheck = setInterval(async () => {
      const user = await authenticate(String(socket.handshake.auth?.token || "")).catch(() => null);
      if (!mayWatch(user) || String(user.company) !== socket.data.company || isPlatformAdmin(user) !== socket.data.platform) socket.disconnect(true);
    }, 5 * 60000);
    socket.on("disconnect", () => clearInterval(recheck));
  });
}

module.exports = { attach, changed, alertRaised, isPlatformAdmin, MONITOR_ROLES, onChange: (f) => listeners.push(f), connections: () => (io ? io.engine.clientsCount : null) };
