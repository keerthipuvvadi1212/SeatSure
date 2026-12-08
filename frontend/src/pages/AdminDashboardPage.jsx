import { useCallback, useEffect, useState } from "react";
import {
  Users,
  Briefcase,
  Layers,
  Ticket,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import { adminService } from "../services/adminService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate } from "../utils/formatters";
import LoadingSpinner from "../components/LoadingSpinner";
import StatusBadge from "../components/StatusBadge";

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

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, usr, prov, dom, resList, resvList, logs, recon] = await Promise.all([
        adminService.getOverview(),
        adminService.listUsers(),
        adminService.listProviders(),
        adminService.listDomains(),
        adminService.listResources(),
        adminService.listReservations(),
        adminService.listAuditLogs(50),
        adminService.getReconciliation(),
      ]);
      setOverview(ov);
      setUsers(usr);
      setProviders(prov);
      setDomains(dom);
      setResources(resList);
      setReservations(resvList);
      setAuditLogs(logs);
      setReconciliation(recon);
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
  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "providers", label: `Providers (${providers.length})` },
    { key: "users", label: `Users (${users.length})` },
    { key: "domains", label: `Domains (${domains.length})` },
    { key: "resources", label: `Resources (${resources.length})` },
    { key: "reservations", label: `Reservations (${reservations.length})` },
    { key: "audit", label: `Audit & Reconciliation` },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">Admin Governance Console</h1>
          <p className="mt-1 text-sm text-slate-600">
            Monitor users, approve or suspend providers, configure domains, and audit platform reconciliation.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAdminData}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4 text-brand-600" />
          Sync Platform
        </button>
      </div>

      {/* KPIs */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Users</span>
            <Users className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{m.total_users}</p>
          <p className="mt-1 text-xs text-slate-500">{m.active_users} active</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Providers</span>
            <Briefcase className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{m.total_providers}</p>
          <p className="mt-1 text-xs text-slate-500">
            {m.approved_providers} approved • {m.suspended_providers} suspended
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Resources</span>
            <Layers className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{m.total_resources}</p>
          <p className="mt-1 text-xs text-slate-500">{m.active_domains} active domains</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Reservations</span>
            <Ticket className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-emerald-700">{m.confirmed_reservations}</p>
          <p className="mt-1 text-xs text-slate-500">{m.active_holds} active holds</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-7 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === t.key ? "bg-brand-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-navy-900">Domain Activity Breakdown</h2>
            <div className="mt-4 space-y-3">
              {overview.domains.map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs">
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

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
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

      {tab === "providers" && (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Organization</th>
                <th className="px-5 py-3.5">Owner</th>
                <th className="px-5 py-3.5">Resources</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Governance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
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
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">User</th>
                <th className="px-5 py-3.5">Email</th>
                <th className="px-5 py-3.5">Role</th>
                <th className="px-5 py-3.5">State</th>
                <th className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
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
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Domain</th>
                <th className="px-5 py-3.5">Allocation Strategy</th>
                <th className="px-5 py-3.5">Hold TTL</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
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
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Title</th>
                <th className="px-5 py-3.5">Domain</th>
                <th className="px-5 py-3.5">Provider</th>
                <th className="px-5 py-3.5">Location</th>
                <th className="px-5 py-3.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {resources.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-4 font-bold text-navy-900">{r.title}</td>
                  <td className="px-5 py-4 text-xs">{r.domain_name}</td>
                  <td className="px-5 py-4 text-xs">{r.provider_name}</td>
                  <td className="px-5 py-4 text-xs text-slate-500">{r.location}</td>
                  <td className="px-5 py-4 text-xs capitalize font-semibold">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "reservations" && (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Reference</th>
                <th className="px-5 py-3.5">Resource</th>
                <th className="px-5 py-3.5">Consumer</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reservations.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-4 font-mono text-xs font-bold text-brand-700">{r.reference_code}</td>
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
            <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
              <div>
                <span className="font-mono font-bold text-brand-700">{log.action}</span>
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
    </div>
  );
}
