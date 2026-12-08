import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Ticket,
  CalendarDays,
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
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function MainLayout() {
  const { user, canonicalRole, isAuthenticated, isProvider, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = () => {
    logout();
    setMobileOpen(false);
    navigate("/");
  };

  const navLinkClass = ({ isActive }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive
        ? "bg-brand-50 text-brand-700"
        : "text-slate-600 hover:bg-slate-100 hover:text-navy-900"
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <Ticket className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-extrabold tracking-tight text-navy-900">SeatSure</span>
              <span className="ml-2 hidden rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600 lg:inline-block">
                Multi-Domain Engine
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
            <NavLink to="/events" className={navLinkClass}>
              <CalendarDays className="h-4 w-4" />
              Events
            </NavLink>
            {isAuthenticated && (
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
            {isProvider && (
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

          <div className="hidden items-center gap-3 md:flex">
            {isAuthenticated ? (
              <>
                <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5">
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                    {user?.full_name?.charAt(0)?.toUpperCase() || "U"}
                  </div>
                  <div className="text-left leading-tight">
                    <p className="text-xs font-semibold text-navy-900">{user?.full_name}</p>
                    <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                      {canonicalRole}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 transition"
                >
                  <LogOut className="h-4 w-4" />
                  Logout
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-lg px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition"
                >
                  Log in
                </Link>
                <Link
                  to="/register"
                  className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 transition"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden">
            <div className="flex flex-col gap-1.5">
              <NavLink to="/domains" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                <Compass className="h-4 w-4" />
                Domains
              </NavLink>
              <NavLink to="/resources" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                <Layers className="h-4 w-4" />
                Resources
              </NavLink>
              <NavLink to="/events" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                <CalendarDays className="h-4 w-4" />
                Events
              </NavLink>
              {isAuthenticated && (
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
              {isProvider && (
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
              <div className="my-2 border-t border-slate-100 pt-2">
                {isAuthenticated ? (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout ({user?.full_name})
                  </button>
                ) : (
                  <div className="flex flex-col gap-2">
                    <Link
                      to="/login"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-center text-sm font-semibold text-slate-700"
                    >
                      Log in
                    </Link>
                    <Link
                      to="/register"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-lg bg-brand-600 px-3 py-2 text-center text-sm font-semibold text-white"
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

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 font-semibold text-navy-900">
            <Ticket className="h-4 w-4 text-brand-600" />
            <span>SeatSure</span>
            <span className="font-normal text-slate-400">
              • Universal Multi-Domain Resource Reservation Platform
            </span>
          </div>
          <div className="flex items-center gap-5">
            <Link to="/domains" className="hover:text-navy-900">
              6 Domains
            </Link>
            <Link to="/resources" className="hover:text-navy-900">
              Browse Resources
            </Link>
            <Link to="/events" className="hover:text-navy-900">
              Events
            </Link>
            <span>Atomic Row Locking • PostgreSQL Backed</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
