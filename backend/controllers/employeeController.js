const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const asyncHandler = require("express-async-handler");
const Employee = require("../models/Employee");
const SalaryRevision = require("../models/SalaryRevision");
const Subscription = require("../models/Subscription");

// Plan seat limit (Subscription.maxEmployees). 0/missing = no limit.
const seatsFull = async (company) => {
  const sub = await Subscription.findOne({ company }).select("maxEmployees").lean();
  if (!sub?.maxEmployees) return false;
  return (await Employee.countDocuments({ company, status: "active" })) >= sub.maxEmployees;
};
const SEAT_MSG = "Employee limit of your plan reached. Please contact Pixelate Nest to upgrade.";
const User = require("../models/User");
const Department = require("../models/Department");
const {
  escapeRegex,
  safePagination,
  validateBody,
} = require("../middleware/validate");
const { logAudit } = require("../utils/auditLogger");
const { validateMagicBytes } = require("../middleware/upload");
const Counter = require("../models/Counter");
const { encryptFile, readDecrypted } = require("../utils/docVault");

// EMP#### from an atomic per-company sequence; the first call seeds it from the highest id already issued.
async function nextEmployeeId(company) {
  const seq = await Counter.next(`employee-${company}`, async () => {
    const last = await Employee.findOne({ company }).sort({ createdAt: -1 });
    return last ? parseInt(last.employeeId?.replace(/\D/g, "") || "0") : 0;
  });
  const prefix = (await require("../models/Setting").findOne({ company }).select("employeeIdPrefix").lean())?.employeeIdPrefix || "EMP";
  return prefix === "EMP" ? `EMP${String(seq).padStart(4, "0")}` : `${prefix}${seq}`;
}

// Passwords an admin types for someone else: 8-128 chars with at least one letter and one digit.
const {
  checkPasswordRules,
  generatePassword,
} = require("../utils/passwordPolicy");
const PASSWORD_OK = (pw) => typeof pw === "string" && !checkPasswordRules(pw);
const PASSWORD_MSG =
  'Password needs 8+ characters with an uppercase, a lowercase, a number and a special character, no simple series like 1234 and nothing common like "password".';
const { enrollFace } = require("../services/faceService");
const hik = require("../services/hikvisionService");

const createSchema = {
  firstName: { required: true, type: "string", minLength: 1, maxLength: 80 },
  lastName: { required: true, type: "string", minLength: 1, maxLength: 80 },
  email: { required: true, email: true },
  designation: { required: true, type: "string", minLength: 1, maxLength: 100 },
  joinDate: { required: true, type: "string" },
};

// Phone is the login identifier for OTP login, so one number = one person.
// Compares on the last 10 digits so "+91 98..." and "98..." count as equal.
const last10 = (p) => String(p || "").replace(/\D/g, "").slice(-10);
async function phoneInUse(phone, excludeEmployee) {
  const n = last10(phone);
  if (n.length < 10) return false;
  const tail = { $regex: `${n}$` };
  const [emp, usr] = await Promise.all([
    Employee.findOne({
      phone: tail,
      ...(excludeEmployee ? { _id: { $ne: excludeEmployee._id } } : {}),
    }).select("_id"),
    User.findOne({
      phone: tail,
      ...(excludeEmployee?.user ? { _id: { $ne: excludeEmployee.user } } : {}),
    }).select("_id"),
  ]);
  return !!(emp || usr);
}
const PHONE_TAKEN_MSG =
  "This phone number already belongs to another person. Each person needs a unique phone number.";

const updateSchema = {
  firstName: { type: "string", minLength: 1, maxLength: 80 },
  lastName: { type: "string", minLength: 1, maxLength: 80 },
  designation: { type: "string", minLength: 1, maxLength: 100 },
};

