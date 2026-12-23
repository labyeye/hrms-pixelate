const express = require("express");
const router = express.Router();
const Employee = require("../models/Employee");
const Attendance = require("../models/Attendance");
const BiometricDevice = require("../models/BiometricDevice");
const BiometricCommand = require("../models/BiometricCommand");
const Shift = require("../models/Shift");
const User = require("../models/User");
const DeductionRule = require("../models/DeductionRule");
const { getEffectiveCheckOut } = require("../utils/shiftUtils");
const { handleLateAllowance } = require("../controllers/attendanceController");
const {
  sendCheckIn,
  sendCheckInHR,
  sendCheckOut,
  sendCheckOutHR,
  getHrRecipients,
} = require("../services/whatsappService");

const DeviceActivityLog = require("../models/DeviceActivityLog");
const realtime = require("../utils/realtime");

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// Fire-and-forget audit trail of what each device sent / what we answered. Never blocks or breaks the device protocol.
const clip = (v, n = 2000) => (v == null ? undefined : String(v).slice(0, n));
function logDevice(req, entry) {
  DeviceActivityLog.create({
    serialNumber: clip(req.query.SN, 64),
    ip: clip(req.headers["x-forwarded-for"] || req.ip, 64),
    ...entry,
    requestData: clip(entry.requestData),
    responseData: clip(entry.responseData),
  }).catch(() => {});
  if (entry.company)
    realtime.changed(entry.company, "devices", ...(entry.records ? ["attendance", "activity"] : []));
}
// A healthy device polls /getrequest every ~10-30s; only record an idle poll once per 15 min per device.
const lastIdlePoll = new Map();

async function resolveAttendanceStatus(employee, checkIn) {
  if (!checkIn) return "present";
  const shiftId = employee.shift;
  if (!shiftId) return "present";
  const shift = await Shift.findById(shiftId).select("startTime");
  if (!shift?.startTime) return "present";
  const [h, m] = shift.startTime.split(":").map(Number);
  const shiftStartMins = h * 60 + m;
  const ist = new Date(new Date(checkIn).getTime() + IST_OFFSET_MS);
  const checkInMins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const minutesLate = checkInMins - shiftStartMins;

  const rule = await DeductionRule.findOne({
    company: employee.company,
  }).select("lateThresholdMinutes halfDayThresholdMinutes");
  const graceMinutes = rule?.lateThresholdMinutes ?? 15;
  const halfDayMinutes = rule?.halfDayThresholdMinutes ?? 120;

  if (minutesLate > halfDayMinutes) return "half_day";
  if (minutesLate > graceMinutes) return "late";
  return "present";
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function serverTimeStr() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function parseAttLog(raw) {
  return raw
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const cols = line.split("\t");
      return {
        userId: cols[0]?.trim(),
        datetime: cols[1]?.trim(),

        punchState: parseInt(cols[2]?.trim() || "0", 10),
        verifyType: parseInt(cols[3]?.trim() || "1", 10),
      };
    })
    .filter((r) => r.userId && r.datetime);
}

function mapVerifyMode(verifyType) {
  if (verifyType === 1) return "fingerprint";
  if (verifyType === 4 || verifyType === 6) return "card";
  if (verifyType === 7 || verifyType === 15) return "face";
  if (verifyType === 0 || verifyType === 3) return "password";
  return "fingerprint";
}

async function notifyCheckIn(employee, locationName, time, companyId) {
  console.log(
    `[WA-DEBUG] notifyCheckIn called — emp=${employee.firstName} phone=${employee.phone || "MISSING"} companyId=${companyId}`,
  );
  try {
    const empFullName = `${employee.firstName} ${employee.lastName}`;
    const hrUsers = await getHrRecipients(companyId);
    console.log(
      `[WA-DEBUG] HR users found: ${hrUsers.length} — phones: ${hrUsers.map((h) => h.phone || "MISSING").join(", ")}`,
    );

    if (employee.phone) {
      console.log(`[WA-DEBUG] Sending check-in WA to staff: ${employee.phone}`);
      await sendCheckIn(
        employee.phone,
        { firstName: employee.firstName, locationName, time },
        companyId,
      );
      console.log(`[WA-DEBUG] Staff check-in WA sent OK`);
    } else {
      console.warn(
        `[WA-DEBUG] SKIP staff check-in WA — employee.phone is empty`,
      );
    }

    for (const hr of hrUsers) {
      if (hr.phone) {
        console.log(`[WA-DEBUG] Sending check-in WA to HR/admin: ${hr.phone}`);
        await sendCheckInHR(
          hr.phone,
          {
            empName: empFullName,
            empId: employee.employeeId,
            locationName,
            time,
          },
          companyId,
        );
      } else {
        console.warn(
          `[WA-DEBUG] SKIP HR check-in WA — hr.phone is empty for user ${hr._id}`,
        );
      }
    }
  } catch (err) {
    console.error("[WA-DEBUG] notifyCheckIn ERROR:", err.message);
  }
}

