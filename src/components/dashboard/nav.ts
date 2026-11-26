import {
  BarChart3,
  Bell,
  CalendarClock,
  FileText,
  Gauge,
  History,
  Package,
  Terminal,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end: boolean;
};

export type NavSection = {
  label: string;
  items: NavItem[];
};

/** Single source of truth for the desktop and mobile navigation. */
export const navSections: NavSection[] = [
  {
    label: "Test",
    items: [
      { to: "/dashboard", label: "Tester", icon: Zap, end: true },
      { to: "/dashboard/playground", label: "Playground", icon: Terminal, end: false },
      { to: "/dashboard/benchmarks", label: "Benchmarks", icon: Gauge, end: false },
      { to: "/dashboard/bulk", label: "Bulk test", icon: Package, end: false },
    ],
  },
  {
    label: "Review",
    items: [
      { to: "/dashboard/analytics", label: "Analytics", icon: BarChart3, end: false },
      { to: "/dashboard/history", label: "History", icon: History, end: false },
      { to: "/dashboard/run-reports", label: "Run reports", icon: FileText, end: false },
      { to: "/dashboard/alerts", label: "Expiry alerts", icon: Bell, end: false },
    ],
  },
  {
    label: "Workspace",
    items: [
      { to: "/dashboard/team", label: "Team", icon: Users, end: false },
    ],
  },
];