const getEmployees = asyncHandler(async (req, res) => {
  // Employee list is bounded by company headcount, not user input — cap high
  // enough that a full company roster never gets silently truncated.
  const { page, limit, skip } = safePagination(req.query, 20, 5000);
  const { search, department, status, type } = req.query;

  const filter = { company: req.user.company };
  if (status) filter.status = status;
  if (department) filter.department = department;
  if (type) filter.employmentType = type;
  if (search) {
    const s = escapeRegex(search.slice(0, 100));
    filter.$or = [
      { firstName: { $regex: s, $options: "i" } },
      { lastName: { $regex: s, $options: "i" } },
      { email: { $regex: s, $options: "i" } },
      { employeeId: { $regex: s, $options: "i" } },
    ];
  }

  const total = await Employee.countDocuments(filter);
  const employees = await Employee.find(filter)
    .populate("department", "name code")
    .populate("reportingTo", "firstName lastName")
    .populate("shift", "name startTime endTime")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);

  // Convert large binary fields to lightweight flags before sending to client
  const data = employees.map((e) => {
    const obj = e.toObject();
    obj.deviceFaceTemplate = !!obj.deviceFaceTemplate;
    return obj;
  });

  res.json({
    success: true,
    data,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
});

const getEmployee = asyncHandler(async (req, res) => {
  const employee = await Employee.findOne({
    _id: req.params.id,
    company: req.user.company,
  })
    .populate("department", "name code")
    .populate("reportingTo", "firstName lastName designation");
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }
  res.json({ success: true, data: employee });
});

const getMyEmployee = asyncHandler(async (req, res) => {
  let employee = await Employee.findOne({ user: req.user._id })
    .populate("department", "name code shiftStartTime shiftEndTime")
    .populate("reportingTo", "firstName lastName designation");

  // Fallback: match by email within the same company if user field isn't linked
  if (!employee && req.user.email && req.user.company) {
    employee = await Employee.findOne({
      email: req.user.email.toLowerCase(),
      company: req.user.company,
    })
      .populate("department", "name code shiftStartTime shiftEndTime")
      .populate("reportingTo", "firstName lastName designation");

    // Auto-link: update the user field so future lookups are instant
    if (employee) {
      await Employee.findByIdAndUpdate(employee._id, { user: req.user._id });
    }
  }

  if (!employee) {
    res.status(404);
    throw new Error("No employee record linked to your account");
  }
  res.json({ success: true, data: employee });
});

// Older mobile builds send different names than the ones we store; map them across.
const FIELD_ALIASES = {
  joiningDate: "joinDate",
  bankAccountNumber: "bankAccount",
  enableOvertime: "otEnabled",
  defaultPassword: "password",
};
const acceptJoiningDate = (req, res, next) => {
  if (req.body) {
    for (const [from, to] of Object.entries(FIELD_ALIASES)) {
      if (req.body[from] !== undefined && !req.body[to]) req.body[to] = req.body[from];
    }
  }
  next();
};

