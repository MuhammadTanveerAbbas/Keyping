import * as Dialog from "@radix-ui/react-dialog";
import { Command, Ellipsis, LogOut, PanelLeftClose, PanelLeftOpen, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import CommandPalette from "@/components/CommandPalette";
import { KeyPingLogo } from "@/components/KeyPingLogo";
import PageTransition from "@/components/PageTransition";
import { navSections } from "@/components/dashboard/nav";
import { pageMeta } from "@/components/dashboard/pageMeta";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { onDataChanged } from "@/lib/data-events";

// Five compact rows keep labels readable on a narrow screen. The remaining
// sections live behind the More entry, which lists every page in flat rows.
const mobileNavItems = [
  { ...navSections[0]!.items[0]!, label: "Tester" },
  { ...navSections[0]!.items[3]!, label: "Bulk test" },
  { ...navSections[1]!.items[1]!, label: "History" },
  { ...navSections[1]!.items[3]!, label: "Alerts" },
];

export default function DashboardLayout() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [totalTests, setTotalTests] = useState<number | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const displayName = user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Account";
  const avatarLetter = (user?.user_metadata?.full_name?.[0] ?? user?.email?.[0] ?? "U").toUpperCase();
  const pageMetaEntry = pageMeta[location.pathname];
  const meta = pageMetaEntry ?? { title: "Workspace", description: "Monitor credentials and validation performance." };
  const title = location.pathname === "/dashboard" ? "Key test bench" : meta.title;

  useEffect(() => {
    document.title = `${title} | KeyPing`;
  }, [title]);

  useEffect(() => {
    if (!user) {
      setTotalTests(null);
      return;
    }

    let active = true;
    const refreshCount = () => {
      void supabase
        .from("key_tests")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .then(({ count, error }) => {
          if (active && !error) setTotalTests(count || 0);
        });
    };

    refreshCount();
    const unsubscribe = onDataChanged(["key_tests"], () => void refreshCount());

    return () => {
      active = false;
      unsubscribe();
    };
  }, [user]);

  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

  const openCommandPalette = () => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "k",
        metaKey: isMac,
        ctrlKey: !isMac,
        bubbles: true,
      }),
    );
  };

  const changeAccountOpen = (open: boolean) => {
    setAccountOpen(open);
    if (!open) setSigningOut(false);
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      setAccountOpen(false);
      navigate("/");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not sign out.";
      toast.error(message);
    } finally {
      setSigningOut(false);
    }
  };

  const rowClass = (isActive: boolean) =>
    cn(
      "group relative flex h-10 items-center rounded-xl text-sm font-medium",
      "transition-colors duration-150",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2",
      sidebarOpen ? "gap-3 px-3" : "justify-center",
      isActive
        ? "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-100"
        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
    );

  const sidebarContent = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex h-16 shrink-0 items-center border-b border-slate-200 px-4">
        <NavLink
          to="/dashboard"
          className="flex h-10 items-center rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          aria-label="KeyPing tester home"
        >
          <KeyPingLogo size={24} />
          {sidebarOpen && <span className="ml-2 font-display text-base font-semibold tracking-tight text-slate-900">KeyPing</span>}
        </NavLink>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4" aria-label="Primary navigation">
        {navSections.map((section, si) => (
          <div key={section.label} className={cn(si > 0 && "mt-6")}>
            {sidebarOpen ? (
              <p className="mb-2 px-3 text-xs font-semibold text-slate-400">{section.label}</p>
            ) : si > 0 ? (
              <div className="mx-3 mb-3 h-px bg-slate-200" />
            ) : null}
            <div className="space-y-1">
              {section.items.map(({ to, icon: Icon, label, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  title={label}
                  className={({ isActive }) => rowClass(isActive)}
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={cn(
                          "h-[18px] w-[18px] shrink-0",
                          isActive ? "text-blue-600" : "text-slate-400 group-hover:text-slate-700",
                        )}
                        aria-hidden="true"
                      />
                      {sidebarOpen && <span className="truncate">{label}</span>}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-slate-200 p-3">
        <div className={cn("flex items-center rounded-xl bg-slate-50 p-2", sidebarOpen ? "gap-2.5" : "justify-center")}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
            {avatarLetter}
          </span>
          {sidebarOpen && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-slate-900">{displayName}</span>
              <span className="block truncate text-[11px] text-slate-500">{user?.email}</span>
            </span>
          )}
        </div>
        <div className="mt-2 space-y-1">
          <NavLink
            to="/dashboard/settings"
            title="Settings"
            className={({ isActive }) => rowClass(isActive)}
          >
            {({ isActive }) => (
              <>
                <Settings
                  className={cn("h-[18px] w-[18px] shrink-0", isActive ? "text-blue-600" : "text-slate-400 group-hover:text-slate-700")}
                  aria-hidden="true"
                />
                {sidebarOpen && <span className="truncate">Settings</span>}
              </>
            )}
          </NavLink>
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            className={cn(rowClass(false), "w-full text-slate-500")}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            )}
            {sidebarOpen && <span className="truncate">Collapse</span>}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="dashboard-shell flex h-dvh min-h-0 overflow-hidden bg-slate-50">
      <a
        href="#main-content"
        className="sr-only fixed left-3 top-3 z-[70] rounded-lg bg-blue-700 px-3 py-2 text-sm font-medium text-white focus:not-sr-only"
      >
        Skip to content
      </a>
      <CommandPalette />

      <nav className="fixed bottom-0 inset-x-0 z-50 flex items-stretch border-t border-slate-200 bg-white lg:hidden" aria-label="Mobile navigation">
        {mobileNavItems.map(({ to, icon: Icon, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium text-slate-600",
                "transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600",
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-lg border border-transparent",
                    isActive && "border-slate-200 bg-slate-100 text-slate-900",
                  )}
                  aria-hidden="true"
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="w-full truncate px-0.5 text-center">{label}</span>
              </>
            )}
          </NavLink>
        ))}

        <Dialog.Root open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <Dialog.Trigger asChild>
            <button
              type="button"
              aria-label="More navigation"
              aria-haspopup="dialog"
              className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent" aria-hidden="true">
                <Ellipsis className="h-4 w-4" />
              </span>
              <span className="w-full truncate px-0.5 text-center">More</span>
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/30" />
            <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[70dvh] overflow-y-auto rounded-t-xl border-t border-slate-200 bg-white p-4 focus:outline-none">
              <Dialog.Title className="text-sm font-semibold text-slate-900">All pages</Dialog.Title>
              {navSections.map((section) => (
                <div key={section.label} className="mt-4">
                  <p className="mb-2 px-2 text-xs font-medium text-slate-500">{section.label}</p>
                  <div className="space-y-1">
                    {section.items.map(({ to, icon: Icon, label, end }) => (
                      <NavLink
                        key={to}
                        to={to}
                        end={end}
                        onClick={() => setMobileMenuOpen(false)}
                        className={({ isActive }) =>
                          cn(
                            "flex h-9 items-center gap-2 rounded-lg border border-transparent px-2 text-sm font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600",
                            isActive && "border-slate-200 bg-slate-100 text-slate-900",
                          )
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{label}</span>
                      </NavLink>
                    ))}
                  </div>
                </div>
              ))}
              <div className="mt-4 border-t border-slate-200 pt-2">
                <NavLink
                  to="/dashboard/settings"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex h-9 items-center gap-2 rounded-lg border border-transparent px-2 text-sm font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Settings
                </NavLink>
              </div>
              <Dialog.Close className="sr-only">Close</Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </nav>

      <aside
        className={cn(
          "hidden h-dvh shrink-0 flex-col border-r border-slate-200 bg-white lg:flex",
          sidebarOpen ? "w-64" : "w-16",
        )}
        aria-label="Workspace navigation"
      >
        {sidebarContent}
      </aside>

      <div className="flex h-dvh min-h-0 min-w-0 flex-1 flex-col">
        <header className="z-40 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <NavLink
              to="/dashboard"
              className="flex items-center gap-2 rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 lg:hidden"
              aria-label="KeyPing home"
            >
              <KeyPingLogo size={22} />
              <span className="font-display text-sm font-semibold text-slate-900">KeyPing</span>
            </NavLink>
            <div className="hidden min-w-0 lg:block">
              <p className="truncate font-display text-base font-semibold text-slate-900">{title}</p>
              <div className="flex items-center gap-2">
                {meta.description && <p className="hidden max-w-[34rem] truncate text-xs text-slate-500 md:block">{meta.description}</p>}
                {totalTests !== null && totalTests > 0 && (
                  <span className="hidden whitespace-nowrap text-xs tabular-nums text-slate-500 sm:inline">
                    {totalTests.toLocaleString()} saved
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={openCommandPalette}
              aria-label="Open command palette"
              aria-keyshortcuts="Control+K Meta+K"
              className="hidden h-9 items-center gap-2 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 sm:flex"
            >
              <Command className="h-4 w-4" aria-hidden="true" />
              <span>K</span>
            </button>
            <button
              type="button"
              className="h-9 rounded-lg bg-blue-600 px-3 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              onClick={() => navigate("/dashboard")}
            >
              <span className="hidden sm:inline">New test</span>
              <span className="sm:hidden">Test</span>
            </button>

            <Dialog.Root open={accountOpen} onOpenChange={changeAccountOpen}>
              <Dialog.Trigger asChild>
                <button
                  type="button"
                  aria-label="Account and sign out"
                  aria-haspopup="dialog"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  {avatarLetter}
                </button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/30" />
                <Dialog.Content className="fixed right-4 top-16 z-50 w-[calc(100%-2rem)] max-w-xs rounded-xl border border-slate-200 bg-white p-4 shadow-sm focus:outline-none sm:right-6">
                  <Dialog.Title className="text-sm font-semibold text-slate-900">Account</Dialog.Title>
                  <Dialog.Description className="mt-1 truncate text-xs text-slate-500">
                    {user?.email}
                  </Dialog.Description>
                  <div className="mt-4 border-t border-slate-200 pt-2">
                    <button
                      type="button"
                      onClick={() => { changeAccountOpen(false); navigate("/dashboard/settings"); }}
                      className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    >
                      <Settings className="h-4 w-4" aria-hidden="true" />
                      Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      disabled={signingOut}
                      className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 disabled:opacity-50"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      {signingOut ? "Signing out" : "Sign out"}
                    </button>
                  </div>
                  <Dialog.Close className="sr-only">Close</Dialog.Close>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-none p-4 pb-24 outline-none sm:p-6 sm:pb-24 lg:p-8 lg:pb-8">
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>
    </div>
  );
}