async function notifyCheckOut(
  employee,
  locationName,
  time,
  workHours,
  companyId,
) {
  console.log(
    `[WA-DEBUG] notifyCheckOut called — emp=${employee.firstName} phone=${employee.phone || "MISSING"} companyId=${companyId}`,
  );
  try {
    const empFullName = `${employee.firstName} ${employee.lastName}`;
    const hrUsers = await getHrRecipients(companyId);
    console.log(
      `[WA-DEBUG] HR users found: ${hrUsers.length} — phones: ${hrUsers.map((h) => h.phone || "MISSING").join(", ")}`,
    );

    if (employee.phone) {
      console.log(
        `[WA-DEBUG] Sending check-out WA to staff: ${employee.phone}`,
      );
      await sendCheckOut(
        employee.phone,
        { firstName: employee.firstName, locationName, time, workHours },
        companyId,
      );
    } else {
      console.warn(
        `[WA-DEBUG] SKIP staff check-out WA — employee.phone is empty`,
      );
    }

    for (const hr of hrUsers) {
      if (hr.phone) {
        console.log(`[WA-DEBUG] Sending check-out WA to HR/admin: ${hr.phone}`);
        await sendCheckOutHR(
          hr.phone,
          {
            empName: empFullName,
            empId: employee.employeeId,
            locationName,
            time,
            workHours,
          },
          companyId,
        );
      } else {
        console.warn(
          `[WA-DEBUG] SKIP HR check-out WA — hr.phone is empty for user ${hr._id}`,
        );
      }
    }
  } catch (err) {
    console.error("[WA-DEBUG] notifyCheckOut ERROR:", err.message);
  }
}

async function processLog(
  { userId, datetime, punchState, verifyType },
  companyId,
  locationName,
) {
  const employee = await Employee.findOne({
    biometricUserId: userId,
    ...(companyId ? { company: companyId } : {}),
    status: { $ne: "terminated" },
  });
  if (!employee) {
    console.log(
      `[ADMS] No employee found for biometricUserId=${userId} company=${companyId}`,
    );
    return false; // counted as a failed punch
  }

  const punchTime = new Date(datetime.replace(" ", "T") + "+05:30");
  if (isNaN(punchTime.getTime())) {
    console.log(`[ADMS] Invalid datetime for userId=${userId}: "${datetime}"`);
    return false;
  }

  const datePart = datetime.split(" ")[0];
  const dayStart = new Date(datePart + "T00:00:00.000Z");

  console.log(
    `[ADMS] Punch: emp=${employee.firstName} ${employee.lastName} uid=${userId} time=${punchTime.toISOString()} punchState=${punchState}`,
  );

  const existing = await Attendance.findOne({
    employee: employee._id,
    date: dayStart,
  });

  const verifyMode = mapVerifyMode(verifyType);
  const loc = locationName || "Office";

  if (!existing) {
    const status = await resolveAttendanceStatus(employee, punchTime);
    await Attendance.create({
      employee: employee._id,
      date: dayStart,
      status,
      checkIn: punchTime,
      verifyMode,
    });
    console.log(
      `[ADMS] Created attendance checkIn=${punchTime.toISOString()} status=${status} verifyMode=${verifyMode} for ${employee.firstName}`,
    );
    if (status === "late") {
      await handleLateAllowance(
        employee._id,
        employee.company,
        dayStart,
        punchTime,
      );
    }
    await notifyCheckIn(employee, loc, punchTime, companyId);
    return;
  }

  if (existing.checkOut) {
    console.log(
      `[ADMS] Attendance locked (already checked out) for ${employee.firstName} ${employee.lastName}`,
    );
    return;
  }

  const upd = {};
  let logType = null;

  if (!existing.checkIn || punchTime < existing.checkIn) {
    upd.checkIn = punchTime;
    upd.verifyMode = verifyMode;
    upd.status = await resolveAttendanceStatus(employee, punchTime);
    if (upd.status === "late") {
      await handleLateAllowance(
        employee._id,
        employee.company,
        dayStart,
        punchTime,
      );
    }
    logType = "check_in";
  } else if (punchTime > existing.checkIn) {
    upd.checkOut = await getEffectiveCheckOut(
      companyId,
      employee._id,
      punchTime,
    );
    logType = "check_out";
  }

  if (Object.keys(upd).length) {
    const ci = upd.checkIn || existing.checkIn;
    const co = upd.checkOut;
    if (ci && co && co > ci) {
      upd.workHours = parseFloat(((co - ci) / 3_600_000).toFixed(2));
    }
    if (!upd.status) upd.status = existing.status || "present";
    await Attendance.updateOne({ _id: existing._id }, { $set: upd });
    console.log(
      `[ADMS] Updated attendance for ${employee.firstName}: checkIn=${ci?.toISOString()} checkOut=${co?.toISOString()} status=${upd.status}`,
    );
    if (logType === "check_in") {
      await notifyCheckIn(employee, loc, upd.checkIn, companyId);
    } else if (logType === "check_out") {
      await notifyCheckOut(
        employee,
        loc,
        upd.checkOut,
        upd.workHours,
        companyId,
      );
    }
  }
}

