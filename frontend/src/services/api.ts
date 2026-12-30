import { announceRefund, isRefundMessage } from "@/lib/refundNotice";
const BASE_URL = import.meta.env.VITE_API_URL;

export const getToken = () => localStorage.getItem("hrms_token");
export const setToken = (t: string) => localStorage.setItem("hrms_token", t);
export const removeToken = () => localStorage.removeItem("hrms_token");

export async function downloadFile(
  endpoint: string,
  filename: string,
): Promise<void> {
  const token = getToken();
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error("Download failed");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const NETWORK_MSG =
  "Can't reach the server. Please check your internet connection and try again.";
const statusMsg = (s: number) =>
  s === 429
    ? "Too many attempts. Please wait a minute and try again."
    : s === 413
      ? "That file is too large. Please choose a smaller one."
      : s === 403
        ? "You don't have permission to do this."
        : s === 404
          ? "We couldn't find what you were looking for."
          : s >= 500
            ? "Something went wrong on our side. Please try again in a moment."
            : "Something went wrong. Please try again.";

async function request<T = any>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new Error(NETWORK_MSG);
  }
  // Proxies/gateways can answer with HTML — don't surface "Unexpected token <".
  const data = await res.json().catch(() => ({}) as any);
  if (!res.ok) {
    if (isRefundMessage(data.message)) announceRefund(data.message);
    const err: any = new Error(data.message || statusMsg(res.status));
    err.status = res.status;
    throw err;
  }
  return data;
}