const createEmployee = [
  acceptJoiningDate,
  validateBody(createSchema),
  asyncHandler(async (req, res) => {
    const {
      firstName,
      lastName,
      email,
      designation,
      joinDate,
      phone,
      department,
      employmentType,
      salary,
      bankAccount,
      accountHolderName,
      ifscCode,
      bankName,
      panNumber,
      aadharNumber,
      pfEnabled,
      pfNumber,
      uanNumber,
      esicNumber,
      address,
      permanentAddress,
      permanentCity,
      permanentState,
      permanentPincode,
      city,
      state,
      pincode,
      emergencyContact,
      gender,
      dateOfBirth,
      reportingTo,
      avatar,
      shift,
      shiftName,
      isCustomShift,
      customShift,
      fatherName,
      motherName,
      spouseName,
      marriageAnniversary,
      maritalStatus,
      bloodGroup,
      nationality,
      religion,
      personalEmail,
      alternatePhone,
      qualification,
      totalExperience,
      previousCompany,
      role,
      headOfDepartment,
    } = req.body;

    const normalizedEmail = email.toLowerCase().trim();

    if (phone && (await phoneInUse(phone))) {
      res.status(409);
      throw new Error(PHONE_TAKEN_MSG);
    }

    const ROLES = ["super_admin", "hr_manager", "department_head", "employee"];
    if (role && !ROLES.includes(role)) {
      res.status(400);
      throw new Error("Invalid role");
    }
    // Only a super_admin may hand out the privileged roles.
    if (
      ["super_admin", "hr_manager"].includes(role) &&
      req.user.role !== "super_admin"
    ) {
      res.status(403);
      throw new Error("Only a super admin can assign this role");
    }
    if (role === "department_head" && !headOfDepartment) {
      res.status(400);
      throw new Error(
        "headOfDepartment is required when role is department_head",
      );
    }

    if (salary !== undefined && (isNaN(Number(salary)) || Number(salary) < 0)) {
      res.status(400);
      throw new Error("Invalid salary value");
    }

    if (await seatsFull(req.user.company)) {
      res.status(403);
      throw new Error(SEAT_MSG);
    }

    let userId;
    const existingUser = await User.findOne({ email: normalizedEmail });
    // An email that already belongs to a login in ANOTHER organisation must never be linked or re-roled from here.
    if (
      existingUser &&
      String(existingUser.company || "") !== String(req.user.company || "")
    ) {
      res.status(409);
      throw new Error(
        "An account with this email already exists in another organisation",
      );
    }
    // A login can belong to only one employee. Linking a second employee to it
    // is what made two people share one account (Chotu opened Prashant's).
    if (existingUser && (await Employee.exists({ user: existingUser._id }))) {
      res.status(409);
      throw new Error(
        "This email is already linked to another employee's login. Use a different email.",
      );
    }
    if (existingUser) {
      userId = existingUser._id;
      if (role) {
        await User.findByIdAndUpdate(userId, {
          role,
          department: role === "department_head" ? headOfDepartment : undefined,
        });
      }
    } else {
      const { password: providedPassword } = req.body;
      if (providedPassword && !PASSWORD_OK(providedPassword)) {
        res.status(400);
        throw new Error(PASSWORD_MSG);
      }
      const tempPassword = providedPassword
        ? providedPassword
        : generatePassword();
      const user = await User.create({
        name: `${firstName.trim()} ${lastName.trim()}`,
        email: normalizedEmail,
        password: tempPassword,
        role: role || "employee",
        department: role === "department_head" ? headOfDepartment : undefined,
        company: req.user.company,
      });
      userId = user._id;
    }

    if (role === "department_head") {
      await Department.findOneAndUpdate(
        { _id: headOfDepartment, company: req.user.company },
        { head: userId },
      );
    }

    const empId = await nextEmployeeId(req.user.company);

    const employee = await Employee.create({
      user: userId,
      company: req.user.company,
      employeeId: empId,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: normalizedEmail,
      designation: designation.trim(),
      joinDate,
      phone: phone || undefined,
      department:
        department ||
        (role === "department_head" ? headOfDepartment : undefined),
      employmentType: employmentType || "full_time",
      salary: salary !== undefined ? Number(salary) : 0,
      salaryHistory: [
        {
          amount: salary !== undefined ? Number(salary) : 0,
          effectiveFrom: joinDate || new Date(),
          changedBy: req.user._id,
          changedByName: req.user.name,
        },
      ],
      bankAccount: bankAccount || undefined,
      accountHolderName: accountHolderName || undefined,
      ifscCode: ifscCode || undefined,
      bankName: bankName || undefined,
      panNumber: panNumber || undefined,
      aadharNumber: aadharNumber || undefined,
      pfEnabled: pfEnabled === true || pfEnabled === "true",
      pfNumber: pfNumber || undefined,
      uanNumber: uanNumber || undefined,
      esicNumber: esicNumber || undefined,
      address: address || undefined,
      permanentAddress: permanentAddress || undefined,
      city: city || undefined,
      state: state || undefined,
      pincode: pincode || undefined,
      permanentCity: permanentCity || undefined,
      permanentState: permanentState || undefined,
      permanentPincode: permanentPincode || undefined,
      emergencyContact: emergencyContact || undefined,
      gender: gender || undefined,
      dateOfBirth: dateOfBirth || undefined,
      reportingTo: reportingTo || undefined,
      avatar: avatar || undefined,
      shift: isCustomShift ? undefined : shift || undefined,
      shiftName: isCustomShift ? "Custom" : shiftName || "General",
      isCustomShift: isCustomShift === true,
      customShift: isCustomShift ? customShift : undefined,
      fatherName: fatherName || undefined,
      motherName: motherName || undefined,
      spouseName: spouseName || undefined,
      marriageAnniversary: marriageAnniversary || undefined,
      maritalStatus: maritalStatus || undefined,
      bloodGroup: bloodGroup || undefined,
      nationality: nationality || undefined,
      religion: religion || undefined,
      personalEmail: personalEmail || undefined,
      alternatePhone: alternatePhone || undefined,
      qualification: qualification || undefined,
      totalExperience: totalExperience || undefined,
      previousCompany: previousCompany || undefined,
      // The form sends these on create too; they used to be dropped (only the edit path saved them).
      ...Object.fromEntries(
        ["otEnabled", "otRate", "geofenceAttendanceEnabled", "geofenceMode", "geofenceLat", "geofenceLng", "geofenceRadiusMeters", "geofenceStrict", "workDaysPerWeek", "workScheduleType", "customWorkDays", "biometricUserId"]
          .filter((k) => req.body[k] !== undefined && req.body[k] !== "")
          .map((k) => [k, req.body[k]]),
      ),
    });

    await logAudit(req, "employee_created", "Employee", employee._id, {
      employeeId: employee.employeeId,
      name: `${employee.firstName} ${employee.lastName}`,
    });
    hik.safePush(req.user.company, employee);
    res.status(201).json({ success: true, data: employee });
  }),
];

