import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  PlusCircle,
  Layers,
  Clock,
  Ticket,
  Trash2,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import { providerService } from "../services/providerService";
import { resourceService } from "../services/resourceService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate } from "../utils/formatters";
import { getDomainMeta } from "../utils/domainMeta";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";

export default function ProviderDashboardPage() {
  const toast = useToast();
  const [provider, setProvider] = useState(null);
  const [summary, setSummary] = useState(null);
  const [resources, setResources] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("resources");

  const loadData = useCallback(async () => {
    try {
      const [dash, resList] = await Promise.all([
        providerService.getDashboard(),
        providerService.getReservations(),
      ]);
      setProvider(dash.provider);
      setSummary(dash.summary);
      setResources(dash.resources);
      setReservations(resList);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to load provider console."));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleStatus = async (res) => {
    const nextStatus = res.status === "active" ? "maintenance" : "active";
    try {
      await resourceService.update(res.id, { status: nextStatus });
      toast.info(`Updated "${res.title}" status to ${nextStatus}.`);
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update resource status."));
    }
  };

  const handleDelete = async (resId) => {
    try {
      await resourceService.remove(resId);
      toast.info("Resource deleted.");
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Cannot delete resource."));
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading provider console..." />;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">Provider Console</h1>
            {provider && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold capitalize text-emerald-700">
                {provider.status}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {provider?.organization_name} • Manage resources across all 6 domains and monitor incoming reservations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5 text-brand-600" />
            Refresh
          </button>
          <Link
            to="/organizer"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
          >
            Legacy Event Console
          </Link>
          <Link
            to="/provider/resources/new"
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
          >
            <PlusCircle className="h-4 w-4" />
            Add Resource
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>My Resources</span>
            <Layers className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{summary?.total_resources ?? 0}</p>
          <p className="mt-1 text-xs text-slate-500">{summary?.active_resources ?? 0} active</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Active Holds</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-amber-600">{summary?.active_holds ?? 0}</p>
          <p className="mt-1 text-xs text-slate-500">Pending confirmation</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Confirmed</span>
            <Ticket className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-emerald-700">
            {summary?.confirmed_reservations ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">Active allocations</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Cancelled</span>
            <Ticket className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            {summary?.cancelled_reservations ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">Inventory restored</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-7 flex gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab("resources")}
          className={`rounded-lg px-4 py-2 text-xs font-semibold ${
            tab === "resources" ? "bg-brand-600 text-white" : "border border-slate-200 bg-white text-slate-600"
          }`}
        >
          My Resources ({resources.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("reservations")}
          className={`rounded-lg px-4 py-2 text-xs font-semibold ${
            tab === "reservations" ? "bg-brand-600 text-white" : "border border-slate-200 bg-white text-slate-600"
          }`}
        >
          Incoming Reservations ({reservations.length})
        </button>
      </div>

      {tab === "resources" ? (
        resources.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={Layers}
              title="No resources published yet"
              description="Add your first event, GPU cluster, EV charger, lab instrument, parking zone, or warehouse dock."
              actionLabel="Add Resource"
              actionTo="/provider/resources/new"
            />
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Resource</th>
                  <th className="px-5 py-3.5">Domain</th>
                  <th className="px-5 py-3.5">Strategy / Units</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Reconciliation</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {resources.map((res) => {
                  const meta = getDomainMeta(res.domain_slug);
                  return (
                    <tr key={res.id} className="hover:bg-slate-50">
                      <td className="px-5 py-4">
                        <Link to={`/resources/${res.id}`} className="font-bold text-navy-900 hover:text-brand-600">
                          {res.title}
                        </Link>
                        <p className="text-xs text-slate-400">{res.location}</p>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}>
                          {meta.shortLabel}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-xs text-slate-600">
                        <p className="font-medium text-navy-900">{meta.strategyLabel}</p>
                        {res.unit_count > 0 && <p>{res.unit_count} unit(s)</p>}
                      </td>
                      <td className="px-5 py-4">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(res)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold capitalize text-navy-900 hover:bg-slate-100"
                        >
                          {res.status}
                        </button>
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            res.reconciliation?.reconciled
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {res.reconciliation?.reconciled ? "Verified" : "Mismatch"}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDelete(res.id)}
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                          aria-label={`Delete ${res.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : reservations.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Ticket}
            title="No incoming reservations yet"
            description="Confirmed consumer reservations across your resources will appear here."
          />
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Reference</th>
                <th className="px-5 py-3.5">Resource</th>
                <th className="px-5 py-3.5">Consumer</th>
                <th className="px-5 py-3.5">Allocation</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reservations.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-4 font-mono text-xs font-bold text-brand-700">{r.reference_code}</td>
                  <td className="px-5 py-4 font-semibold text-navy-900">{r.resource_title}</td>
                  <td className="px-5 py-4 text-xs text-slate-600">
                    <p className="font-medium text-navy-900">{r.user_name}</p>
                    <p>{r.user_email}</p>
                  </td>
                  <td className="px-5 py-4 text-xs text-slate-600">
                    Qty {r.quantity}
                    {r.unit_code ? ` • Unit ${r.unit_code}` : ""}
                    {r.slot_start ? ` • ${formatEventDate(r.slot_start)}` : ""}
                  </td>
                  <td className="px-5 py-4"><StatusBadge status={r.status} /></td>
                  <td className="px-5 py-4 text-xs text-slate-500">{formatEventDate(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
