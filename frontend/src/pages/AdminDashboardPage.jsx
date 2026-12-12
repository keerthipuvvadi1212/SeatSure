import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Briefcase,
  Layers,
  Leaf,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Users,
} from "lucide-react";
import { adminService } from "../services/adminService";
import { innovationService } from "../services/innovationService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate, getEventDisplayStatus } from "../utils/formatters";
import LoadingSpinner from "../components/LoadingSpinner";
import StatusBadge from "../components/StatusBadge";
import { AnimatedNumber, HoverLiftCard, PageTransition } from "../components/MotionPrimitives";

export default function AdminDashboardPage() {
  const toast = useToast();
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);

  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [providers, setProviders] = useState([]);
  const [domains, setDomains] = useState([]);
  const [resources, setResources] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [reconciliation, setReconciliation] = useState(null);
  const [demand, setDemand] = useState(null);
  const [green, setGreen] = useState(null);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, usr, prov, dom, resList, resvList, logs, recon, dem, grn] = await Promise.all([
        adminService.getOverview(),
        adminService.listUsers(),
        adminService.listProviders(),
        adminService.listDomains(),
        adminService.listResources(),
        adminService.listReservations(),
        adminService.listAuditLogs(50),
        adminService.getReconciliation(),
        innovationService.getDemandAnalytics().catch(() => null),
        innovationService.getGreenAnalytics().catch(() => null),
      ]);
      setOverview(ov);
      setUsers(usr);
      setProviders(prov);
      setDomains(dom);
      setResources(resList);
      setReservations(resvList);
      setAuditLogs(logs);
      setReconciliation(recon);
      setDemand(dem);
      setGreen(grn);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to load admin console."));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleToggleUserActive = async (u) => {
    try {
      await adminService.updateUser(u.id, { is_active: !u.is_active });
      toast.info(`${u.email} is now ${!u.is_active ? "active" : "suspended"}.`);
      await loadAdminData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update user."));
    }
  };

  const handleProviderStatus = async (providerId, status) => {
    try {
      await adminService.updateProviderStatus(providerId, status);
      toast.success(`Provider status updated to ${status}.`);
      await loadAdminData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update provider status."));
    }
  };

  const handleToggleDomain = async (dom) => {
    try {
      await adminService.updateDomain(dom.id, { is_active: !dom.is_active });
      toast.info(`${dom.name} is now ${!dom.is_active ? "enabled" : "disabled"}.`);
      await loadAdminData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update domain."));
    }
  };

  const handleUpdateDomainTtl = async (dom) => {
    const nextTtl = window.prompt(`Enter default hold TTL (seconds) for ${dom.name}:`, String(dom.default_hold_ttl_seconds));
    if (!nextTtl) return;
    const parsed = parseInt(nextTtl, 10);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      toast.error("TTL must be a positive integer.");
      return;
    }
    try {
      await adminService.updateDomain(dom.id, { default_hold_ttl_seconds: parsed });
      toast.success(`Updated ${dom.name} hold TTL to ${parsed}s.`);
      await loadAdminData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update TTL."));
    }
  };

  if (loading || !overview) {
    return <LoadingSpinner label="Loading platform governance console..." />;
  }

  const m = overview.metrics;
  const maxTrend = Math.max(
    1,
    ...(demand?.historical_statistics?.daily_trend || []).map((d) => d.reservations)
  );
  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "analytics", label: "Analytics & Green" },
    { key: "providers", label: `Providers (${providers.length})` },
    { key: "users", label: `Users (${users.length})` },
    { key: "domains", label: `Domains (${domains.length})` },
    { key: "resources", label: `Resources (${resources.length})` },
    { key: "reservations", label: `Reservations (${reservations.length})` },
    { key: "audit", label: `Audit & Reconciliation` },
  ];

  return (
    <PageTransition className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">Admin Governance Console</h1>
          <p className="mt-1 text-sm text-slate-600">
            Monitor users, approve or suspend providers, configure domains, analyze demand & audit reconciliation.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAdminData}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-navy-900 shadow-sm hover:bg-indigo-50"
        >
          <RefreshCw className="h-4 w-4 text-indigo-600" />
          Sync Platform
        </button>
      </div>

      {/* KPIs */}
      {/* KPIs */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 xs:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Users</span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={m.total_users} />
          </p>
          <p className="mt-1 text-xs text-slate-500">{m.active_users} active</p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Providers</span>
            <Briefcase className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={m.total_providers} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {m.approved_providers} approved • {m.suspended_providers} suspended
          </p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Resources</span>
            <Layers className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={m.total_resources} />
          </p>
          <p className="mt-1 text-xs text-slate-500">{m.active_domains} active domains</p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Reservations</span>
            <Ticket className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-emerald-700">
            <AnimatedNumber value={m.confirmed_reservations} />
          </p>
          <p className="mt-1 text-xs text-slate-500">{m.active_holds} active holds</p>
        </HoverLiftCard>
      </div>

      {/* Tabs */}
      <div className="no-scrollbar mt-7 flex gap-2 overflow-x-auto border-b border-indigo-100 pb-3 sm:flex-wrap sm:overflow-visible">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`min-h-[40px] shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === t.key
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-indigo-50/40"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <h2 className="text-base font-bold text-navy-900">Domain Activity Breakdown</h2>
            <div className="mt-4 space-y-3">
              {overview.domains.map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white/80 px-4 py-3 text-xs">
                  <div>
                    <p className="font-bold text-navy-900">{d.name}</p>
                    <p className="text-slate-500">{d.allocation_strategy} • TTL {d.default_hold_ttl_seconds}s</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-navy-900">{d.resource_count} resources</p>
                    <p className="text-emerald-700">{d.confirmed_reservations} confirmed</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-navy-900">Global Inventory Reconciliation</h2>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${
                  reconciliation?.all_reconciled
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                {reconciliation?.all_reconciled ? "All Resources Synced" : "Discrepancy Detected"}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              Verified {reconciliation?.total_resources ?? 0} multi-domain resources against active holds,
              confirmed reservations, compute allocations, and unit time-slot overlaps.
            </p>
          </div>
        </div>
      )}

      {tab === "analytics" && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
                <BarChart3 className="h-5 w-5 text-indigo-600" />
                Global Demand & Forecast
              </h2>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                7-Day Moving Avg
              </span>
            </div>
            {demand ? (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-slate-500">{demand.forecast?.methodology}</p>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">Cancellation Rate</p>
                    <p className="text-lg font-extrabold text-navy-900">
                      {demand.historical_statistics?.cancellation_rate_percent}%
                    </p>
                  </div>
                  <div className="rounded-xl bg-indigo-50 p-3">
                    <p className="text-[11px] text-indigo-700">Projected / Day</p>
                    <p className="text-lg font-extrabold text-indigo-900">
                      {demand.forecast?.projected_daily_reservations}
                    </p>
                  </div>
                  <div className="rounded-xl bg-violet-50 p-3">
                    <p className="text-[11px] text-violet-700">Next 7 Days Est.</p>
                    <p className="text-lg font-extrabold text-violet-900">
                      {demand.forecast?.projected_next_7_days}
                    </p>
                  </div>
                </div>
                <div className="flex h-28 items-end gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  {(demand.historical_statistics?.daily_trend || []).map((day) => (
                    <div key={day.date} className="flex flex-1 flex-col items-center gap-1">
                      <div
                        className="w-full rounded-t-md bg-gradient-to-t from-indigo-600 to-violet-500"
                        style={{
                          height: `${Math.max(8, Math.round((day.reservations / maxTrend) * 72))}px`,
                        }}
                      />
                      <span className="text-[9px] text-slate-500">{day.date.slice(5)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">Analytics loading unavailable.</p>
            )}
          </div>

          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
              <Leaf className="h-5 w-5 text-emerald-600" />
              Platform Green Resource Telemetry
            </h2>
            {green ? (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-slate-500">{green.methodology_note}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
                    <p className="text-xs font-medium text-emerald-800">Scheduled EV Charging</p>
                    <p className="mt-1 text-2xl font-extrabold text-emerald-900">
                      {green.scheduled_ev_energy_kwh} kWh
                    </p>
                  </div>
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
                    <p className="text-xs font-medium text-indigo-800">Scheduled GPU Hours</p>
                    <p className="mt-1 text-2xl font-extrabold text-indigo-900">
                      {green.scheduled_gpu_hours} hrs
                    </p>
                  </div>
                  <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-600">EV-Compatible Parking Ratio</p>
                    <p className="mt-1 text-lg font-extrabold text-navy-900">
                      {green.ev_compatible_parking_slots} / {green.total_parking_slots} slots (
                      {green.ev_parking_share_percent}%)
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">No green telemetry available.</p>
            )}
          </div>
        </div>
      )}

      {tab === "providers" && (
        <div className="mt-6 overflow-x-auto glass-card rounded-2xl shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-indigo-50/60 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Organization</th>
                <th className="px-5 py-3.5">Owner</th>
                <th className="px-5 py-3.5">Resources</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Governance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white/75">
              {providers.map((p) => (
                <tr key={p.id}>
                  <td className="px-5 py-4 font-bold text-navy-900">{p.organization_name}</td>
                  <td className="px-5 py-4 text-xs text-slate-600">{p.owner_name} ({p.owner_email})</td>
                  <td className="px-5 py-4 font-semibold">{p.resource_count}</td>
                  <td className="px-5 py-4 capitalize font-semibold">{p.status}</td>
                  <td className="px-5 py-4 text-right space-x-2">
                    {p.status !== "approved" && (
                      <button
                        type="button"
                        onClick={() => handleProviderStatus(p.id, "approved")}
                        className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                      >
                        Approve
                      </button>
                    )}
                    {p.status !== "suspended" && (
                      <button
                        type="button"
                        onClick={() => handleProviderStatus(p.id, "suspended")}
                        className="rounded-lg border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        Suspend
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "users" && (
        <div className="mt-6 overflow-x-auto glass-card rounded-2xl shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-indigo-50/60 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">User</th>
                <th className="px-5 py-3.5">Email</th>
                <th className="px-5 py-3.5">Role</th>
                <th className="px-5 py-3.5">State</th>
                <th className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white/75">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-5 py-4 font-semibold text-navy-900">{u.full_name}</td>
                  <td className="px-5 py-4 text-xs text-slate-600">{u.email}</td>
                  <td className="px-5 py-4 text-xs font-semibold uppercase">{u.canonical_role}</td>
                  <td className="px-5 py-4 text-xs">{u.is_active ? "Active" : "Suspended"}</td>
                  <td className="px-5 py-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleUserActive(u)}
                      className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold hover:bg-slate-100"
                    >
                      {u.is_active ? "Suspend" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "domains" && (
        <div className="mt-6 overflow-x-auto glass-card rounded-2xl shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-indigo-50/60 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Domain</th>
                <th className="px-5 py-3.5">Allocation Strategy</th>
                <th className="px-5 py-3.5">Hold TTL</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white/75">
              {domains.map((dom) => (
                <tr key={dom.id}>
                  <td className="px-5 py-4 font-bold text-navy-900">{dom.name}</td>
                  <td className="px-5 py-4 text-xs font-mono text-slate-600">{dom.allocation_strategy}</td>
                  <td className="px-5 py-4 text-xs font-semibold">{dom.default_hold_ttl_seconds}s</td>
                  <td className="px-5 py-4 text-xs">{dom.is_active ? "Enabled" : "Disabled"}</td>
                  <td className="px-5 py-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => handleUpdateDomainTtl(dom)}
                      className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold hover:bg-slate-100"
                    >
                      Edit TTL
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleDomain(dom)}
                      className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold hover:bg-slate-100"
                    >
                      {dom.is_active ? "Disable" : "Enable"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "resources" && (
        <div className="mt-6 overflow-x-auto glass-card rounded-2xl shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-indigo-50/60 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Title</th>
                <th className="px-5 py-3.5">Domain</th>
                <th className="px-5 py-3.5">Provider</th>
                <th className="px-5 py-3.5">Location</th>
                <th className="px-5 py-3.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white/75">
              {resources.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-4 font-bold text-navy-900">{r.title}</td>
                  <td className="px-5 py-4 text-xs">{r.domain_name}</td>
                  <td className="px-5 py-4 text-xs">{r.provider_name}</td>
                  <td className="px-5 py-4 text-xs text-slate-500">{r.location}</td>
                  <td className="px-5 py-4 text-xs">
                    <StatusBadge status={getEventDisplayStatus(r)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "reservations" && (
        <div className="mt-6 overflow-x-auto glass-card rounded-2xl shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-indigo-50/60 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Reference</th>
                <th className="px-5 py-3.5">Resource</th>
                <th className="px-5 py-3.5">Consumer</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white/75">
              {reservations.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-4 font-mono text-xs font-bold text-indigo-700">{r.reference_code}</td>
                  <td className="px-5 py-4 font-semibold text-navy-900">{r.resource_title}</td>
                  <td className="px-5 py-4 text-xs">{r.user_email}</td>
                  <td className="px-5 py-4"><StatusBadge status={r.status} /></td>
                  <td className="px-5 py-4 text-xs text-slate-500">{formatEventDate(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "audit" && (
        <div className="mt-6 space-y-4">
          {auditLogs.map((log) => (
            <div key={log.id} className="glass-card flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs">
              <div>
                <span className="font-mono font-bold text-indigo-700">{log.action}</span>
                <span className="ml-2 text-slate-500">
                  {log.entity_type} ({log.entity_id})
                </span>
              </div>
              <div className="text-slate-500">
                {log.actor_email || "system"} • {formatEventDate(log.created_at)}
              </div>
            </div>
          ))}
        </div>
      )}
    </PageTransition>
  );
}