const updateEmployee = [
  acceptJoiningDate,
  validateBody(updateSchema),
  asyncHandler(async (req, res) => {
    const employee = await Employee.findOne({
      _id: req.params.id,
      company: req.user.company,
    });
    if (!employee) {
      res.status(404);
      throw new Error("Employee not found");
    }

    const allowed = [
      "firstName",
      "lastName",
      "designation",
      "joinDate",
      "phone",
      "department",
      "employmentType",
      "salary",
      "bankAccount",
      "accountHolderName",
      "ifscCode",
      "bankName",
      "panNumber",
      "aadharNumber",
      "pfEnabled",
      "pfNumber",
      "uanNumber",
      "esicNumber",
      "address",
      "emergencyContact",
      "gender",
      "dateOfBirth",
      "reportingTo",
      "avatar",
      "status",
      "exitDate",
      "biometricUserId",
      "shift",
      "shiftName",
      "isCustomShift",
      "customShift",
      "workDaysPerWeek",
      "workScheduleType",
      "customWorkDays",
      "otEnabled",
      "otRate",
      "geofenceAttendanceEnabled",
      "geofenceMode",
      "geofenceLat",
      "geofenceLng",
      "geofenceRadiusMeters",
      "geofenceStrict",
      // Personal details
      "fatherName",
      "motherName",
      "spouseName",
      "marriageAnniversary",
      "maritalStatus",
      "bloodGroup",
      "nationality",
      "religion",
      "personalEmail",
      "alternatePhone",
      "permanentAddress",
      "permanentCity",
      "permanentState",
      "permanentPincode",
      "city",
      "state",
      "pincode",
      // Professional background
      "qualification",
      "totalExperience",
      "previousCompany",
    ];

    // Fields that hold ObjectId references — empty string must become undefined,
    // otherwise Mongoose throws a BSONError trying to cast "" to ObjectId.
    const objectIdFields = new Set(["shift", "department", "reportingTo"]);
    // Fields with a Mongoose enum — "" isn't a valid enum value, so it must
    // become undefined instead of being cast as-is (e.g. cleared bloodGroup).
    const enumFields = new Set([
      "employmentType",
      "status",
      "maritalStatus",
      "bloodGroup",
      "gender",
      "workScheduleType",
      "geofenceMode",
    ]);

    const previousSalary = employee.salary;
    const previousPhone = employee.phone;
    if (
      typeof req.body.phone === "string" &&
      req.body.phone &&
      last10(req.body.phone) !== last10(previousPhone) &&
      (await phoneInUse(req.body.phone, employee))
    ) {
      res.status(409);
      throw new Error(PHONE_TAKEN_MSG);
    }

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        const val = req.body[key];
        // A blank joining date must not wipe the saved one.
        if (key === "joinDate" && !val) continue;
        employee[key] =
          (objectIdFields.has(key) || enumFields.has(key)) && val === ""
            ? undefined
            : val;
      }
    }

    if (
      employee.salary !== undefined &&
      (isNaN(Number(employee.salary)) || Number(employee.salary) < 0)
    ) {
      res.status(400);
      throw new Error("Invalid salary value");
    }

    if (
      req.body.salary !== undefined &&
      Number(employee.salary) !== previousSalary
    ) {
      employee.salaryHistory = employee.salaryHistory || [];
      employee.salaryHistory.push({
        amount: Number(employee.salary),
        effectiveFrom: new Date(),
        changedBy: req.user._id,
        changedByName: req.user.name,
      });
      // Keep the readable history/report complete when salary is edited from the employee form too.
      const delta = Number(employee.salary) - (Number(previousSalary) || 0);
      await SalaryRevision.create({
        company: employee.company,
        employee: employee._id,
        effectiveDate: new Date(),
        previousSalary: Number(previousSalary) || 0,
        newSalary: Number(employee.salary),
        changeAmount: delta,
        changePct:
          previousSalary > 0
            ? Math.round((delta / previousSalary) * 1000) / 10
            : 0,
        kind: delta >= 0 ? "increment" : "decrease",
        reason:
          String(req.body.salaryChangeReason || "").trim() ||
          "Updated from employee profile",
        previousDesignation: employee.designation,
        createdBy: req.user._id,
        createdByName: req.user.name,
      });
    }

    if (req.body.role !== undefined) {
      const ROLES = [
        "super_admin",
        "hr_manager",
        "department_head",
        "employee",
      ];
      if (!ROLES.includes(req.body.role)) {
        res.status(400);
        throw new Error("Invalid role");
      }
      if (
        ["super_admin", "hr_manager"].includes(req.body.role) &&
        req.user.role !== "super_admin"
      ) {
        res.status(403);
        throw new Error("Only a super admin can assign this role");
      }
      if (req.body.role === "department_head" && !req.body.headOfDepartment) {
        res.status(400);
        throw new Error(
          "headOfDepartment is required when role is department_head",
        );
      }
      const before = await User.findById(employee.user).select("role").lean();
      if (before && before.role !== req.body.role)
        await logAudit(req, "role.changed", "Employee", employee._id, {
          name: `${employee.firstName} ${employee.lastName}`,
          from: before.role,
          to: req.body.role,
        });
      await User.findByIdAndUpdate(employee.user, {
        role: req.body.role,
        department:
          req.body.role === "department_head"
            ? req.body.headOfDepartment
            : undefined,
      });
      if (req.body.role === "department_head") {
        await Department.findOneAndUpdate(
          { _id: req.body.headOfDepartment, company: req.user.company },
          { head: employee.user },
        );
        employee.department = req.body.headOfDepartment;
      }
    }

    // Keep the login account's phone in step with the employee's phone, otherwise
    // phone-OTP login keeps resolving the old number to the wrong person.
    if (
      typeof req.body.phone === "string" &&
      last10(employee.phone) !== last10(previousPhone)
    ) {
      await User.findByIdAndUpdate(employee.user, {
        phone: employee.phone,
        phoneVerified: false,
      });
    }

    // Email is also the employee's login, so change both together (it was
    // previously dropped silently because it wasn't in the allowed list).
    if (typeof req.body.email === "string") {
      const newEmail = req.body.email.toLowerCase().trim();
      if (newEmail && newEmail !== employee.email) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
          res.status(400);
          throw new Error("Enter a valid email address");
        }
        const [userTaken, empTaken] = await Promise.all([
          User.findOne({ email: newEmail, _id: { $ne: employee.user } }),
          Employee.findOne({
            email: newEmail,
            company: req.user.company,
            _id: { $ne: employee._id },
          }),
        ]);
        if (userTaken || empTaken) {
          res.status(409);
          throw new Error("This email is already used by another account");
        }
        await User.findByIdAndUpdate(employee.user, { email: newEmail });
        employee.email = newEmail;
      }
    }

    // The login account shows User.name, so keep it in step with the employee's name.
    if (req.body.firstName !== undefined || req.body.lastName !== undefined) {
      await User.findByIdAndUpdate(employee.user, {
        name: `${employee.firstName} ${employee.lastName || ""}`.trim(),
      });
    }

    await employee.save();
    await employee.populate("department", "name code");
    await logAudit(req, "employee_updated", "Employee", employee._id, {
      employeeId: employee.employeeId,
      name: `${employee.firstName} ${employee.lastName}`,
    });
    res.json({ success: true, data: employee });
  }),
];

