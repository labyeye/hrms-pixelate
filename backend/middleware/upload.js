const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { fromFile } = require("file-type");

// Allowed MIME types matched against actual file magic bytes
const ALLOWED_MAGIC_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

async function validateMagicBytes(filePath) {
  const result = await fromFile(filePath);
  // result is undefined for plain text files — reject those too
  if (!result || !ALLOWED_MAGIC_MIME.has(result.mime)) {
    fs.unlinkSync(filePath);
    throw new Error(
      "File content does not match allowed types (PDF, JPG, PNG, WEBP)",
    );
  }
}

module.exports.validateMagicBytes = validateMagicBytes;

const UPLOAD_BASE = path.join(__dirname, "../uploads");

// Ensure upload dirs exist on startup
[
  "employee-aadhaar",
  "employee-pan",
  "employee-resume",
  "company-logos",
  "employee-docs",
].forEach((dir) => {
  const p = path.join(UPLOAD_BASE, dir);
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
});

const ALLOWED_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];
const MAX_SIZE = 5 * 1024 * 1024; // 5 MB

// Extensions come from the (magic-byte checked) type, never from the client's file name; SVG is not accepted
// because it can carry script.
const IMAGE_EXT = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};
const DOC_EXT = { ...IMAGE_EXT, "application/pdf": ".pdf" };
const imageFilter = (_req, file, cb) =>
  IMAGE_EXT[file.mimetype]
    ? cb(null, true)
    : cb(new Error("Only JPG, PNG or WEBP images are allowed"), false);
const safeId = (v) => String(v || "").replace(/[^a-fA-F0-9]/g, "");

const employeeDocStorage = multer.diskStorage({
  destination(req, file, cb) {
    const folderMap = {
      aadhaarDoc: "employee-aadhaar",
      panDoc: "employee-pan",
      resumeDoc: "employee-resume",
    };
    cb(
      null,
      path.join(UPLOAD_BASE, folderMap[file.fieldname] || "employee-resume"),
    );
  },
  filename(req, file, cb) {
    const ext = DOC_EXT[file.mimetype] || ".pdf";
    const safe = `${safeId(req.user.company)}_${safeId(req.params.id)}_${file.fieldname}${ext}`;
    cb(null, safe);
  },
});

function fileFilter(_req, file, cb) {
  if (ALLOWED_MIME.includes(file.mimetype)) cb(null, true);
  else cb(new Error("Only PDF, JPG, PNG, WEBP files are allowed"), false);
}

const uploadEmployeeDocs = multer({
  storage: employeeDocStorage,
  fileFilter,
  limits: { fileSize: MAX_SIZE },
}).fields([
  { name: "aadhaarDoc", maxCount: 1 },
  { name: "panDoc", maxCount: 1 },
  { name: "resumeDoc", maxCount: 1 },
]);

const companyLogoStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    cb(null, path.join(UPLOAD_BASE, "company-logos"));
  },
  filename(req, file, cb) {
    const safe = `company_${safeId(req.user.company)}${IMAGE_EXT[file.mimetype] || ".png"}`;
    cb(null, safe);
  },
});

const uploadCompanyLogo = multer({
  storage: companyLogoStorage,
  fileFilter: imageFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("logo");

// Images used on ID-card designs (backgrounds, logos, badges). Public like company logos, so printed cards and the
// designer can load them; images only, magic-byte checked in the controller.
const idCardImageStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    const dir = path.join(UPLOAD_BASE, "id-card-images");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    cb(
      null,
      `idc_${safeId(req.user.company)}_${crypto.randomUUID()}${IMAGE_EXT[file.mimetype] || ".png"}`,
    );
  },
});
const uploadIdCardImage = multer({
  storage: idCardImageStorage,
  fileFilter: imageFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("image");

// Payslip letterhead / background. Private folder (not in PUBLIC_UPLOAD_DIRS): only the server renderer reads it.
const payslipBgStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    const dir = path.join(UPLOAD_BASE, "payslip-templates");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    cb(null, `ps_${safeId(req.user.company)}_${crypto.randomUUID()}${DOC_EXT[file.mimetype]}`);
  },
});
const uploadPayslipBackground = multer({
  storage: payslipBgStorage,
  fileFilter: (_req, file, cb) =>
    ["application/pdf", "image/png", "image/jpeg"].includes(file.mimetype)
      ? cb(null, true)
      : cb(new Error("Only PDF, PNG or JPG files are allowed"), false),
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("file");

// Employee avatar upload
const avatarStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    const dir = path.join(UPLOAD_BASE, "avatars");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    cb(
      null,
      `avatar_${crypto.randomUUID()}${IMAGE_EXT[file.mimetype] || ".jpg"}`,
    );
  },
});