export const authAPI = {
  login: (email: string, password: string) =>
    request("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email,
        password,
        client: "web",
        acceptTerms: true,
      }),
    }),
  register: (body: { name: string; email: string; password: string }) =>
    request("/auth/register", {
      method: "POST",
      body: JSON.stringify({ ...body, acceptTerms: true }),
    }),
  getMe: () => request("/auth/me"),
  // A password change retires old tokens server-side and answers with a fresh one, so keep the session alive.
  updateProfile: async (body: object) => {
    const res = await request("/auth/profile", {
      method: "PUT",
      body: JSON.stringify(body),
    });
    if (res?.token) setToken(res.token);
    return res;
  },
  forgotPassword: (email: string) =>
    request("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, password: string) =>
    request(`/auth/reset-password/${token}`, {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  setup2FA: () => request("/auth/2fa/setup", { method: "POST" }),
  confirm2FA: (token: string) =>
    request("/auth/2fa/confirm", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  disable2FA: (token: string) =>
    request("/auth/2fa/disable", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  verify2FA: (pendingToken: string, token: string) =>
    request("/auth/2fa/verify", {
      method: "POST",
      body: JSON.stringify({ pendingToken, token, acceptTerms: true }),
    }),
  sendPhoneOtp: (phone: string) =>
    request("/auth/otp/send", {
      method: "POST",
      body: JSON.stringify({ phone }),
    }),
  verifyPhoneOtp: (phone: string, otp: string) =>
    request("/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ phone, otp, acceptTerms: true }),
    }),
  // Password reset by WhatsApp code / authenticator app
  forgotPasswordMethods: (email: string) =>
    request(`/auth/forgot-password/methods?email=${encodeURIComponent(email)}`),
  forgotPasswordWhatsapp: (email: string) =>
    request("/auth/forgot-password/whatsapp", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  resetPasswordWithOtp: (email: string, otp: string, password: string) =>
    request("/auth/reset-password/otp/whatsapp", {
      method: "POST",
      body: JSON.stringify({ email, otp, password }),
    }),
  resetPasswordWithTotp: (email: string, token: string, password: string) =>
    request("/auth/reset-password/otp/totp", {
      method: "POST",
      body: JSON.stringify({ email, token, password }),
    }),
  // Prove ownership of the profile phone (separate from the login OTP above)
  sendPhoneVerifyOtp: () => request("/auth/phone/send-otp", { method: "POST" }),
  verifyPhoneVerifyOtp: (otp: string) =>
    request("/auth/phone/verify-otp", {
      method: "POST",
      body: JSON.stringify({ otp }),
    }),
  // Passkey / WebAuthn
  passkeyLoginOptions: () => request("/auth/passkey/login-options"),
  passkeyLogin: (credential: any) =>
    request("/auth/passkey/login", {
      method: "POST",
      body: JSON.stringify(credential),
    }),
  passkeyRegisterOptions: () =>
    request("/auth/passkey/register-options", { method: "POST" }),
  passkeyRegister: (credential: any) =>
    request("/auth/passkey/register", {
      method: "POST",
      body: JSON.stringify(credential),
    }),
  passkeyList: () => request("/auth/passkey"),
  passkeyDelete: (id: string) =>
    request(`/auth/passkey/${id}`, { method: "DELETE" }),

  // Signed-in devices
  sessions: () => request("/auth/sessions"),
  removeSession: (id: string) =>
    request(`/auth/sessions/${id}`, { method: "DELETE" }),
  removeOtherSessions: () => request("/auth/sessions", { method: "DELETE" }),
  removeCurrentSession: async () => {
    const list: any = await request("/auth/sessions");
    const cur = (list.data || []).find((s: any) => s.current);
    if (cur) await request(`/auth/sessions/${cur._id}`, { method: "DELETE" });
  },

  // Backup codes
  backupCodesStatus: () => request("/auth/backup-codes"),
  generateBackupCodes: (password: string) =>
    request("/auth/backup-codes", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),

  // Email OTP sign-in
  loginSendEmailOtp: (email: string) =>
    request("/auth/login/email-otp/send", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  loginVerifyEmailOtp: (email: string, otp: string) =>
    request("/auth/login/email-otp/verify", {
      method: "POST",
      body: JSON.stringify({ email, otp }),
    }),

  // Verify the current / a new email with a code sent to it
  sendEmailVerifyOtp: (email: string) =>
    request("/auth/contact/email/send-otp", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  verifyEmailVerifyOtp: (otp: string) =>
    request("/auth/contact/email/verify-otp", {
      method: "POST",
      body: JSON.stringify({ otp }),
    }),

  // Password reset via backup code / passkey
  resetPasswordWithBackupCode: (
    email: string,
    code: string,
    password: string,
  ) =>
    request("/auth/reset/backup", {
      method: "POST",
      body: JSON.stringify({ email, code, password }),
    }),
  resetPasskeyOptions: () => request("/auth/reset/passkey-options"),
  resetPasswordWithPasskey: (payload: object) =>
    request("/auth/reset/passkey", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export const dashboardAPI = {
  getStats: () => request("/dashboard/stats"),
  getEmployeeStats: () => request("/dashboard/employee"),
  getActivity: () => request("/dashboard/activity"),
};

export const employeeAPI = {
  // The server pages at 20 by default, which silently hid employees beyond the first 20.
  getAll: (params?: Record<string, string>) => {
    const q =
      "?" + new URLSearchParams({ limit: "5000", ...params }).toString();
    return request(`/employees${q}`);
  },
  getMe: () => request("/employees/me"),
  getOne: (id: string) => request(`/employees/${id}`),
  create: (body: object) =>
    request("/employees", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/employees/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: string) => request(`/employees/${id}`, { method: "DELETE" }),
  resetPassword: (id: string, password: string) =>
    request(`/employees/${id}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  bulkImport: (employees: object[]) =>
    request("/employees/bulk-import", {
      method: "POST",
      body: JSON.stringify({ employees }),
    }),
  uploadDocuments: (
    id: string,
    files: { aadhaarDoc?: File; panDoc?: File; resumeDoc?: File },
  ) => {
    const form = new FormData();
    if (files.aadhaarDoc) form.append("aadhaarDoc", files.aadhaarDoc);
    if (files.panDoc) form.append("panDoc", files.panDoc);
    if (files.resumeDoc) form.append("resumeDoc", files.resumeDoc);
    const token = getToken();
    return fetch(`${BASE_URL}/employees/${id}/documents`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    }).then((r) => r.json());
  },
  getDocumentUrl: (id: string, type: "aadhaar" | "pan" | "resume") =>
    `${BASE_URL}/employees/${id}/documents/${type}`,
  // The endpoint needs the Bearer token, which a plain link can't send: fetch it, then open the blob.
  openDocument: async (
    id: string,
    type: "aadhaar" | "pan" | "resume",
    docToken = "",
  ) => {
    const token = getToken();
    const res = await fetch(`${BASE_URL}/employees/${id}/documents/${type}`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "X-Doc-Token": docToken,
      },
    });
    if (!res.ok)
      throw new Error(
        (await res.json().catch(() => ({}))).message ||
          "Could not open the document",
      );
    const url = URL.createObjectURL(await res.blob());
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  resetFace: (id: string) =>
    request(`/employees/${id}/face-enroll`, { method: "DELETE" }),
  enrollFace: (id: string, photo: File) => {
    const form = new FormData();
    form.append("photo", photo);
    const token = getToken();
    return fetch(`${BASE_URL}/employees/${id}/face-enroll`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    }).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.message || "Face enrollment failed");
      return data;
    });
  },
};

export const attendanceAPI = {
  mobileDetails: (params: Record<string, string>) =>
    request(`/attendance/mobile-details?${new URLSearchParams(params).toString()}`),
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/attendance${q}`);
  },
  mark: (body: object) =>
    request("/attendance", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/attendance/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  bulkUpdate: (body: object) =>
    request("/attendance/bulk-update", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  bulkMark: (body: object) =>
    request("/attendance/bulk", { method: "POST", body: JSON.stringify(body) }),
  // Admin-only spare-device kiosk: a face photo is matched against all enrolled employees and their day is toggled.
  kioskFace: async (photo: Blob, action?: "checkin" | "checkout") => {
    const form = new FormData();
    if (action) form.append("action", action);
    form.append("photo", photo, "kiosk.jpg");
    const token = getToken();
    let res: Response;
    try {
      res = await fetch(`${BASE_URL}/attendance/kiosk-face`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
    } catch {
      throw new Error(NETWORK_MSG);
    }
    const data = await res.json().catch(() => ({}) as any);
    if (!res.ok) throw new Error(data.message || statusMsg(res.status));
    return data as { success: boolean; locked?: boolean; data: any };
  },
  getSummary: (params: Record<string, string>) =>
    request(`/attendance/summary?${new URLSearchParams(params).toString()}`),
  getDailySummary: (params: Record<string, string>) =>
    request(
      `/attendance/daily-summary?${new URLSearchParams(params).toString()}`,
    ),
  getTimingInsights: (params: Record<string, string>) =>
    request(
      `/attendance/timing-insights?${new URLSearchParams(params).toString()}`,
    ),
};

export const leaveAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/leaves${q}`);
  },
  create: (body: object) =>
    request("/leaves", { method: "POST", body: JSON.stringify(body) }),
  createWithDocument: (body: Record<string, string>, document?: Blob) => {
    const form = new FormData();
    Object.entries(body).forEach(([k, v]) => form.append(k, v));
    if (document)
      form.append(
        "document",
        document,
        "document" + (document.type === "application/pdf" ? ".pdf" : ".jpg"),
      );
    const token = getToken();
    return fetch(`${BASE_URL}/leaves`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    }).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok)
        throw new Error(data.message || "Failed to submit leave request.");
      return data;
    });
  },
  update: (id: string, body: object) =>
    request(`/leaves/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  updateStatus: (id: string, body: object) =>
    request(`/leaves/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: string, body?: object) =>
    request(`/leaves/${id}`, {
      method: "DELETE",
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
};

export const payrollAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/payroll${q}`);
  },
  getMy: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/payroll/my${q}`);
  },
  process: (body: object) =>
    request("/payroll/process", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/payroll/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  markPaid: (id: string, paymentMode?: string) =>
    request(`/payroll/${id}/paid`, {
      method: "PUT",
      body: JSON.stringify({ paymentMode }),
    }),
  bulkMarkPaid: (month: number, year: number, paymentMode?: string) =>
    request("/payroll/bulk-paid", {
      method: "POST",
      body: JSON.stringify({ month, year, paymentMode }),
    }),
  markSlipReceived: (id: string, status: "received" | "not_received") =>
    request(`/payroll/${id}/slip-received`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  exportTally: (month: number, year: number) =>
    downloadFile(
      `/payroll/export/tally?month=${month}&year=${year}`,
      `Tally_Salary_${month}_${year}.xml`,
    ),
  exportBank: (month: number, year: number) =>
    downloadFile(
      `/payroll/export/bank?month=${month}&year=${year}`,
      `Bank_Salary_${month}_${year}.csv`,
    ),
  exportZoho: (month: number, year: number) =>
    downloadFile(
      `/payroll/export/zoho?month=${month}&year=${year}`,
      `Zoho_Salary_${month}_${year}.csv`,
    ),
};

export const departmentAPI = {
  getAll: () => request("/departments"),
  create: (body: object) =>
    request("/departments", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/departments/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  delete: (id: string) => request(`/departments/${id}`, { method: "DELETE" }),
};

export const performanceAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/performance${q}`);
  },
  create: (body: object) =>
    request("/performance", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/performance/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  getLive: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/performance/live${q}`);
  },
  getOverview: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/performance/overview${q}`);
  },
};

export const settingsAPI = {
  payslipTemplate: (kind = "payslip") =>
    request<{ success: boolean; data: any }>(
      `/settings/payslip-template?for=${kind}`,
    ),
  payslipPreview: async (
    template: unknown,
    kind = "payslip",
  ): Promise<ArrayBuffer> => {
    const res = await fetch(`${BASE_URL}/settings/payslip-preview?for=${kind}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify({ template }),
    });
    if (!res.ok)
      throw new Error(
        (await res.json().catch(() => null))?.message || "Preview failed",
      );
    return res.arrayBuffer();
  },
  uploadPayslipBackground: async (file: File): Promise<string> => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`${BASE_URL}/settings/payslip-background`, {
      method: "POST",
      headers: { Authorization: `Bearer ${getToken()}` },
      body: form,
    });
    const data = await res.json().catch(() => ({}) as any);
    if (!res.ok) throw new Error(data.message || "Upload failed");
    return data.file;
  },
  get: () => request<{ success: boolean; data: any }>("/settings"),
  update: (settings: any) =>
    request<{ success: boolean; data: any }>("/settings", {
      method: "PUT",
      body: JSON.stringify(settings),
    }),
  uploadIdCardImage: (file: File) => {
    const token = getToken();
    const form = new FormData();
    form.append("image", file);
    return fetch(`${BASE_URL}/settings/id-card-image`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    }).then(async (res) => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Upload failed");
      return data as { success: boolean; url: string };
    });
  },
  uploadLogo: (file: File) => {
    const token = getToken();
    const form = new FormData();
    form.append("logo", file);
    return fetch(`${BASE_URL}/settings/logo`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    }).then(async (res) => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Upload failed");
      return data as { success: boolean; logoUrl: string; data: any };
    });
  },
};

export const creditsAPI = {
  balance: () => request<{ success: boolean; data: any }>("/credits/balance"),
  packs: () => request<{ success: boolean; data: any }>("/credits/packs"),
  estimate: () => request<{ success: boolean; data: any }>("/credits/estimate"),
  topups: () => request<{ success: boolean; data: any[] }>("/credits/topups"),
  topupBill: (id: string) =>
    request<{ success: boolean; data: { html: string } }>(
      `/credits/topups/${id}/bill`,
    ),
  ledger: (page = 1, type = "") =>
    request<{ success: boolean; data: any[]; total: number; page: number }>(
      `/credits/ledger?page=${page}${type ? `&type=${type}` : ""}`,
    ),
  createTopup: (packId: string) =>
    request<{ success: boolean; data: any }>("/credits/topup", {
      method: "POST",
      body: JSON.stringify({ packId }),
    }),
  verifyTopup: (body: { orderId: string }) =>
    request<{ success: boolean; data: any }>("/credits/topup/verify", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};

export const autopayAPI = {
  get: () => request<{ success: boolean; data: any }>("/autopay"),
  setup: (body: unknown) =>
    request<{ success: boolean; data: any }>("/autopay/setup", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  save: (body: unknown) =>
    request<{ success: boolean; data: any }>("/autopay/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  refresh: () =>
    request<{ success: boolean; data: any }>("/autopay/refresh", {
      method: "POST",
    }),
  cancel: () =>
    request<{ success: boolean; data: any }>("/autopay", { method: "DELETE" }),
};

export const billingAPI = {
  getPlans: () => request<{ success: boolean; data: any }>("/billing/plans"),
  getSubscription: () =>
    request<{ success: boolean; data: any }>("/billing/subscription"),
  getInvoices: () =>
    request<{ success: boolean; data: any }>("/billing/invoices"),
  cancelSubscription: () =>
    request<{ success: boolean; data: any; message?: string }>(
      "/billing/cancel-subscription",
      { method: "POST" },
    ),
  createOrder: (
    employeeCount: number,
    tier: "web_mobile" | "web_mobile_whatsapp",
    billingCycle: "monthly" | "yearly",
    gateway: "cashfree" = "cashfree",
    geoTracking = false,
    company?: {
      name: string;
      email: string;
      phone: string;
      industry: string;
      website: string;
      gstNumber: string;
      panNumber: string;
      address: string;
      city: string;
      state: string;
      pincode: string;
    },
  ) =>
    request<{ success: boolean; data: any }>("/billing/create-order", {
      method: "POST",
      body: JSON.stringify({
        employeeCount,
        tier,
        billingCycle,
        gateway,
        geoTracking,
        company,
      }),
    }),
  verifyCashfree: (payload: { orderId: string }) =>
    request<{ success: boolean; message: string; data: any }>(
      "/billing/verify-cashfree",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  verifyPayment: (payload: {
    orderId?: string;
    trackingId?: string | null;
  }) =>
    request<{ success: boolean; message: string; data: any }>(
      "/billing/verify-payment",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  getPaymentMethods: () =>
    request<{ success: boolean; data: any }>("/payment-methods"),
  addPaymentMethod: (body: object) =>
    request<{ success: boolean; data: any }>("/payment-methods", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updatePaymentMethod: (id: string, body: object) =>
    request<{ success: boolean; data: any }>(`/payment-methods/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deletePaymentMethod: (id: string) =>
    request<{ success: boolean; data: any }>(`/payment-methods/${id}`, {
      method: "DELETE",
    }),
  getDefaultPaymentMethod: () =>
    request<{ success: boolean; data: any }>("/payment-methods/default"),
};

export const holidayAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/holidays${q}`);
  },
  create: (body: object) =>
    request("/holidays", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/holidays/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: string) => request(`/holidays/${id}`, { method: "DELETE" }),
};

export const biometricAPI = {
  getHikvisionAgentSetup: (regenerate = false) =>
    request(`/attendance/hikvision-agent-setup${regenerate ? "?regenerate=1" : ""}`),
  getHikvisionDevice: () => request("/attendance/hikvision-device"),
  saveHikvisionDevice: (body: object) =>
    request("/attendance/hikvision-device", { method: "PUT", body: JSON.stringify(body) }),
  syncHikvisionUsers: () =>
    request("/attendance/hikvision-device/sync", { method: "POST" }),
  getHikvisionSetup: (regenerate = false) =>
    request(`/attendance/hikvision-setup${regenerate ? "?regenerate=1" : ""}`),
  getLocations: () => request("/biometric/locations"),
  createLocation: (body: object) =>
    request("/biometric/locations", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateLocation: (id: string, body: object) =>
    request(`/biometric/locations/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteLocation: (id: string) =>
    request(`/biometric/locations/${id}`, { method: "DELETE" }),

  getDevices: () => request("/biometric/devices"),
  createDevice: (body: object) =>
    request("/biometric/devices", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateDevice: (id: string, body: object) =>
    request(`/biometric/devices/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteDevice: (id: string) =>
    request(`/biometric/devices/${id}`, { method: "DELETE" }),
  regenerateDeviceToken: (id: string) =>
    request(`/biometric/devices/${id}/regenerate-token`, { method: "POST" }),

  assignNfcCard: (deviceId: string, body: object) =>
    request(`/biometric/devices/${deviceId}/nfc`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  removeNfcCard: (deviceId: string, uid: string) =>
    request(`/biometric/devices/${deviceId}/nfc/${uid}`, { method: "DELETE" }),

  getDeviceInfo: (token: string) =>
    fetch(`${BASE_URL}/biometric/device/${token}`).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Device error");
      return d;
    }),
  recordBiometric: (body: object) =>
    fetch(`${BASE_URL}/biometric/record`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Record failed");
      return d;
    }),

  getLogs: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/biometric/logs${q}`);
  },
  getDeviceLogs: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/biometric/device-logs${q}`);
  },

  setDeviceSerial: (id: string, serialNumber: string) =>
    request(`/biometric/devices/${id}/serial`, {
      method: "PUT",
      body: JSON.stringify({ serialNumber }),
    }),
  syncEmployeeToDevice: (
    deviceId: string,
    employeeId: string,
    rfidCard?: string,
  ) =>
    request(`/biometric/devices/${deviceId}/sync-employee`, {
      method: "POST",
      body: JSON.stringify({ employeeId, rfidCard }),
    }),
  syncAllToDevice: (deviceId: string) =>
    request(`/biometric/devices/${deviceId}/sync-all`, { method: "POST" }),
  removeEmployeeFromDevice: (deviceId: string, employeeId: string) =>
    request(`/biometric/devices/${deviceId}/sync-employee/${employeeId}`, {
      method: "DELETE",
    }),
  getDeviceCommands: (deviceId: string) =>
    request(`/biometric/devices/${deviceId}/commands`),

  saveRfidCard: (employeeId: string, rfidCard: string) =>
    request(`/biometric/employees/${employeeId}/rfid`, {
      method: "POST",
      body: JSON.stringify({ rfidCard }),
    }),

  saveFaceDescriptor: (employeeId: string, descriptor: number[]) =>
    request(`/biometric/employees/${employeeId}/face`, {
      method: "POST",
      body: JSON.stringify({ descriptor }),
    }),
  getFaceDescriptors: () => request("/biometric/face-descriptors"),
  faceAttendance: (descriptor: number[], deviceToken?: string) =>
    request("/biometric/face-attendance", {
      method: "POST",
      body: JSON.stringify({ descriptor, deviceToken }),
    }),

  enrollFingerprint: (deviceId: string, employeeId: string, fingerIndex = 0) =>
    request(`/biometric/devices/${deviceId}/enroll-fingerprint`, {
      method: "POST",
      body: JSON.stringify({ employeeId, fingerIndex }),
    }),

  enrollFaceOnDevice: (deviceId: string, employeeId: string) =>
    request(`/biometric/devices/${deviceId}/enroll-face-device`, {
      method: "POST",
      body: JSON.stringify({ employeeId }),
    }),

  pushFaceTemplateToDevice: (deviceId: string, employeeId: string) =>
    request(`/biometric/devices/${deviceId}/push-face-template`, {
      method: "POST",
      body: JSON.stringify({ employeeId }),
    }),

  getDeviceEmployees: (token: string) =>
    request(`/biometric/device/${token}/employees`),
  enrollFaceFromDevice: (
    deviceToken: string,
    employeeId: string,
    descriptor: number[],
  ) =>
    request("/biometric/device-face-enroll", {
      method: "POST",
      body: JSON.stringify({ deviceToken, employeeId, descriptor }),
    }),
};

export const payrollConfigAPI = {
  getAllConfigs: () => request("/payroll-config/employee-configs"),
  getConfig: (employeeId: string) =>
    request(`/payroll-config/employee-configs/${employeeId}`),
  upsertConfig: (employeeId: string, body: object) =>
    request(`/payroll-config/employee-configs/${employeeId}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
};

export const attendanceSettingsAPI = {
  get: () => request("/attendance-settings"),
  upsert: (body: object) =>
    request("/attendance-settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  upsertLateAllowance: (body: object) =>
    request("/attendance-settings/late-allowance", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  upsertLeaveAllowance: (body: object) =>
    request("/attendance-settings/leave-allowance", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  getBalanceSummary: () => request("/attendance-settings/balance-summary"),
  getMyBalance: () => request("/attendance-settings/my-balance"),
};

export const lateApprovalAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/late-approvals${q}`);
  },
  resolve: (id: string, resolvedStatus: string) =>
    request(`/late-approvals/${id}/resolve`, {
      method: "POST",
      body: JSON.stringify({ resolvedStatus }),
    }),
};

export const companyAPI = {
  getMe: () => request<{ success: boolean; data: any }>("/company/me"),
  update: (body: object) =>
    request<{ success: boolean; data: any }>("/company", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
};

export const loanAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/loans${q}`);
  },
  create: (body: object) =>
    request("/loans", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/loans/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  updateStatus: (id: string, body: object) =>
    request(`/loans/${id}/status`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  // Employee self-service request (starts as "pending"; HR approves it).
  request: (body: object) =>
    request("/loans/request", { method: "POST", body: JSON.stringify(body) }),
  delete: (id: string) => request(`/loans/${id}`, { method: "DELETE" }),
};

export const reimbursementAPI = {
  getAll: (status?: string) =>
    request(`/reimbursements${status ? `?status=${status}` : ""}`),
  create: async (form: FormData, id?: string) => {
    const token = getToken();
    const res = await fetch(`${BASE_URL}/expenses${id ? `/${id}` : ""}`, {
      method: id ? "PUT" : "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const data = await res.json().catch(() => ({}) as any);
    if (!res.ok) throw new Error(data.message || statusMsg(res.status));
    return data;
  },
  act: (
    id: string,
    action: "approve" | "reject",
    note?: string,
    approvedAmount?: number,
  ) =>
    request(`/reimbursements/${id}/action`, {
      method: "PUT",
      body: JSON.stringify({ action, note, approvedAmount }),
    }),
  remove: (id: string) => request(`/reimbursements/${id}`, { method: "DELETE" }),
  resubmit: (id: string, body: Record<string, any> = {}) =>
    request(`/reimbursements/${id}/resubmit`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  markPaid: (
    id: string,
    body: { mode: string; reference?: string; paidOn?: string },
  ) =>
    request(`/reimbursements/${id}/pay`, { method: "PUT", body: JSON.stringify(body) }),
  downloadBill: (id: string, index = 0) =>
    downloadFile(`/reimbursements/${id}/bill/${index}`, "bill"),
  getPolicy: () => request("/reimbursements/policy"),
  savePolicy: (body: {
    limits: Record<string, number>;
    billRequiredAbove: number;
  }) => request("/reimbursements/policy", { method: "PUT", body: JSON.stringify(body) }),
  getWorkflow: () => request("/reimbursements/workflow"),
  saveWorkflow: (steps: { role: string; aboveAmount: number }[]) =>
    request("/reimbursements/workflow", {
      method: "PUT",
      body: JSON.stringify({ steps }),
    }),
};

// Company spending ledger (admin / HR only). Staff claims live in reimbursementAPI.
export const companyExpenseAPI = {
  getAll: (params?: { month?: number; year?: number; category?: string }) => {
    const q = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => v !== undefined && v !== "" && q.set(k, String(v)));
    const qs = q.toString();
    return request(`/company-expenses${qs ? `?${qs}` : ""}`);
  },
  save: async (form: FormData, id?: string) => {
    const token = getToken();
    const res = await fetch(`${BASE_URL}/company-expenses${id ? `/${id}` : ""}`, {
      method: id ? "PUT" : "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const data = await res.json().catch(() => ({}) as any);
    if (!res.ok) throw new Error(data.message || statusMsg(res.status));
    return data;
  },
  remove: (id: string) => request(`/company-expenses/${id}`, { method: "DELETE" }),
  downloadBill: (id: string, index = 0) =>
    downloadFile(`/company-expenses/${id}/bill/${index}`, "bill"),
};

export const trackingAPI = {
  getLive: (date?: string) => request(`/tracking/live${date ? `?date=${date}` : ""}`),
  getTimeline: (employeeId: string, date?: string) =>
    request(`/tracking/timeline/${employeeId}${date ? `?date=${date}` : ""}`),
  getHistory: (employeeId: string, date?: string) =>
    request(`/tracking/history/${employeeId}${date ? `?date=${date}` : ""}`),
  updateSettings: (body: { enabled?: boolean; intervalMinutes?: number }) =>
    request("/tracking/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
};

export const taxAPI = {
  getMine: (fy: number) => request(`/tax/declaration?fy=${fy}`),
  saveMine: (fy: number, body: object) =>
    request("/tax/declaration", {
      method: "PUT",
      body: JSON.stringify({ ...body, fy }),
    }),
  list: (fy: number) => request(`/tax/declarations?fy=${fy}`),
  review: (id: string, status: string, remark?: string) =>
    request(`/tax/declarations/${id}`, {
      method: "PUT",
      body: JSON.stringify({ status, remark }),
    }),
  form16: (fy: number, employee?: string) =>
    request(`/tax/form16?fy=${fy}${employee ? `&employee=${employee}` : ""}`),
};

export const branchAPI = {
  getAll: () => request("/branches"),
  create: (body: object) =>
    request("/branches", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/branches/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: string) => request(`/branches/${id}`, { method: "DELETE" }),
};

export const shiftAPI = {
  getAll: () => request("/shifts"),
  create: (body: object) =>
    request("/shifts", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/shifts/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: string) => request(`/shifts/${id}`, { method: "DELETE" }),
};

export const salaryHeadAPI = {
  getAll: () => request("/salary-heads"),
  create: (body: object) =>
    request("/salary-heads", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/salary-heads/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  delete: (id: string) => request(`/salary-heads/${id}`, { method: "DELETE" }),
};

export const designationAPI = {
  getAll: () => request("/designations"),
  create: (body: object) =>
    request("/designations", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/designations/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  delete: (id: string) => request(`/designations/${id}`, { method: "DELETE" }),
};

export const offerLetterAPI = {
  getAll: () => request("/offer-letters"),
  create: (body: object) =>
    request("/offer-letters", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/offer-letters/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  delete: (id: string) => request(`/offer-letters/${id}`, { method: "DELETE" }),
  issue: (id: string, body: object) =>
    request(`/offer-letters/${id}/issue`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  pdf: async (id: string, body: object): Promise<Blob> => {
    const res = await fetch(`${BASE_URL}/offer-letters/${id}/issue`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify({ ...body, pdf: true }),
    });
    if (!res.ok)
      throw new Error(
        (await res.json().catch(() => null))?.message || "Preview failed",
      );
    return res.blob();
  },
};

export const transactionAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/transactions${q}`);
  },
  create: (body: object) =>
    request("/transactions", { method: "POST", body: JSON.stringify(body) }),
  delete: (id: string) => request(`/transactions/${id}`, { method: "DELETE" }),
};

// Per-user saved view settings (filter + sort), kept in the database so they follow the admin to any device.
export const preferencesAPI = {
  get: (key: string) => request(`/preferences/${key}`),
  set: (key: string, value: object | null, merge = false) =>
    request(`/preferences/${key}`, {
      method: "PUT",
      body: JSON.stringify({ value, merge }),
    }),
};

export const promotionAPI = {
  create: (body: object) =>
    request("/promotions", { method: "POST", body: JSON.stringify(body) }),
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/promotions${q}`);
  },
  getMy: () => request("/promotions/my"),
  getReport: (params: Record<string, string>) =>
    request(`/promotions/report?${new URLSearchParams(params).toString()}`),
};

export const exitAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/exit${q}`);
  },
  getOne: (id: string) => request(`/exit/${id}`),
  create: (body: object) =>
    request("/exit", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: object) =>
    request(`/exit/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: string) => request(`/exit/${id}`, { method: "DELETE" }),
};

// Live Metrics page. "audit" is the existing audit log, read through the same live hook.
export const monitorAPI = {
  get: (name: string, params?: Record<string, string>) => {
    const q = params && Object.keys(params).length ? "?" + new URLSearchParams(params) : "";
    return request(`${name === "audit" ? "/audit" : `/monitor/${name}`}${q}`);
  },
  alertAction: (scope: string, id: string, action: "acknowledge" | "resolve") =>
    request(`/monitor/alerts/${id}/${action}`, { method: "POST", body: JSON.stringify({ scope }) }),
  saveThresholds: (scope: string, thresholds: Record<string, number>) =>
    request("/monitor/alerts/thresholds", { method: "PUT", body: JSON.stringify({ scope, thresholds }) }),
};

export const auditAPI = {
  getLogs: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/audit${q}`);
  },
  getActivity: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/audit/activity${q}`);
  },
};

export const supportAPI = {
  getAll: () => request("/support"),
  getOne: (id: string) => request(`/support/${id}`),
  create: (body: {
    subject: string;
    issueType: string;
    priority: string;
    description: string;
  }) => request("/support", { method: "POST", body: JSON.stringify(body) }),
  reply: (id: string, message: string) =>
    request(`/support/${id}/reply`, {
      method: "POST",
      body: JSON.stringify({ message }),
    }),
  close: (id: string) => request(`/support/${id}/close`, { method: "POST" }),
  assign: (id: string, assignedTo: string) =>
    request(`/support/${id}/assign`, {
      method: "PATCH",
      body: JSON.stringify({ assignedTo }),
    }),
};

export interface TaskBody {
  requireProof?: boolean;
  siteName?: string;
  title: string;
  description?: string;
  instructions?: string;
  assignedTo: string;
  priority?: string;
  startDate?: string;
  dueDate?: string;
  estimatedHours?: number | string;
  tags?: string[];
  checklist?: { _id?: string; text: string; done?: boolean }[];
}

async function uploadForm(endpoint: string, method: string, fd: FormData) {
  const token = getToken();
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: fd,
  });
  const data = await res.json().catch(() => ({}) as any);
  if (!res.ok) throw new Error(data.message || statusMsg(res.status));
  return data;
}

export const taskAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/tasks${q}`);
  },
  getOne: (id: string) => request(`/tasks/${id}`),
  // With files the request goes out as multipart (arrays are JSON-encoded); without, plain JSON as before.
  create: async (body: TaskBody, files: File[] = []) => {
    if (!files.length)
      return request("/tasks", { method: "POST", body: JSON.stringify(body) });
    const fd = new FormData();
    Object.entries(body).forEach(([k, v]) => {
      if (v === undefined || v === null || v === "") return;
      fd.append(k, Array.isArray(v) ? JSON.stringify(v) : String(v));
    });
    files.forEach((f) => fd.append("files", f));
    return uploadForm("/tasks", "POST", fd);
  },
  addFiles: (
    id: string,
    files: File[],
    purpose: "reference" | "work",
    location?: { latitude: number; longitude: number; accuracy: number },
  ) => {
    const fd = new FormData();
    fd.append("purpose", purpose);
    if (location) {
      fd.append("lat", String(location.latitude));
      fd.append("lng", String(location.longitude));
      fd.append("accuracy", String(location.accuracy));
    }
    files.forEach((f) => fd.append("files", f));
    return uploadForm(`/tasks/${id}/files`, "POST", fd);
  },
  deleteFile: (id: string, fileId: string) =>
    request(`/tasks/${id}/files/${fileId}`, { method: "DELETE" }),
  // Signed, short-lived URL usable in <img>/<video>/<a>
  fileUrl: async (id: string, fileId: string, download = false) => {
    const r = await request(`/tasks/${id}/files/${fileId}/link`);
    return `${BASE_URL}${r.data.path}${download ? "?download=1" : ""}`;
  },
  toggleChecklist: (id: string, itemId: string, done: boolean) =>
    request(`/tasks/${id}/checklist/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ done }),
    }),
  update: (
    id: string,
    body: Partial<TaskBody>,
  ) => request(`/tasks/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  updateStatus: (id: string, status: string) =>
    request(`/tasks/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  reviewProof: (id: string, action: "approve" | "redo", remark: string) =>
    request(`/tasks/${id}/proof`, {
      method: "PATCH",
      body: JSON.stringify({ action, remark }),
    }),
  addComment: (id: string, message: string) =>
    request(`/tasks/${id}/comments`, {
      method: "POST",
      body: JSON.stringify({ message }),
    }),
  delete: (id: string) => request(`/tasks/${id}`, { method: "DELETE" }),
};

export const documentAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/documents${q}`);
  },
  upload: (body: {
    employeeId?: string;
    name: string;
    docType: string;
    mimeType: string;
    fileData: string;
  }) => request("/documents", { method: "POST", body: JSON.stringify(body) }),
  download: (id: string, docToken = "") =>
    request(`/documents/${id}/download`, {
      headers: { "X-Doc-Token": docToken },
    }),
  requestOtp: () => request("/documents/otp/request", { method: "POST" }),
  verifyOtp: (otp: string) =>
    request("/documents/otp/verify", {
      method: "POST",
      body: JSON.stringify({ otp }),
    }),
  update: (
    id: string,
    body: { name?: string; docType?: string; fileData?: string },
  ) =>
    request(`/documents/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: string) => request(`/documents/${id}`, { method: "DELETE" }),
  generateLetter: (employeeId: string, docType: string) =>
    request("/documents/generate-letter", {
      method: "POST",
      body: JSON.stringify({ employeeId, docType }),
    }),
};

export const payrollPreviewAPI = {
  preview: (body: { month: number; year: number; employeeIds?: string[] }) =>
    request("/payroll/preview", { method: "POST", body: JSON.stringify(body) }),
};

export const assetAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/assets${q}`);
  },
  create: (body: {
    name: string;
    assetType: string;
    serialNumber: string;
    employeeId?: string;
  }) => request("/assets", { method: "POST", body: JSON.stringify(body) }),
  assign: (id: string, employeeId: string, notes?: string) =>
    request(`/assets/${id}/assign`, {
      method: "POST",
      body: JSON.stringify({ employeeId, notes }),
    }),
  return: (id: string) => request(`/assets/${id}/return`, { method: "POST" }),
  delete: (id: string) => request(`/assets/${id}`, { method: "DELETE" }),
};

export const announcementAPI = {
  getAll: () => request("/announcements"),
  create: (body: {
    title: string;
    content: string;
    category?: string;
    priority?: string;
    pinned?: boolean;
    expiryDate?: string;
    targetAudience?: string;
    departments?: string[];
    roles?: string[];
    acknowledgementRequired?: boolean;
    posterUrl?: string;
  }) =>
    request("/announcements", { method: "POST", body: JSON.stringify(body) }),
  // Uploads the poster image; resolves with { url } to pass as posterUrl in create().
  uploadPoster: async (file: File): Promise<{ url: string }> => {
    const form = new FormData();
    form.append("poster", file);
    const token = getToken();
    const r = await fetch(`${BASE_URL}/announcements/poster`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || "Poster upload failed");
    return d;
  },
  delete: (id: string) => request(`/announcements/${id}`, { method: "DELETE" }),
  markRead: (id: string) =>
    request(`/announcements/${id}/read`, { method: "POST" }),
  acknowledge: (id: string) =>
    request(`/announcements/${id}/acknowledge`, { method: "POST" }),
};

export const attendanceCorrectionAPI = {
  getAll: (params?: Record<string, string>) => {
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    return request(`/attendance-corrections${q}`);
  },
  create: (body: {
    date: string;
    type: "regularization" | "missed_punch";
    checkIn?: string;
    checkOut?: string;
    reason: string;
  }) =>
    request("/attendance-corrections", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateStatus: (
    id: string,
    status: "approved" | "rejected",
    rejectionReason?: string,
  ) =>
    request(`/attendance-corrections/${id}/status`, {
      method: "PUT",
      body: JSON.stringify({ status, rejectionReason }),
    }),
};

export const trashAPI = {
  getAll: (modelName?: string) =>
    request(`/trash${modelName ? `?modelName=${modelName}` : ""}`),
  restore: (id: string) => request(`/trash/${id}/restore`, { method: "POST" }),
  purge: (id: string) => request(`/trash/${id}`, { method: "DELETE" }),
};

// Terms & Privacy acceptance (backend /api/legal). Used by components/TermsGate.
export const legalAPI = {
  status: async () => {
    const r: any = await request("/legal/status");
    return r.data ?? r;
  },
  accept: async () => {
    const r: any = await request("/legal/accept", {
      method: "POST",
      body: JSON.stringify({}),
    });
    return r.data ?? r;
  },
};

// Permission for the Nesto assistant (backend /api/nesto). Used by pages/ConnectNestoPage.
export const nestoAPI = {
  authorize: (challenge: string, state: string, write: boolean) =>
    request("/nesto/authorize", {
      method: "POST",
      body: JSON.stringify({ challenge, state, write }),
    }),
};