async function resolveDevice(sn) {
  if (!sn || typeof sn !== "string") return null;
  // Find by SN regardless of isActive — if the device is polling, it IS active.
  // Auto-heal isActive so admin routes also see it correctly.
  return BiometricDevice.findOneAndUpdate(
    { serialNumber: sn },
    { $set: { isActive: true, lastSeenAt: new Date() } },
    { new: true },
  );
}

// Optional: ADMS_ALLOWED_IPS="1.2.3.4,5.6.7.8" restricts device endpoints to the office/NAT IPs (devices cannot send secrets).
const admsAllowed = (process.env.ADMS_ALLOWED_IPS || "")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);
if (admsAllowed.length)
  router.use((req, res, next) =>
    admsAllowed.includes((req.ip || "").replace(/^::ffff:/, ""))
      ? next()
      : res.status(403).type("text/plain").send("Forbidden"),
  );

router.get(["/cdata", "/cdata.aspx"], async (req, res) => {
  const { SN } = req.query;
  res.set("Content-Type", "text/plain");

  let attlogStamp = "None";
  let hsDevice = null;
  if (SN && typeof SN === "string") {
    hsDevice = await BiometricDevice.findOneAndUpdate(
      { serialNumber: SN },
      { lastSeenAt: new Date() },
      { new: true },
    ).catch(() => null);
    if (hsDevice?.attlogStamp) attlogStamp = hsDevice.attlogStamp;
  }

  const handshakeReply = [
    `GET OPTION FROM: ${SN || "DEVICE"}`,
    `ATTLOGStamp=${attlogStamp}`,
    `OPERLOGStamp=9999`,
    `ATTPHOTOStamp=None`,
    `ErrorDelay=30`,
    `Delay=10`,
    `TransTimes=00:00;23:59`,
    `TransInterval=1`,
    `TransFlag=111100000001000`,
    `Realtime=1`,
    `Encrypt=0`,
    `ServerVer=2.4.1`,
    `PushProtVer=2.4.1`,
    `PushOptionsFlag=1`,
    `datetime=${serverTimeStr()}`,
    ``,
  ].join("\n");
  logDevice(req, {
    company: hsDevice?.company,
    device: hsDevice?._id,
    event: hsDevice ? "handshake" : "unknown_device",
    status: hsDevice ? "ok" : "warn",
    summary: hsDevice
      ? `Device connected and fetched server options (last punch stamp ${attlogStamp})`
      : `Handshake from unregistered serial number ${SN || "(none)"}`,
    requestData: JSON.stringify(req.query),
    responseData: handshakeReply,
  });
  res.send(handshakeReply);
});

