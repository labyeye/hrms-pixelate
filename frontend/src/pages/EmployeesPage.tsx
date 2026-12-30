import GeofencePicker from "@/components/common/GeofencePicker";
import { GMAPS_KEY } from "@/lib/googleMaps";
import { useState, useEffect, useCallback, useRef } from "react";
import nesthrlogo from "../../assets/nesthr.png";
import { writeSheet, readRows } from "@/lib/sheets";
import { useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import {
  employeeAPI,
  departmentAPI,
  loanAPI,
  transactionAPI,
  shiftAPI,
  payrollAPI,
  attendanceAPI,
  offerLetterAPI,
} from "@/services/api";
import { Employee, Department } from "@/types/hrms";
import { cn, formatDate } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { PrintIdCardDialog } from "@/components/idcard/PrintIdCardDialog";
import {
  OfferLetterOption,
  sentSummary,
  type OfferLetterChoice,
} from "@/components/OfferLetterOption";
import {
  IdCard,
  Plus,
  Search,
  X,
  Users,
  Edit,
  Trash2,
  Eye,
  Upload,
  CheckCircle,
  AlertCircle,
  Clock,
  Banknote,
  ArrowLeft,
  ArrowRight,
  Calendar,
  FileText,
  IndianRupee,
  TrendingUp,
  Gift,
  UserCheck,
  Printer,
  Building2,
  Phone,
  Mail,
  CreditCard,
  Shield,
  FileSpreadsheet,
  Download,
  Loader2,
  ArrowUp,
  ArrowDown,
  UserPlus,
  CalendarCheck,
  CheckSquare,
} from "lucide-react";
import { StatCard } from "@/components/ui/StatCard";
import { ExportMenu } from "@/components/ui/ExportMenu";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { PickerSelect } from "@/components/ui/PickerSelect";
import { AddressFields } from "@/components/employees/AddressFields";
import { useDocOtp } from "@/hooks/use-doc-otp";
import { formatCurrency } from "@/lib/utils";
import { ActionModal } from "@/components/ui/ActionModal";
import CameraCaptureModal from "@/components/employees/CameraCaptureModal";
import { useConfirm } from "@/hooks/use-confirm";
import { useToast } from "@/hooks/use-toast";

const STATUS_COLORS: Record<string, string> = {
  active:
    "border-2 bg-[#00C48C]/10 text-[#00C48C] border-[#00C48C] px-2 py-0.5",
  on_leave:
    "border-2 bg-[#FA731C]/10 text-[#FA731C] border-[#FA731C] px-2 py-0.5",
  inactive: "border-2 bg-gray-100 text-gray-500 border-gray-300 px-2 py-0.5",
  terminated:
    "border-2 bg-[#EF4444]/10 text-[#EF4444] border-[#EF4444] px-2 py-0.5",
  exited:
    "border-2 bg-[#A855F7]/10 text-[#A855F7] border-[#A855F7] px-2 py-0.5",
};

const TYPE_COLORS: Record<string, string> = {
  full_time:
    "border-2 bg-[#024BAB]/10 text-[#024BAB] border-[#024BAB] px-2 py-0.5",
  part_time:
    "border-2 bg-[#A855F7]/10 text-[#A855F7] border-[#A855F7] px-2 py-0.5",
  contract:
    "border-2 bg-[#FA731C]/10 text-[#FA731C] border-[#FA731C] px-2 py-0.5",
  intern:
    "border-2 bg-[#00C48C]/10 text-[#00C48C] border-[#00C48C] px-2 py-0.5",
};

// A different first password for every employee, e.g. K7q4m9z#2t. Letters and digits alternate, so it can never hold a
// series like "abc" or "123", which the server refuses.
const starterPassword = () => {
  const low = "abcdefghjkmnpqrstuvwxyz";
  const digit = "23456789";
  return ["ABCDEFGHJKMNPQRSTUVWXYZ", digit, low, digit, low, digit, low, "@#$%", digit, low]
    .map((from) => from[crypto.getRandomValues(new Uint32Array(1))[0] % from.length])
    .join("");
};

const FORM_TABS = ["Basic Info", "Attendance", "Salary", "Other Info"];

interface EmployeeFormData {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  designation: string;
  department: string;
  employmentType: string;
  joinDate: string;
  salary: string;
  gender: string;
  status: string;
  password: string;
  avatar?: string;
  panNumber: string;
  aadharNumber: string;
  address: string;
  permanentAddress: string;
  permanentCity: string;
  permanentState: string;
  permanentPincode: string;
  city: string;
  state: string;
  pincode: string;
  dateOfBirth: string;
  emergencyContact: string;
  bankAccount: string;
  accountHolderName: string;
  ifscCode: string;
  bankName: string;
  uanNumber: string;
  esicNumber: string;
  pfEnabled: boolean;
  pfNumber: string;
  workDaysPerWeek: string;
  workScheduleType: string;
  customWorkDays: number[];
  otRate: string;
  otEnabled: boolean;
  geofenceAttendanceEnabled: boolean;
  geofenceMode: "specific" | "any";
  geofenceLat: string;
  geofenceLng: string;
  geofenceRadiusMeters: string;
  geofenceStrict: boolean;
  shift: string;
  shiftName: string;
  isCustomShift: boolean;
  customShift: {
    startTime: string;
    endTime: string;
    breakMinutes: string;
    workingHours: string;
    otAfterHours: string;
  };
  // Personal details
  fatherName: string;
  motherName: string;
  spouseName: string;
  marriageAnniversary: string;
  maritalStatus: string;
  bloodGroup: string;
  nationality: string;
  religion: string;
  personalEmail: string;
  alternatePhone: string;
  // Professional background
  qualification: string;
  totalExperience: string;
  previousCompany: string;
  role?: string; // undefined while editing = keep the current role
  headOfDepartment?: string;
}

const EMPTY_FORM: EmployeeFormData = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  designation: "",
  department: "",
  employmentType: "full_time",
  joinDate: "",
  salary: "",
  gender: "male",
  status: "active",
  password: "",
  avatar: "",
  panNumber: "",
  aadharNumber: "",
  address: "",
  permanentAddress: "",
  permanentCity: "",
  permanentState: "",
  permanentPincode: "",
  city: "",
  state: "",
  pincode: "",
  dateOfBirth: "",
  emergencyContact: "",
  bankAccount: "",
  accountHolderName: "",
  ifscCode: "",
  bankName: "",
  uanNumber: "",
  esicNumber: "",
  pfEnabled: false,
  pfNumber: "",
  workDaysPerWeek: "6",
  workScheduleType: "standard",
  customWorkDays: [],
  otRate: "",
  otEnabled: false,
  geofenceAttendanceEnabled: false,
  geofenceMode: "specific",
  geofenceLat: "",
  geofenceLng: "",
  geofenceRadiusMeters: "200",
  geofenceStrict: false,
  shift: "",
  shiftName: "",
  isCustomShift: false,
  customShift: {
    startTime: "",
    endTime: "",
    breakMinutes: "30",
    workingHours: "8",
    otAfterHours: "9",
  },
  fatherName: "",
  motherName: "",
  spouseName: "",
  marriageAnniversary: "",
  maritalStatus: "",
  bloodGroup: "",
  nationality: "Indian",
  religion: "",
  personalEmail: "",
  alternatePhone: "",
  qualification: "",
  totalExperience: "",
  previousCompany: "",
  role: "employee",
  headOfDepartment: "",
};

const ROLE_OPTIONS = [
  { value: "employee", label: "Employee" },
  { value: "department_head", label: "Department Head" },
  { value: "hr_manager", label: "HR Manager" },
  { value: "super_admin", label: "Admin" },
];

