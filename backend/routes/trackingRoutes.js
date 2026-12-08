const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();
const trackingController = require("../controllers/trackingController");
const { protect, authorize } = require("../middleware/auth");

// Mobile ping (employees send their current coordinates)
router.post("/ping", protect, trackingController.recordPing);
router.post("/pings", protect, trackingController.recordPings);

// Live map view of all tracked field staff (admin, hr)
router.get(
  "/live",
  protect,
  authorize("super_admin", "hr_manager", "department_head"),
  trackingController.getLiveTracking,
);

// Route history / breadcrumb trail for an employee (admin, hr, or the employee themselves)
router.get(
  "/history/:employeeId",
  protect,
  trackingController.getEmployeeRouteHistory,
);

// Day timeline: check-in, stops with addresses, trips, check-out
router.get("/timeline/:employeeId", protect, trackingController.getEmployeeTimeline);

// Office place search. Google bills per search, so each user is limited.
router.get(
  "/places",
  protect,
  authorize("super_admin", "hr_manager"),
  rateLimit({
    windowMs: 60_000,
    max: 30,
    keyGenerator: (req) => String(req.user._id),
    message: { success: false, message: "Too many searches. Wait a minute and try again." },
  }),
  trackingController.findPlaces,
);

// Add-on configuration settings
router.put(
  "/settings",
  protect,
  authorize("super_admin", "hr_manager"),
  trackingController.updateTrackingSettings,
);

module.exports = router;

