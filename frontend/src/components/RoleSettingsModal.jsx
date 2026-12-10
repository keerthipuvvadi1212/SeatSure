import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeftRight, Briefcase, CheckCircle2, ShieldCheck, UserCheck, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";
import { ModalShell } from "./MotionPrimitives";

export default function RoleSettingsModal({ isOpen, onClose }) {
  const {
    user,
    assignedRoles = [],
    activeMode = "CONSUMER",
    isDualRole,
    hasConsumerRole,
    hasProviderRole,
    isAdmin,
    enableSecondaryRole,
    switchActiveMode,
  } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [orgName, setOrgName] = useState(user?.provider?.organization_name || user?.full_name || "");
  const [providerType, setProviderType] = useState(user?.provider?.provider_type || "general");
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  const missingRole = !hasProviderRole ? "PROVIDER" : !hasConsumerRole ? "CONSUMER" : null;

  const handleEnableSecondRole = async (e) => {
    e.preventDefault();
    if (!missingRole || busy) return;
    setBusy(true);
    try {
      const payload = { role: missingRole, switch_to_enabled: true };
      if (missingRole === "PROVIDER") {
        payload.organization_name = orgName.trim() || user.full_name;
        payload.provider_type = providerType;
      }
      const res = await enableSecondaryRole(payload);
      toast.success(res.message || `${missingRole} access enabled!`);
      onClose?.();
      navigate(missingRole === "PROVIDER" ? "/provider" : "/dashboard");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to enable additional role."));
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchMode = async (targetMode) => {
    if (busy || activeMode === targetMode) return;
    setBusy(true);
    try {
      await switchActiveMode(targetMode);
      toast.success(`Switched to ${targetMode === "PROVIDER" ? "Provider Console" : "Consumer Dashboard"} mode.`);
      onClose?.();
      navigate(targetMode === "PROVIDER" ? "/provider" : "/dashboard");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to switch mode."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell isOpen={isOpen} onClose={onClose} maxWidth="max-w-lg">
      <div className="w-full rounded-2xl border border-indigo-100 bg-white/95 p-5 shadow-2xl backdrop-blur-xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Account Roles & Active Mode
            </span>
            <h2 className="mt-2 text-lg font-bold text-navy-900">{user.full_name}</h2>
            <p className="text-xs text-slate-500">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900"
            aria-label="Close role settings"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-slate-500">Assigned Roles</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {(assignedRoles || []).map((r) => (
                  <span
                    key={r}
                    className="inline-flex items-center gap-1 rounded-full bg-navy-900 px-2.5 py-0.5 text-[11px] font-semibold text-white"
                  >
                    <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                    {r}
                  </span>
                ))}
              </div>
            </div>
            <div className="text-right">
              <p className="font-semibold text-slate-500">Active Mode</p>
              <span className="mt-1.5 inline-block rounded-full border border-indigo-200 bg-indigo-50 px-3 py-0.5 text-[11px] font-bold text-indigo-800">
                {activeMode}
              </span>
            </div>
          </div>
        </div>

        {isDualRole && (
          <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-800">
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Switch Active Dashboard Mode
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Your dual-role preference persists across page refreshes and future logins.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSwitchMode("CONSUMER")}
                className={`flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
                  activeMode === "CONSUMER"
                    ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-navy-900 hover:bg-indigo-50"
                }`}
              >
                <UserCheck className="h-4 w-4" />
                Consumer Mode
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSwitchMode("PROVIDER")}
                className={`flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
                  activeMode === "PROVIDER"
                    ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-navy-900 hover:bg-indigo-50"
                }`}
              >
                <Briefcase className="h-4 w-4" />
                Provider Mode
              </button>
            </div>
          </div>
        )}

        {!isDualRole && !isAdmin && missingRole && (
          <form onSubmit={handleEnableSecondRole} className="mt-5 space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
            <p className="text-sm font-bold text-navy-900">
              {missingRole === "PROVIDER"
                ? "Enable Provider Role on This Account"
                : "Enable Consumer Role on This Account"}
            </p>
            <p className="text-xs text-slate-600">
              {missingRole === "PROVIDER"
                ? "Publish and manage resources across all six domains using your existing account—no second signup needed."
                : "Browse and reserve events, GPU nodes, EV chargers, labs, parking slots, and docks using your existing account."}
            </p>

            {missingRole === "PROVIDER" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-navy-900">
                    Organization / Facility Name
                  </label>
                  <input
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder={user.full_name}
                    className="mt-1 w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-navy-900">
                    Primary Focus
                  </label>
                  <select
                    value={providerType}
                    onChange={(e) => setProviderType(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs"
                  >
                    <option value="general">Multi-Domain Provider</option>
                    <option value="event_organizer">Event Organizer</option>
                    <option value="ai_lab">AI Lab Administrator</option>
                    <option value="ev_station">EV Charging Station Owner</option>
                    <option value="research_lab">Research Lab Manager</option>
                    <option value="parking_facility">Parking Facility Manager</option>
                    <option value="warehouse_operator">Warehouse Manager</option>
                  </select>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 text-xs font-semibold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700 disabled:opacity-60"
            >
              {busy
                ? "Updating role..."
                : missingRole === "PROVIDER"
                ? "Enable Provider Role & Open Console"
                : "Enable Consumer Role & Open Dashboard"}
            </button>
          </form>
        )}
      </div>
    </ModalShell>
  );
}