router.post(
  ["/cdata", "/cdata.aspx"],
  express.text({ type: "*/*" }),
  async (req, res) => {
    const { SN, table } = req.query;
    res.set("Content-Type", "text/plain");

    const body = req.body;
    if (!body || typeof body !== "string") {
      logDevice(req, {
        event: "error",
        status: "warn",
        summary: `Empty ${table || "unknown"} push`,
        responseData: "OK",
      });
      return res.send("OK");
    }

    // Handle face/finger bio template upload from device after ENROLL_BIO command
    if (table === "BIODATA") {
      try {
        const device = await resolveDevice(SN);
        console.log(
          `[ADMS] BIODATA from SN=${SN} body="${body.slice(0, 200)}"`,
        );

        if (device) {
          // Parse PIN= from the body to identify employee
          const pinMatch = body.match(/\bPIN=(\S+)/);
          const typeMatch = body.match(/\bType=(\d+)/);
          const pin = pinMatch ? pinMatch[1] : null;
          const biotype = typeMatch ? parseInt(typeMatch[1], 10) : null;

          if (pin && biotype === 9) {
            // Type=9 = face template on ZKTeco ZLM60
            const Employee = require("../models/Employee");
            const employee = await Employee.findOne({
              biometricUserId: pin,
              company: device.company,
            });
            logDevice(req, {
              company: device.company,
              device: device._id,
              event: "biodata_push",
              status: employee ? "ok" : "warn",
              summary: employee
                ? `Face template received for ${employee.firstName} ${employee.lastName} (PIN ${pin}) and stored`
                : `Face template received for unknown PIN ${pin}`,
              requestData: body.slice(0, 200),
              responseData: "OK",
            });
            if (employee) {
              employee.deviceFaceTemplate = Buffer.from(body).toString("hex");
              employee.deviceFaceEnrolledAt = new Date();
              await employee.save();
              console.log(
                `[ADMS] BIODATA: stored face template for emp ${employee.firstName} ${employee.lastName} (PIN=${pin})`,
              );
            } else {
              console.warn(
                `[ADMS] BIODATA: no employee found for PIN=${pin} company=${device.company}`,
              );
            }
          }
        }
      } catch (err) {
        console.error("[ADMS] BIODATA handler error:", err.message);
      }
      return res.send("OK");
    }

    if (table !== "ATTLOG") return res.send("OK");

    const stamp = parseInt(req.query.Stamp || "0", 10) || 0;

    try {
      const device = await resolveDevice(SN);
      const companyId = device?.company || null;

      console.log(`[ADMS] ATTLOG from SN=${SN} stamp=${stamp}`);
      console.log(`[ADMS] Raw body:\n${body}`);
      const logs = parseAttLog(body);
      console.log(`[ADMS] Parsed logs:`, JSON.stringify(logs));

      let devLocationName = "Office";
      if (device?.location) {
        const BiometricLocation = require("../models/BiometricLocation");
        const loc = await BiometricLocation.findById(device.location).select(
          "name",
        );
        if (loc?.name) devLocationName = loc.name;
      }

      const results = await Promise.allSettled(
        logs.map((log) => processLog(log, companyId, devLocationName)),
      );
      const crashed = results.filter((r) => r.status === "rejected");
      const failed = crashed.length + results.filter((r) => r.value === false).length;
      if (crashed.length) console.error("[ADMS] punches not saved:", crashed[0].reason?.message);
      if (device)
        await BiometricDevice.updateOne(
          { _id: device._id },
          crashed.length
            ? { $set: { syncError: { at: new Date(), message: `${crashed.length} of ${logs.length} punches could not be saved` } } }
            : { $set: { lastPunchAt: new Date() }, $unset: { syncError: 1 } },
        );
      logDevice(req, {
        company: companyId,
        device: device?._id,
        event: device ? "attlog_push" : "unknown_device",
        status: !device ? "warn" : crashed.length ? "error" : failed ? "warn" : "ok",
        failed,
        summary: device
          ? `Device pushed ${logs.length} punch record(s) (stamp ${stamp}); ${failed ? `${failed} could not be matched or saved` : "attendance updated"}`
          : `Punches received from unregistered serial number ${SN}`,
        records: logs.length,
        requestData: body,
        responseData: `OK: ${stamp}`,
      });

      if (device && stamp > (device.attlogStamp || 0)) {
        device.attlogStamp = stamp;
        device.lastSeenAt = new Date();
        await device.save();
      }

      res.send(`OK: ${stamp}`);
    } catch (err) {
      console.error("[ADMS] cdata POST error:", err.message);
      if (typeof SN === "string")
        BiometricDevice.updateOne(
          { serialNumber: SN },
          { $set: { syncError: { at: new Date(), message: "The server could not process the last attendance push" } } },
        ).catch(() => {});
      logDevice(req, {
        event: "error",
        status: "error",
        summary: `Failed to process ${table} push: ${err.message}`,
        requestData: body,
        responseData: "OK",
      });
      res.send("OK");
    }
  },
);

