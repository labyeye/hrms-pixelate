const express = require("express");
const router = express.Router();
const {
  getSettings,
  updateSettings,
  uploadCompanyLogo,
  uploadIdCardImage,
  getPayslipTemplate,
  previewPayslip,
  uploadPayslipBackground,
} = require("../controllers/settingController");
const { protect, authorize } = require("../middleware/auth");
const {
  uploadCompanyLogo: logoMulter,
  uploadIdCardImage: idCardImageMulter,
  uploadPayslipBackground: payslipBgMulter,
} = require("../middleware/upload");

router.use(protect);

router
  .route("/")
  .get(getSettings)
  .put(authorize("super_admin", "hr_manager"), updateSettings);

router.post(
  "/logo",
  authorize("super_admin", "hr_manager"),
  (req, res, next) => {
    logoMulter(req, res, (err) => {
      if (err) {
        res.status(400);
        return next(err);
      }
      next();
    });
  },
  uploadCompanyLogo,
);

router.post(
  "/id-card-image",
  authorize("super_admin", "hr_manager"),
  (req, res, next) => {
    idCardImageMulter(req, res, (err) => {
      if (err) {
        res.status(400);
        return next(err);
      }
      next();
    });
  },
  uploadIdCardImage,
);

const admin = authorize("super_admin", "hr_manager");
router.get("/payslip-template", admin, getPayslipTemplate);
router.post("/payslip-preview", admin, previewPayslip);
router.post(
  "/payslip-background",
  admin,
  (req, res, next) => {
    payslipBgMulter(req, res, (err) => {
      if (err) {
        res.status(400);
        return next(err);
      }
      next();
    });
  },
  uploadPayslipBackground,
);

module.exports = router;