export default function EmployeesPage() {
  const navigate = useNavigate();
  const { user: authUser } = useAuth();
  const canAssignRole =
    authUser?.role === "super_admin" || authUser?.role === "hr_manager";
  const confirm = useConfirm();
  const { toast } = useToast();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [payrollNetMap, setPayrollNetMap] = useState<Record<string, number>>(
    {},
  );
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterDept, setFilterDept] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [sortKey, setSortKey] = useState<
    "firstName" | "department" | "joinDate"
  >("firstName");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [showModal, setShowModal] = useState(false);
  const [formTab, setFormTab] = useState(0);
  const [editEmp, setEditEmp] = useState<Employee | null>(null);
  const [form, setForm] = useState<EmployeeFormData>(EMPTY_FORM);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<any[]>([]);
  const [placeBusy, setPlaceBusy] = useState(false);
  // Accepts a Google Maps link / "lat,lng" (exact) or a place name / address (OpenStreetMap search).
  const findPlace = async () => {
    const q = placeQuery.trim();
    if (!q) return;
    const m =
      q.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      q.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
      q.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
    if (m) {
      setForm((f) => ({ ...f, geofenceLat: m[1], geofenceLng: m[2] }));
      setPlaceResults([]);
      return;
    }
    setPlaceBusy(true);
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=in&q=${encodeURIComponent(q)}`,
      );
      setPlaceResults(await r.json());
    } catch {
      setPlaceResults([]);
    } finally {
      setPlaceBusy(false);
    }
  };
  const [docFiles, setDocFiles] = useState<{
    aadhaarDoc?: File;
    panDoc?: File;
    resumeDoc?: File;
  }>({});
  const [faceEnrolling, setFaceEnrolling] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  // Face captured while adding a new employee; enrolled right after the employee is created.
  const [pendingFace, setPendingFace] = useState<File | null>(null);
  const faceEnrollInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [offer, setOffer] = useState<OfferLetterChoice | null>(null);
  const { withOtp, otpModal } = useDocOtp();
  const [sameAddress, setSameAddress] = useState(true);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [allEmps, setAllEmps] = useState<Employee[]>([]);
  const [attSummary, setAttSummary] = useState<Record<string, number>>({});
  const [viewEmp, setViewEmp] = useState<Employee | null>(null);
  // Employees to print ID cards for (one from the action list, or the ticked ones in select mode)
  const [idPrint, setIdPrint] = useState<Employee[] | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [loanModal, setLoanModal] = useState(false);
  const [loanForm, setLoanForm] = useState({
    employee: "",
    type: "loan",
    amount: "",
    monthlyEmi: "",
    reason: "",
  });
  const [savingLoan, setSavingLoan] = useState(false);
  const [txModal, setTxModal] = useState<
    "allowance" | "bonus" | "penalty" | "overtime" | null
  >(null);
  const [txForm, setTxForm] = useState({
    employee: "",
    amount: "",
    hours: "",
    date: new Date().toISOString().split("T")[0],
    remark: "",
  });
  const [savingTx, setSavingTx] = useState(false);
  const [actionModal, setActionModal] = useState<{
    show: boolean;
    type: "success" | "error";
    title: string;
    message: string;
  }>({ show: false, type: "success", title: "", message: "" });

  const [importModal, setImportModal] = useState(false);
  const [importStep, setImportStep] = useState<"guide" | "preview" | "result">(
    "guide",
  );
  const [importRows, setImportRows] = useState<any[]>([]);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    imported: number;
    failed: number;
    results: any[];
  } | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = { limit: "5000" };
      if (search) params.search = search;
      if (filterDept) params.department = filterDept;
      if (filterStatus) params.status = filterStatus;
      const now = new Date();
      const [empRes, deptRes, shiftRes, payrollRes, allRes, attRes] =
        await Promise.all([
          employeeAPI.getAll(params),
          departmentAPI.getAll(),
          shiftAPI.getAll(),
          payrollAPI.getAll({
            month: String(now.getMonth() + 1),
            year: String(now.getFullYear()),
            limit: "5000",
          }),
          employeeAPI.getAll({ limit: "5000" }),
          attendanceAPI
            .getSummary({
              month: String(now.getMonth() + 1),
              year: String(now.getFullYear()),
            })
            .catch(() => null),
        ]);
      if (empRes.success) setEmployees(empRes.data);
      if (allRes.success) setAllEmps(allRes.data);
      if ((attRes as any)?.success) {
        const m: Record<string, number> = {};
        for (const r of (attRes as any).data) m[r._id] = r.count;
        setAttSummary(m);
      }
      if (deptRes.success) setDepartments(deptRes.data);
      if ((shiftRes as any).success) setShifts((shiftRes as any).data);
      if ((payrollRes as any).success) {
        const map: Record<string, number> = {};
        for (const p of (payrollRes as any).data) {
          const empId =
            typeof p.employee === "object" ? p.employee._id : p.employee;
          if (empId && p.netSalary != null) map[empId] = p.netSalary;
        }
        setPayrollNetMap(map);
      }
    } catch {}
    setLoading(false);
  }, [search, filterDept, filterStatus]);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setEditEmp(null);
    setPendingFace(null);
    setOffer(null);
    setForm({ ...EMPTY_FORM, password: starterPassword() });
    setDocFiles({});
    setAvatarPreview(null);
    setSameAddress(true);
    setFormTab(0);
    setShowModal(true);
  };

  const openEdit = (emp: Employee) => {
    setEditEmp(emp);
    setAvatarPreview(emp.avatar || null);
    setForm({
      firstName: emp.firstName,
      lastName: emp.lastName,
      email: emp.email,
      phone: emp.phone || "",
      designation: emp.designation,
      department: (emp.department as any)?._id || "",
      employmentType: emp.employmentType,
      joinDate: emp.joinDate?.split("T")[0] || "",
      salary: String(emp.salary || ""),
      gender: emp.gender || "male",
      status: emp.status,
      password: "",
      avatar: emp.avatar || "",
      panNumber: (emp as any).panNumber || "",
      aadharNumber: (emp as any).aadharNumber || "",
      address: (emp as any).address || "",
      dateOfBirth: (emp as any).dateOfBirth?.split("T")[0] || "",
      emergencyContact: (emp as any).emergencyContact || "",
      bankAccount: (emp as any).bankAccount || "",
      accountHolderName: (emp as any).accountHolderName || "",
      ifscCode: (emp as any).ifscCode || "",
      bankName: (emp as any).bankName || "",
      uanNumber: (emp as any).uanNumber || "",
      esicNumber: (emp as any).esicNumber || "",
      pfEnabled: !!(emp as any).pfEnabled,
      pfNumber: (emp as any).pfNumber || "",
      workDaysPerWeek: String((emp as any).workDaysPerWeek || 6),
      workScheduleType: (emp as any).workScheduleType || "standard",
      customWorkDays: (emp as any).customWorkDays || [],
      otRate: String((emp as any).otRate || ""),
      otEnabled: (emp as any).otEnabled === true,
      geofenceAttendanceEnabled:
        (emp as any).geofenceAttendanceEnabled === true,
      geofenceMode: (emp as any).geofenceMode === "any" ? "any" : "specific",
      geofenceLat:
        (emp as any).geofenceLat != null
          ? String((emp as any).geofenceLat)
          : "",
      geofenceLng:
        (emp as any).geofenceLng != null
          ? String((emp as any).geofenceLng)
          : "",
      geofenceRadiusMeters: String((emp as any).geofenceRadiusMeters || 200),
      geofenceStrict: (emp as any).geofenceStrict === true,
      shift: (emp as any).shift?._id || (emp as any).shift || "",
      shiftName: (emp as any).shiftName || "",
      isCustomShift: (emp as any).isCustomShift === true,
      customShift: {
        startTime: (emp as any).customShift?.startTime || "",
        endTime: (emp as any).customShift?.endTime || "",
        breakMinutes: String((emp as any).customShift?.breakMinutes ?? 30),
        workingHours: String((emp as any).customShift?.workingHours ?? 8),
        otAfterHours: String((emp as any).customShift?.otAfterHours ?? 9),
      },
      permanentAddress: (emp as any).permanentAddress || "",
      permanentCity: (emp as any).permanentCity || "",
      permanentState: (emp as any).permanentState || "",
      permanentPincode: (emp as any).permanentPincode || "",
      city: (emp as any).city || "",
      state: (emp as any).state || "",
      pincode: (emp as any).pincode || "",
      fatherName: (emp as any).fatherName || "",
      motherName: (emp as any).motherName || "",
      spouseName: (emp as any).spouseName || "",
      marriageAnniversary: (emp as any).marriageAnniversary?.split("T")[0] || "",
      maritalStatus: (emp as any).maritalStatus || "",
      bloodGroup: (emp as any).bloodGroup || "",
      nationality: (emp as any).nationality || "Indian",
      religion: (emp as any).religion || "",
      personalEmail: (emp as any).personalEmail || "",
      alternatePhone: (emp as any).alternatePhone || "",
      qualification: (emp as any).qualification || "",
      totalExperience: (emp as any).totalExperience || "",
      previousCompany: (emp as any).previousCompany || "",
    });
    setDocFiles({});
    const pa = (emp as any).permanentAddress;
    setSameAddress(
      !pa ||
        (pa === (emp as any).address &&
          ((emp as any).permanentPincode || (emp as any).pincode) ===
            (emp as any).pincode),
    );
    setFormTab(0);
    setShowModal(true);
  };

  const onCameraCapture = (file: File) => {
    setCameraOpen(false);
    if (editEmp) handleEnrollFace(file);
    else setPendingFace(file);
  };

  const handleEnrollFace = async (file: File) => {
    if (!editEmp) return;
    setFaceEnrolling(true);
    try {
      await employeeAPI.enrollFace(editEmp._id, file);
      setActionModal({
        show: true,
        type: "success",
        title: "Face Enrolled",
        message:
          "Face captured — this employee can now check in via the mobile app.",
      });
    } catch (err: any) {
      setActionModal({
        show: true,
        type: "error",
        title: "Enrollment Failed",
        message:
          err.message ||
          "Could not enroll face. Use a clear, single-face photo.",
      });
    } finally {
      setFaceEnrolling(false);
      if (faceEnrollInputRef.current) faceEnrollInputRef.current.value = "";
    }
  };

  const handleResetFace = async () => {
    if (!editEmp) return;
    const ok = await confirm({
      title: "Reset face?",
      description:
        "This removes the enrolled face. The employee must enroll again before they can check in from the app.",
    });
    if (!ok) return;
    setFaceEnrolling(true);
    try {
      await employeeAPI.resetFace(editEmp._id);
      setActionModal({
        show: true,
        type: "success",
        title: "Face Reset",
        message: "Face removed — enroll a new one from the app or by upload.",
      });
    } catch (err: any) {
      setActionModal({
        show: true,
        type: "error",
        title: "Reset Failed",
        message: err.message || "Could not reset face.",
      });
    } finally {
      setFaceEnrolling(false);
    }
  };

  const handleSave = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    const ok = await confirm({
      title: editEmp ? "Save employee changes?" : "Add this employee?",
      description: editEmp
        ? "This will update the employee's information."
        : "This will create a new employee record.",
    });
    if (!ok) return;
    if (form.pfEnabled && !form.pfNumber.trim()) {
      setActionModal({
        show: true,
        type: "error",
        title: "PF Number Required",
        message: "Enter the PF number when PF deduction is turned on.",
      });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        ...(sameAddress
          ? {
              permanentAddress: form.address,
              permanentCity: form.city,
              permanentState: form.state,
              permanentPincode: form.pincode,
            }
          : {}),
        salary: Number(form.salary) || 0,
        pfEnabled: form.pfEnabled,
        pfNumber: form.pfEnabled ? form.pfNumber.trim() : form.pfNumber,
        workDaysPerWeek:
          form.workScheduleType === "custom"
            ? form.customWorkDays.length
            : Number(form.workDaysPerWeek) || 6,
        workScheduleType: form.workScheduleType,
        customWorkDays:
          form.workScheduleType === "custom" ? form.customWorkDays : [],
        otRate: Number(form.otRate) || 0,
        geofenceLat:
          form.geofenceLat.trim() === "" ? undefined : Number(form.geofenceLat),
        geofenceLng:
          form.geofenceLng.trim() === "" ? undefined : Number(form.geofenceLng),
        geofenceRadiusMeters: Number(form.geofenceRadiusMeters) || 200,
        geofenceStrict: form.geofenceStrict,
        customShift: form.isCustomShift
          ? {
              startTime: form.customShift.startTime,
              endTime: form.customShift.endTime,
              breakMinutes: Number(form.customShift.breakMinutes) || 30,
              workingHours: Number(form.customShift.workingHours) || 8,
              otAfterHours: Number(form.customShift.otAfterHours) || 9,
            }
          : undefined,
      };
      let savedId = editEmp?._id;
      if (editEmp) {
        await employeeAPI.update(editEmp._id, payload);
      } else {
        const res = await employeeAPI.create(payload);
        savedId = res.data?._id;
      }

      // Enroll the face scanned during "add" now that the employee exists
      let faceFailed = "";
      if (!editEmp && savedId && pendingFace) {
        await employeeAPI.enrollFace(savedId, pendingFace).catch((e: any) => {
          faceFailed = e.message || "Face could not be enrolled";
        });
        setPendingFace(null);
      }

      // Upload documents if any were selected
      if (savedId && (docFiles.aadhaarDoc || docFiles.panDoc)) {
        await employeeAPI.uploadDocuments(savedId, docFiles).catch(() => {});
        setDocFiles({});
      }

      // Optional offer letter. The employee is already saved, so a problem here is only reported.
      let offerNote = "";
      if (!editEmp && savedId && offer) {
        offerNote = await offerLetterAPI
          .issue(offer.templateId, { employeeId: savedId, save: true, send: offer.send })
          .then((r: any) => ` Offer letter saved.${sentSummary(r.data.sent)}`)
          .catch(
            (e: any) =>
              ` Offer letter was not made: ${e.message}. You can issue it from Manage > Letter Templates.`,
          );
        setOffer(null);
      }

      setActionModal({
        show: true,
        // a success box closes by itself in 2 seconds: anything HR must act on has to stay
        type: faceFailed || / not (sent|made):/.test(offerNote) ? "error" : "success",
        title: editEmp ? "Employee Updated" : "Employee Created",
        message: editEmp
          ? "Employee information updated successfully."
          : (faceFailed
              ? `Employee added, but face scan failed: ${faceFailed}. Reopen edit to scan again.`
              : "New employee added successfully.") + offerNote,
      });
      setTimeout(() => {
        setShowModal(false);
        load();
      }, 500);
    } catch (err: any) {
      setActionModal({
        show: true,
        type: "error",
        title: "Error",
        message: err.message || "Failed to save employee",
      });
    }
    setSaving(false);
  };

  const handleDelete = async (id: string) => {
    const ok = await confirm({
      title: "Terminate this employee?",
      description: "This action cannot be undone.",
      confirmText: "Terminate",
      destructive: true,
    });
    if (!ok) return;
    try {
      await employeeAPI.delete(id);
      setActionModal({
        show: true,
        type: "success",
        title: "Employee Terminated",
        message: "Employee has been terminated successfully.",
      });
      load();
    } catch (err: any) {
      setActionModal({
        show: true,
        type: "error",
        title: "Error",
        message: err.message || "Failed to delete employee",
      });
    }
  };

  const IMPORT_HEADERS = [
    { key: "firstName", label: "First Name", required: true, example: "Rahul" },
    { key: "lastName", label: "Last Name", required: true, example: "Sharma" },
    {
      key: "email",
      label: "Email",
      required: true,
      example: "rahul@company.com",
    },
    {
      key: "designation",
      label: "Designation",
      required: true,
      example: "Software Engineer",
    },
    {
      key: "joinDate",
      label: "Join Date",
      required: true,
      example: "2024-01-15",
    },
    { key: "phone", label: "Phone", required: false, example: "9876543210" },
    {
      key: "department",
      label: "Department",
      required: false,
      example: "Engineering",
    },
    {
      key: "employmentType",
      label: "Employment Type",
      required: false,
      example: "full_time",
    },
    { key: "gender", label: "Gender", required: false, example: "male" },
    { key: "salary", label: "Salary", required: false, example: "35000" },
    {
      key: "password",
      label: "Password",
      required: false,
      example: "Kqmvze#482",
    },
    {
      key: "shiftName",
      label: "Shift Name",
      required: false,
      example: "Morning Shift",
    },
    {
      key: "dateOfBirth",
      label: "Date of Birth",
      required: false,
      example: "1995-06-20",
    },
    {
      key: "address",
      label: "Address",
      required: false,
      example: "123 Main St, Mumbai",
    },
    {
      key: "emergencyContact",
      label: "Emergency Contact",
      required: false,
      example: "9876500000",
    },
    {
      key: "bankAccount",
      label: "Bank Account",
      required: false,
      example: "1234567890",
    },
    {
      key: "accountHolderName",
      label: "Account Holder Name",
      required: false,
      example: "Rahul Sharma",
    },
    {
      key: "ifscCode",
      label: "IFSC Code",
      required: false,
      example: "HDFC0001234",
    },
    {
      key: "bankName",
      label: "Bank Name",
      required: false,
      example: "HDFC Bank",
    },
    {
      key: "panNumber",
      label: "PAN Number",
      required: false,
      example: "ABCDE1234F",
    },
    {
      key: "aadharNumber",
      label: "Aadhar Number",
      required: false,
      example: "1234 5678 9012",
    },
    {
      key: "uanNumber",
      label: "UAN Number",
      required: false,
      example: "100123456789",
    },
    {
      key: "esicNumber",
      label: "ESIC Number",
      required: false,
      example: "12345678901234",
    },
    {
      key: "pfNumber",
      label: "PF Number",
      required: false,
      example: "MH/12345/67890",
    },
  ];

  const downloadTemplate = () => {
    const headerRow = IMPORT_HEADERS.map((h) => h.label);
    const exampleRow = IMPORT_HEADERS.map((h) => h.example);
    void writeSheet(
      "nesthr_employees_template.xlsx",
      "Employees",
      [headerRow, exampleRow],
      22,
    );
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    readRows(file)
      .then((raw: any[][]) => {
        if (raw.length < 2) {
          alert("Sheet is empty or has no data rows.");
          return;
        }

        const headerRow = (raw[0] as string[]).map((h) => String(h).trim());
        const labelToKey: Record<string, string> = {};
        IMPORT_HEADERS.forEach((h) => {
          labelToKey[h.label.toLowerCase()] = h.key;
        });

        const parsed = raw
          .slice(1)
          .filter((r) => r.some((c) => c !== ""))
          .map((row) => {
            const obj: Record<string, string> = {};
            headerRow.forEach((hdr, i) => {
              const key = labelToKey[hdr.toLowerCase()];
              if (key) {
                const val = row[i];
                if (val instanceof Date) {
                  obj[key] = val.toISOString().split("T")[0];
                } else {
                  obj[key] = String(val ?? "").trim();
                }
              }
            });
            return obj;
          });

        setImportRows(parsed);
        setImportStep("preview");
      })
      .catch((err: any) => alert(err?.message || "Could not read the file."));
  };

  const handleImport = async () => {
    setImporting(true);
    try {
      const res: any = await employeeAPI.bulkImport(importRows);
      setImportResult({
        imported: res.imported,
        failed: res.failed,
        results: res.results,
      });
      setImportStep("result");
      if (res.imported > 0) load();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err.message || "Import failed",
        variant: "destructive",
      });
    }
    setImporting(false);
  };

  const closeImportModal = () => {
    setImportModal(false);
    setImportStep("guide");
    setImportRows([]);
    setImportResult(null);
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Please upload a valid image file");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      alert("File size must be less than 10MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const MAX = 300;
        const ratio = Math.min(MAX / img.width, MAX / img.height, 1);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * ratio);
        canvas.height = Math.round(img.height * ratio);
        canvas
          .getContext("2d")!
          .drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL("image/jpeg", 0.82);
        setAvatarPreview(compressed);
        setForm((f) => ({ ...f, avatar: compressed }));
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const displayedEmployees = [...employees].sort((a, b) => {
    let cmp = 0;
    if (sortKey === "firstName")
      cmp = (a.firstName ?? "").localeCompare(b.firstName ?? "");
    else if (sortKey === "department")
      cmp = ((a.department as any)?.name ?? "").localeCompare(
        (b.department as any)?.name ?? "",
      );
    else if (sortKey === "joinDate")
      cmp =
        new Date(a.joinDate ?? 0).getTime() -
        new Date(b.joinDate ?? 0).getTime();
    return sortDir === "asc" ? cmp : -cmp;
  });

  const totalSalary = employees.reduce(
    (s, e) => s + ((e as any).salary ?? 0),
    0,
  );
  const totalLoan = employees.reduce(
    (s, e) => s + ((e as any).loanBalance ?? 0),
    0,
  );
  const totalEstBalance = employees.reduce((s, e) => {
    const id = (e as any)._id;
    const net = payrollNetMap[id];
    return (
      s +
      (net != null
        ? net
        : ((e as any).salary ?? 0) - ((e as any).loanBalance ?? 0))
    );
  }, 0);

  const now0 = new Date();
  const newHires = allEmps.filter((e) => {
    const d = e.joinDate ? new Date(e.joinDate) : null;
    return (
      d &&
      d.getMonth() === now0.getMonth() &&
      d.getFullYear() === now0.getFullYear()
    );
  }).length;
  const statusCount = {
    active: allEmps.filter((e) => e.status === "active").length,
    inactive: allEmps.filter((e) => e.status === "inactive").length,
    exited: allEmps.filter((e) => (e.status as string) === "exited").length,
  };
  const attDen =
    (attSummary.present || 0) +
    (attSummary.late || 0) +
    (attSummary.half_day || 0) +
    (attSummary.absent || 0) +
    (attSummary.on_leave || 0);
  const attPct = attDen
    ? Math.round(
        (((attSummary.present || 0) +
          (attSummary.late || 0) +
          (attSummary.half_day || 0) * 0.5) /
          attDen) *
          100,
      )
    : 0;

  const toggleSel = (id: string) =>
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const bulkRun = async (
    label: string,
    fn: (id: string) => Promise<any>,
    destructive = false,
  ) => {
    const ok = await confirm({
      title: `${label} ${selected.size} employee(s)?`,
      description: destructive
        ? "This action cannot be undone."
        : "This updates every selected employee.",
      confirmText: label,
      destructive,
    });
    if (!ok) return;
    setBulkBusy(true);
    let done = 0;
    const total = selected.size;
    for (const id of selected) {
      try {
        await fn(id);
        done++;
      } catch {}
    }
    setBulkBusy(false);
    setSelected(new Set());
    setActionModal({
      show: true,
      type: done === total ? "success" : "error",
      title: `${label}: ${done}/${total} done`,
      message:
        done === total
          ? "Bulk action completed."
          : "Some employees could not be updated.",
    });
    load();
  };

  return (
    <AppLayout title="Employees">
      {otpModal}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 className="font-display font-bold text-2xl text-black">
          Employees
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setSelectMode((v) => !v);
              setSelected(new Set());
            }}
            className={cn(
              "border-2 border-black px-4 py-2 text-sm flex items-center gap-1.5 font-bold transition-colors",
              selectMode
                ? "bg-black text-white"
                : "bg-white text-black hover:bg-gray-50",
            )}
          >
            <CheckSquare className="w-4 h-4" />{" "}
            {selectMode ? "Selecting" : "Select"}
          </button>
          <ExportMenu
            name="employees"
            rows={displayedEmployees}
            cols={[
              { header: "Emp ID", value: (e) => e.employeeId },
              { header: "Name", value: (e) => `${e.firstName} ${e.lastName}` },
              { header: "Department", value: (e: any) => e.department?.name },
              { header: "Designation", value: (e) => e.designation },
              { header: "Phone", value: (e) => e.phone },
              { header: "Email", value: (e) => e.email },
              {
                header: "Join Date",
                value: (e) =>
                  e.joinDate ? String(e.joinDate).slice(0, 10) : "",
              },
              { header: "Salary", value: (e: any) => e.salary ?? 0 },
              { header: "Loan Balance", value: (e: any) => e.loanBalance ?? 0 },
              { header: "Status", value: (e) => e.status },
            ]}
          />
          <button
            onClick={() => {
              setImportModal(true);
              setImportStep("guide");
            }}
            className="border-2 border-black bg-white text-black px-4 py-2 text-sm flex items-center gap-1.5 font-bold hover:bg-gray-50 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#00A36C]" /> Import Excel
          </button>
          <button
            onClick={openAdd}
            className="border-2 border-black bg-[#024BAB] text-white px-4 py-2 text-sm flex items-center gap-1.5 font-bold hover:bg-[#01368A] transition-colors"
          >
            <Plus className="w-4 h-4" /> Add Employee
          </button>
        </div>
      </div>

      <p className="text-xs font-bold text-muted-foreground mb-3">
        {allEmps.length} employees &middot; {statusCount.active} active
        {statusCount.inactive ? ` · ${statusCount.inactive} inactive` : ""}
        {statusCount.exited ? ` · ${statusCount.exited} exited` : ""}
        {" · "}
        {newHires} new this month
      </p>
      <div className="flex flex-wrap gap-2 mb-4">
        <div className="flex items-center gap-2 border-2 border-black bg-white px-3 py-2 flex-1 min-w-48">
          <Search className="w-4 h-4 shrink-0" />
          <input
            type="text"
            placeholder="Search by name, ID, email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-transparent text-sm outline-none w-full font-medium"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <select
            value={filterDept}
            onChange={(e) => setFilterDept(e.target.value)}
            className="w-full border-2 border-black bg-white px-3 py-2 text-sm font-semibold outline-none"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d._id} value={d._id}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full border-2 border-black bg-white px-3 py-2 text-sm font-semibold outline-none"
          >
            <option value="">All Status</option>
            <option value="active">Active</option>
            <option value="on_leave">On Leave</option>
            <option value="inactive">Inactive</option>
            <option value="terminated">Terminated</option>
            <option value="exited">Exited</option>
          </select>
        </div>
        {(filterDept || filterStatus) && (
          <button
            onClick={() => {
              setFilterDept("");
              setFilterStatus("");
            }}
            className="flex items-center gap-1 text-xs font-bold border-2 border-black px-2 py-2 hover:bg-red-50 transition-colors"
          >
            <X className="w-3.5 h-3.5" /> Clear
          </button>
        )}
        <select
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as any)}
          className="border-2 border-black bg-white px-3 py-2 text-sm font-semibold outline-none"
        >
          <option value="firstName">Sort: Name</option>
          <option value="department">Sort: Department</option>
          <option value="joinDate">Sort: Join Date</option>
        </select>
        <button
          onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          className="border-2 border-black bg-white px-3 py-2 text-sm font-semibold flex items-center gap-1"
        >
          {sortDir === "asc" ? (
            <ArrowUp className="w-4 h-4" />
          ) : (
            <ArrowDown className="w-4 h-4" />
          )}
          {sortDir === "asc" ? "Asc" : "Desc"}
        </button>
      </div>

      {selectMode && (
        <div className="flex flex-wrap items-center gap-2 mb-3 border-2 border-black bg-[#024BAB]/5 px-3 py-2">
          <span className="text-sm font-bold">{selected.size} selected</span>
          <button
            className="text-xs font-bold border-2 border-black px-2 py-1 bg-white"
            onClick={() =>
              setSelected(
                selected.size === displayedEmployees.length
                  ? new Set()
                  : new Set(displayedEmployees.map((e) => e._id)),
              )
            }
          >
            {selected.size === displayedEmployees.length
              ? "Clear all"
              : "Select all"}
          </button>
          {selected.size > 0 && (
            <>
              <button
                disabled={bulkBusy}
                className="text-xs font-bold border-2 border-black px-2 py-1 bg-[#00C48C] text-white"
                onClick={() =>
                  bulkRun("Activate", (id) =>
                    employeeAPI.update(id, { status: "active" }),
                  )
                }
              >
                Mark Active
              </button>
              <button
                disabled={bulkBusy}
                className="text-xs font-bold border-2 border-black px-2 py-1 bg-gray-500 text-white"
                onClick={() =>
                  bulkRun("Deactivate", (id) =>
                    employeeAPI.update(id, { status: "inactive" }),
                  )
                }
              >
                Mark Inactive
              </button>
              <button
                disabled={bulkBusy}
                className="text-xs font-bold border-2 border-black px-2 py-1 bg-[#EF4444] text-white"
                onClick={() =>
                  bulkRun("Terminate", (id) => employeeAPI.delete(id), true)
                }
              >
                Terminate
              </button>
              <button
                disabled={bulkBusy}
                className="text-xs font-bold border-2 border-black px-2 py-1 bg-white flex items-center gap-1"
                onClick={() =>
                  setIdPrint(displayedEmployees.filter((e) => selected.has(e._id)))
                }
              >
                <IdCard className="w-3.5 h-3.5" /> Print ID cards
              </button>
              <span className="ml-auto">
                <ExportMenu
                  name="employees_selected"
                  rows={displayedEmployees.filter((e) => selected.has(e._id))}
                  cols={[
                    { header: "Emp ID", value: (e) => e.employeeId },
                    {
                      header: "Name",
                      value: (e) => `${e.firstName} ${e.lastName}`,
                    },
                    { header: "Designation", value: (e) => e.designation },
                    { header: "Status", value: (e) => e.status },
                  ]}
                />
              </span>
            </>
          )}
          {bulkBusy && <Loader2 className="w-4 h-4 animate-spin" />}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <img src={nesthrlogo} alt="NestHR" className="h-16 w-auto" />
        </div>
      ) : employees.length === 0 ? (
        <div className="border-2 border-black bg-white p-12 flex flex-col items-center justify-center">
          <Users className="w-12 h-12 text-muted-foreground/30 mb-3" />
          <p className="font-bold text-black">No employees found</p>
          <p className="text-sm text-muted-foreground mt-1">
            Add your first employee to get started
          </p>
          <button
            onClick={openAdd}
            className="border-2 border-black bg-[#024BAB] text-white px-4 py-2 text-sm mt-4"
          >
            <Plus className="w-4 h-4 inline mr-1" /> Add Employee
          </button>
        </div>
      ) : (
        <>
          {/* Mobile cards */}
          <div className="grid grid-cols-1 gap-3 sm:hidden">
            {displayedEmployees.map((emp) => {
              const sal = (emp as any).salary ?? 0;
              const loan = (emp as any).loanBalance ?? 0;
              const processedNet = payrollNetMap[(emp as any)._id];
              const bal = processedNet != null ? processedNet : sal - loan;
              return (
                <div
                  key={emp._id}
                  className="border-2 border-black bg-white p-4 active:bg-[#024BAB]/5"
                  onClick={() => setViewEmp(emp)}
                >
                  {/* Header row */}
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-11 h-11 border-2 border-black shrink-0 overflow-hidden bg-[#024BAB] flex items-center justify-center text-sm font-bold text-white rounded-full">
                      {emp.avatar ? (
                        <img
                          src={emp.avatar}
                          alt={emp.firstName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        emp.firstName?.[0]?.toUpperCase()
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-black truncate">
                        {emp.firstName} {emp.lastName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {emp.employeeId}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "border-2 text-[10px] capitalize shrink-0",
                        STATUS_COLORS[emp.status],
                      )}
                    >
                      {emp.status.replace("_", " ")}
                    </span>
                  </div>

                  {/* Info grid */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs mb-3">
                    <div>
                      <span className="text-muted-foreground">Dept: </span>
                      <span className="font-bold text-black">
                        {(emp.department as any)?.name || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Joined: </span>
                      <span className="font-bold text-black">
                        {formatDate(emp.joinDate)}
                      </span>
                    </div>
                    <div className="col-span-2 truncate">
                      <span className="text-muted-foreground">Role: </span>
                      <span className="font-bold text-black">
                        {emp.designation}
                      </span>
                    </div>
                  </div>

                  {/* Balance chips */}
                  <div className="grid grid-cols-2 gap-2 mb-3">
                    <div className="bg-[#F8FAFF] border border-black/10 px-3 py-2">
                      <p className="text-[10px] font-bold uppercase text-muted-foreground">
                        Est. Balance
                      </p>
                      {sal ? (
                        <p
                          className={cn(
                            "text-sm font-bold",
                            bal < 0
                              ? "text-[#EF4444]"
                              : bal < sal * 0.3
                                ? "text-amber-600"
                                : "text-[#00C48C]",
                          )}
                        >
                          ₹
                          {bal.toLocaleString("en-IN", {
                            maximumFractionDigits: 0,
                          })}
                        </p>
                      ) : (
                        <p className="text-sm font-bold text-muted-foreground">
                          —
                        </p>
                      )}
                    </div>
                    <div className="bg-[#F8FAFF] border border-black/10 px-3 py-2">
                      <p className="text-[10px] font-bold uppercase text-muted-foreground">
                        Loan Balance
                      </p>
                      {loan > 0 ? (
                        <p className="text-sm font-bold text-[#EF4444]">
                          ₹{loan.toLocaleString()}
                        </p>
                      ) : (
                        <p className="text-sm font-bold text-muted-foreground">
                          —
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div
                    className="flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => setViewEmp(emp)}
                      className="flex-1 flex items-center justify-center gap-1.5 border-2 border-black py-2 text-xs font-bold bg-white hover:bg-[#024BAB]/5"
                    >
                      <Eye className="w-3.5 h-3.5" /> View
                    </button>
                    <button
                      onClick={() => openEdit(emp)}
                      className="flex-1 flex items-center justify-center gap-1.5 border-2 border-black py-2 text-xs font-bold bg-[#024BAB] text-white hover:bg-[#01368A]"
                    >
                      <Edit className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      onClick={() => setIdPrint([emp])}
                      className="p-2 border-2 border-black bg-white hover:bg-[#024BAB]/5"
                      title="View ID Card"
                    >
                      <IdCard className="w-3.5 h-3.5 text-[#024BAB]" />
                    </button>
                    <button
                      onClick={() => handleDelete(emp._id)}
                      className="p-2 border-2 border-black bg-white hover:bg-red-50"
                      title="Terminate"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-red-600" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden sm:block border-2 border-black bg-white overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b-2 border-black bg-[#024BAB]/5">
                  {selectMode && <th className="px-3 py-3 w-8" />}
                  {[
                    "Emp ID",
                    "Employee",
                    "Department",
                    "Designation",
                    "Est. Balance",
                    "Join Date",
                    "Loan Balance",
                    "Status",
                    "Actions",
                  ].map((h) => (
                    <th
                      key={h}
                      className="px-4 py-3 text-left text-xs font-bold text-black uppercase tracking-wider"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {displayedEmployees.map((emp, i) => (
                  <tr
                    key={emp._id}
                    className={cn(
                      "border-b border-black/10 hover:bg-[#024BAB]/5 transition-colors cursor-pointer",
                      i % 2 === 0 ? "" : "bg-[#F8FAFF]",
                    )}
                    onClick={() => setViewEmp(emp)}
                  >
                    {selectMode && (
                      <td
                        className="px-3 py-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={selected.has(emp._id)}
                          onChange={() => toggleSel(emp._id)}
                          className="w-4 h-4 accent-[#024BAB]"
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 text-xs font-bold text-black whitespace-nowrap">
                      {emp.employeeId}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 border-[1px] border-black shrink-0 overflow-hidden bg-[#024BAB] flex items-center justify-center text-xs font-bold text-white rounded-full">
                          {emp.avatar ? (
                            <img
                              src={emp.avatar}
                              alt={emp.firstName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            emp.firstName?.[0]?.toUpperCase()
                          )}
                        </div>
                        <div>
                          <p className="font-bold text-black">
                            {emp.firstName} {emp.lastName}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-black font-medium">
                      {(emp.department as any)?.name || "—"}
                    </td>
                    <td className="px-4 py-3 text-black">{emp.designation}</td>
                    <td className="px-4 py-3 text-xs font-bold">
                      {(() => {
                        const sal = (emp as any).salary ?? 0;
                        const loan = (emp as any).loanBalance ?? 0;
                        const processedNet = payrollNetMap[(emp as any)._id];
                        const bal =
                          processedNet != null ? processedNet : sal - loan;
                        if (!sal)
                          return (
                            <span className="text-muted-foreground">—</span>
                          );
                        return (
                          <span
                            className={
                              bal < 0
                                ? "text-[#EF4444]"
                                : bal < sal * 0.3
                                  ? "text-amber-600"
                                  : "text-[#00C48C]"
                            }
                          >
                            ₹
                            {bal.toLocaleString("en-IN", {
                              maximumFractionDigits: 0,
                            })}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3 text-black text-xs">
                      {formatDate(emp.joinDate)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {(emp as any).loanBalance > 0 ? (
                        <span className="font-bold text-[#EF4444]">
                          ₹{(emp as any).loanBalance.toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "border-2 text-[10px] capitalize",
                          STATUS_COLORS[emp.status],
                        )}
                      >
                        {emp.status.replace("_", " ")}
                      </span>
                    </td>
                    <td
                      className="px-4 py-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setViewEmp(emp)}
                          className="p-1.5 border-2 border-transparent hover:border-black hover:bg-[#024BAB]/10 transition-colors"
                          title="View Profile"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openEdit(emp)}
                          className="p-1.5 border-2 border-transparent hover:border-black hover:bg-[#024BAB]/10 transition-colors"
                          title="Edit"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setIdPrint([emp])}
                          className="p-1.5 border-2 border-transparent hover:border-black hover:bg-[#024BAB]/10 transition-colors"
                          title="View ID Card"
                        >
                          <IdCard className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(emp._id)}
                          className="p-1.5 border-2 border-transparent hover:border-black hover:bg-red-50 transition-colors"
                          title="Terminate"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-red-600" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {}
      {cameraOpen && (
        <CameraCaptureModal
          onCapture={onCameraCapture}
          onClose={() => setCameraOpen(false)}
        />
      )}
      {showModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="border-2 border-black bg-white w-full max-w-3xl max-h-[95vh] flex flex-col">
            {}
            <div className="flex items-center justify-between px-6 py-4 border-b-2 border-black bg-[#024BAB]">
              <div className="flex items-center gap-3">
                {avatarPreview ? (
                  <img
                    src={avatarPreview}
                    alt="avatar"
                    className="w-10 h-10 rounded-full object-cover border-2 border-white"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-white/20 border-2 border-white flex items-center justify-center text-white font-bold">
                    {form.firstName?.[0]?.toUpperCase() || "?"}
                  </div>
                )}
                <div>
                  <h3 className="font-bold text-lg text-white">
                    {editEmp ? "Edit Employee" : "Add Employee"}
                  </h3>
                  {(form.firstName || form.lastName) && (
                    <p className="text-white/70 text-xs">
                      {form.firstName} {form.lastName}
                    </p>
                  )}
                </div>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="text-white hover:text-white/70 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {}
            <div className="flex border-b-2 border-black">
              {FORM_TABS.map((tab, idx) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFormTab(idx)}
                  className={cn(
                    "flex-1 py-3 text-xs font-bold uppercase tracking-wider transition-colors border-r-2 border-black last:border-r-0",
                    formTab === idx
                      ? "bg-[#024BAB] text-white"
                      : "bg-white text-black hover:bg-[#024BAB]/5",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold mr-1.5",
                      formTab === idx
                        ? "bg-white text-[#024BAB]"
                        : "bg-black/10 text-black",
                    )}
                  >
                    {idx + 1}
                  </span>
                  {tab}
                </button>
              ))}
            </div>

            {}
            <form
              onSubmit={handleSave}
              onInvalidCapture={(e) => {
                const el = e.target as HTMLInputElement;
                e.preventDefault();
                const label =
                  el
                    .closest("div")
                    ?.querySelector("label")
                    ?.textContent?.replace("*", "")
                    .trim() ||
                  el.placeholder ||
                  el.name ||
                  "a required field";
                setActionModal({
                  show: true,
                  type: "error",
                  title: "Required Field Missing",
                  message: `Please fill in: ${label}`,
                });
              }}
              className="flex-1 overflow-y-auto flex flex-col"
            >
              <div className="p-6 flex-1">
                {}
                {formTab === 0 && (
                  <div className="space-y-5">
                    {}
                    <div className="flex items-start gap-4 p-4 bg-[#F8FAFF] border-2 border-black">
                      <div className="relative shrink-0">
                        <div className="w-20 h-20 border-2 border-black overflow-hidden bg-[#024BAB] flex items-center justify-center">
                          {avatarPreview ? (
                            <img
                              src={avatarPreview}
                              alt="Preview"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-2xl font-bold text-white">
                              {form.firstName?.[0]?.toUpperCase() || "?"}
                            </span>
                          )}
                        </div>
                        <label
                          htmlFor="avatar-upload"
                          className="absolute -bottom-2 -right-2 w-7 h-7 bg-[#024BAB] border-2 border-black flex items-center justify-center cursor-pointer hover:bg-[#01368A]"
                        >
                          <Upload className="w-3.5 h-3.5 text-white" />
                        </label>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleAvatarUpload}
                          className="hidden"
                          id="avatar-upload"
                        />
                      </div>
                      <div className="flex-1">
                        <p className="text-xs font-bold uppercase tracking-wider text-black mb-1">
                          Profile Photo
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Click the camera icon to upload. PNG, JPG up to 10MB.
                        </p>
                        {avatarPreview && (
                          <button
                            type="button"
                            onClick={() => {
                              setAvatarPreview(null);
                              setForm({ ...form, avatar: "" });
                            }}
                            className="mt-2 text-xs font-bold text-red-600 flex items-center gap-1 hover:underline"
                          >
                            <X className="w-3 h-3" /> Remove photo
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-black mb-1">
                          First Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={form.firstName}
                          onChange={(e) =>
                            setForm({ ...form, firstName: e.target.value })
                          }
                          className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                          placeholder="e.g. Ravi"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-black mb-1">
                          Last Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={form.lastName}
                          onChange={(e) =>
                            setForm({ ...form, lastName: e.target.value })
                          }
                          className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                          placeholder="e.g. Kumar"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-black mb-1">
                          Email Address <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="email"
                          required
                          value={form.email}
                          onChange={(e) =>
                            setForm({ ...form, email: e.target.value })
                          }
                          className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                          placeholder="employee@company.com"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-black mb-1">
                          Mobile Number
                        </label>
                        <PhoneInput
                          value={form.phone}
                          onChange={(v) => setForm({ ...form, phone: v })}
                          placeholder="Mobile number"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-black mb-1">
                          Designation <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={form.designation}
                          onChange={(e) =>
                            setForm({ ...form, designation: e.target.value })
                          }
                          className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                          placeholder="e.g. Senior Engineer"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-black mb-1">
                          Joining Date <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          required
                          value={form.joinDate}
                          onChange={(e) =>
                            setForm({ ...form, joinDate: e.target.value })
                          }
                          className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                        />
                      </div>
                    </div>

                    {canAssignRole && (
                      <div className="grid grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Role
                          </label>
                          <select
                            value={form.role}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                role: e.target.value,
                                headOfDepartment:
                                  e.target.value === "department_head"
                                    ? form.headOfDepartment
                                    : "",
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                          >
                            {ROLE_OPTIONS.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Department
                          </label>
                          <select
                            required
                            value={form.department}
                            onChange={(e) =>
                              setForm({ ...form, department: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                          >
                            <option value="">Select department</option>
                            {departments.map((d) => (
                              <option key={d._id} value={d._id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Employment Type
                          </label>
                          <select
                            value={form.employmentType}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                employmentType: e.target.value,
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                          >
                            <option value="full_time">Full Time</option>
                            <option value="part_time">Part Time</option>
                            <option value="contract">Contract</option>
                            <option value="intern">Intern</option>
                          </select>
                        </div>
                        {form.role === "department_head" && (
                          <div>
                            <label className="block text-xs font-bold text-black mb-1">
                              Head Of Department
                            </label>
                            <select
                              required
                              value={form.headOfDepartment}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  headOfDepartment: e.target.value,
                                })
                              }
                              className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                            >
                              <option value="">Select department</option>
                              {departments.map((d) => (
                                <option key={d._id} value={d._id}>
                                  {d.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}

                    <div>
                      {editEmp && (
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Status
                          </label>
                          <select
                            value={form.status}
                            onChange={(e) =>
                              setForm({ ...form, status: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                          >
                            <option value="active">Active</option>
                            <option value="on_leave">On Leave</option>
                            <option value="inactive">Inactive</option>
                          </select>
                        </div>
                      )}
                      {!editEmp && (
                        <div className="grid grid-cols-3 gap-4">
                          <div>
                            <label className="block text-xs font-bold text-black mb-1">
                              Default Password
                            </label>
                            <input
                              type="text"
                              value={form.password}
                              onChange={(e) =>
                                setForm({ ...form, password: e.target.value })
                              }
                              minLength={6}
                              title="Password must be at least 6 characters"
                              className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                              placeholder="8+ characters, e.g. Kqmvze#482"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-black mb-2">
                              Gender
                            </label>
                            <PickerSelect
                              value={form.gender}
                              onChange={(g) => setForm({ ...form, gender: g })}
                              placeholder="Select gender"
                              options={[
                                { value: "male", label: "Male" },
                                { value: "female", label: "Female" },
                                { value: "other", label: "Other" },
                              ]}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {}
                {formTab === 1 && (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-1">
                        Work Schedule
                      </p>
                      <p className="text-xs text-gray-500 mb-4">
                        How many days per week does this employee work? Used to
                        calculate monthly working days for payroll.
                      </p>
                      <div className="flex gap-3 flex-wrap">
                        {[
                          { val: "5", label: "5 Days", sub: "Mon – Fri" },
                          { val: "6", label: "6 Days", sub: "Mon – Sat" },
                          { val: "7", label: "7 Days", sub: "Mon – Sun" },
                        ].map(({ val, label, sub }) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              setForm({
                                ...form,
                                workDaysPerWeek: val,
                                workScheduleType: "standard",
                                customWorkDays: [],
                              })
                            }
                            className={cn(
                              "flex-1 py-5 border-2 border-black text-sm font-bold transition-colors",
                              form.workScheduleType === "standard" &&
                                form.workDaysPerWeek === val
                                ? "bg-[#024BAB] text-white"
                                : "bg-white text-black hover:bg-[#024BAB]/5",
                            )}
                          >
                            <div className="text-xl font-bold mb-1">
                              {label}
                            </div>
                            <div className="text-xs font-normal opacity-70">
                              {sub}
                            </div>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              workScheduleType: "custom",
                              customWorkDays: form.customWorkDays.length
                                ? form.customWorkDays
                                : [],
                            })
                          }
                          className={cn(
                            "flex-1 py-5 border-2 border-black text-sm font-bold transition-colors",
                            form.workScheduleType === "custom"
                              ? "bg-[#024BAB] text-white"
                              : "bg-white text-black hover:bg-[#024BAB]/5",
                          )}
                        >
                          <div className="text-xl font-bold mb-1">Custom</div>
                          <div className="text-xs font-normal opacity-70">
                            Pick days
                          </div>
                        </button>
                      </div>
                      {form.workScheduleType === "custom" && (
                        <div className="mt-4">
                          <p className="text-xs text-gray-500 mb-3">
                            Select the days this employee works:
                          </p>
                          <div className="flex gap-2 flex-wrap">
                            {[
                              { day: 1, label: "Mon" },
                              { day: 2, label: "Tue" },
                              { day: 3, label: "Wed" },
                              { day: 4, label: "Thu" },
                              { day: 5, label: "Fri" },
                              { day: 6, label: "Sat" },
                              { day: 0, label: "Sun" },
                            ].map(({ day, label }) => {
                              const selected =
                                form.customWorkDays.includes(day);
                              return (
                                <button
                                  key={day}
                                  type="button"
                                  onClick={() => {
                                    const days = selected
                                      ? form.customWorkDays.filter(
                                          (d) => d !== day,
                                        )
                                      : [...form.customWorkDays, day];
                                    setForm({ ...form, customWorkDays: days });
                                  }}
                                  className={cn(
                                    "w-12 h-12 border-2 border-black text-xs font-bold transition-colors",
                                    selected
                                      ? "bg-[#024BAB] text-white"
                                      : "bg-white text-black hover:bg-[#024BAB]/5",
                                  )}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                          {form.customWorkDays.length > 0 && (
                            <p className="text-xs text-[#024BAB] font-bold mt-2">
                              {form.customWorkDays.length} day
                              {form.customWorkDays.length > 1 ? "s" : ""}{" "}
                              selected — attendance will only be tracked on
                              these days
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="border-t-2 border-black pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Overtime & Biometric
                      </p>
                      <div className="flex items-center justify-between p-3 border-2 border-black/10 hover:border-black transition-colors mb-4">
                        <div>
                          <p className="text-sm font-bold text-black">
                            Enable Overtime
                          </p>
                          <p className="text-xs text-muted-foreground">
                            When on, extra hours beyond shift end are counted as
                            OT
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm({ ...form, otEnabled: !form.otEnabled })
                          }
                          className={cn(
                            "w-12 h-6 border-2 border-black transition-colors relative flex-shrink-0",
                            form.otEnabled ? "bg-[#024BAB]" : "bg-gray-200",
                          )}
                        >
                          <span
                            className={cn(
                              "absolute top-0.5 w-4 h-4 bg-white border border-black transition-all",
                              form.otEnabled ? "left-6" : "left-0.5",
                            )}
                          />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Biometric User ID
                          </label>
                          <input
                            type="text"
                            value={(form as any).biometricUserId || ""}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                ["biometricUserId" as any]: e.target.value,
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="Device user ID (e.g. 1, 2, 3)"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="border-t-2 border-black pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Mobile Geofenced Attendance
                      </p>
                      <div className="flex items-center justify-between p-3 border-2 border-black/10 hover:border-black transition-colors mb-4">
                        <div>
                          <p className="text-sm font-bold text-black">
                            Allow Mobile Camera Check-in/out
                          </p>
                          <p className="text-xs text-muted-foreground">
                            When on, this employee can mark attendance from the
                            mobile app using a selfie, either from anywhere or
                            restricted to a specific location
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              geofenceAttendanceEnabled:
                                !form.geofenceAttendanceEnabled,
                            })
                          }
                          className={cn(
                            "w-12 h-6 border-2 border-black transition-colors relative flex-shrink-0",
                            form.geofenceAttendanceEnabled
                              ? "bg-[#024BAB]"
                              : "bg-gray-200",
                          )}
                        >
                          <span
                            className={cn(
                              "absolute top-0.5 w-4 h-4 bg-white border border-black transition-all",
                              form.geofenceAttendanceEnabled
                                ? "left-6"
                                : "left-0.5",
                            )}
                          />
                        </button>
                      </div>
                      {form.geofenceAttendanceEnabled && (
                        <>
                          <div className="flex gap-2 mb-4">
                            <button
                              type="button"
                              onClick={() =>
                                setForm({ ...form, geofenceMode: "any" })
                              }
                              className={cn(
                                "flex-1 text-xs font-bold px-3 py-2.5 border-2 border-black",
                                form.geofenceMode === "any"
                                  ? "bg-[#024BAB] text-white"
                                  : "bg-white text-black hover:bg-[#024BAB]/5",
                              )}
                            >
                              Any Location
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setForm({ ...form, geofenceMode: "specific" })
                              }
                              className={cn(
                                "flex-1 text-xs font-bold px-3 py-2.5 border-2 border-black",
                                form.geofenceMode === "specific"
                                  ? "bg-[#024BAB] text-white"
                                  : "bg-white text-black hover:bg-[#024BAB]/5",
                              )}
                            >
                              Specific Location
                            </button>
                          </div>

                          {form.geofenceMode === "any" ? (
                            <p className="text-xs text-muted-foreground mb-4">
                              This employee can check in/out from anywhere —
                              only face verification is required, no location
                              restriction.
                            </p>
                          ) : (
                            <>
                              <div className="grid grid-cols-3 gap-4 mb-3">
                                <div>
                                  <label className="block text-xs font-bold text-black mb-1">
                                    Latitude
                                  </label>
                                  <input
                                    type="number"
                                    step="any"
                                    value={form.geofenceLat}
                                    onChange={(e) =>
                                      setForm({
                                        ...form,
                                        geofenceLat: e.target.value,
                                      })
                                    }
                                    className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                                    placeholder="e.g. 28.6139"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-black mb-1">
                                    Longitude
                                  </label>
                                  <input
                                    type="number"
                                    step="any"
                                    value={form.geofenceLng}
                                    onChange={(e) =>
                                      setForm({
                                        ...form,
                                        geofenceLng: e.target.value,
                                      })
                                    }
                                    className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                                    placeholder="e.g. 77.2090"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-black mb-1">
                                    Radius (meters){" "}
                                    <span className="font-normal text-gray-500">
                                      {Number(form.geofenceRadiusMeters) >= 1000
                                        ? `= ${(Number(form.geofenceRadiusMeters) / 1000).toLocaleString("en-IN")} km`
                                        : "(1 km = 1000, 100 km = 100000)"}
                                    </span>
                                  </label>
                                  <input
                                    type="number"
                                    min="10"
                                    value={form.geofenceRadiusMeters}
                                    onChange={(e) =>
                                      setForm({
                                        ...form,
                                        geofenceRadiusMeters: e.target.value,
                                      })
                                    }
                                    className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                                    placeholder="200"
                                  />
                                </div>
                              </div>
                              <label className="flex items-start gap-2 mb-3 text-xs">
                                <input
                                  type="checkbox"
                                  checked={form.geofenceStrict}
                                  onChange={(e) => setForm({ ...form, geofenceStrict: e.target.checked })}
                                  className="mt-0.5"
                                />
                                <span>
                                  <b>Strict mode</b> — reject check-in/out outside the radius (no HR approval). Also requires a precise GPS fix.
                                </span>
                              </label>
                              {GMAPS_KEY && (
                                <GeofencePicker
                                  lat={form.geofenceLat}
                                  lng={form.geofenceLng}
                                  radius={form.geofenceRadiusMeters}
                                  onChange={(la, ln) => setForm((f) => ({ ...f, geofenceLat: la, geofenceLng: ln }))}
                                />
                              )}
                              {!GMAPS_KEY && (
                              <div className="mb-3">
                                <label className="text-xs font-bold uppercase tracking-wider block mb-1">
                                  Find office location
                                </label>
                                <div className="flex gap-2">
                                  <input
                                    value={placeQuery}
                                    onChange={(e) => setPlaceQuery(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        findPlace();
                                      }
                                    }}
                                    placeholder="Office name / address, or paste a Google Maps link"
                                    className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                                  />
                                  <button
                                    type="button"
                                    onClick={findPlace}
                                    disabled={placeBusy}
                                    className="text-xs font-bold border-2 border-black bg-[#024BAB] text-white px-4"
                                  >
                                    {placeBusy ? "..." : "Find"}
                                  </button>
                                </div>
                                {placeResults.map((r) => (
                                  <button
                                    key={r.place_id}
                                    type="button"
                                    onClick={() => {
                                      setForm((f) => ({ ...f, geofenceLat: String(r.lat), geofenceLng: String(r.lon) }));
                                      setPlaceResults([]);
                                    }}
                                    className="block w-full text-left text-xs border border-black/30 border-t-0 px-3 py-2 hover:bg-[#024BAB]/5"
                                  >
                                    {r.display_name}
                                  </button>
                                ))}
                                <p className="text-[11px] text-muted-foreground mt-1">
                                  Small business names are often missing in this search. Then open the place in Google Maps and paste its link here.
                                </p>
                              </div>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (!navigator.geolocation) return;
                                  navigator.geolocation.getCurrentPosition(
                                    (pos) => {
                                      // functional update: `form` captured at click time is stale by the time the browser answers
                                      setForm((f) => ({
                                        ...f,
                                        geofenceLat: String(
                                          pos.coords.latitude,
                                        ),
                                        geofenceLng: String(
                                          pos.coords.longitude,
                                        ),
                                      }));
                                    },
                                    () => {
                                      setActionModal({
                                        show: true,
                                        type: "error",
                                        title: "Location Unavailable",
                                        message:
                                          "Could not get your current location. Enter coordinates manually.",
                                      });
                                    },
                                  );
                                }}
                                className="text-xs font-bold text-[#024BAB] border-2 border-[#024BAB] px-3 py-2 hover:bg-[#024BAB]/5"
                              >
                                Use My Current Location
                              </button>
                            </>
                          )}

                          {editEmp ? (
                            <div className="mt-4 pt-4 border-t border-black/10">
                              <p className="text-sm font-bold text-black mb-1">
                                Face Enrollment
                              </p>
                              <p className="text-xs text-muted-foreground mb-3">
                                Recommended: have the employee enroll their own
                                face from the mobile app (uses the front camera,
                                matching how they'll check in). Use this upload
                                only as a fallback — a photo taken under
                                different conditions than their phone selfie may
                                reduce match accuracy.
                              </p>
                              <input
                                ref={faceEnrollInputRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) handleEnrollFace(file);
                                }}
                              />
                              <button
                                type="button"
                                disabled={faceEnrolling}
                                onClick={() => setCameraOpen(true)}
                                className="mr-2 text-xs font-bold text-white bg-[#024BAB] border-2 border-black px-3 py-2 disabled:opacity-50"
                              >
                                Scan Face with Camera
                              </button>
                              <button
                                type="button"
                                disabled={faceEnrolling}
                                onClick={() =>
                                  faceEnrollInputRef.current?.click()
                                }
                                className="text-xs font-bold text-white bg-[#024BAB] border-2 border-black px-3 py-2 disabled:opacity-50"
                              >
                                {faceEnrolling
                                  ? "Enrolling…"
                                  : "Upload Face Photo"}
                              </button>
                              {authUser?.role === "super_admin" && (
                                <button
                                  type="button"
                                  disabled={faceEnrolling}
                                  onClick={handleResetFace}
                                  className="ml-2 text-xs font-bold text-red-600 border-2 border-red-600 px-3 py-2 disabled:opacity-50"
                                >
                                  Reset Face
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="mt-4 pt-4 border-t border-black/10">
                              <p className="text-sm font-bold text-black mb-1">
                                Face Enrollment
                              </p>
                              <p className="text-xs text-muted-foreground mb-3">
                                {pendingFace
                                  ? "Face captured — it will be enrolled when you save this employee."
                                  : "Scan the employee's face with the camera; it is enrolled when you save."}
                              </p>
                              <button
                                type="button"
                                onClick={() => setCameraOpen(true)}
                                className="text-xs font-bold text-white bg-[#024BAB] border-2 border-black px-3 py-2"
                              >
                                {pendingFace ? "Re-scan Face" : "Scan Face with Camera"}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="border-t-2 border-black pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Shift Assignment
                      </p>
                      <div>
                        <label className="block text-xs font-bold text-black mb-1">
                          Shift
                        </label>
                        <select
                          value={form.isCustomShift ? "custom" : form.shift}
                          onChange={(e) => {
                            if (e.target.value === "custom") {
                              setForm({
                                ...form,
                                shift: "",
                                shiftName: "Custom",
                                isCustomShift: true,
                              });
                              return;
                            }
                            const selected = shifts.find(
                              (s) => s._id === e.target.value,
                            );
                            setForm({
                              ...form,
                              shift: e.target.value,
                              shiftName: selected ? selected.name : "",
                              isCustomShift: false,
                            });
                          }}
                          className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                        >
                          <option value="">— No shift assigned —</option>
                          {shifts.map((s) => (
                            <option key={s._id} value={s._id}>
                              {s.name} ({s.startTime} – {s.endTime})
                            </option>
                          ))}
                          <option value="custom">— Custom shift —</option>
                        </select>
                        {shifts.length === 0 && !form.isCustomShift && (
                          <p className="text-xs text-muted-foreground mt-1">
                            No shifts yet. Create one under{" "}
                            <strong>Manage → Shifts</strong>, or pick{" "}
                            <strong>Custom shift</strong> above.
                          </p>
                        )}
                        {form.isCustomShift && (
                          <div className="grid grid-cols-2 gap-3 mt-3 border-2 border-black p-3 bg-[#F5F5F0]">
                            <div>
                              <label className="block text-xs font-bold text-black mb-1">
                                Start Time
                              </label>
                              <input
                                type="time"
                                value={form.customShift.startTime}
                                onChange={(e) =>
                                  setForm({
                                    ...form,
                                    customShift: {
                                      ...form.customShift,
                                      startTime: e.target.value,
                                    },
                                  })
                                }
                                className="border-2 border-black w-full px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-bold text-black mb-1">
                                End Time
                              </label>
                              <input
                                type="time"
                                value={form.customShift.endTime}
                                onChange={(e) =>
                                  setForm({
                                    ...form,
                                    customShift: {
                                      ...form.customShift,
                                      endTime: e.target.value,
                                    },
                                  })
                                }
                                className="border-2 border-black w-full px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-bold text-black mb-1">
                                Break (minutes)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={form.customShift.breakMinutes}
                                onChange={(e) =>
                                  setForm({
                                    ...form,
                                    customShift: {
                                      ...form.customShift,
                                      breakMinutes: e.target.value,
                                    },
                                  })
                                }
                                className="border-2 border-black w-full px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-bold text-black mb-1">
                                OT After (hours)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={form.customShift.otAfterHours}
                                onChange={(e) =>
                                  setForm({
                                    ...form,
                                    customShift: {
                                      ...form.customShift,
                                      otAfterHours: e.target.value,
                                    },
                                  })
                                }
                                className="border-2 border-black w-full px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                              />
                            </div>
                            <p className="text-xs text-muted-foreground col-span-2">
                              This custom shift applies only to this employee
                              and is used directly for their attendance and
                              payroll calculations.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {}
                {formTab === 2 && (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Salary Information
                      </p>
                      <div>
                        <label className="block text-xs font-bold text-black mb-1">
                          {form.pfEnabled ? "Monthly CTC (₹ / Month)" : "Monthly Salary (₹ / Month)"}
                        </label>
                        <input
                          type="number"
                          required
                          min="1"
                          value={form.salary}
                          onChange={(e) =>
                            setForm({ ...form, salary: e.target.value })
                          }
                          className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                          placeholder="e.g. 15000"
                        />
                        <label className="flex items-center gap-2 mt-3 text-xs font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.pfEnabled}
                            onChange={(e) => setForm({ ...form, pfEnabled: e.target.checked })}
                            className="w-4 h-4 accent-[#024BAB]"
                          />
                          PF deduction (salary above is CTC)
                        </label>
                        {form.pfEnabled && (
                          <div className="mt-2">
                            <label className="block text-xs font-bold text-black mb-1">PF Number</label>
                            <input
                              type="text"
                              value={form.pfNumber}
                              onChange={(e) => setForm({ ...form, pfNumber: e.target.value })}
                              className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                              placeholder="PF account number"
                            />
                          </div>
                        )}
                        {form.salary && form.pfEnabled && (() => {
                          const ctc = Number(form.salary) || 0;
                          const ceil = (w: number) => Math.round(Math.min(Math.max(w, 0), 15000) * 12) / 100;
                          const employerPf = ceil(ctc);
                          const gross = ctc - employerPf;
                          const employeePf = ceil(gross);
                          const inHand = gross - employeePf;
                          const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
                          return (
                            <div className="mt-3 border-2 border-black bg-[#F8FAFF] p-3">
                              <p className="text-[10px] font-bold uppercase text-[#024BAB] mb-2">In-hand calculation (full month)</p>
                              {[
                                ["Monthly CTC", inr(ctc)],
                                ["− Employer PF (12%, wage capped ₹15,000)", inr(employerPf)],
                                ["Gross salary", inr(gross)],
                                ["− Employee PF (12%, wage capped ₹15,000)", inr(employeePf)],
                              ].map(([l, v]) => (
                                <div key={l} className="flex justify-between text-xs py-0.5">
                                  <span className="text-muted-foreground">{l}</span>
                                  <span className="font-bold">{v}</span>
                                </div>
                              ))}
                              <div className="flex justify-between text-sm font-bold border-t-2 border-black mt-2 pt-2">
                                <span>In-hand per month</span>
                                <span className="text-[#024BAB]">{inr(inHand)}</span>
                              </div>
                            </div>
                          );
                        })()}
                        {form.salary && (
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            {[
                              {
                                label: "Monthly",
                                value: `₹${Number(form.salary).toLocaleString("en-IN")}`,
                              },
                              {
                                label: "Annual",
                                value: `₹${(Number(form.salary) * 12).toLocaleString("en-IN")}`,
                              },
                            ].map(({ label, value }) => (
                              <div
                                key={label}
                                className="bg-[#F8FAFF] border-2 border-black p-3 text-center"
                              >
                                <p className="text-[10px] font-bold uppercase text-muted-foreground">
                                  {label}
                                </p>
                                <p className="text-sm font-bold text-black mt-0.5">
                                  {value}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      {editEmp && (editEmp.salaryHistory?.length || 0) > 0 && (
                        <div className="mt-4">
                          <p className="text-xs font-bold uppercase tracking-wider text-black mb-2">
                            Salary History
                          </p>
                          <div className="border-2 border-black divide-y-2 divide-black max-h-48 overflow-y-auto">
                            {[...(editEmp.salaryHistory || [])]
                              .sort(
                                (a, b) =>
                                  new Date(b.effectiveFrom).getTime() -
                                  new Date(a.effectiveFrom).getTime(),
                              )
                              .map((h, i) => (
                                <div
                                  key={h._id || i}
                                  className="flex items-center justify-between px-3 py-2 text-sm"
                                >
                                  <span className="text-muted-foreground">
                                    {new Date(
                                      h.effectiveFrom,
                                    ).toLocaleDateString("en-IN", {
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                    })}
                                    {h.changedByName
                                      ? ` — ${h.changedByName}`
                                      : ""}
                                  </span>
                                  <span className="font-bold text-black">
                                    ₹{h.amount.toLocaleString("en-IN")}
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t-2 border-black pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Compliance Numbers
                      </p>
                      <div className="grid grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            PF Number
                          </label>
                          <input
                            type="text"
                            value={form.pfNumber}
                            onChange={(e) =>
                              setForm({ ...form, pfNumber: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="PF account number"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            UAN Number
                          </label>
                          <input
                            type="text"
                            value={form.uanNumber}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                uanNumber: e.target.value
                                  .replace(/\D/g, "")
                                  .slice(0, 12),
                              })
                            }
                            maxLength={12}
                            minLength={12}
                            pattern="\d{12}"
                            title="UAN must be exactly 12 digits"
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="12-digit UAN"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            ESIC Number
                          </label>
                          <input
                            type="text"
                            value={form.esicNumber}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                esicNumber: e.target.value
                                  .replace(/\D/g, "")
                                  .slice(0, 17),
                              })
                            }
                            maxLength={17}
                            minLength={17}
                            pattern="\d{17}"
                            title="ESIC number must be exactly 17 digits"
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="17-digit ESIC number"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {}
                {formTab === 3 && (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Personal Details
                      </p>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Date of Birth
                          </label>
                          <input
                            type="date"
                            value={form.dateOfBirth}
                            onChange={(e) =>
                              setForm({ ...form, dateOfBirth: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Emergency Contact
                          </label>
                          <PhoneInput
                            value={form.emergencyContact}
                            onChange={(v) =>
                              setForm({ ...form, emergencyContact: v })
                            }
                            placeholder="Emergency number"
                          />
                        </div>
                        <div className="col-span-2">
                          <AddressFields
                            addressLabel="Current Address"
                            value={{
                              address: form.address,
                              pincode: form.pincode,
                              city: form.city,
                              state: form.state,
                            }}
                            onChange={(v) => setForm({ ...form, ...v })}
                          />
                        </div>
                        <div className="col-span-2 flex items-center justify-between p-3 border-2 border-black/10 hover:border-black transition-colors">
                          <div>
                            <p className="text-sm font-bold text-black">
                              Permanent address same as current
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Turn off to enter a different permanent address
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSameAddress((v) => !v)}
                            className={cn(
                              "w-12 h-6 border-2 border-black transition-colors relative flex-shrink-0",
                              sameAddress ? "bg-[#024BAB]" : "bg-gray-200",
                            )}
                          >
                            <span
                              className={cn(
                                "absolute top-0.5 w-4 h-4 bg-white border border-black transition-all",
                                sameAddress ? "left-6" : "left-0.5",
                              )}
                            />
                          </button>
                        </div>
                        {!sameAddress && (
                          <div className="col-span-2">
                            <AddressFields
                              addressLabel="Permanent Address"
                              value={{
                                address: form.permanentAddress,
                                pincode: form.permanentPincode,
                                city: form.permanentCity,
                                state: form.permanentState,
                              }}
                              onChange={(v) =>
                                setForm({
                                  ...form,
                                  permanentAddress: v.address,
                                  permanentPincode: v.pincode,
                                  permanentCity: v.city,
                                  permanentState: v.state,
                                })
                              }
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* ── Personal Details ─────────────────────────── */}
                    <div className="border-t-2 border-black pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Personal Details
                      </p>
                      <div className="grid grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Father's Name
                          </label>
                          <input
                            type="text"
                            value={form.fatherName}
                            onChange={(e) =>
                              setForm({ ...form, fatherName: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="Father's full name"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Mother's Name
                          </label>
                          <input
                            type="text"
                            value={form.motherName}
                            onChange={(e) =>
                              setForm({ ...form, motherName: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="Mother's full name"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Marital Status
                          </label>
                          <select
                            value={form.maritalStatus}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                maritalStatus: e.target.value,
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                          >
                            <option value="">Select</option>
                            <option value="single">Single</option>
                            <option value="married">Married</option>
                            <option value="divorced">Divorced</option>
                            <option value="widowed">Widowed</option>
                          </select>
                        </div>
                        {form.maritalStatus === "married" && (
                          <div>
                            <label className="block text-xs font-bold text-black mb-1">
                              Spouse Name
                            </label>
                            <input
                              type="text"
                              value={form.spouseName}
                              onChange={(e) =>
                                setForm({ ...form, spouseName: e.target.value })
                              }
                              className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                              placeholder="Spouse's full name"
                            />
                          </div>
                        )}
                        {form.maritalStatus === "married" && (
                          <div>
                            <label className="block text-xs font-bold text-black mb-1">
                              Marriage Anniversary
                            </label>
                            <input
                              type="date"
                              value={form.marriageAnniversary}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  marriageAnniversary: e.target.value,
                                })
                              }
                              className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Blood Group
                          </label>
                          <select
                            value={form.bloodGroup}
                            onChange={(e) =>
                              setForm({ ...form, bloodGroup: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 bg-white"
                          >
                            <option value="">Select</option>
                            {[
                              "A+",
                              "A-",
                              "B+",
                              "B-",
                              "AB+",
                              "AB-",
                              "O+",
                              "O-",
                            ].map((g) => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Nationality
                          </label>
                          <input
                            type="text"
                            value={form.nationality}
                            onChange={(e) =>
                              setForm({ ...form, nationality: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="Indian"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Religion
                          </label>
                          <input
                            type="text"
                            value={form.religion}
                            onChange={(e) =>
                              setForm({ ...form, religion: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="Optional"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Personal Email
                          </label>
                          <input
                            type="email"
                            value={form.personalEmail}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                personalEmail: e.target.value,
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="personal@gmail.com"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Alternate Phone
                          </label>
                          <PhoneInput
                            value={form.alternatePhone}
                            onChange={(v) =>
                              setForm({ ...form, alternatePhone: v })
                            }
                            placeholder="Alternate number"
                          />
                        </div>
                      </div>
                    </div>

                    {/* ── Professional Background ───────────────────── */}
                    <div className="border-t-2 border-black pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Professional Background
                      </p>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Highest Qualification
                          </label>
                          <input
                            type="text"
                            value={form.qualification}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                qualification: e.target.value,
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="e.g. B.Com, MBA, 12th Pass"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Total Experience
                          </label>
                          <input
                            type="text"
                            value={form.totalExperience}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                totalExperience: e.target.value,
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="e.g. 3 years 2 months"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-xs font-bold text-black mb-1">
                            Previous Company
                          </label>
                          <input
                            type="text"
                            value={form.previousCompany}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                previousCompany: e.target.value,
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="Previous employer name"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="border-t-2 border-black pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Identity Documents
                      </p>
                      <div className="grid grid-cols-2 gap-4">
                        {/* PAN Number */}
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            PAN Number
                          </label>
                          <input
                            type="text"
                            value={form.panNumber}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                panNumber: e.target.value
                                  .toUpperCase()
                                  .slice(0, 10),
                              })
                            }
                            maxLength={10}
                            pattern="[A-Z]{5}[0-9]{4}[A-Z]{1}"
                            title="PAN format: 5 letters + 4 digits + 1 letter (e.g. ABCDE1234F)"
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 uppercase"
                            placeholder="ABCDE1234F"
                          />
                        </div>

                        {/* PAN Document upload */}
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            PAN Document{" "}
                            <span className="text-gray-400 font-normal">
                              (optional, PDF/JPG/PNG, max 5MB)
                            </span>
                          </label>
                          <div className="flex items-center gap-2">
                            <label className="cursor-pointer flex-1">
                              <input
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png,.webp"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f)
                                    setDocFiles((prev) => ({
                                      ...prev,
                                      panDoc: f,
                                    }));
                                }}
                              />
                              <div className="border-2 border-dashed border-gray-300 hover:border-[#024BAB] px-3 py-2 text-xs text-gray-500 hover:text-[#024BAB] transition-colors text-center">
                                {docFiles.panDoc
                                  ? docFiles.panDoc.name
                                  : editEmp && (editEmp as any).panDoc
                                    ? "✅ Uploaded — click to replace"
                                    : "Click to upload PAN document"}
                              </div>
                            </label>
                            {(docFiles.panDoc ||
                              (editEmp && (editEmp as any).panDoc)) && (
                              <div className="flex gap-1">
                                {docFiles.panDoc && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDocFiles((prev) => {
                                        const n = { ...prev };
                                        delete n.panDoc;
                                        return n;
                                      })
                                    }
                                    className="text-red-500 text-xs border border-red-300 px-1.5 py-1 hover:bg-red-50"
                                  >
                                    ✕
                                  </button>
                                )}
                                {editEmp &&
                                  (editEmp as any).panDoc &&
                                  !docFiles.panDoc && (
                                    <a
                                      href={employeeAPI.getDocumentUrl(
                                        editEmp._id,
                                        "pan",
                                      )}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-[#024BAB] text-xs border border-[#024BAB] px-1.5 py-1 hover:bg-[#024BAB]/10"
                                    >
                                      View
                                    </a>
                                  )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Aadhaar Number */}
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Aadhar Number
                          </label>
                          <input
                            type="text"
                            value={form.aadharNumber}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                aadharNumber: e.target.value
                                  .replace(/\D/g, "")
                                  .slice(0, 12),
                              })
                            }
                            maxLength={12}
                            pattern="\d{12}"
                            title="Aadhar must be exactly 12 digits"
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="12-digit Aadhar number"
                          />
                        </div>

                        {/* Aadhaar Document upload */}
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Aadhaar Document{" "}
                            <span className="text-gray-400 font-normal">
                              (optional, PDF/JPG/PNG, max 5MB)
                            </span>
                          </label>
                          <div className="flex items-center gap-2">
                            <label className="cursor-pointer flex-1">
                              <input
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png,.webp"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f)
                                    setDocFiles((prev) => ({
                                      ...prev,
                                      aadhaarDoc: f,
                                    }));
                                }}
                              />
                              <div className="border-2 border-dashed border-gray-300 hover:border-[#024BAB] px-3 py-2 text-xs text-gray-500 hover:text-[#024BAB] transition-colors text-center">
                                {docFiles.aadhaarDoc
                                  ? docFiles.aadhaarDoc.name
                                  : editEmp && (editEmp as any).aadhaarDoc
                                    ? "✅ Uploaded — click to replace"
                                    : "Click to upload Aadhaar document"}
                              </div>
                            </label>
                            {(docFiles.aadhaarDoc ||
                              (editEmp && (editEmp as any).aadhaarDoc)) && (
                              <div className="flex gap-1">
                                {docFiles.aadhaarDoc && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDocFiles((prev) => {
                                        const n = { ...prev };
                                        delete n.aadhaarDoc;
                                        return n;
                                      })
                                    }
                                    className="text-red-500 text-xs border border-red-300 px-1.5 py-1 hover:bg-red-50"
                                  >
                                    ✕
                                  </button>
                                )}
                                {editEmp &&
                                  (editEmp as any).aadhaarDoc &&
                                  !docFiles.aadhaarDoc && (
                                    <a
                                      href={employeeAPI.getDocumentUrl(
                                        editEmp._id,
                                        "aadhaar",
                                      )}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-[#024BAB] text-xs border border-[#024BAB] px-1.5 py-1 hover:bg-[#024BAB]/10"
                                    >
                                      View
                                    </a>
                                  )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Resume upload — full width */}
                        <div className="col-span-2">
                          <label className="block text-xs font-bold text-black mb-1">
                            Resume / CV{" "}
                            <span className="text-gray-400 font-normal">
                              (optional, PDF/DOC, max 5MB)
                            </span>
                          </label>
                          <div className="flex items-center gap-2">
                            <label className="cursor-pointer flex-1">
                              <input
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f)
                                    setDocFiles((prev) => ({
                                      ...prev,
                                      resumeDoc: f,
                                    }));
                                }}
                              />
                              <div className="border-2 border-dashed border-gray-300 hover:border-[#024BAB] px-3 py-2 text-xs text-gray-500 hover:text-[#024BAB] transition-colors text-center">
                                {docFiles.resumeDoc
                                  ? docFiles.resumeDoc.name
                                  : editEmp && (editEmp as any).resumeDoc
                                    ? "✅ Uploaded — click to replace"
                                    : "Click to upload Resume / CV"}
                              </div>
                            </label>
                            {(docFiles.resumeDoc ||
                              (editEmp && (editEmp as any).resumeDoc)) && (
                              <div className="flex gap-1">
                                {docFiles.resumeDoc && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDocFiles((prev) => {
                                        const n = { ...prev };
                                        delete n.resumeDoc;
                                        return n;
                                      })
                                    }
                                    className="text-red-500 text-xs border border-red-300 px-1.5 py-1 hover:bg-red-50"
                                  >
                                    ✕
                                  </button>
                                )}
                                {editEmp &&
                                  (editEmp as any).resumeDoc &&
                                  !docFiles.resumeDoc && (
                                    <a
                                      href={employeeAPI.getDocumentUrl(
                                        editEmp._id,
                                        "resume",
                                      )}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-[#024BAB] text-xs border border-[#024BAB] px-1.5 py-1 hover:bg-[#024BAB]/10"
                                    >
                                      View
                                    </a>
                                  )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="border-t-2 border-black pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#024BAB] mb-4">
                        Bank Details
                      </p>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Account Holder Name
                          </label>
                          <input
                            type="text"
                            value={form.accountHolderName}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                accountHolderName: e.target.value,
                              })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="As per bank records"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Bank Account Number
                          </label>
                          <input
                            type="text"
                            value={form.bankAccount}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                bankAccount: e.target.value
                                  .replace(/\D/g, "")
                                  .slice(0, 18),
                              })
                            }
                            maxLength={18}
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="9–18 digit account number"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            IFSC Code
                          </label>
                          <input
                            type="text"
                            value={form.ifscCode}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                ifscCode: e.target.value
                                  .toUpperCase()
                                  .slice(0, 11),
                              })
                            }
                            maxLength={11}
                            minLength={11}
                            pattern="[A-Z]{4}0[A-Z0-9]{6}"
                            title="IFSC format: 4 letters + 0 + 6 alphanumeric (e.g. SBIN0001234)"
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30 uppercase"
                            placeholder="SBIN0001234"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-black mb-1">
                            Bank Name
                          </label>
                          <input
                            type="text"
                            value={form.bankName}
                            onChange={(e) =>
                              setForm({ ...form, bankName: e.target.value })
                            }
                            className="border-2 border-black w-full px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#024BAB]/30"
                            placeholder="e.g. SBI, HDFC, ICICI"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                {formTab === FORM_TABS.length - 1 && !editEmp && (
                  <OfferLetterOption
                    draft={form}
                    value={offer}
                    onChange={setOffer}
                  />
                )}
              </div>

              {}
              <div className="flex items-center justify-between px-6 py-4 border-t-2 border-black bg-[#F8FAFF]">
                <button
                  type="button"
                  onClick={() => setFormTab((t) => Math.max(0, t - 1))}
                  disabled={formTab === 0}
                  className="flex items-center gap-2 border-2 border-black px-4 py-2 text-sm font-bold bg-white disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50"
                >
                  <ArrowLeft className="w-4 h-4" /> Previous
                </button>

                <div className="flex gap-1.5">
                  {FORM_TABS.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setFormTab(idx)}
                      className={cn(
                        "h-2 rounded-full border border-black transition-all",
                        formTab === idx ? "bg-[#024BAB] w-6" : "bg-white w-2",
                      )}
                    />
                  ))}
                </div>

                {formTab < FORM_TABS.length - 1 ? (
                  <button
                    key="next"
                    type="button"
                    onClick={() =>
                      setFormTab((t) => Math.min(FORM_TABS.length - 1, t + 1))
                    }
                    className="flex items-center gap-2 border-2 border-black bg-[#024BAB] text-white px-4 py-2 text-sm font-bold hover:bg-[#01368A]"
                  >
                    Next <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    key="submit"
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="flex items-center gap-2 border-2 border-black bg-[#024BAB] text-white px-6 py-2 text-sm font-bold hover:bg-[#01368A] disabled:opacity-50"
                  >
                    <CheckCircle className="w-4 h-4" />
                    {saving
                      ? "Saving..."
                      : editEmp
                        ? "Save Changes"
                        : "Add Employee"}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {}
      {viewEmp && (
        <div className="fixed inset-0 z-50 bg-white overflow-y-auto">
          {}
          <div className="sticky top-0 bg-white border-b-2 border-black flex items-center justify-between px-6 py-3 z-10">
            <button
              onClick={() => setViewEmp(null)}
              className="flex items-center gap-2 text-sm font-bold text-black hover:text-[#024BAB] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setViewEmp(null);
                  openEdit(viewEmp);
                }}
                className="flex items-center gap-1.5 border-2 border-black px-3 py-1.5 text-xs font-bold bg-[#024BAB] text-white hover:bg-[#01368A]"
              >
                <Edit className="w-3.5 h-3.5" /> Edit
              </button>
              <button
                onClick={() => {
                  handleDelete(viewEmp._id);
                  setViewEmp(null);
                }}
                className="flex items-center gap-1.5 border-2 border-black px-3 py-1.5 text-xs font-bold bg-white text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5" /> Terminate
              </button>
            </div>
          </div>

          <div className="max-w-4xl mx-auto p-6 space-y-4">
            {}
            <div className="border-2 border-black bg-white p-5">
              <div className="flex items-start gap-5">
                <div className="shrink-0">
                  {viewEmp.avatar ? (
                    <img
                      src={viewEmp.avatar}
                      alt="Profile"
                      className="w-20 h-20 object-cover border-2 border-black"
                    />
                  ) : (
                    <div className="w-20 h-20 bg-[#024BAB] border-2 border-black flex items-center justify-center text-3xl font-bold text-white rounded-full">
                      {viewEmp.firstName?.[0]?.toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted-foreground font-bold">
                        {viewEmp.employeeId}
                      </p>
                      <h1 className="text-2xl font-bold text-black mt-0.5">
                        {viewEmp.firstName} {viewEmp.lastName}
                      </h1>
                      <p className="text-sm font-medium text-muted-foreground mt-0.5">
                        {viewEmp.designation}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "border-2 text-[11px] capitalize shrink-0 mt-1",
                        STATUS_COLORS[viewEmp.status],
                      )}
                    >
                      {viewEmp.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2 mt-3">
                    {viewEmp.phone && (
                      <div className="flex items-center gap-1.5 text-xs text-black">
                        <Phone className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="font-medium">{viewEmp.phone}</span>
                      </div>
                    )}
                    {viewEmp.email && (
                      <div className="flex items-center gap-1.5 text-xs text-black col-span-2">
                        <Mail className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="font-medium truncate">
                          {viewEmp.email}
                        </span>
                      </div>
                    )}
                    {(viewEmp.department as any)?.name && (
                      <div className="flex items-center gap-1.5 text-xs text-black">
                        <Building2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="font-medium">
                          {(viewEmp.department as any)?.name}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 text-xs text-black">
                      <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="font-medium">
                        Joined {formatDate(viewEmp.joinDate)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-black">
                      <IndianRupee className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="font-medium">
                        {formatCurrency(viewEmp.salary || 0)} / month
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <span
                        className={cn(
                          "border-2 text-[10px] capitalize",
                          TYPE_COLORS[viewEmp.employmentType],
                        )}
                      >
                        {viewEmp.employmentType.replace("_", " ")}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="border-2 border-black bg-white p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  Monthly Salary
                </p>
                <p className="text-2xl font-bold text-[#024BAB]">
                  ₹{(viewEmp.salary || 0).toLocaleString("en-IN")}
                </p>
                <span className="inline-block mt-1.5 text-[10px] font-bold bg-[#FA731C]/15 text-[#FA731C] px-2 py-0.5 border border-[#FA731C]">
                  Pending
                </span>
              </div>
              <div className="border-2 border-black bg-white p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  Loan Balance
                </p>
                <p
                  className={cn(
                    "text-2xl font-bold",
                    (viewEmp as any).loanBalance > 0
                      ? "text-[#EF4444]"
                      : "text-black",
                  )}
                >
                  ₹{((viewEmp as any).loanBalance || 0).toLocaleString("en-IN")}
                </p>
                <span className="inline-block mt-1.5 text-[10px] font-bold bg-[#FA731C]/15 text-[#FA731C] px-2 py-0.5 border border-[#FA731C]">
                  Pending
                </span>
              </div>
              <div className="border-2 border-black bg-white p-4 flex flex-col gap-2 items-stretch justify-center">
                <button
                  onClick={() => navigate("/reports")}
                  className="flex items-center justify-center gap-2 bg-[#024BAB] text-white border-2 border-black px-4 py-2.5 text-sm font-bold hover:bg-[#01368A] transition-colors"
                >
                  <FileText className="w-4 h-4" /> Report
                </button>
                <button
                  onClick={() => navigate("/payroll")}
                  className="flex items-center justify-center gap-2 bg-white text-black border-2 border-black px-4 py-2 text-xs font-bold hover:bg-gray-50 transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" /> Pay Slip
                </button>
              </div>
            </div>

            {}
            <div className="grid grid-cols-3 md:grid-cols-4 gap-3">
              {[
                {
                  icon: Calendar,
                  label: "Edit Attendance",
                  color: "text-[#024BAB]",
                  action: () => navigate("/attendance"),
                },
                {
                  icon: FileText,
                  label: "Payment History",
                  color: "text-[#A855F7]",
                  action: () => navigate("/reports"),
                },
                {
                  icon: Banknote,
                  label: "Loan Entry",
                  color: "text-[#FA731C]",
                  action: () => {
                    setLoanForm({
                      employee: viewEmp._id,
                      type: "loan",
                      amount: "",
                      monthlyEmi: "",
                      reason: "",
                    });
                    setLoanModal(true);
                    setViewEmp(null);
                  },
                },
                {
                  icon: Plus,
                  label: "Add Advance",
                  color: "text-[#00C48C]",
                  action: () => {
                    setLoanForm({
                      employee: viewEmp._id,
                      type: "advance",
                      amount: "",
                      monthlyEmi: "",
                      reason: "",
                    });
                    setLoanModal(true);
                    setViewEmp(null);
                  },
                },
                {
                  icon: TrendingUp,
                  label: "Allowance",
                  color: "text-[#024BAB]",
                  action: () => {
                    setTxForm({
                      employee: viewEmp._id,
                      amount: "",
                      hours: "",
                      date: new Date().toISOString().split("T")[0],
                      remark: "",
                    });
                    setTxModal("allowance");
                  },
                },
                {
                  icon: Gift,
                  label: "Bonus",
                  color: "text-[#A855F7]",
                  action: () => {
                    setTxForm({
                      employee: viewEmp._id,
                      amount: "",
                      hours: "",
                      date: new Date().toISOString().split("T")[0],
                      remark: "",
                    });
                    setTxModal("bonus");
                  },
                },
                {
                  icon: AlertCircle,
                  label: "Penalty",
                  color: "text-[#EF4444]",
                  action: () => {
                    setTxForm({
                      employee: viewEmp._id,
                      amount: "",
                      hours: "",
                      date: new Date().toISOString().split("T")[0],
                      remark: "",
                    });
                    setTxModal("penalty");
                  },
                },
                {
                  icon: Clock,
                  label: "Overtime",
                  color: "text-[#F59E0B]",
                  action: () => {
                    setTxForm({
                      employee: viewEmp._id,
                      amount: "",
                      hours: "",
                      date: new Date().toISOString().split("T")[0],
                      remark: "",
                    });
                    setTxModal("overtime");
                  },
                },
                {
                  icon: IndianRupee,
                  label: "Pay Salary",
                  color: "text-[#00C48C]",
                  action: () => navigate("/payroll"),
                },
                {
                  icon: UserCheck,
                  label: "Leave Balance",
                  color: "text-[#FA731C]",
                  action: () => navigate("/leave"),
                },
                {
                  icon: Shield,
                  label: "Credentials",
                  color: "text-[#A855F7]",
                  action: () => navigate("/employee-credentials"),
                },
                {
                  icon: CreditCard,
                  label: "Payroll Config",
                  color: "text-[#024BAB]",
                  action: () => navigate("/payroll-settings"),
                },
                {
                  icon: Clock,
                  label: "Attendance Log",
                  color: "text-[#024BAB]",
                  action: () => navigate("/attendance"),
                },
                {
                  icon: IdCard,
                  label: "Print ID Card",
                  color: "text-[#024BAB]",
                  action: () => {
                    const e = viewEmp;
                    setViewEmp(null);
                    setIdPrint([e]);
                  },
                },
                {
                  icon: Edit,
                  label: "Edit Profile",
                  color: "text-black",
                  action: () => {
                    setViewEmp(null);
                    openEdit(viewEmp);
                  },
                },
              ].map(({ icon: Icon, label, color, action }) => (
                <button
                  key={label}
                  onClick={action}
                  className="border-2 border-black bg-white p-4 flex flex-col items-center gap-2.5 hover:bg-[#024BAB]/5 transition-colors group"
                >
                  <Icon
                    className={cn(
                      "w-6 h-6 transition-transform group-hover:scale-110",
                      color,
                    )}
                  />
                  <span className="text-[11px] font-bold text-black text-center leading-tight">
                    {label}
                  </span>
                </button>
              ))}
            </div>

            {}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border-2 border-black bg-white">
                <div className="flex items-center gap-2 px-4 py-3 border-b-2 border-black bg-[#024BAB]/5">
                  <Phone className="w-4 h-4 text-[#024BAB]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-black">
                    Contact Information
                  </h3>
                </div>
                <div className="p-4 space-y-2">
                  {[
                    ["Email", viewEmp.email],
                    ["Phone", viewEmp.phone || "—"],
                    ["Alt Phone", (viewEmp as any).alternatePhone || "—"],
                    ["Personal Email", (viewEmp as any).personalEmail || "—"],
                    ["Gender", viewEmp.gender || "—"],
                    [
                      "Date of Birth",
                      (viewEmp as any).dateOfBirth
                        ? formatDate((viewEmp as any).dateOfBirth)
                        : "—",
                    ],
                    ["Blood Group", (viewEmp as any).bloodGroup || "—"],
                    ["Marital Status", (viewEmp as any).maritalStatus || "—"],
                    ["Father", (viewEmp as any).fatherName || "—"],
                    ["Mother", (viewEmp as any).motherName || "—"],
                    ...((viewEmp as any).maritalStatus === "married"
                      ? [["Spouse", (viewEmp as any).spouseName || "—"]]
                      : []),
                    ["Nationality", (viewEmp as any).nationality || "—"],
                    ["Religion", (viewEmp as any).religion || "—"],
                    [
                      "Emergency Contact",
                      (viewEmp as any).emergencyContact || "—",
                    ],
                    ["Current Address", (viewEmp as any).address || "—"],
                    [
                      "Permanent Address",
                      (viewEmp as any).permanentAddress || "—",
                    ],
                    [
                      "City / State",
                      [(viewEmp as any).city, (viewEmp as any).state]
                        .filter(Boolean)
                        .join(", ") || "—",
                    ],
                    ["Pincode", (viewEmp as any).pincode || "—"],
                  ].map(([label, value]) => (
                    <div
                      key={label as string}
                      className="flex items-start justify-between gap-2 border-b border-black/10 pb-2 last:border-0 last:pb-0"
                    >
                      <span className="text-[10px] font-bold text-muted-foreground uppercase shrink-0">
                        {label}
                      </span>
                      <span className="text-xs font-bold text-black text-right capitalize">
                        {value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-2 border-black bg-white">
                <div className="flex items-center gap-2 px-4 py-3 border-b-2 border-black bg-[#024BAB]/5">
                  <CreditCard className="w-4 h-4 text-[#024BAB]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-black">
                    Banking & Compliance
                  </h3>
                </div>
                <div className="p-4 space-y-2">
                  {[
                    ["Bank", (viewEmp as any).bankName || "—"],
                    ["Account No.", (viewEmp as any).bankAccount || "—"],
                    [
                      "Account Holder",
                      (viewEmp as any).accountHolderName || "—",
                    ],
                    ["IFSC", (viewEmp as any).ifscCode || "—"],
                    ["PAN", (viewEmp as any).panNumber || "—"],
                    ["Aadhar", (viewEmp as any).aadharNumber || "—"],
                    ["PF No.", (viewEmp as any).pfNumber || "—"],
                    ["UAN", (viewEmp as any).uanNumber || "—"],
                    ["ESIC", (viewEmp as any).esicNumber || "—"],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="flex items-start justify-between gap-2 border-b border-black/10 pb-2 last:border-0 last:pb-0"
                    >
                      <span className="text-[10px] font-bold text-muted-foreground uppercase shrink-0">
                        {label}
                      </span>
                      <span className="text-xs font-bold text-black text-right">
                        {value}
                      </span>
                    </div>
                  ))}

                  {/* Document links */}
                  {((viewEmp as any).panDoc ||
                    (viewEmp as any).aadhaarDoc ||
                    (viewEmp as any).resumeDoc) && (
                    <div className="pt-2 flex flex-wrap gap-2">
                      {(viewEmp as any).panDoc && (
                        <button
                          type="button"
                          onClick={() =>
                            withOtp((tk) =>
                              employeeAPI.openDocument(viewEmp._id, "pan", tk),
                            ).catch((e: Error) => window.alert(e.message))
                          }
                          className="text-[10px] font-bold border-2 border-[#024BAB] text-[#024BAB] px-2 py-1 hover:bg-[#024BAB]/10"
                        >
                          📄 PAN Doc
                        </button>
                      )}
                      {(viewEmp as any).aadhaarDoc && (
                        <button
                          type="button"
                          onClick={() =>
                            withOtp((tk) =>
                              employeeAPI.openDocument(
                                viewEmp._id,
                                "aadhaar",
                                tk,
                              ),
                            ).catch((e: Error) => window.alert(e.message))
                          }
                          className="text-[10px] font-bold border-2 border-[#024BAB] text-[#024BAB] px-2 py-1 hover:bg-[#024BAB]/10"
                        >
                          📄 Aadhaar Doc
                        </button>
                      )}
                      {(viewEmp as any).resumeDoc && (
                        <button
                          type="button"
                          onClick={() =>
                            withOtp((tk) =>
                              employeeAPI.openDocument(
                                viewEmp._id,
                                "resume",
                                tk,
                              ),
                            ).catch((e: Error) => window.alert(e.message))
                          }
                          className="text-[10px] font-bold border-2 border-[#00C48C] text-[#00C48C] px-2 py-1 hover:bg-[#00C48C]/10"
                        >
                          📄 Resume
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Professional Background */}
              {((viewEmp as any).qualification ||
                (viewEmp as any).totalExperience ||
                (viewEmp as any).previousCompany) && (
                <div className="border-2 border-black bg-white">
                  <div className="flex items-center gap-2 px-4 py-3 border-b-2 border-black bg-[#024BAB]/5">
                    <span className="text-xs font-bold uppercase tracking-wider text-black">
                      Professional Background
                    </span>
                  </div>
                  <div className="p-4 space-y-2">
                    {[
                      ["Qualification", (viewEmp as any).qualification],
                      ["Experience", (viewEmp as any).totalExperience],
                      ["Previous Company", (viewEmp as any).previousCompany],
                    ]
                      .filter(([, v]) => v)
                      .map(([label, value]) => (
                        <div
                          key={label as string}
                          className="flex items-start justify-between gap-2 border-b border-black/10 pb-2 last:border-0 last:pb-0"
                        >
                          <span className="text-[10px] font-bold text-muted-foreground uppercase shrink-0">
                            {label}
                          </span>
                          <span className="text-xs font-bold text-black text-right">
                            {value}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {}
      {loanModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="border-2 border-black bg-white w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b-2 border-black">
              <h3 className="font-bold text-lg flex items-center gap-2">
                <Banknote className="w-5 h-5" /> Loan / Advance Entry
              </h3>
              <button onClick={() => setLoanModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onInvalidCapture={(e) => {
                const el = e.target as HTMLInputElement;
                e.preventDefault();
                const label =
                  el
                    .closest("div")
                    ?.querySelector("label")
                    ?.textContent?.replace("*", "")
                    .trim() ||
                  el.placeholder ||
                  el.name ||
                  "a required field";
                setActionModal({
                  show: true,
                  type: "error",
                  title: "Required Field Missing",
                  message: `Please fill in: ${label}`,
                });
              }}
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingLoan(true);
                try {
                  await loanAPI.create({
                    ...loanForm,
                    amount: parseFloat(loanForm.amount),
                    monthlyEmi: parseFloat(loanForm.monthlyEmi || "0"),
                  });
                  setActionModal({
                    show: true,
                    type: "success",
                    title: "Loan Created",
                    message: "Loan / advance entry saved successfully.",
                  });
                  setLoanModal(false);
                  load();
                } catch (err: any) {
                  setActionModal({
                    show: true,
                    type: "error",
                    title: "Error",
                    message: err.message || "Failed to create loan entry.",
                  });
                }
                setSavingLoan(false);
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-black mb-1">
                  Type
                </label>
                <select
                  value={loanForm.type}
                  onChange={(e) =>
                    setLoanForm({ ...loanForm, type: e.target.value })
                  }
                  className="w-full border-2 border-black px-3 py-2 text-sm font-medium bg-white outline-none"
                >
                  <option value="loan">Loan</option>
                  <option value="advance">Salary Advance</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-black mb-1">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  value={loanForm.amount}
                  onChange={(e) =>
                    setLoanForm({ ...loanForm, amount: e.target.value })
                  }
                  className="w-full border-2 border-black px-3 py-2 text-sm font-medium bg-white outline-none"
                  placeholder="e.g. 10000"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-black mb-1">
                  Monthly EMI (₹)
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  value={loanForm.monthlyEmi}
                  onChange={(e) =>
                    setLoanForm({ ...loanForm, monthlyEmi: e.target.value })
                  }
                  className="w-full border-2 border-black px-3 py-2 text-sm font-medium bg-white outline-none"
                  placeholder="e.g. 1000"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-black mb-1">
                  Reason
                </label>
                <input
                  type="text"
                  value={loanForm.reason}
                  onChange={(e) =>
                    setLoanForm({ ...loanForm, reason: e.target.value })
                  }
                  className="w-full border-2 border-black px-3 py-2 text-sm font-medium bg-white outline-none"
                  placeholder="Medical, home, personal..."
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  disabled={savingLoan}
                  className="flex-1 bg-[#FA731C] text-white border-2 border-black py-2.5 text-sm font-bold disabled:opacity-50"
                >
                  {savingLoan ? "Saving..." : "Create Loan Entry"}
                </button>
                <button
                  type="button"
                  onClick={() => setLoanModal(false)}
                  className="flex-1 border-2 border-black py-2.5 text-sm font-bold bg-white"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ActionModal
        show={actionModal.show}
        type={actionModal.type}
        title={actionModal.title}
        message={actionModal.message}
        onClose={() => setActionModal({ ...actionModal, show: false })}
      />
      {}
      {idPrint && idPrint.length > 0 && (
        <PrintIdCardDialog employees={idPrint} onClose={() => setIdPrint(null)} />
      )}

      {txModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="border-2 border-black bg-white w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b-2 border-black">
              <h3 className="font-bold text-lg flex items-center gap-2">
                {txModal === "allowance" ? (
                  <>
                    <TrendingUp className="w-5 h-5 text-[#024BAB]" /> Allowance
                  </>
                ) : txModal === "bonus" ? (
                  <>
                    <Gift className="w-5 h-5 text-[#A855F7]" /> Bonus
                  </>
                ) : txModal === "overtime" ? (
                  <>
                    <Clock className="w-5 h-5 text-[#F59E0B]" /> Overtime
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-5 h-5 text-[#EF4444]" /> Penalty
                  </>
                )}
              </h3>
              <button onClick={() => setTxModal(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onInvalidCapture={(e) => {
                const el = e.target as HTMLInputElement;
                e.preventDefault();
                const label =
                  el
                    .closest("div")
                    ?.querySelector("label")
                    ?.textContent?.replace("*", "")
                    .trim() ||
                  el.placeholder ||
                  el.name ||
                  "a required field";
                setActionModal({
                  show: true,
                  type: "error",
                  title: "Required Field Missing",
                  message: `Please fill in: ${label}`,
                });
              }}
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingTx(true);
                try {
                  const payload: Record<string, unknown> = {
                    employee: txForm.employee,
                    type: txModal,
                    date: txForm.date,
                    remark: txForm.remark,
                  };
                  if (txModal === "overtime") {
                    payload.hours = parseFloat(txForm.hours);
                  } else {
                    payload.amount = parseFloat(txForm.amount);
                  }
                  const res: any = await transactionAPI.create(payload);
                  setTxModal(null);
                  const label =
                    txModal === "allowance"
                      ? "Allowance"
                      : txModal === "bonus"
                        ? "Bonus"
                        : txModal === "overtime"
                          ? "Overtime"
                          : "Penalty";
                  const detail =
                    txModal === "overtime"
                      ? `${txForm.hours} hrs`
                      : `₹${txForm.amount}`;
                  setActionModal({
                    show: true,
                    type: "success",
                    title: `${label} Added`,
                    message: `${label} of ${detail} saved successfully.${
                      res?.payrollUpdated
                        ? " This month's payroll was updated automatically."
                        : res?.payrollLocked
                          ? " This month's payroll is already paid, so it will not change."
                          : ""
                    }`,
                  });
                } catch (err: any) {
                  setActionModal({
                    show: true,
                    type: "error",
                    title: "Error",
                    message: err.message || "Failed to save",
                  });
                }
                setSavingTx(false);
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-black mb-1">
                  Date
                </label>
                <input
                  type="date"
                  required
                  value={txForm.date}
                  onChange={(e) =>
                    setTxForm({ ...txForm, date: e.target.value })
                  }
                  className="w-full border-2 border-black px-3 py-2 text-sm font-medium bg-white outline-none"
                />
              </div>
              {txModal === "overtime" ? (
                <>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-black mb-1">
                      Overtime Hours
                    </label>
                    <input
                      type="number"
                      required
                      min="0.5"
                      step="0.5"
                      value={txForm.hours}
                      onChange={(e) =>
                        setTxForm({ ...txForm, hours: e.target.value })
                      }
                      className="w-full border-2 border-black px-3 py-2 text-sm font-medium bg-white outline-none"
                      placeholder="e.g. 2.5"
                    />
                  </div>
                  {txForm.hours && parseFloat(txForm.hours) > 0 ? (
                    <div className="bg-amber-50 border-2 border-amber-400 px-3 py-2 text-sm font-bold text-amber-800">
                      OT amount auto-calculated on payroll run: dailyRate ÷
                      shiftHours × {parseFloat(txForm.hours)}h
                    </div>
                  ) : null}
                </>
              ) : (
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-black mb-1">
                    Amount (₹)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={txForm.amount}
                    onChange={(e) =>
                      setTxForm({ ...txForm, amount: e.target.value })
                    }
                    className="w-full border-2 border-black px-3 py-2 text-sm font-medium bg-white outline-none"
                    placeholder="e.g. 500"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-black mb-1">
                  {txModal === "allowance"
                    ? "Remark (TA, DA, Incentive, etc.)"
                    : txModal === "bonus"
                      ? "Remark (Diwali, Performance, etc.)"
                      : txModal === "overtime"
                      ? "Remark"
                      : "Reason"}
                </label>
                <input
                  type="text"
                  required
                  value={txForm.remark}
                  onChange={(e) =>
                    setTxForm({ ...txForm, remark: e.target.value })
                  }
                  className="w-full border-2 border-black px-3 py-2 text-sm font-medium bg-white outline-none"
                  placeholder={
                    txModal === "allowance"
                      ? "e.g. Travel allowance, Phone allowance"
                      : txModal === "bonus"
                        ? "e.g. Diwali bonus, Performance bonus"
                        : txModal === "overtime"
                        ? "e.g. Project deadline"
                        : "e.g. Late coming, misconduct"
                  }
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  disabled={savingTx}
                  className={`flex-1 text-white border-2 border-black py-2.5 text-sm font-bold disabled:opacity-50 ${
                    txModal === "allowance"
                      ? "bg-[#024BAB]"
                      : txModal === "bonus"
                        ? "bg-[#A855F7]"
                        : txModal === "overtime"
                        ? "bg-[#F59E0B]"
                        : "bg-[#EF4444]"
                  }`}
                >
                  {savingTx
                    ? "Saving..."
                    : txModal === "allowance"
                      ? "Add Allowance"
                      : txModal === "bonus"
                        ? "Add Bonus"
                        : txModal === "overtime"
                          ? "Add Overtime"
                        : "Add Penalty"}
                </button>
                <button
                  type="button"
                  onClick={() => setTxModal(null)}
                  className="flex-1 border-2 border-black py-2.5 text-sm font-bold bg-white"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ── EXCEL IMPORT MODAL ─────────────────────────────────────── */}
      {importModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-black w-full max-w-2xl max-h-[90vh] flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b-2 border-black shrink-0">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#024BAB]" />
                <h2 className="font-bold text-lg text-black">
                  {importStep === "guide" && "Import Employees via Excel"}
                  {importStep === "preview" &&
                    `Preview — ${importRows.length} row${importRows.length !== 1 ? "s" : ""} found`}
                  {importStep === "result" && "Import Complete"}
                </h2>
              </div>
              <button onClick={closeImportModal}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-5 space-y-5">
              {/* ── STEP 1: Guide ── */}
              {importStep === "guide" && (
                <>
                  <div className="bg-[#F0F6FF] border-2 border-[#024BAB] p-4 text-sm text-[#024BAB] font-medium">
                    Prepare your Excel file with the columns listed below.
                    Download the template to get started instantly.
                  </div>

                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-black mb-2">
                      Column headers (exact) &middot; red icon = required
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {IMPORT_HEADERS.map((h) => (
                        <div
                          key={h.key}
                          className="border-2 border-black bg-white p-2 flex flex-col gap-1 min-w-0"
                        >
                          <div className="flex items-center gap-1.5">
                            <FileSpreadsheet
                              className={cn(
                                "w-3.5 h-3.5 shrink-0",
                                h.required
                                  ? "text-[#EF4444]"
                                  : "text-[#00A36C]",
                              )}
                            />
                            <span
                              className="text-[11px] font-bold text-black truncate"
                              title={h.label}
                            >
                              {h.label}
                            </span>
                          </div>
                          <span
                            className="text-[10px] text-muted-foreground font-mono truncate"
                            title={String(h.example)}
                          >
                            {h.example}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-amber-50 border-2 border-amber-400 p-3 text-xs font-medium text-amber-800 space-y-1">
                    <p className="font-bold">Notes:</p>
                    <p>
                      • <strong>Join Date</strong> and{" "}
                      <strong>Date of Birth</strong> must be in{" "}
                      <strong>YYYY-MM-DD</strong> format.
                    </p>
                    <p>
                      • <strong>Employment Type</strong> must be one of:{" "}
                      <code>full_time</code>, <code>part_time</code>,{" "}
                      <code>contract</code>, <code>intern</code>.
                    </p>
                    <p>
                      • <strong>Department</strong> and{" "}
                      <strong>Shift Name</strong> must exactly match names
                      already created in NestHR.
                    </p>
                    <p>
                      • <strong>Gender</strong> must be one of:{" "}
                      <code>male</code>, <code>female</code>, <code>other</code>
                      .
                    </p>
                    <p>
                      • If <strong>Password</strong> is blank, a random password
                      is auto-generated.
                    </p>
                    <p>
                      • Maximum <strong>200 employees</strong> per import.
                    </p>
                  </div>
                </>
              )}

              {/* ── STEP 2: Preview ── */}
              {importStep === "preview" && (
                <>
                  {importRows.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-8">
                      No data rows found in the file.
                    </p>
                  ) : (
                    <div className="border-2 border-black overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-[#024BAB]/5 border-b-2 border-black">
                            <th className="px-3 py-2 text-left font-bold">#</th>
                            <th className="px-3 py-2 text-left font-bold">
                              Name
                            </th>
                            <th className="px-3 py-2 text-left font-bold">
                              Email
                            </th>
                            <th className="px-3 py-2 text-left font-bold">
                              Designation
                            </th>
                            <th className="px-3 py-2 text-left font-bold">
                              Department
                            </th>
                            <th className="px-3 py-2 text-left font-bold">
                              Join Date
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {importRows.map((r, i) => (
                            <tr
                              key={i}
                              className="border-t border-black/10 hover:bg-gray-50"
                            >
                              <td className="px-3 py-2 text-muted-foreground">
                                {i + 1}
                              </td>
                              <td className="px-3 py-2 font-medium">
                                {r.firstName} {r.lastName}
                              </td>
                              <td className="px-3 py-2 text-muted-foreground">
                                {r.email}
                              </td>
                              <td className="px-3 py-2">{r.designation}</td>
                              <td className="px-3 py-2">
                                {r.department || "—"}
                              </td>
                              <td className="px-3 py-2">{r.joinDate}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}

              {/* ── STEP 3: Result ── */}
              {importStep === "result" && importResult && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="border-2 border-[#00C48C] bg-[#00C48C]/10 p-4 text-center">
                      <p className="text-3xl font-bold text-[#00C48C]">
                        {importResult.imported}
                      </p>
                      <p className="text-xs font-bold text-[#00C48C] mt-1">
                        Successfully Imported
                      </p>
                    </div>
                    <div className="border-2 border-[#EF4444] bg-[#EF4444]/10 p-4 text-center">
                      <p className="text-3xl font-bold text-[#EF4444]">
                        {importResult.failed}
                      </p>
                      <p className="text-xs font-bold text-[#EF4444] mt-1">
                        Failed
                      </p>
                    </div>
                  </div>

                  {importResult.failed > 0 && (
                    <div className="border-2 border-black overflow-hidden">
                      <div className="bg-[#EF4444] text-white text-xs font-bold px-3 py-2">
                        Failed Rows
                      </div>
                      {importResult.results
                        .filter((r) => r.status === "error")
                        .map((r) => (
                          <div
                            key={r.row}
                            className="flex items-start gap-3 px-3 py-2 border-t border-black/10 text-sm"
                          >
                            <span className="font-bold text-[#EF4444] shrink-0">
                              Row {r.row}
                            </span>
                            <span className="text-muted-foreground">
                              {r.message}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer actions */}
            <div className="px-5 py-4 border-t-2 border-black flex items-center gap-3 shrink-0">
              {importStep === "guide" && (
                <>
                  <button
                    onClick={downloadTemplate}
                    className="border-2 border-black px-4 py-2 text-sm font-bold flex items-center gap-1.5 hover:bg-gray-50"
                  >
                    <Download className="w-4 h-4" /> Download Template
                  </button>
                  <label className="border-2 border-black bg-[#024BAB] text-white px-4 py-2 text-sm font-bold flex items-center gap-1.5 cursor-pointer hover:bg-[#01368A]">
                    <Upload className="w-4 h-4" /> Choose Excel File
                    <input
                      ref={importFileRef}
                      type="file"
                      accept=".xlsx,.csv"
                      className="hidden"
                      onChange={handleImportFile}
                    />
                  </label>
                  <button
                    onClick={closeImportModal}
                    className="ml-auto text-sm font-bold text-muted-foreground hover:text-black"
                  >
                    Cancel
                  </button>
                </>
              )}

              {importStep === "preview" && (
                <>
                  <button
                    onClick={() => setImportStep("guide")}
                    className="border-2 border-black px-4 py-2 text-sm font-bold hover:bg-gray-50"
                  >
                    ← Back
                  </button>
                  <button
                    onClick={handleImport}
                    disabled={importing || importRows.length === 0}
                    className="border-2 border-black bg-[#024BAB] text-white px-4 py-2 text-sm font-bold flex items-center gap-2 hover:bg-[#01368A] disabled:opacity-50"
                  >
                    {importing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Importing…
                      </>
                    ) : (
                      `Import ${importRows.length} Employee${importRows.length !== 1 ? "s" : ""}`
                    )}
                  </button>
                  <button
                    onClick={closeImportModal}
                    className="ml-auto text-sm font-bold text-muted-foreground hover:text-black"
                  >
                    Cancel
                  </button>
                </>
              )}

              {importStep === "result" && (
                <button
                  onClick={closeImportModal}
                  className="border-2 border-black bg-[#024BAB] text-white px-4 py-2 text-sm font-bold hover:bg-[#01368A]"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