const uploadAvatar = multer({
  storage: avatarStorage,
  fileFilter: imageFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("avatar");

// Announcement poster (shown in the web + mobile apps and in the push notification)
const posterStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    const dir = path.join(UPLOAD_BASE, "announcement-posters");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(_req, file, cb) {
    cb(
      null,
      `poster_${crypto.randomUUID()}${IMAGE_EXT[file.mimetype] || ".jpg"}`,
    );
  },
});

const uploadAnnouncementPoster = multer({
  storage: posterStorage,
  fileFilter: imageFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("poster");

// Document vault — generic file upload to disk
const documentVaultStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    cb(null, path.join(UPLOAD_BASE, "employee-docs"));
  },
  filename(_req, file, cb) {
    const safe = `${Date.now()}_${crypto.randomUUID()}${DOC_EXT[file.mimetype] || ".bin"}`;
    cb(null, safe);
  },
});

const uploadDocumentVault = multer({
  storage: documentVaultStorage,
  fileFilter,
  limits: { fileSize: MAX_SIZE },
}).single("file");

// Leave application supporting document (e.g. medical certificate)
const leaveDocStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    const dir = path.join(UPLOAD_BASE, "leave-docs");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(_req, file, cb) {
    const safe = `${Date.now()}_${crypto.randomUUID()}${DOC_EXT[file.mimetype] || ".bin"}`;
    cb(null, safe);
  },
});

const uploadLeaveDocument = multer({
  storage: leaveDocStorage,
  fileFilter,
  limits: { fileSize: MAX_SIZE },
}).single("document");

// Expense claim bill (receipt / invoice) - never served publicly, see expenseController.downloadBill
const expenseBillStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    const dir = path.join(UPLOAD_BASE, "expense-bills");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(_req, file, cb) {
    cb(null, `${Date.now()}_${crypto.randomUUID()}${DOC_EXT[file.mimetype] || ".bin"}`);
  },
});

const uploadExpenseBill = multer({
  storage: expenseBillStorage,
  fileFilter,
  limits: { fileSize: MAX_SIZE, files: 5 },
}).array("bills", 5);

// Attendance self-mark selfie upload (mobile geofenced check-in/out)
const attendanceSelfieStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    const dir = path.join(UPLOAD_BASE, "attendance-selfies");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    // Unguessable: selfies are served publicly so <img> tags work, the name is the only secret.
    const safe = `${safeId(req.user.company)}_${safeId(req.user._id)}_${Date.now()}_${crypto.randomBytes(8).toString("hex")}${IMAGE_EXT[file.mimetype] || ".jpg"}`;
    cb(null, safe);
  },
});

const uploadAttendanceSelfie = multer({
  storage: attendanceSelfieStorage,
  fileFilter: imageFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("selfie");

// Face enrollment photo — kept in memory only, forwarded to the face-recognition
// service and discarded (only the resulting embedding is persisted).
const uploadFaceEnrollPhoto = multer({
  storage: multer.memoryStorage(),
  fileFilter: imageFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("photo");

// Persists an in-memory photo (kiosk punch) to the same folder as app selfies and returns its file name.
const saveAttendanceSelfieBuffer = async (file, companyId, employeeId) => {
  const dir = path.join(UPLOAD_BASE, "attendance-selfies");
  await fs.promises.mkdir(dir, { recursive: true });
  const name = `${safeId(companyId)}_${safeId(employeeId)}_${Date.now()}_${crypto.randomBytes(8).toString("hex")}${IMAGE_EXT[file.mimetype] || ".jpg"}`;
  await fs.promises.writeFile(path.join(dir, name), file.buffer);
  return name;
};

// Task attachments (reference images / videos / documents and submitted work). Private folder, never served statically.
// Content is verified after upload (taskController.vetTaskFiles) because the client's MIME type cannot be trusted.
const taskFileStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    const dir = path.join(UPLOAD_BASE, "task-files");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(_req, _file, cb) {
    cb(null, `${Date.now()}_${crypto.randomBytes(12).toString("hex")}.upload`);
  },
});

const uploadTaskFiles = multer({
  storage: taskFileStorage,
  limits: { fileSize: 100 * 1024 * 1024, files: 10 },
}).array("files", 10);

module.exports = {
  uploadTaskFiles,
  saveAttendanceSelfieBuffer,
  uploadIdCardImage,
  uploadPayslipBackground,
  uploadEmployeeDocs,
  uploadCompanyLogo,
  uploadDocumentVault,
  uploadLeaveDocument,
  uploadExpenseBill,
  uploadAvatar,
  uploadAnnouncementPoster,
  uploadAttendanceSelfie,
  uploadFaceEnrollPhoto,
  validateMagicBytes,
};