router.get(["/getrequest", "/getrequest.aspx"], async (req, res) => {
  const { SN } = req.query;
  res.set("Content-Type", "text/plain");

  try {
    if (!SN) {
      console.warn("[ADMS] getrequest: no SN in query");
      return res.send("OK");
    }

    const device = await resolveDevice(SN);
    if (!device) {
      console.warn(`[ADMS] getrequest: unknown device SN=${SN}`);
      logDevice(req, {
        event: "unknown_device",
        status: "warn",
        summary: `Command poll from unregistered serial number ${SN}`,
        responseData: "OK",
      });
      return res.send("OK");
    }

    const cmd = await BiometricCommand.findOneAndUpdate(
      { device: device._id, status: "pending" },
      { $set: { status: "sent", sentAt: new Date() } },
      { new: true, sort: { createdAt: 1 } },
    );

    if (!cmd) {
      // Normal quiet poll — no command queued
      if (Date.now() - (lastIdlePoll.get(SN) || 0) > 15 * 60 * 1000) {
        lastIdlePoll.set(SN, Date.now());
        logDevice(req, {
          company: device.company,
          device: device._id,
          event: "command_poll",
          summary: "Device is online - polled for commands, nothing queued",
          responseData: "OK",
        });
      }
      return res.send("OK");
    }
    logDevice(req, {
      company: device.company,
      device: device._id,
      event: "command_sent",
      summary: `Sent command #${cmd.cmdId} (${cmd.type}) to device`,
      responseData: `C:${cmd.cmdId}:${cmd.command}`,
    });

    console.log(
      `[ADMS] getrequest: SN=${SN} → C:${cmd.cmdId}:${cmd.command.replace(/\t/g, "\\t")}`,
    );
    res.send(`C:${cmd.cmdId}:${cmd.command}\n`);
  } catch (err) {
    console.error("[ADMS] getrequest error:", err.message);
    res.send("OK");
  }
});

router.post(
  ["/devicecmd", "/devicecmd.aspx"],
  express.text({ type: "*/*" }),
  async (req, res) => {
    const { SN, ID } = req.query;
    res.set("Content-Type", "text/plain");

    try {
      const body = req.body || "";
      // ID may come in the query string OR in the POST body (firmware-dependent)
      const bodyIdMatch = body.match(/\bID=(\d+)/);
      const cmdId = ID || (bodyIdMatch ? bodyIdMatch[1] : null);

      console.log(
        `[ADMS] devicecmd SN=${SN} ID=${cmdId} body="${body.trim()}"`,
      );

      if (cmdId) {
        const device = await resolveDevice(SN);
        if (device) {
          const returnMatch = body.match(/Return=(\d+)/);
          const returnCode = returnMatch ? returnMatch[1] : "0";

          logDevice(req, {
            company: device.company,
            device: device._id,
            event: "command_result",
            status: returnCode === "0" ? "ok" : "error",
            summary: `Device answered command #${cmdId}: ${returnCode === "0" ? "success" : "failed (Return=" + returnCode + ")"}`,
            deviceReturnCode: returnCode,
            requestData: body.trim(),
            responseData: "OK",
          });
          await BiometricCommand.findOneAndUpdate(
            { device: device._id, cmdId: Number(cmdId) },
            {
              $set: {
                status: returnCode === "0" ? "done" : "failed",
                returnCode,
                doneAt: new Date(),
              },
            },
          );
        }
      }
    } catch (err) {
      console.error("[ADMS] devicecmd error:", err.message);
    }

    res.send("OK");
  },
);

module.exports = router;
