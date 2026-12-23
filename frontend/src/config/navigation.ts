import { UserRole } from "@/types/hrms";
import {
  LayoutDashboard,
  Users,
  Clock,
  CalendarDays,
  IndianRupee,
  Briefcase,
  TrendingUp,
  Award,
  Building2,
  Settings,
  LucideIcon,
  User,
  Lock,
  BarChart2,
  Fingerprint,
  AlarmClock,
  Gift,
  CreditCard,
  SlidersHorizontal,
  FileText,
  Banknote,
  Receipt,
  Wallet,
  LogOut,
  Shield,
  LifeBuoy,
  FolderOpen,
  ListChecks,
  Megaphone,
  Trash2,
  Navigation,
  Activity,
} from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  roles: UserRole[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const allGroups: NavGroup[] = [
  {
    label: "Overview",
    items: [
      {
        title: "Dashboard",
        href: "/",
        icon: LayoutDashboard,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head"],
      },
      {
        title: "Live Metrics",
        href: "/live-metrics",
        icon: Activity,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "My Dashboard",
        href: "/my-profile",
        icon: User,
        roles: ["employee"],
      },
    ],
  },
  {
    label: "People",
    items: [
      {
        title: "Employees",
        href: "/employees",
        icon: Users,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head"],
      },
      {
        title: "Departments",
        href: "/departments",
        icon: Building2,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Credentials",
        href: "/employee-credentials",
        icon: Lock,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Documents",
        href: "/documents",
        icon: FolderOpen,
        roles: ["super_admin", "hr_manager", "hr_executive", "employee"],
      },
    ],
  },
  {
    label: "Time & Leave",
    items: [
      {
        title: "Attendance",
        href: "/attendance",
        icon: Clock,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head"],
      },
      {
        title: "Leave",
        href: "/leave",
        icon: CalendarDays,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head"],
      },
      {
        title: "Holidays",
        href: "/holidays",
        icon: Gift,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head"],
      },
      {
        title: "Biometric",
        href: "/biometric",
        icon: Fingerprint,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Live Tracking",
        href: "/live-tracking",
        icon: Navigation,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head"],
      },
    ],
  },
  {
    label: "My Workspace",
    items: [
      {
        title: "My Payroll",
        href: "/my-payroll",
        icon: Banknote,
        roles: ["employee"],
      },
      {
        title: "My Report",
        href: "/my-report",
        icon: FileText,
        roles: ["employee"],
      },
      {
        title: "My Loans",
        href: "/my-loans",
        icon: Banknote,
        roles: ["employee"],
      },
      {
        title: "Reimbursements",
        href: "/reimbursements",
        icon: Wallet,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head", "employee"],
      },
      {
        title: "Expenses",
        href: "/expenses",
        icon: Receipt,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Tax & Form 16",
        href: "/tax",
        icon: FileText,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head", "employee"],
      },
      {
        title: "Tasks",
        href: "/tasks",
        icon: ListChecks,
        roles: [
          "super_admin",
          "hr_manager",
          "hr_executive",
          "department_head",
          "employee",
        ],
      },
      {
        title: "Announcements",
        href: "/announcements",
        icon: Megaphone,
        roles: [
          "super_admin",
          "hr_manager",
          "hr_executive",
          "department_head",
          "employee",
        ],
      },
    ],
  },
  {
    label: "Finance & HR",
    items: [
      {
        title: "Payroll",
        href: "/payroll",
        icon: IndianRupee,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Promotions",
        href: "/promotions",
        icon: Award,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Attendance Settings",
        href: "/attendance-settings",
        icon: SlidersHorizontal,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Late Approvals",
        href: "/late-approvals",
        icon: AlarmClock,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Loans & Advances",
        href: "/loans",
        icon: Banknote,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Exit Management",
        href: "/exit-management",
        icon: LogOut,
        roles: ["super_admin", "hr_manager", "hr_executive"],
      },
      {
        title: "Performance",
        href: "/performance",
        icon: TrendingUp,
        roles: ["super_admin", "hr_manager", "hr_executive", "department_head"],
      },
    ],
  },
  {
    label: "System",
    items: [
      {
        title: "Reports",
        href: "/reports",
        icon: BarChart2,
        roles: ["super_admin", "hr_manager", "hr_executive"],
      },
      {
        title: "Manage",
        href: "/manage",
        icon: SlidersHorizontal,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Trash",
        href: "/trash",
        icon: Trash2,
        roles: ["super_admin", "hr_manager", "hr_executive"],
      },
      {
        title: "Billing",
        href: "/billing",
        icon: CreditCard,
        roles: ["super_admin"],
      },
      {
        title: "Settings",
        href: "/settings",
        icon: Settings,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Audit Log",
        href: "/audit-log",
        icon: Shield,
        roles: ["super_admin", "hr_manager"],
      },
      {
        title: "Support",
        href: "/support",
        icon: LifeBuoy,
        roles: [
          "super_admin",
          "hr_manager",
          "hr_executive",
          "department_head",
          "employee",
        ],
      },
    ],
  },
];

export const navItems: NavItem[] = allGroups.flatMap((g) => g.items);

export function getNavForRole(role: UserRole) {
  return navItems.filter((item) => item.roles.includes(role));
}

export function getNavGroupsForRole(role: UserRole): NavGroup[] {
  return allGroups
    .map((g) => ({
      ...g,
      items: g.items.filter((item) => item.roles.includes(role)),
    }))
    .filter((g) => g.items.length > 0);
}