const deleteEmployee = asyncHandler(async (req, res) => {
  const employee = await Employee.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }
  employee.status = "terminated";
  await employee.save();
  await logAudit(req, "employee_terminated", "Employee", employee._id, {
    employeeId: employee.employeeId,
    name: `${employee.firstName} ${employee.lastName}`,
  });
  res.json({ success: true, message: "Employee terminated" });
});

const resetEmployeePassword = asyncHandler(async (req, res) => {
  const employee = await Employee.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }

  const { password } = req.body;
  if (!PASSWORD_OK(password)) {
    res.status(400);
    throw new Error(PASSWORD_MSG);
  }

  const linkedUser = await User.findOne({ email: employee.email });
  if (!linkedUser) {
    res.status(404);
    throw new Error("No login account found for this employee");
  }

  linkedUser.password = password;
  await linkedUser.save();

  res.json({ success: true, message: "Password updated successfully" });
});

const bulkImportEmployees = asyncHandler(async (req, res) => {
  const { employees: rows } = req.body;
  if (!Array.isArray(rows) || rows.length === 0) {
    res.status(400);
    throw new Error("employees array is required");
  }
  if (rows.length > 200) {
    res.status(400);
    throw new Error("Maximum 200 employees per import");
  }

  const Department = require("../models/Department");
  const Shift = require("../models/Shift");

  const [allDepts, allShifts] = await Promise.all([
    Department.find({ company: req.user.company }),
    Shift.find({ company: req.user.company }),
  ]);

  const results = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      const firstName = (row.firstName || "").trim();
      const lastName = (row.lastName || "").trim();
      const email = (row.email || "").toLowerCase().trim();
      const designation = (row.designation || "").trim();
      const joinDate = row.joinDate;

      if (!firstName || !lastName || !email || !designation || !joinDate) {
        results.push({
          row: i + 1,
          status: "error",
          message:
            "Missing required field (firstName, lastName, email, designation, joinDate)",
        });
        continue;
      }

      if (await seatsFull(req.user.company)) {
        results.push({ row: i + 1, status: "error", message: SEAT_MSG });
        continue;
      }

      const deptMatch = allDepts.find(
        (d) => d.name.toLowerCase() === (row.department || "").toLowerCase(),
      );
      const shiftMatch = allShifts.find(
        (s) => s.name.toLowerCase() === (row.shiftName || "").toLowerCase(),
      );

      let userId;
      const existingUser = await User.findOne({ email });
      if (
        existingUser &&
        String(existingUser.company || "") !== String(req.user.company || "")
      ) {
        results.push({
          row: i + 1,
          status: "error",
          message: "Email already belongs to another organisation",
        });
        continue;
      }
      if (existingUser) {
        userId = existingUser._id;
      } else {
        const tempPassword =
          row.password && PASSWORD_OK(row.password)
            ? row.password
            : generatePassword();
        const user = await User.create({
          name: `${firstName} ${lastName}`,
          email,
          password: tempPassword,
          role: "employee",
          company: req.user.company,
        });
        userId = user._id;
      }

      const empId = await nextEmployeeId(req.user.company);

      const employee = await Employee.create({
        user: userId,
        company: req.user.company,
        employeeId: empId,
        firstName,
        lastName,
        email,
        designation,
        joinDate,
        phone: row.phone || undefined,
        department: deptMatch?._id || undefined,
        employmentType: row.employmentType || "full_time",
        salary: Number(row.salary) || 0,
        gender: row.gender || undefined,
        dateOfBirth: row.dateOfBirth || undefined,
        address: row.address || undefined,
        emergencyContact: row.emergencyContact || undefined,
        bankAccount: row.bankAccount || undefined,
        accountHolderName: row.accountHolderName || undefined,
        ifscCode: row.ifscCode || undefined,
        bankName: row.bankName || undefined,
        panNumber: row.panNumber || undefined,
        aadharNumber: row.aadharNumber || undefined,
        uanNumber: row.uanNumber || undefined,
        esicNumber: row.esicNumber || undefined,
        pfNumber: row.pfNumber || undefined,
        shift: shiftMatch?._id || undefined,
        shiftName: shiftMatch?.name || row.shiftName || "General",
      });

      results.push({
        row: i + 1,
        status: "success",
        employeeId: employee.employeeId,
        name: `${firstName} ${lastName}`,
      });
    } catch (err) {
      results.push({ row: i + 1, status: "error", message: err.message });
    }
  }

  const imported = results.filter((r) => r.status === "success").length;
  const failed = results.filter((r) => r.status === "error").length;

  res.json({ success: true, imported, failed, results });
});

