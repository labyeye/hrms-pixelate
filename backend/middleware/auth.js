const jwt = require("jsonwebtoken");
const asyncHandler = require("express-async-handler");
const User = require("../models/User");
const terms = require("../utils/terms");
const Company = require("../models/Company");
const Session = require("../models/Session");
const { getCompanyFeatures } = require("../utils/planFeatures");

const protect = asyncHandler(async (req, res, next) => {
  let token;
  if (req.headers.authorization?.startsWith("Bearer ")) {
    token = req.headers.authorization.split(" ")[1];
  }
  if (!token) {
    res.status(401);
    throw new Error("Not authorized, no token");
  }
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    if (decoded.purpose) {
      res.status(401); // 2FA pending tokens are not sessions
      throw new Error("Not authorized");
    }
    req.user = await User.findById(decoded.id).select("-password");
    if (!req.user || req.user.status === "inactive") {
      res.status(401);
      throw new Error("Not authorized");
    }
    // A password change/reset bumps tokenVersion, which retires every token issued before it.
    if ((decoded.tv || 0) !== (req.user.tokenVersion || 0)) {
      res.status(401);
      throw new Error("Session expired, please log in again");
    }
  } catch (err) {
    res.status(401);
    throw new Error("Not authorized, token invalid");
  }

  // Tokens issued to a device carry its session id; a removed device is rejected here.
  if (decoded.sid) {
    const session = await Session.findOne({
      _id: decoded.sid,
      userId: req.user._id,
    }).select("lastActiveAt");
    if (!session) {
      res.status(401);
      throw new Error("This device was signed out. Please log in again.");
    }
    if (Date.now() - session.lastActiveAt.getTime() > 5 * 60 * 1000) {
      Session.updateOne(
        { _id: session._id },
        { lastActiveAt: new Date(), ip: req.ip || "" },
      ).catch(() => {});
    }
    req.sessionId = String(session._id);
  }
  if (terms.blocks(req)) return terms.refuse(res);
  next();
});

const protectCompany = asyncHandler(async (req, res, next) => {
  let token;
  if (req.headers.authorization?.startsWith("Bearer ")) {
    token = req.headers.authorization.split(" ")[1];
  }
  if (!token) {
    res.status(401);
    throw new Error("Not authorized, no token");
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    if (decoded.purpose) {
      res.status(401);
      throw new Error("Not authorized");
    }
    req.company = await Company.findById(decoded.id).select("-password");
    if (!req.company) {
      res.status(401);
      throw new Error("Not authorized");
    }
    next();
  } catch (err) {
    res.status(401);
    throw new Error("Not authorized, token invalid");
  }
});

const authorize =
  (...roles) =>
  (req, res, next) => {
    if (!req.user) {
      res.status(401);
      throw new Error("Not authorized");
    }
    if (!roles.includes(req.user.role)) {
      res.status(403);
      throw new Error("You do not have permission to perform this action");
    }
    next();
  };

const requirePlanFeature = (featureKey) =>
  asyncHandler(async (req, res, next) => {
    const features = await getCompanyFeatures(req.user.company);
    if (!features[featureKey]) {
      req.planBlocked = true; // a plan limit, not a permission problem (see middleware/monitor.js)
      res.status(403);
      throw new Error(
        `Your plan does not include ${featureKey}. Ask your admin to upgrade.`,
      );
    }
    next();
  });

// Platform-admin guard — verifies JWT issued specifically for the SaaS admin panel
const protectPlatformAdmin = (req, res, next) => {
  const auth = req.headers.authorization ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token)
    return res.status(401).json({ success: false, message: "No token" });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    if (decoded.role !== "platform_admin" || decoded.iss !== "nesthr-platform")
      return res.status(403).json({ success: false, message: "Forbidden" });
    next();
  } catch {
    return res.status(401).json({ success: false, message: "Invalid token" });
  }
};

module.exports = {
  protect,
  protectCompany,
  authorize,
  requirePlanFeature,
  protectPlatformAdmin,
};
