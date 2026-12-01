import { escapeHtml as esc } from "@/lib/escapeHtml";
import { writePrintDocument } from "@/lib/printWindow";
import { StatCard } from "@/components/ui/StatCard";
import { useState, useEffect, useCallback } from "react";
import nesthrlogo from "../../assets/nesthr.png";
import payrollChequePdf from "../../assets/payrollcheque.pdf";
import * as pdfjsLib from "pdfjs-dist";
import jsPDF from "jspdf";
import { ExportMenu } from "@/components/ui/ExportMenu";
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();
import { AppLayout } from "@/components/layout/AppLayout";
import {
  payrollAPI,
  employeeAPI,
  payrollPreviewAPI,
  settingsAPI,
  dashboardAPI,
  preferencesAPI,
} from "@/services/api";
import { ViewTabs, useViewTab } from "@/components/ui/ViewTabs";
import { ChartCard, NbTooltip } from "@/components/ui/ChartCard";
import { AnimatedNumber } from "@/components/motion/AnimatedNumber";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  LabelList,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Payroll } from "@/types/hrms";
import { cn, formatCurrency } from "@/lib/utils";
import {
  IndianRupee,
  Play,
  CheckCircle,
  X,
  Printer,
  Search,
  ArrowUp,
  ArrowDown,
  Eye,
  Banknote,
  MailCheck,
  MailX,
} from "lucide-react";
import { ActionModal } from "@/components/ui/ActionModal";
import tallyLogo from "../../assets/tally.png";
import zohoBooksLogo from "../../assets/zoho-books.png";
// ── Indian number to words ───────────────────────────────────────────────────
function toIndianWords(n: number): string {
  const ones = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
  ];
  const tens = [
    "",
    "",
    "Twenty",
    "Thirty",
    "Forty",
    "Fifty",
    "Sixty",
    "Seventy",
    "Eighty",
    "Ninety",
  ];
  if (n === 0) return "Zero";
  const twoDigit = (num: number): string => {
    if (num < 20) return ones[num];
    return tens[Math.floor(num / 10)] + (num % 10 ? " " + ones[num % 10] : "");
  };
  let result = "";
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thou = Math.floor(n / 1000);
  n %= 1000;
  const hund = Math.floor(n / 100);
  n %= 100;
  if (crore) result += twoDigit(crore) + " Crore ";
  if (lakh) result += twoDigit(lakh) + " Lakh ";
  if (thou) result += twoDigit(thou) + " Thousand ";
  if (hund) result += ones[hund] + " Hundred ";
  if (n) result += twoDigit(n);
  return "Rupees " + result.trim() + " Only";
}