// POST /employees/:id/documents  (multipart via multer)
const uploadEmployeeDocuments = asyncHandler(async (req, res) => {
  const employee = await Employee.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }

  const files = req.files || {};
  const saveDoc = async (field, empField) => {
    if (!files[field]?.[0]) return;
    await validateMagicBytes(files[field][0].path); // throws + deletes file if invalid
    encryptFile(files[field][0].path); // KYC scans are encrypted at rest
    if (employee[empField]) {
      const old = path.join(__dirname, "../", employee[empField]);
      if (fs.existsSync(old)) fs.unlinkSync(old);
    }
    employee[empField] = path
      .relative(path.join(__dirname, "../"), files[field][0].path)
      .replace(/\\/g, "/");
  };

  await saveDoc("aadhaarDoc", "aadhaarDoc");
  await saveDoc("panDoc", "panDoc");
  await saveDoc("resumeDoc", "resumeDoc");

  await employee.save();
  res.json({
    success: true,
    data: {
      aadhaarDoc: employee.aadhaarDoc || null,
      panDoc: employee.panDoc || null,
      resumeDoc: employee.resumeDoc || null,
    },
  });
});

// GET /employees/:id/documents/:type  — protected file download
const downloadEmployeeDocument = asyncHandler(async (req, res) => {
  const employee = await Employee.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }

  const { type } = req.params;
  const docPath =
    type === "aadhaar"
      ? employee.aadhaarDoc
      : type === "pan"
        ? employee.panDoc
        : type === "resume"
          ? employee.resumeDoc
          : null;

  if (!docPath) {
    res.status(404);
    throw new Error("Document not found");
  }

  const uploadsRoot = path.resolve(__dirname, "../uploads");
  const abs = path.resolve(__dirname, "../", docPath);

  if (!abs.startsWith(uploadsRoot + path.sep) && abs !== uploadsRoot) {
    res.status(403);
    throw new Error("Access denied");
  }

  if (!fs.existsSync(abs)) {
    res.status(404);
    throw new Error("File missing on server");
  }

  const ext = path.extname(abs).toLowerCase();
  const mime =
    { ".pdf": "application/pdf", ".png": "image/png", ".webp": "image/webp" }[
      ext
    ] || "image/jpeg";
  res
    .set({
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${type}${ext}"`,
      "X-Content-Type-Options": "nosniff",
    })
    .send(readDecrypted(abs));
});

