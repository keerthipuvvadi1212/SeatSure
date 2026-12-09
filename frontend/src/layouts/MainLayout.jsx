import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Ticket,
  LayoutDashboard,
  BookmarkCheck,
  Briefcase,
  LogOut,
  Menu,
  X,
  PlusCircle,
  Compass,
  Layers,
  ShieldAlert,
  ArrowLeftRight,
  SlidersHorizontal,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";
import NotificationBell from "../components/NotificationBell";
import RoleSettingsModal from "../components/RoleSettingsModal";

export default function MainLayout() {
  const {
    user,
    canonicalRole,
    activeMode,
    isDualRole,
    isAuthenticated,
    isAdmin,
    switchActiveMode,
    logout,
  } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);

  const effectiveMode = (activeMode || canonicalRole || "CONSUMER").toUpperCase();
  const inProviderMode = isAuthenticated && effectiveMode === "PROVIDER";
  const inConsumerMode = isAuthenticated && (effectiveMode === "CONSUMER" || isAdmin);

  const handleLogout = () => {
    logout();
    setMobileOpen(false);
    navigate("/");
  };

  const handleQuickSwitch = async (targetMode) => {
    if (switchingMode || effectiveMode === targetMode) return;
    setSwitchingMode(true);
    try {
      await switchActiveMode(targetMode);
      toast.success(`Switched to ${targetMode === "PROVIDER" ? "Provider Console" : "Consumer Dashboard"} mode.`);
      setMobileOpen(false);
      navigate(targetMode === "PROVIDER" ? "/provider" : "/dashboard");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to switch account mode."));
    } finally {
      setSwitchingMode(false);
    }
  };

  const navLinkClass = ({ isActive }) =>
    `inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
      isActive
        ? "bg-brand-50 text-brand-700 shadow-sm ring-1 ring-brand-200/80"
        : "text-slate-600 hover:bg-indigo-50/70 hover:text-navy-900"
    }`;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-indigo-100/80 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 via-brand-700 to-violet-600 text-white shadow-sm">
              <Ticket className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-extrabold tracking-tight text-navy-900">SeatSure</span>
              <span className="ml-2 hidden rounded-md border border-indigo-100 bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-brand-700 lg:inline-block">
                Universal Engine
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            <NavLink to="/domains" className={navLinkClass}>
              <Compass className="h-4 w-4" />
              Domains
            </NavLink>
            <NavLink to="/resources" className={navLinkClass}>
              <Layers className="h-4 w-4" />
              Resources
            </NavLink>
            {inConsumerMode && (
              <>
                <NavLink to="/dashboard" className={navLinkClass}>
                  <LayoutDashboard className="h-4 w-4" />
                  Dashboard
                </NavLink>
                <NavLink to="/bookings" className={navLinkClass}>
                  <BookmarkCheck className="h-4 w-4" />
                  Reservations
                </NavLink>
              </>
            )}
            {inProviderMode && (
              <>
                <NavLink to="/provider" className={navLinkClass}>
                  <Briefcase className="h-4 w-4" />
                  Provider
                </NavLink>
                <NavLink to="/provider/resources/new" className={navLinkClass}>
                  <PlusCircle className="h-4 w-4" />
                  Add Resource
                </NavLink>
              </>
            )}
            {isAdmin && (
              <NavLink to="/admin" className={navLinkClass}>
                <ShieldAlert className="h-4 w-4" />
                Admin
              </NavLink>
            )}
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            {isAuthenticated ? (
              <>
                {isDualRole && (
                  <div
                    className="inline-flex items-center rounded-xl border border-indigo-200 bg-indigo-50/70 p-0.5 text-xs font-semibold"
                    role="group"
                    aria-label="Switch dashboard mode"
                  >
                    <button
                      type="button"
                      disabled={switchingMode}
                      onClick={() => handleQuickSwitch("CONSUMER")}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        effectiveMode === "CONSUMER"
                          ? "bg-white text-brand-700 shadow-sm"
                          : "text-slate-600 hover:text-navy-900"
                      }`}
                    >
                      Consumer
                    </button>
                    <button
                      type="button"
                      disabled={switchingMode}
                      onClick={() => handleQuickSwitch("PROVIDER")}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        effectiveMode === "PROVIDER"
                          ? "bg-white text-brand-700 shadow-sm"
                          : "text-slate-600 hover:text-navy-900"
                      }`}
                    >
                      Provider
                    </button>
                  </div>
                )}
                <NotificationBell />
                <button
                  type="button"
                  onClick={() => setRoleModalOpen(true)}
                  className="flex items-center gap-2 rounded-full border border-indigo-100 bg-indigo-50/60 px-3 py-1.5 hover:border-indigo-300 transition"
                  title="Account roles and active mode"
                >
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-brand-600 to-violet-600 text-xs font-bold text-white">
                    {user?.full_name?.charAt(0)?.toUpperCase() || "U"}
                  </div>
                  <div className="text-left leading-tight">
                    <p className="text-xs font-semibold text-navy-900">{user?.full_name}</p>
                    <p className="text-[10px] font-medium uppercase tracking-wide text-brand-700">
                      {effectiveMode}
                    </p>
                  </div>
                  <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-500" />
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-100 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-indigo-50/70 transition"
                >
                  <LogOut className="h-4 w-4" />
                  Logout
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-indigo-50 transition"
                >
                  Log in
                </Link>
                <Link
                  to="/register"
                  className="rounded-xl bg-gradient-to-r from-brand-600 to-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:from-brand-700 hover:to-violet-700 transition"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 md:hidden">
            {isAuthenticated && <NotificationBell />}
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="rounded-xl p-2 text-slate-600 hover:bg-indigo-50"
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="border-t border-indigo-100 bg-white/95 px-4 py-4 backdrop-blur md:hidden">
            <div className="flex flex-col gap-1.5">
              <NavLink to="/domains" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                <Compass className="h-4 w-4" />
                Domains
              </NavLink>
              <NavLink to="/resources" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                <Layers className="h-4 w-4" />
                Resources
              </NavLink>
              {inConsumerMode && (
                <>
                  <NavLink to="/dashboard" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                    <LayoutDashboard className="h-4 w-4" />
                    Dashboard
                  </NavLink>
                  <NavLink to="/bookings" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                    <BookmarkCheck className="h-4 w-4" />
                    My Reservations
                  </NavLink>
                </>
              )}
              {inProviderMode && (
                <>
                  <NavLink to="/provider" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                    <Briefcase className="h-4 w-4" />
                    Provider Console
                  </NavLink>
                  <NavLink
                    to="/provider/resources/new"
                    className={navLinkClass}
                    onClick={() => setMobileOpen(false)}
                  >
                    <PlusCircle className="h-4 w-4" />
                    Add Resource
                  </NavLink>
                </>
              )}
              {isAdmin && (
                <NavLink to="/admin" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                  <ShieldAlert className="h-4 w-4" />
                  Admin Console
                </NavLink>
              )}
              {isAuthenticated && isDualRole && (
                <button
                  type="button"
                  disabled={switchingMode}
                  onClick={() => handleQuickSwitch(effectiveMode === "PROVIDER" ? "CONSUMER" : "PROVIDER")}
                  className="mt-1 flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    Switch to {effectiveMode === "PROVIDER" ? "Consumer Dashboard" : "Provider Console"}
                  </span>
                </button>
              )}
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    setRoleModalOpen(true);
                  }}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-navy-900 hover:bg-indigo-50"
                >
                  <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
                  Account & Roles ({effectiveMode})
                </button>
              )}
              <div className="my-2 border-t border-slate-100 pt-2">
                {isAuthenticated ? (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout ({user?.full_name})
                  </button>
                ) : (
                  <div className="flex flex-col gap-2">
                    <Link
                      to="/login"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-xl border border-indigo-200 px-3 py-2 text-center text-sm font-semibold text-slate-700"
                    >
                      Log in
                    </Link>
                    <Link
                      to="/register"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-xl bg-gradient-to-r from-brand-600 to-violet-600 px-3 py-2 text-center text-sm font-semibold text-white"
                    >
                      Sign up
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-indigo-900/20 bg-navy-950 text-slate-300">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-8 text-xs sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5 font-semibold text-white">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-600 text-white">
              <Ticket className="h-4 w-4" />
            </div>
            <span>SeatSure</span>
            <span className="font-normal text-slate-400">
              • Universal Multi-Domain Resource Reservation Platform
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-5 text-slate-400">
            <Link to="/domains" className="hover:text-white transition">
              6 Domains
            </Link>
            <Link to="/resources" className="hover:text-white transition">
              Browse Resources
            </Link>
            <span className="text-indigo-300">PostgreSQL Row Locking • ACID Enforced</span>
          </div>
        </div>
      </footer>
      <RoleSettingsModal isOpen={roleModalOpen} onClose={() => setRoleModalOpen(false)} />
    </div>
  );
}