async function printPayslip(
  p: Payroll,
  co = {
    name: "",
    address: "",
    logo: "",
    chequeTemplate: "",
    chequeLogoX: 10,
    chequeLogoY: 20,
    chequeLogoSize: 60,
  },
) {
  const emp = p.employee as any;
  const net = Math.round(p.netSalary || 0);
  const fromDate = `01/${String(p.month).padStart(2, "0")}/${p.year}`;
  const lastDay = new Date(p.year, p.month, 0).getDate();
  const toDate = `${lastDay}/${String(p.month).padStart(2, "0")}/${p.year}`;
  const today = new Date();
  const dd = String(today.getDate()).padStart(2, "0");
  const mm2 = String(today.getMonth() + 1).padStart(2, "0");
  const yyyy = String(today.getFullYear());

  // ── X / Y positions — tune these to match your PDF template fields ──
  const F = " 11px 'Segoe UI',Arial,sans-serif";
  const POS = {
    companyName: {
      x: 75,
      y: 30,
      font: "bold 13px 'Segoe UI',Arial,sans-serif",
    },
    companyAddr: { x: 75, y: 48, font: "11px 'Segoe UI',Arial,sans-serif" },
    // Date boxes: D D M M Y Y Y Y — tune each x to center in its box
    dateChars: [
      { x: 430, y: 36 },
      { x: 445, y: 36 },
      { x: 460, y: 36 },
      { x: 475, y: 36 },
      { x: 491, y: 36 },
      { x: 507, y: 36 },
      { x: 523, y: 36 },
      { x: 538, y: 36 },
    ],
    dateFont: F,
    empName: { x: 100, y: 120, font: F },
    empId: { x: 320, y: 120, font: F },
    designation: { x: 435, y: 120, font: F },
    amountWords: { x: 115, y: 145, font: "11px 'Segoe UI',Arial,sans-serif" },
    netAmount: {
      x: 440,
      y: 150,
      font: "bold 13px 'Segoe UI',Arial,sans-serif",
    },
    fromDate: { x: 250, y: 174, font: F },
    toDate: { x: 340, y: 174, font: F },
  };

  const drawValues = (ctx: CanvasRenderingContext2D, scale: number) => {
    const s = (v: number) => v * scale;
    ctx.fillStyle = "#000";

    const text = (
      pos: { x: number; y: number; font: string },
      value: string,
    ) => {
      ctx.font = pos.font.replace(
        /(\d+)px/,
        (_, n) => `${Math.round(+n * scale)}px`,
      );
      ctx.fillText(value, s(pos.x), s(pos.y));
    };

    const wrapText = (
      pos: { x: number; y: number; font: string },
      value: string,
      maxWidth: number,
      lineHeight: number,
    ) => {
      ctx.font = pos.font.replace(
        /(\d+)px/,
        (_, n) => `${Math.round(+n * scale)}px`,
      );
      const words = value.split(" ");
      let line = "";
      let y = s(pos.y);
      for (const word of words) {
        const test = line ? line + " " + word : word;
        if (ctx.measureText(test).width > s(maxWidth) && line) {
          ctx.fillText(line, s(pos.x), y);
          line = word;
          y += lineHeight * scale;
        } else {
          line = test;
        }
      }
      if (line) ctx.fillText(line, s(pos.x), y);
    };

    text(POS.companyName, co.name);
    wrapText(POS.companyAddr, co.address, 300, 14);
    const dateStr = dd + mm2 + yyyy; // DDMMYYYY — 8 chars
    ctx.font = POS.dateFont.replace(
      /(\d+)px/,
      (_, n) => `${Math.round(+n * scale)}px`,
    );
    POS.dateChars.forEach((pos, i) => {
      ctx.fillText(dateStr[i] ?? "", s(pos.x), s(pos.y));
    });
    text(POS.empName, `${emp?.firstName ?? ""} ${emp?.lastName ?? ""}`);
    text(POS.empId, emp?.employeeId ?? "—");
    text(POS.designation, emp?.designation ?? "—");
    text(POS.amountWords, toIndianWords(net));
    text(POS.netAmount, net.toLocaleString("en-IN"));
    text(POS.fromDate, fromDate);
    text(POS.toDate, toDate);
  };

  const RENDER_SCALE = 2;
  const pdfDoc = await pdfjsLib.getDocument({ url: payrollChequePdf }).promise;
  const page = await pdfDoc.getPage(1);
  const viewport = page.getViewport({ scale: RENDER_SCALE });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext("2d")!;
  await page.render({ canvasContext: ctx as any, canvas, viewport }).promise;
  if (co.logo) {
    await new Promise<void>((resolve) => {
      const logoImg = new Image();
      logoImg.crossOrigin = "anonymous";
      logoImg.onload = () => {
        const drawW = co.chequeLogoSize * RENDER_SCALE;
        const drawH =
          logoImg.naturalHeight > 0
            ? (logoImg.naturalHeight / logoImg.naturalWidth) * drawW
            : drawW;
        ctx.drawImage(
          logoImg,
          co.chequeLogoX * RENDER_SCALE,
          co.chequeLogoY * RENDER_SCALE,
          drawW,
          drawH,
        );
        resolve();
      };
      logoImg.onerror = () => resolve();
      logoImg.src = co.logo;
    });
  }
  drawValues(ctx, RENDER_SCALE);
  const naturalW = viewport.width / RENDER_SCALE;
  const naturalH = viewport.height / RENDER_SCALE;
  const imgData = canvas.toDataURL("image/png");
  const orientation = naturalW > naturalH ? "landscape" : "portrait";
  const pdf = new jsPDF({
    orientation,
    unit: "pt",
    format: [naturalW, naturalH],
  });
  pdf.addImage(imgData, "PNG", 0, 0, naturalW, naturalH);
  const empName =
    `${(p.employee as any)?.firstName ?? ""}_${(p.employee as any)?.lastName ?? ""}`.replace(
      /\s+/g,
      "_",
    );
  pdf.save(`Payslip_${empName}_${p.month}_${p.year}.pdf`);
}

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-gray-100 text-gray-500 border-gray-300 px-2 py-0.5",
  processed: "bg-[#024BAB]/10 text-[#024BAB] border-[#024BAB] px-2 py-0.5",
  paid: "bg-[#00C48C]/10 text-[#00C48C] border-[#00C48C] px-2 py-0.5",
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export default function PayrollPage() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [payrolls, setPayrolls] = useState<Payroll[]>([]);
  // Payroll is action-heavy (run, pay, print), so admins land on Details; Insights is one tap away.
  const [view, setView] = useViewTab("payroll", "details");
  const [payTrend, setPayTrend] = useState<{ month: number; total: number }[]>(
    [],
  );
  useEffect(() => {
    if (view !== "graphs") return;
    let cancelled = false;
    dashboardAPI
      .getStats()
      .then((r: any) => {
        if (!cancelled && r?.success) setPayTrend(r.data.payTrend || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [view]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [processModal, setProcessModal] = useState(false);
  const [processMode, setProcessMode] = useState<"all" | "select">("all");
  const [selectedEmployees, setSelectedEmployees] = useState<Set<string>>(
    new Set(),
  );
  const [activeEmployees, setActiveEmployees] = useState<any[]>([]);
  const [actionModal, setActionModal] = useState<{
    show: boolean;
    type: "success" | "error";
    title: string;
    message: string;
  }>({ show: false, type: "success", title: "", message: "" });
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [sortKey, setSortKey] = useState<
    "employee" | "net" | "gross" | "deductions"
  >("employee");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  // This admin's saved view (status, department, sort), stored in the database so it follows them to any device.
  useEffect(() => {
    preferencesAPI
      .get("payroll.view")
      .then((r: any) => {
        const v = r?.data;
        if (!v || typeof v !== "object") return;
        if (typeof v.status === "string") setFilterStatus(v.status);
        if (typeof v.dept === "string") setDeptFilter(v.dept);
        if (["employee", "net", "gross", "deductions"].includes(v.sortKey))
          setSortKey(v.sortKey);
        if (v.sortDir === "asc" || v.sortDir === "desc") setSortDir(v.sortDir);
      })
      .catch(() => {});
  }, []);
  const [viewSaved, setViewSaved] = useState(false);
  const saveMyView = async () => {
    try {
      await preferencesAPI.set(
        "payroll.view",
        { status: filterStatus, dept: deptFilter, sortKey, sortDir },
        true,
      );
      setViewSaved(true);
      setTimeout(() => setViewSaved(false), 2000);
    } catch (e: any) {
      alert(e.message || "Could not save the view");
    }
  };
  const [previewing, setPreviewing] = useState(false);
  const [previewData, setPreviewData] = useState<any[]>([]);
  const [previewStep, setPreviewStep] = useState<"form" | "preview">("form");
  const [company, setCompany] = useState<{
    name: string;
    address: string;
    logo: string;
    chequeTemplate: string;
    chequeLogoX: number;
    chequeLogoY: number;
    chequeLogoSize: number; // width in pts; height auto from aspect ratio
  }>({
    name: "",
    address: "",
    logo: "",
    chequeTemplate: "",
    chequeLogoX: 10,
    chequeLogoY: 20,
    chequeLogoSize: 60,
  });
  const [paidModal, setPaidModal] = useState<{
    show: boolean;
    payrollId: string | null;
    isBulk: boolean;
  }>({ show: false, payrollId: null, isBulk: false });
  const [paymentMode, setPaymentMode] = useState("bank_transfer");

  const SERVER_ROOT =
    (import.meta.env.VITE_API_URL as string)?.replace(/\/api$/, "") ?? "";

  useEffect(() => {
    settingsAPI
      .get()
      .then((r) => {
        if (r?.data) {
          const rawLogo: string =
            r.data.logoUrl || r.data.logo || r.data.companyLogo || "";
          const logoUrl = rawLogo.startsWith("/uploads/")
            ? `${SERVER_ROOT}${rawLogo}`
            : rawLogo;
          setCompany({
            name: r.data.companyName || r.data.name || "",
            address: r.data.companyAddress || r.data.address || "",
            logo: logoUrl,
            chequeTemplate: r.data.payrollChequeTemplate || "",
            chequeLogoX: r.data.chequeLogoX ?? 10,
            chequeLogoY: r.data.chequeLogoY ?? 20,
            chequeLogoSize: r.data.chequeLogoW ?? 60,
          });
        }
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await payrollAPI.getAll({
        month: String(month),
        year: String(year),
        limit: "5000",
      });
      if (res.success) setPayrolls(res.data);
    } catch {}
    setLoading(false);
  }, [month, year]);

  useEffect(() => {
    load();
  }, [load]);

  const handleProcess = async (force = false) => {
    setProcessing(true);
    try {
      const selectedIds =
        processMode === "all" ? undefined : Array.from(selectedEmployees);
      const res = await payrollAPI.process({
        month,
        year,
        employeeIds: selectedIds,
        force,
      });
      // List anyone who was not (re)calculated, with the reason (e.g. already marked paid)
      const skipped: { name?: string; reason?: string }[] = (res as any).skipped || [];
      const skippedText = skipped.length
        ? "\n\nNot processed:\n" +
          skipped
            .slice(0, 15)
            .map((x) => `• ${x.name || "Employee"}: ${x.reason}`)
            .join("\n") +
          (skipped.length > 15 ? `\n…and ${skipped.length - 15} more` : "")
        : "";
      setActionModal({
        show: true,
        type: "success",
        title: "Payroll Processed",
        message: (res.message || "Payroll processed successfully.") + skippedText,
      });
      setTimeout(() => {
        setProcessModal(false);
        setSelectedEmployees(new Set());
        setProcessMode("all");
        load();
      }, 500);
    } catch (err: any) {
      setActionModal({
        show: true,
        type: "error",
        title: "Error",
        message: err.message || "Failed to process payroll",
      });
    }
    setProcessing(false);
  };

  const toggleEmployeeSelection = (employeeId: string) => {
    const newSelected = new Set(selectedEmployees);
    if (newSelected.has(employeeId)) {
      newSelected.delete(employeeId);
    } else {
      newSelected.add(employeeId);
    }
    setSelectedEmployees(newSelected);
  };

  const toggleAllEmployees = () => {
    if (selectedEmployees.size === activeEmployees.length) {
      setSelectedEmployees(new Set());
    } else {
      setSelectedEmployees(new Set(activeEmployees.map((e) => e._id)));
    }
  };

  const handleMarkSlipReceived = async (
    id: string,
    status: "received" | "not_received",
  ) => {
    console.log("[Payroll] markSlipReceived →", id, status);
    try {
      const res = await payrollAPI.markSlipReceived(id, status);
      console.log("[Payroll] markSlipReceived response →", res);
      if (res.success) {
        setPayrolls((prev) =>
          prev.map((p) =>
            p._id === id
              ? {
                  ...p,
                  slipReceived: status,
                  slipReceivedAt: res.data?.slipReceivedAt,
                }
              : p,
          ),
        );
      }
    } catch (e: any) {
      console.error("[Payroll] markSlipReceived error →", e.message);
      alert(e.message);
    }
  };

  const handleMarkPaid = (id: string) => {
    setPaymentMode("bank_transfer");
    setPaidModal({ show: true, payrollId: id, isBulk: false });
  };

  const confirmMarkPaid = async () => {
    try {
      if (paidModal.isBulk) {
        await payrollAPI.bulkMarkPaid(month, year, paymentMode);
      } else {
        await payrollAPI.markPaid(paidModal.payrollId!, paymentMode);
      }
      load();
    } catch (err: any) {
      setActionModal({
        show: true,
        type: "error",
        title: "Error",
        message: err.message,
      });
    } finally {
      setPaidModal({ show: false, payrollId: null, isBulk: false });
    }
  };

  const handlePreview = async () => {
    setPreviewing(true);
    try {
      const selectedIds =
        processMode === "all" ? undefined : Array.from(selectedEmployees);
      const res = await payrollPreviewAPI.preview({
        month,
        year,
        employeeIds: selectedIds,
      });
      setPreviewData(res.data || []);
      setPreviewStep("preview");
    } catch (err: any) {
      setActionModal({
        show: true,
        type: "error",
        title: "Preview Failed",
        message: err.message,
      });
    }
    setPreviewing(false);
  };

  const totalGross = payrolls.reduce((s, p) => s + p.grossSalary, 0);
  const totalNet = payrolls.reduce((s, p) => s + p.netSalary, 0);
  const totalDed = payrolls.reduce((s, p) => s + p.totalDeductions, 0);
  const paidCount = payrolls.filter((p) => p.status === "paid").length;
  const paidPct = payrolls.length
    ? Math.round((paidCount / payrolls.length) * 100)
    : 0;

  // Insights-tab data
  const sumOf = (f: (p: any) => number) =>
    payrolls.reduce((s, p) => s + (f(p) || 0), 0);
  const deductionParts = [
    { name: "Absent", value: sumOf((p) => p.absentDeduction) },
    { name: "Late", value: sumOf((p) => p.lateDeductionAmount) },
    { name: "Half day", value: sumOf((p) => p.halfDayDeduction) },
    { name: "Early out", value: sumOf((p) => p.earlyCheckoutDeduction) },
    { name: "Penalty", value: sumOf((p) => p.penaltyAmount) },
    { name: "PF", value: sumOf((p) => p.pf) },
    { name: "Loan/advance", value: sumOf((p) => p.loanDeduction) },
  ]
    .filter((d) => d.value > 0)
    .sort((a, b) => b.value - a.value);
  const deptCost = Object.entries(
    payrolls.reduce<Record<string, number>>((acc, p) => {
      const name = (p.employee as any)?.department?.name || "Unassigned";
      acc[name] = (acc[name] || 0) + (p.netSalary || 0);
      return acc;
    }, {}),
  )
    .map(([name, total]) => ({ name, total: Math.round(total / 1000) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);
  // Department-wise totals for this month (all records, ignoring the list filters).
  const deptStats = Object.values(
    payrolls.reduce<
      Record<
        string,
        { name: string; people: number; paid: number; gross: number; ded: number; net: number }
      >
    >((acc, p) => {
      const name = (p.employee as any)?.department?.name || "No department";
      const d = (acc[name] ||= { name, people: 0, paid: 0, gross: 0, ded: 0, net: 0 });
      d.people += 1;
      if (p.status === "paid") d.paid += 1;
      d.gross += p.grossSalary || 0;
      d.ded += p.totalDeductions || 0;
      d.net += p.netSalary || 0;
      return acc;
    }, {}),
  ).sort((a, b) => b.net - a.net);
  const trendChart = payTrend.map((t) => ({
    label: MONTHS[t.month - 1]?.slice(0, 3),
    total: Math.round(t.total / 1000),
  }));

  const displayedPayrolls = [...payrolls]
    .filter((p) => {
      const name =
        `${(p.employee as any)?.firstName ?? ""} ${(p.employee as any)?.lastName ?? ""}`.toLowerCase();
      if (search && !name.includes(search.toLowerCase())) return false;
      if (filterStatus && p.status !== filterStatus) return false;
      if (
        deptFilter &&
        ((p.employee as any)?.department?.name || "No department") !== deptFilter
      )
        return false;
      return true;
    })
    .sort((a, b) => {
      let cmp = 0;
      if (sortKey === "employee") {
        const na = `${(a.employee as any)?.firstName ?? ""}${(a.employee as any)?.lastName ?? ""}`;
        const nb = `${(b.employee as any)?.firstName ?? ""}${(b.employee as any)?.lastName ?? ""}`;
        cmp = na.localeCompare(nb);
      } else if (sortKey === "net") cmp = a.netSalary - b.netSalary;
      else if (sortKey === "gross") cmp = a.grossSalary - b.grossSalary;
      else if (sortKey === "deductions")
        cmp = a.totalDeductions - b.totalDeductions;
      return sortDir === "asc" ? cmp : -cmp;
    });

  // Optional columns only appear when at least one row in the current list has a value for them.
  const money = (v: number, sign: "+" | "-", color: string) => (
    <span className={color}>
      {sign}
      {formatCurrency(v)}
    </span>
  );
  const allOptionalCols: {
    key: string;
    label: string;
    cls: string;
    val: (p: any) => number;
    cell: (p: any) => React.ReactNode;
  }[] = [
    {
      key: "ot",
      label: "OT",
      cls: "text-[#F59E0B]",
      val: (p) => p.otPay ?? 0,
      cell: (p) => (
        <>
          {money(p.otPay, "+", "text-[#F59E0B]")}
          {(p.overtimeHours ?? 0) > 0 && (
            <p className="text-[10px] text-muted-foreground">
              {Number(p.overtimeHours).toFixed(2)}h
            </p>
          )}
        </>
      ),
    },
    {
      key: "absent",
      label: "Absent",
      cls: "text-red-500",
      val: (p) => p.absentDeduction ?? 0,
      cell: (p) => (
        <>
          {money(p.absentDeduction, "-", "text-red-500")}
          {p.absentDays > 0 && (
            <p className="text-[10px] text-muted-foreground">{p.absentDays}d</p>
          )}
        </>
      ),
    },
    {
      key: "late",
      label: "Late",
      cls: "text-red-500",
      val: (p) => p.lateDeductionAmount ?? 0,
      cell: (p) => money(p.lateDeductionAmount, "-", "text-red-500"),
    },
    {
      key: "half",
      label: "Half Day",
      cls: "text-red-500",
      val: (p) => p.halfDayDeduction ?? 0,
      cell: (p) => money(p.halfDayDeduction, "-", "text-red-500"),
    },
    {
      key: "early",
      label: "Early Out",
      cls: "text-red-500",
      val: (p) => p.earlyCheckoutDeduction ?? 0,
      cell: (p) => money(p.earlyCheckoutDeduction, "-", "text-red-500"),
    },
    {
      key: "penalty",
      label: "Penalty",
      cls: "text-red-500",
      val: (p) => p.penaltyAmount ?? 0,
      cell: (p) => money(p.penaltyAmount, "-", "text-red-500"),
    },
    {
      key: "allowance",
      label: "Allowance",
      cls: "text-[#00C48C]",
      val: (p) => p.otherAllowances ?? 0,
      cell: (p) => money(p.otherAllowances, "+", "text-[#00C48C]"),
    },
    {
      key: "bonus",
      label: "Bonus",
      cls: "text-[#A855F7]",
      val: (p) => p.bonusAmount ?? 0,
      cell: (p) => money(p.bonusAmount, "+", "text-[#A855F7]"),
    },
    {
      key: "pf",
      label: "PF",
      cls: "text-[#FA731C]",
      val: (p) => p.pf ?? 0,
      cell: (p) => money(p.pf, "-", "text-[#FA731C]"),
    },
    {
      key: "loan",
      label: "Loan / Advance",
      cls: "text-[#FA731C]",
      val: (p) => p.loanDeduction ?? 0,
      cell: (p) => money(p.loanDeduction, "-", "text-[#FA731C]"),
    },
  ];
  const optionalCols = allOptionalCols.filter((c) =>
    displayedPayrolls.some((p) => c.val(p) > 0),
  );

  const printBulkSlips = () => {
      if (payrolls.length === 0) {
        alert("No payroll records to print.");
        return;
      }
      const win = window.open("", "_blank");
      if (!win) return;
      const rows = payrolls
        .map(
          (p) =>
            `<tr><td>${esc((p.employee as any)?.firstName)} ${esc((p.employee as any)?.lastName)}</td><td>${esc((p.employee as any)?.designation)}</td><td>₹${p.basicSalary.toLocaleString()}</td><td>₹${p.grossSalary.toLocaleString()}</td><td>-₹${p.totalDeductions.toLocaleString()}</td><td>₹${p.netSalary.toLocaleString()}</td><td>${p.status}</td></tr>`,
        )
        .join("");
      writePrintDocument(
        win,
        `<html><head><title>Salary Slips ${MONTHS[month - 1]} ${year}</title><style>@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap');body{font-family:"DM Sans",sans-serif;font-size:12px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:6px 10px}th{background:#f0f6ff}</style></head><body><h2>Payroll — ${MONTHS[month - 1]} ${year}</h2><table><thead><tr><th>Employee</th><th>Designation</th><th>Basic</th><th>Gross</th><th>Deductions</th><th>Net Pay</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></body></html>`,
      );
      win.print();
  };

  return (
    <AppLayout title="Payroll">
      {}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="border-2 border-black px-3 py-2 text-sm font-semibold outline-none bg-white"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="border-2 border-black px-3 py-2 text-sm font-semibold outline-none bg-white"
          >
            {Array.from(
              { length: 5 },
              (_, i) => new Date().getFullYear() - 2 + i,
            ).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => {
              setPaymentMode("bank_transfer");
              setPaidModal({ show: true, payrollId: null, isBulk: true });
            }}
            disabled={
              payrolls.filter((p) => p.status === "processed").length === 0
            }
            className="border-2 bg-[#00C48C] text-white px-4 py-2 text-sm flex items-center gap-1.5 disabled:opacity-40"
          >
            <CheckCircle className="w-4 h-4" /> Bulk Mark Paid
          </button>
          <ExportMenu
            name={`payroll_${year}_${String(month).padStart(2, "0")}`}
            rows={displayedPayrolls}
            cols={[
              { header: "Emp Code", value: (p: any) => p.employee?.employeeId },
              {
                header: "Employee",
                value: (p: any) =>
                  `${p.employee?.firstName || ""} ${p.employee?.lastName || ""}`.trim(),
              },
              {
                header: "Designation",
                value: (p: any) => p.employee?.designation,
              },
              {
                header: "Cost / Hour",
                value: (p: any) =>
                  p.hourlyRate ? Number(p.hourlyRate).toFixed(2) : "",
              },
              { header: "Basic", value: (p: any) => p.basicSalary },
              {
                header: "Earned Basic",
                value: (p: any) => p.earnedBasic ?? p.basicSalary,
              },
              { header: "OT", value: (p: any) => p.otPay || 0 },
              {
                header: "Absent Ded.",
                value: (p: any) => p.absentDeduction || 0,
              },
              {
                header: "Late Ded.",
                value: (p: any) => p.lateDeductionAmount || 0,
              },
              {
                header: "Half Day Ded.",
                value: (p: any) => p.halfDayDeduction || 0,
              },
              {
                header: "Early Out Ded.",
                value: (p: any) => p.earlyCheckoutDeduction || 0,
              },
              { header: "Penalty", value: (p: any) => p.penaltyAmount || 0 },
              {
                header: "Allowance",
                value: (p: any) => p.otherAllowances || 0,
              },
              { header: "Bonus", value: (p: any) => p.bonusAmount || 0 },
              {
                header: "Loan/Advance",
                value: (p: any) => p.loanDeduction || 0,
              },
              { header: "PF (Employee)", value: (p: any) => p.pf || 0 },
              { header: "PF (Employer)", value: (p: any) => p.employerPf || 0 },
              { header: "Gross", value: (p: any) => p.grossSalary },
              { header: "Net Salary", value: (p: any) => p.netSalary },
              { header: "Status", value: (p: any) => p.status },
            ]}
            extra={[
              {
                label: "Bulk Slips (print)",
                icon: <Printer className="w-4 h-4" />,
                onClick: printBulkSlips,
                disabled: payrolls.length === 0,
              },
              {
                label: "Tally XML",
                icon: <img src={tallyLogo} alt="Tally" className="w-6 h-3.5" />,
                onClick: () => payrollAPI.exportTally(month, year),
                disabled: payrolls.length === 0,
              },
              {
                label: "Zoho CSV",
                icon: <img src={zohoBooksLogo} alt="Zoho" className="w-4 h-4" />,
                onClick: () => payrollAPI.exportZoho(month, year),
                disabled: payrolls.length === 0,
              },
              {
                label: "Bank CSV",
                icon: <Banknote className="w-4 h-4" />,
                onClick: () =>
                  payrollAPI.exportBank(month, year).catch((e) => alert(e.message)),
                disabled: payrolls.length === 0,
              },
            ]}
          />
          <button
            onClick={() => {
              setProcessModal(true);
              employeeAPI
                .getAll({ status: "active" })
                .then((res) => {
                  if (res.success) setActiveEmployees(res.data);
                })
                .catch(() => {});
            }}
            className="border-2 bg-[#FA731C] text-white px-4 py-2 text-sm flex items-center gap-1.5"
          >
            <Play className="w-4 h-4" /> Run Payroll
          </button>
        </div>
      </div>

      <ViewTabs value={view} onChange={setView} className="mb-4" />

      {view === "graphs" && (
        <>
          {/* Hero: how this month's payroll stands */}
          <div className="nb-rise border-2 border-black bg-white p-5 mb-3 flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-32 h-32 shrink-0">
              <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                <circle cx="18" cy="18" r="15.5" fill="none" stroke="#E5E7EB" strokeWidth="5" />
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  fill="none"
                  stroke="#00C48C"
                  strokeWidth="5"
                  strokeDasharray={`${(paidPct / 100) * 97.4} 97.4`}
                  style={{ transition: "stroke-dasharray 1s ease-out" }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <AnimatedNumber
                  value={paidPct}
                  suffix="%"
                  className="text-2xl font-bold tabular-nums leading-none"
                />
                <span className="text-[10px] font-bold mt-1">paid</span>
              </div>
            </div>
            <div className="flex-1 w-full">
              <p className="text-sm font-bold text-black mb-4">
                {MONTHS[month - 1]} {year}
                <span className="text-muted-foreground font-medium">
                  {" "}
                  · {paidCount} of {payrolls.length} paid
                </span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[
                  { label: "Net payable", n: totalNet, color: "#00C48C" },
                  { label: "Gross salary", n: totalGross, color: "#024BAB" },
                  { label: "Deductions", n: totalDed, color: "#FA731C" },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="border-l-4 pl-3"
                    style={{ borderColor: k.color }}
                  >
                    <AnimatedNumber
                      value={Math.round(k.n)}
                      prefix="₹"
                      className="block text-2xl sm:text-3xl font-bold tabular-nums leading-none"
                    />
                    <span className="block text-xs font-bold text-black mt-1.5">
                      {k.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-5">
            <ChartCard
              title="Payout trend"
              subtitle="Net payout (₹K) — last 6 months"
              empty={trendChart.length ? undefined : "No trend data yet"}
            >
              <ResponsiveContainer width="100%" height={220}>
                <LineChart
                  data={trendChart}
                  margin={{ top: 16, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fontWeight: 700 }} tickLine={false} axisLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fontWeight: 700, fill: "#0A0A0A" }}
                    tickLine={false}
                    axisLine={false}
                    width={38}
                    allowDecimals={false}
                    domain={[0, (max: number) => Math.max(10, Math.ceil(max * 1.15))]}
                  />
                  <Tooltip content={<NbTooltip />} />
                  <Line
                    type="monotone"
                    dataKey="total"
                    name="₹K"
                    stroke="#024BAB"
                    strokeWidth={3}
                    dot={{ r: 4, fill: "#024BAB", stroke: "#0A0A0A", strokeWidth: 1.5 }}
                    activeDot={{ r: 6, stroke: "#0A0A0A", strokeWidth: 1.5 }}
                    animationDuration={1100}
                  >
                    <LabelList dataKey="total" position="top" offset={8} style={{ fontSize: 10, fontWeight: 700, fill: "#0A0A0A" }} />
                  </Line>
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Where deductions go"
              subtitle={`${MONTHS[month - 1]} — total ${formatCurrency(totalDed)}`}
              empty={deductionParts.length ? undefined : "No deductions this month"}
            >
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={deductionParts}
                  layout="vertical"
                  margin={{ top: 4, right: 40, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" horizontal={false} />
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tick={{ fontSize: 11, fontWeight: 700, fill: "#0A0A0A" }}
                    tickLine={false}
                    axisLine={false}
                    width={78}
                  />
                  <Tooltip content={<NbTooltip />} cursor={{ fill: "#044BAB11" }} />
                  <Bar
                    dataKey="value"
                    name="₹"
                    fill="#044BAB"
                    stroke="#0A0A0A"
                    strokeWidth={1.5}
                    radius={[0, 6, 6, 0]}
                    animationDuration={1000}
                  >
                    <LabelList
                      dataKey="value"
                      position="right"
                      formatter={(v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`}
                      style={{ fontSize: 10, fontWeight: 700, fill: "#0A0A0A" }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Cost by department"
              subtitle="Net pay this month (₹K)"
              empty={deptCost.length ? undefined : "No payroll yet"}
            >
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={deptCost}
                  margin={{ top: 16, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fontWeight: 700 }} tickLine={false} axisLine={false} interval={0} />
                  <YAxis
                    tick={{ fontSize: 11, fontWeight: 700, fill: "#0A0A0A" }}
                    tickLine={false}
                    axisLine={false}
                    width={38}
                    allowDecimals={false}
                  />
                  <Tooltip content={<NbTooltip />} cursor={{ fill: "#044BAB11" }} />
                  <Bar
                    dataKey="total"
                    name="₹K"
                    fill="#044BAB"
                    stroke="#0A0A0A"
                    strokeWidth={1.5}
                    radius={[6, 6, 0, 0]}
                    animationDuration={1000}
                  >
                    <LabelList dataKey="total" position="top" style={{ fontSize: 10, fontWeight: 700, fill: "#0A0A0A" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Department-wise */}
          {deptStats.length > 0 && (
            <div className="nb-rise border-2 border-black bg-white mb-5 overflow-auto">
              <div className="px-4 py-2.5 bg-[#024BAB]/5 border-b-2 border-black">
                <p className="text-xs font-bold uppercase tracking-wider text-black">
                  By department
                </p>
              </div>
              <table className="w-full text-sm min-w-[620px]">
                <thead>
                  <tr className="border-b border-black/20">
                    {["Department", "People", "Paid", "Gross", "Deductions", "Net"].map(
                      (h, i) => (
                        <th
                          key={h}
                          className={cn(
                            "px-4 py-2 text-[11px] font-bold text-muted-foreground uppercase tracking-wider",
                            i === 0 || i === 2 ? "text-left" : "text-right",
                          )}
                        >
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {deptStats.map((d) => {
                    const share = d.people ? Math.round((d.paid / d.people) * 100) : 0;
                    return (
                      <tr
                        key={d.name}
                        onClick={() => {
                          setDeptFilter(d.name);
                          setView("details");
                        }}
                        title="Open this department's payroll"
                        className="border-b border-black/10 cursor-pointer hover:bg-[#024BAB]/5"
                      >
                        <td className="px-4 py-2 text-xs font-bold">{d.name}</td>
                        <td className="px-4 py-2 text-xs text-right tabular-nums">
                          {d.people}
                        </td>
                        <td className="px-4 py-2 text-xs">
                          <div className="flex items-center gap-2">
                            <div className="h-2.5 w-20 border border-black bg-gray-100">
                              <div
                                className="h-full bg-[#00C48C] transition-all duration-700"
                                style={{ width: `${share}%` }}
                              />
                            </div>
                            <span className="tabular-nums font-bold">
                              {d.paid}/{d.people}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2 text-xs text-right tabular-nums">
                          {formatCurrency(d.gross)}
                        </td>
                        <td className="px-4 py-2 text-xs text-right tabular-nums text-[#FA731C]">
                          {d.ded > 0 ? `-${formatCurrency(d.ded)}` : "—"}
                        </td>
                        <td className="px-4 py-2 text-xs text-right font-bold tabular-nums">
                          {formatCurrency(d.net)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {view === "details" && (
        <>

      <p className="text-xs font-bold text-muted-foreground mb-3">
        Net {formatCurrency(totalNet)} &middot; Gross {formatCurrency(totalGross)}{" "}
        &middot; Deductions {formatCurrency(totalDed)} &middot; {paidCount}/
        {payrolls.length} paid
      </p>

      {/* Search, Filter & Sort */}
      <div className="flex flex-wrap gap-2 mb-5">
        <div className="flex items-center gap-2 border-2 border-black bg-white px-3 py-2 flex-1 min-w-48">
          <Search className="w-4 h-4 shrink-0 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search by employee name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-transparent text-sm outline-none w-full font-medium"
          />
          {search && (
            <button onClick={() => setSearch("")}>
              <X className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          )}
        </div>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="border-2 border-black bg-white px-3 py-2 text-sm font-semibold outline-none"
        >
          <option value="">All Status</option>
          <option value="draft">Draft</option>
          <option value="processed">Processed</option>
          <option value="paid">Paid</option>
        </select>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="border-2 border-black bg-white px-3 py-2 text-sm font-semibold outline-none"
        >
          <option value="">All Departments</option>
          {deptStats.map((d) => (
            <option key={d.name} value={d.name}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as any)}
          className="border-2 border-black bg-white px-3 py-2 text-sm font-semibold outline-none"
        >
          <option value="employee">Sort: Employee</option>
          <option value="net">Sort: Net Pay</option>
          <option value="gross">Sort: Gross</option>
          <option value="deductions">Sort: Deductions</option>
        </select>
        <button
          onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          className="border-2 border-black bg-white px-3 py-2 flex items-center gap-1 font-semibold text-sm"
        >
          {sortDir === "asc" ? (
            <ArrowUp className="w-4 h-4" />
          ) : (
            <ArrowDown className="w-4 h-4" />
          )}
          {sortDir === "asc" ? "Asc" : "Desc"}
        </button>
        <button
          onClick={saveMyView}
          title="Open Payroll with this filter and sort every time"
          className="border-2 border-black bg-white px-3 py-2 text-sm font-semibold hover:bg-[#024BAB]/5"
        >
          {viewSaved ? "Saved ✓" : "Save view"}
        </button>
      </div>

      {}
      {loading ? (
        <div className="flex items-center justify-center h-48">
          <img src={nesthrlogo} alt="NestHR" className="h-16 w-auto" />
        </div>
      ) : payrolls.length === 0 ? (
        <div className="border-2 bg-white p-12 flex flex-col items-center justify-center">
          <IndianRupee className="w-12 h-12 text-muted-foreground/30 mb-3" />
          <p className="font-bold text-black">No payroll records</p>
          <p className="text-sm text-muted-foreground mt-1">
            Process payroll for {MONTHS[month - 1]} {year}
          </p>
          <button
            onClick={() => {
              setProcessModal(true);
              employeeAPI
                .getAll({ status: "active" })
                .then((res) => {
                  if (res.success) setActiveEmployees(res.data);
                })
                .catch(() => {});
            }}
            className="border-2 bg-[#FA731C] text-white px-4 py-2 text-sm mt-4"
          >
            <Play className="w-4 h-4 inline mr-1" /> Process Now
          </button>
        </div>
      ) : (
        <div className="border-2 bg-white overflow-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead>
              <tr className="border-b-2 border-black bg-[#024BAB]/5">
                {[
                  { label: "Emp Code", cls: "" },
                  { label: "Employee", cls: "" },
                  { label: "Cost / Hr", cls: "text-right" },
                  { label: "Salary", cls: "text-right" },
                  ...optionalCols.map((c) => ({
                    label: c.label,
                    cls: `text-right ${c.cls}`,
                  })),
                  { label: "Net Salary", cls: "text-right" },
                  { label: "Status", cls: "" },
                  { label: "Actions", cls: "" },
                ].map(({ label, cls }) => (
                  <th
                    key={label}
                    className={cn(
                      "px-4 py-3 text-xs font-bold text-black uppercase tracking-wider",
                      cls,
                    )}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {displayedPayrolls.map((p, i) => (
                <tr
                  key={p._id}
                  className={cn(
                    "border-b border-black/10 hover:bg-[#024BAB]/5 transition-colors",
                    i % 2 === 0 ? "" : "bg-[#F8FAFF]",
                  )}
                >
                  <td className="px-4 py-3 text-xs font-bold text-black whitespace-nowrap">
                    {(p.employee as any)?.employeeId || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {(p.employee as any)?.avatar ? (
                        <img
                          src={(p.employee as any).avatar}
                          alt={(p.employee as any)?.firstName}
                          className="w-7 h-7 border-2 border-black object-cover shrink-0 rounded-full"
                        />
                      ) : (
                        <div className="w-7 h-7 bg-[#024BAB] border-2 border-black flex items-center justify-center text-[10px] font-bold text-white shrink-0 rounded-full">
                          {(p.employee as any)?.firstName?.[0]?.toUpperCase()}
                        </div>
                      )}
                      <div>
                        <p className="font-bold text-black text-xs whitespace-nowrap">
                          {(p.employee as any)?.firstName}{" "}
                          {(p.employee as any)?.lastName}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-bold text-black">
                    {p.hourlyRate ? `₹${Number(p.hourlyRate).toFixed(2)}` : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <p className="text-xs font-bold text-black">
                      {formatCurrency(p.earnedBasic ?? p.basicSalary)}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      of {formatCurrency(p.basicSalary)}
                    </p>
                  </td>
                  {optionalCols.map((c) => (
                    <td
                      key={c.key}
                      className="px-4 py-3 text-right text-xs font-bold"
                    >
                      {c.val(p) > 0 ? (
                        c.cell(p)
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  ))}

                  {}
                  <td className="px-4 py-3 text-right">
                    <span
                      className={cn(
                        "text-sm font-bold",
                        p.netSalary === 0 ? "text-red-500" : "text-black",
                      )}
                    >
                      {formatCurrency(p.netSalary)}
                    </span>
                  </td>

                  {}
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "border-2 text-[10px] capitalize",
                        STATUS_COLORS[p.status],
                      )}
                    >
                      {p.status}
                    </span>
                  </td>

                  {}
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                      {p.status === "processed" && (
                        <button
                          onClick={() => handleMarkPaid(p._id)}
                          title="Mark as paid"
                          aria-label="Mark as paid"
                          className="p-1.5 border-2 border-black hover:bg-[#00C48C] hover:text-white transition-colors"
                        >
                          <IndianRupee className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => printPayslip(p, company)}
                        title="Print payslip"
                        aria-label="Print payslip"
                        className="p-1.5 border-2 border-black hover:bg-black hover:text-white transition-colors"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                      {/* Did the employee get the payslip? one icon once answered, two icons until then */}
                      {p.slipReceived === "received" ? (
                        <span
                          title="Employee received the payslip"
                          className="p-1.5 border-2 border-[#00C48C] text-[#00C48C]"
                        >
                          <MailCheck className="w-4 h-4" />
                        </span>
                      ) : p.slipReceived === "not_received" ? (
                        <span
                          title="Employee has not received the payslip"
                          className="p-1.5 border-2 border-[#EF4444] text-[#EF4444]"
                        >
                          <MailX className="w-4 h-4" />
                        </span>
                      ) : (
                        <>
                          <button
                            onClick={() =>
                              handleMarkSlipReceived(p._id, "received")
                            }
                            title="Payslip received by employee"
                            aria-label="Payslip received"
                            className="p-1.5 border-2 border-black/30 text-black/40 hover:border-[#00C48C] hover:bg-[#00C48C] hover:text-white transition-colors"
                          >
                            <MailCheck className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              handleMarkSlipReceived(p._id, "not_received")
                            }
                            title="Payslip NOT received by employee"
                            aria-label="Payslip not received"
                            className="p-1.5 border-2 border-black/30 text-black/40 hover:border-[#EF4444] hover:bg-[#EF4444] hover:text-white transition-colors"
                          >
                            <MailX className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}

      {}
      {processModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="border-2 bg-white w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b-2 border-black sticky top-0 bg-white">
              <h3 className="font-display font-bold text-lg">
                {previewStep === "preview"
                  ? "Payroll Preview"
                  : "Process Payroll"}
              </h3>
              <button
                onClick={() => {
                  setProcessModal(false);
                  setSelectedEmployees(new Set());
                  setProcessMode("all");
                  setActiveEmployees([]);
                  setPreviewStep("form");
                  setPreviewData([]);
                }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5">
              <p className="text-sm font-medium text-black mb-4">
                Process payroll for{" "}
                <strong>
                  {MONTHS[month - 1]} {year}
                </strong>
              </p>

              {}
              <div className="space-y-3 mb-6">
                <label
                  className="flex items-center gap-3 p-3 border-2 border-black cursor-pointer hover:bg-[#024BAB]/5 transition-colors"
                  onClick={() => setProcessMode("all")}
                >
                  <input
                    type="radio"
                    name="processMode"
                    value="all"
                    checked={processMode === "all"}
                    onChange={() => setProcessMode("all")}
                    className="w-4 h-4 cursor-pointer"
                  />
                  <div>
                    <p className="text-sm font-bold text-black">
                      All Employees
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Process payroll for all {activeEmployees.length} active
                      employees
                    </p>
                  </div>
                </label>

                <label
                  className="flex items-center gap-3 p-3 border-2 border-black cursor-pointer hover:bg-[#024BAB]/5 transition-colors"
                  onClick={() => setProcessMode("select")}
                >
                  <input
                    type="radio"
                    name="processMode"
                    value="select"
                    checked={processMode === "select"}
                    onChange={() => setProcessMode("select")}
                    className="w-4 h-4 cursor-pointer"
                  />
                  <div>
                    <p className="text-sm font-bold text-black">
                      Custom Selection
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Choose specific employees
                    </p>
                  </div>
                </label>
              </div>

              {}
              {processMode === "select" && (
                <div className="mb-6 p-4 border-2 border-black bg-[#F8FAFF]">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs font-bold text-black uppercase tracking-wider">
                      Select Employees
                    </p>
                    <button
                      onClick={toggleAllEmployees}
                      className="text-xs font-bold text-[#024BAB] hover:underline"
                    >
                      {selectedEmployees.size === activeEmployees.length
                        ? "Deselect All"
                        : "Select All"}
                    </button>
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {activeEmployees.map((emp) => (
                      <label
                        key={emp._id}
                        className="flex items-center gap-2 p-2 hover:bg-white/50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedEmployees.has(emp._id)}
                          onChange={() => toggleEmployeeSelection(emp._id)}
                          className="w-4 h-4 cursor-pointer"
                        />
                        <div className="flex items-center gap-2 flex-1">
                          {emp.avatar ? (
                            <img
                              src={emp.avatar}
                              alt={emp.firstName}
                              className="w-6 h-6 border-2 border-black object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-6 h-6 bg-[#024BAB] border-2 border-black flex items-center justify-center text-[9px] font-bold text-white shrink-0">
                              {emp.firstName?.[0]?.toUpperCase()}
                            </div>
                          )}
                          <div>
                            <p className="text-xs font-bold text-black">
                              {emp.firstName} {emp.lastName}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {emp.designation}
                            </p>
                          </div>
                        </div>
                        <p className="text-xs font-medium text-black">
                          {formatCurrency(emp.salary || 0)}
                        </p>
                      </label>
                    ))}
                    {activeEmployees.length === 0 && (
                      <p className="text-xs text-center text-muted-foreground py-4">
                        Loading employees...
                      </p>
                    )}
                  </div>

                  <p className="text-xs text-muted-foreground mt-3">
                    {selectedEmployees.size} of {activeEmployees.length}{" "}
                    selected
                  </p>
                </div>
              )}

              {}
              <div className="p-3 border-2 border-[#FA731C] bg-[#FA731C]/5 mb-4">
                <p className="text-xs font-bold text-[#FA731C]">
                  ⚠ Existing records won't be overwritten. Verify selection
                  before processing.
                </p>
              </div>

              {previewStep === "preview" && previewData.length > 0 && (
                <div className="mb-4 border-2 border-black overflow-auto max-h-64">
                  <table className="w-full text-xs min-w-[500px]">
                    <thead>
                      <tr className="bg-[#024BAB]/10 border-b-2 border-black">
                        <th className="px-3 py-2 text-left font-bold">
                          Employee
                        </th>
                        <th className="px-3 py-2 text-right font-bold">
                          Gross
                        </th>
                        <th className="px-3 py-2 text-right font-bold text-red-500">
                          Deductions
                        </th>
                        <th className="px-3 py-2 text-right font-bold">
                          Net Pay
                        </th>
                        <th className="px-3 py-2 text-center font-bold">
                          Days
                        </th>
                        <th className="px-3 py-2 text-center font-bold">
                          Note
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewData.map((p) => (
                        <tr
                          key={p.employee._id}
                          className="border-b border-black/10"
                        >
                          <td className="px-3 py-2 font-semibold">
                            {p.employee.firstName} {p.employee.lastName}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatCurrency(p.grossSalary)}
                          </td>
                          <td className="px-3 py-2 text-right text-red-500">
                            -{formatCurrency(p.totalDeductions)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold">
                            {formatCurrency(p.netSalary)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {p.presentDays}/{p.workingDays}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {p.alreadyProcessed ? (
                              <span className="text-[#FA731C] font-bold">
                                Exists
                              </span>
                            ) : (
                              <span className="text-[#00C48C] font-bold">
                                New
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex gap-3 flex-wrap">
                {previewStep === "form" ? (
                  <>
                    <button
                      onClick={handlePreview}
                      disabled={
                        previewing ||
                        (processMode === "select" &&
                          selectedEmployees.size === 0)
                      }
                      className="border-2 bg-[#024BAB] text-white px-6 py-2.5 text-sm font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Eye className="w-4 h-4" />{" "}
                      {previewing ? "Loading Preview..." : "Preview"}
                    </button>
                    <button
                      onClick={() => handleProcess(false)}
                      disabled={
                        processing ||
                        (processMode === "select" &&
                          selectedEmployees.size === 0)
                      }
                      className="border-2 bg-[#FA731C] text-white px-6 py-2.5 text-sm font-bold flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {processing ? "Processing..." : "Confirm & Process"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => {
                        setPreviewStep("form");
                        setPreviewData([]);
                      }}
                      className="border-2 border-black bg-white text-black px-4 py-2.5 text-sm font-bold"
                    >
                      ← Back
                    </button>
                    <button
                      onClick={() => handleProcess(false)}
                      disabled={processing}
                      className="border-2 bg-[#FA731C] text-white px-6 py-2.5 text-sm font-bold flex-1 disabled:opacity-50"
                    >
                      {processing ? "Processing..." : "Confirm & Process"}
                    </button>
                  </>
                )}
                <button
                  onClick={() => {
                    if (
                      !confirm(
                        `Regenerate will rebuild the payroll for ${month}/${year} (not paid) from attendance up to today. Loan EMIs and bonuses/penalties are restored first, so nothing is double-counted. Paid payrolls are not changed. Continue?`,
                      )
                    )
                      return;
                    handleProcess(true);
                  }}
                  disabled={processing}
                  className="border-2 bg-red-600 text-white px-4 py-2.5 text-sm font-bold disabled:opacity-50"
                >
                  Regenerate (latest attendance)
                </button>
                <button
                  onClick={() => {
                    setProcessModal(false);
                    setSelectedEmployees(new Set());
                    setProcessMode("all");
                    setActiveEmployees([]);
                    setPreviewStep("form");
                    setPreviewData([]);
                  }}
                  className="bg-white text-black px-4 py-2.5 text-sm font-bold border-2 border-black"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Payment Mode Modal */}
      {paidModal.show && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="border-2 border-black bg-white w-full max-w-sm">
            <div className="flex items-center justify-between p-4 border-b-2 border-black">
              <h3 className="font-display font-bold text-base">
                {paidModal.isBulk ? "Bulk Mark as Paid" : "Mark as Paid"}
              </h3>
              <button
                onClick={() =>
                  setPaidModal({ show: false, payrollId: null, isBulk: false })
                }
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-muted-foreground">
                {paidModal.isBulk
                  ? `Mark all processed payrolls as PAID for ${MONTHS[month - 1]} ${year}.`
                  : "Confirm payment details before sending the WhatsApp notification with payslip PDF."}
              </p>
              <div>
                <label className="block text-xs font-bold text-black uppercase tracking-wider mb-1.5">
                  Mode of Payment
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="w-full border-2 border-black px-3 py-2 text-sm font-semibold outline-none bg-white focus:border-[#024BAB]"
                >
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={confirmMarkPaid}
                  className="flex-1 bg-[#00C48C] text-white border-2 border-black px-4 py-2 text-sm font-bold flex items-center justify-center gap-1.5"
                >
                  <CheckCircle className="w-4 h-4" /> Confirm & Mark Paid
                </button>
                <button
                  onClick={() =>
                    setPaidModal({
                      show: false,
                      payrollId: null,
                      isBulk: false,
                    })
                  }
                  className="px-4 py-2 border-2 border-black text-sm font-bold bg-white"
                >
                  Cancel
                </button>
              </div>
            </div>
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
    </AppLayout>
  );
}
