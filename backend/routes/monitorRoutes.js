const express = require("express");
const c = require("../controllers/monitorController");
const { protect, authorize, requirePlanFeature } = require("../middleware/auth");
const { MONITOR_ROLES } = require("../utils/realtime");
const router = express.Router();

router.use(protect, authorize(...MONITOR_ROLES), (req, res, next) =>
  req.user.company ? next() : res.status(403).json({ success: false, message: "No organisation on this account" }));

router.get("/access", c.access);
router.get("/overview", c.overview);
router.get("/activity", c.activity);
router.get("/departments", c.departments);
router.get("/attendance", c.attendance);
router.get("/devices", c.devices);
router.get("/leave", c.leave);
router.get("/payroll", requirePlanFeature("payroll"), c.payroll);
router.get("/security", requirePlanFeature("auditLog"), c.security);
router.get("/alerts", c.alerts);
router.put("/alerts/thresholds", c.saveThresholds);
router.post("/alerts/:id/:action", c.actOnAlert);
router.get("/platform", c.platformOnly, c.platform);

module.exports = router;