// Enrolls (or re-enrolls) the employee's face embedding for mobile geofenced
// attendance verification, using the internal face-recognition microservice.
// The uploaded photo itself is never persisted — only the resulting embedding.
const enrollEmployeeFace = asyncHandler(async (req, res) => {
  const employee = await Employee.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }
  if (!req.file) {
    res.status(400);
    throw new Error("Photo is required");
  }

  const encoding = await enrollFace(
    req.file.buffer,
    req.file.originalname || "enroll.jpg",
    req.file.mimetype,
  );

  employee.faceDescriptor = encoding;
  await employee.save();

  hik.safePush(req.user.company, employee, req.file.buffer);
  res.json({ success: true, message: "Face enrolled successfully" });
});

// Self-service version for the mobile app: the logged-in employee enrolls
// their own face using a live camera capture (never a gallery photo), so the
// enrolled embedding is captured under the same conditions as check-in
// selfies, which keeps verification accuracy consistent.
const enrollMyFace = asyncHandler(async (req, res) => {
  let employee = await Employee.findOne({ user: req.user._id });
  if (!employee && req.user.email && req.user.company) {
    employee = await Employee.findOne({
      email: req.user.email.toLowerCase(),
      company: req.user.company,
    });
  }
  if (!employee) {
    res.status(404);
    throw new Error("Employee record not found");
  }
  if (!req.file) {
    res.status(400);
    throw new Error("Photo is required");
  }
  // Re-enrolling over an existing face is a reset in disguise, so it follows the same switch.
  if (employee.faceDescriptor?.length === 128 && !(await employeeFaceResetAllowed(req.user.company))) {
    res.status(403);
    throw new Error("Face reset is disabled by your company. Contact HR.");
  }

  const encoding = await enrollFace(
    req.file.buffer,
    req.file.originalname || "enroll.jpg",
    req.file.mimetype,
  );

  employee.faceDescriptor = encoding;
  await employee.save();

  res.json({ success: true, message: "Face enrolled successfully" });
});

// Clears the stored face embedding so the employee can enroll a fresh one.
const resetEmployeeFace = asyncHandler(async (req, res) => {
  const employee = await Employee.findOneAndUpdate(
    { _id: req.params.id, company: req.user.company },
    { $set: { faceDescriptor: [] } },
  );
  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }
  res.json({ success: true, message: "Face reset — please enroll again" });
});

const employeeFaceResetAllowed = async (company) => {
  const s = await require("../models/Setting").findOne({ company }).select("allowEmployeeFaceReset").lean();
  return s?.allowEmployeeFaceReset === true;
};

const resetMyFace = asyncHandler(async (req, res) => {
  if (!(await employeeFaceResetAllowed(req.user.company))) {
    res.status(403);
    throw new Error("Face reset is disabled by your company. Contact HR.");
  }
  const employee = await Employee.findOneAndUpdate(
    { user: req.user._id, company: req.user.company },
    { $set: { faceDescriptor: [] } },
  );
  if (!employee) {
    res.status(404);
    throw new Error("Employee record not found");
  }
  res.json({ success: true, message: "Face reset — please enroll again" });
});

module.exports = {
  getEmployees,
  getEmployee,
  getMyEmployee,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  resetEmployeePassword,
  bulkImportEmployees,
  uploadEmployeeDocuments,
  downloadEmployeeDocument,
  enrollEmployeeFace,
  enrollMyFace,
  resetEmployeeFace,
  resetMyFace,
};
