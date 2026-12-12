import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeftRight,
  BarChart3,
  CheckCircle2,
  Clock,
  ExternalLink,
  Layers,
  Leaf,
  Pencil,
  PlusCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Trash2,
  UserCheck,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { providerService } from "../services/providerService";
import { resourceService } from "../services/resourceService";
import { innovationService } from "../services/innovationService";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate, getEventDisplayStatus } from "../utils/formatters";
import { getDomainMeta, getVehicleTypeMeta, normalizeVehicleType } from "../utils/domainMeta";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import RoleSettingsModal from "../components/RoleSettingsModal";
import { AnimatedNumber, HoverLiftCard, ModalShell, PageTransition } from "../components/MotionPrimitives";

export default function ProviderDashboardPage() {
  const { user, isDualRole, hasConsumerRole, isAdmin, switchActiveMode } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [provider, setProvider] = useState(null);
  const [summary, setSummary] = useState(null);
  const [resources, setResources] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [demand, setDemand] = useState(null);
  const [green, setGreen] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("resources");
  const [roleModalOpen, setRoleModalOpen] = useState(false);

  // Edit resource / availability modal state
  const [editingRes, setEditingRes] = useState(null);
  const [editForm, setEditForm] = useState({
    title: "",
    location: "",
    description: "",
    status: "active",
    price_per_unit: "0",
    requires_approval: false,
    capacity: "",
    vehicle_type: "car",
    units: [],
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // QR Check-In state
  const [qrInput, setQrInput] = useState("");
  const [verifyingQr, setVerifyingQr] = useState(false);
  const [checkinResult, setCheckinResult] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [dash, resList, dem, grn] = await Promise.all([
        providerService.getDashboard(),
        providerService.getReservations(),
        innovationService.getDemandAnalytics().catch(() => null),
        innovationService.getGreenAnalytics().catch(() => null),
      ]);
      setProvider(dash.provider);
      setSummary(dash.summary);
      setResources(dash.resources);
      setReservations(resList);
      setDemand(dem);
      setGreen(grn);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to load provider console."));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleMaintenance = async (res) => {
    const enabling = res.status !== "maintenance";
    const reason = enabling
      ? window.prompt("Optional maintenance reason:", res.maintenance_reason || "Scheduled maintenance") ||
        "Scheduled maintenance"
      : "";
    try {
      await innovationService.toggleMaintenance(res.id, enabling, reason);
      toast.info(
        enabling
          ? `"${res.title}" placed into maintenance mode and affected consumers notified.`
          : `"${res.title}" restored to active availability.`
      );
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to toggle maintenance state."));
    }
  };

  const handleApprovalDecision = async (reservationId, decision) => {
    const reason =
      decision === "rejected"
        ? window.prompt("Reason for rejection:", "Incomplete requirements") || "Rejected by provider"
        : "Approved by provider";
    try {
      await innovationService.decideApproval(reservationId, decision, reason);
      toast.success(`Reservation ${decision}. Consumer notified.`);
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to record approval decision."));
    }
  };

  const handleVerifyCheckin = async (e) => {
    e.preventDefault();
    if (!qrInput.trim()) return;
    setVerifyingQr(true);
    setCheckinResult(null);
    try {
      const res = await innovationService.verifyCheckin(qrInput.trim());
      setCheckinResult(res);
      toast.success("Check-in verified!");
      setQrInput("");
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "QR verification failed."));
    } finally {
      setVerifyingQr(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await resourceService.remove(deleteTarget.id);
      const removedId = deleteTarget.id;
      const removedTitle = deleteTarget.title;
      setResources((prev) => prev.filter((r) => r.id !== removedId));
      setSummary((prev) =>
        prev
          ? {
              ...prev,
              total_resources: Math.max(0, (prev.total_resources ?? 1) - 1),
              active_resources:
                deleteTarget.status === "active"
                  ? Math.max(0, (prev.active_resources ?? 1) - 1)
                  : prev.active_resources,
            }
          : prev
      );
      setDeleteTarget(null);
      toast.success(`${removedTitle} has been deleted successfully.`);
      await loadData();
    } catch (err) {
      const msg = extractErrorMessage(err, "Cannot delete resource.");
      setDeleteError(msg);
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  const openEditModal = (res) => {
    setEditingRes(res);
    setEditForm({
      title: res.title || "",
      location: res.location || "",
      description: res.description || "",
      status: res.status || "active",
      price_per_unit: String(res.price_per_unit ?? 0),
      requires_approval: Boolean(res.requires_approval),
      capacity: res.availability?.total_capacity ? String(res.availability.total_capacity) : "",
      vehicle_type: normalizeVehicleType(res.details?.vehicle_type),
      units: (res.units || []).map((u) => ({ id: u.id, unit_code: u.unit_code, status: u.status })),
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingRes || savingEdit) return;
    setSavingEdit(true);
    try {
      const payload = {
        title: editForm.title.trim(),
        location: editForm.location.trim(),
        description: editForm.description.trim(),
        status: editForm.status,
        price_per_unit: Number(editForm.price_per_unit) || 0,
        requires_approval: Boolean(editForm.requires_approval),
      };
      if (editingRes.allocation_strategy === "quantity" && editForm.capacity) {
        payload.capacity = Number(editForm.capacity);
      }
      if (editingRes.domain_slug === "smart_parking") {
        payload.details = { vehicle_type: editForm.vehicle_type };
      }
      if (editForm.units.length > 0) {
        payload.unit_status_updates = editForm.units.map((u) => ({
          unit_id: u.id,
          status: u.status,
        }));
      }
      await resourceService.update(editingRes.id, payload);
      toast.success(`Updated "${payload.title}" and synced availability.`);
      setEditingRes(null);
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to update resource."));
    } finally {
      setSavingEdit(false);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading provider console..." />;
  }

  const pendingApprovals = reservations.filter((r) => r.approval_status === "pending_approval");
  const maxTrend = Math.max(
    1,
    ...(demand?.historical_statistics?.daily_trend || []).map((d) => d.reservations)
  );

  return (
    <PageTransition className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">Provider Console</h1>
            {provider && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold capitalize text-emerald-700 ring-1 ring-emerald-200">
                {provider.status}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {provider?.organization_name} • Manage resources, maintenance windows, approvals, QR check-ins & analytics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isDualRole && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await switchActiveMode("CONSUMER");
                  navigate("/dashboard");
                } catch (err) {
                  toast.error(extractErrorMessage(err, "Unable to switch mode."));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Consumer Mode
            </button>
          )}
          {user && hasConsumerRole === false && !isAdmin && (
            <button
              type="button"
              onClick={() => setRoleModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 shadow-sm hover:bg-indigo-50"
            >
              <UserCheck className="h-3.5 w-3.5" />
              Enable Consumer Role
            </button>
          )}
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 shadow-sm hover:bg-indigo-50"
          >
            <RefreshCw className="h-3.5 w-3.5 text-indigo-600" />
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
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700"
          >
            <PlusCircle className="h-4 w-4" />
            Add Resource
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 xs:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>My Resources</span>
            <Layers className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={summary?.total_resources ?? 0} />
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary?.active_resources ?? 0} active
            {summary?.completed_resources ? ` • ${summary.completed_resources} completed` : ""}
          </p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Active Holds</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-amber-600">
            <AnimatedNumber value={summary?.active_holds ?? 0} />
          </p>
          <p className="mt-1 text-xs text-slate-500">Pending confirmation</p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Confirmed</span>
            <Ticket className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-emerald-700">
            <AnimatedNumber value={summary?.confirmed_reservations ?? 0} />
          </p>
          <p className="mt-1 text-xs text-slate-500">Active allocations</p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Pending Approvals</span>
            <ShieldCheck className="h-4 w-4 text-violet-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={pendingApprovals.length} />
          </p>
          <p className="mt-1 text-xs text-slate-500">Awaiting authorization</p>
        </HoverLiftCard>
      </div>

      {/* Tabs */}
      <div className="no-scrollbar mt-7 flex gap-2 overflow-x-auto border-b border-indigo-100 pb-3 sm:flex-wrap sm:overflow-visible">
        {[
          { key: "resources", label: `My Resources (${resources.length})` },
          { key: "reservations", label: `Incoming Reservations (${reservations.length})` },
          { key: "checkin", label: "QR Check-In" },
          { key: "analytics", label: "Demand & Green Analytics" },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`min-h-[40px] shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === item.key
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-indigo-50/40"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "resources" &&
        (resources.length === 0 ? (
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
          <div className="mt-6 overflow-x-auto glass-card rounded-2xl shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-indigo-50/60 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Resource</th>
                  <th className="px-5 py-3.5">Domain</th>
                  <th className="px-5 py-3.5">Strategy / Units</th>
                  <th className="px-5 py-3.5">Maintenance</th>
                  <th className="px-5 py-3.5">Reconciliation</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white/75">
                {resources.map((res) => {
                  const meta = getDomainMeta(res.domain_slug);
                  return (
                    <tr key={res.id} className="hover:bg-indigo-50/30">
                      <td className="px-5 py-4">
                        <Link to={`/resources/${res.id}`} className="font-bold text-navy-900 hover:text-indigo-600">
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
                        {res.domain_slug === "smart_parking" && res.details?.vehicle_type && (() => {
                          const vMeta = getVehicleTypeMeta(res.details.vehicle_type);
                          const VehicleIcon = vMeta.icon;
                          return (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 border border-amber-200">
                              <VehicleIcon className="h-3 w-3" />
                              {vMeta.label} Parking
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-5 py-4">
                        {getEventDisplayStatus(res) === "completed" ? (
                          <StatusBadge status="completed" />
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleMaintenance(res)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold capitalize transition ${
                              res.status === "maintenance"
                                ? "border-amber-300 bg-amber-50 text-amber-800"
                                : "border-slate-200 bg-white text-navy-900 hover:bg-slate-100"
                            }`}
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            {getEventDisplayStatus(res)}
                          </button>
                        )}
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
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Link
                            to={`/resources/${res.id}`}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-navy-900"
                            title="View public resource page"
                            aria-label={`View ${res.title}`}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => openEditModal(res)}
                            className="rounded-lg border border-indigo-200 p-1.5 text-indigo-600 hover:bg-indigo-50"
                            title="Edit resource & availability"
                            aria-label={`Edit ${res.title}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError("");
                              setDeleteTarget(res);
                            }}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            aria-label={`Delete ${res.title}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}

      {tab === "reservations" &&
        (reservations.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={Ticket}
              title="No incoming reservations yet"
              description="Confirmed consumer reservations across your resources will appear here."
            />
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto glass-card rounded-2xl shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-indigo-50/60 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Reference</th>
                  <th className="px-5 py-3.5">Customer</th>
                  <th className="px-5 py-3.5">Resource</th>
                  <th className="px-5 py-3.5">Date & Time</th>
                  <th className="px-5 py-3.5">Booking & Fee Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white/75">
                {reservations.map((r) => {
                  const totalPrice = Number(r.total_price ?? 0);
                  const paymentLabel =
                    totalPrice > 0
                      ? `${r.status === "cancelled" ? "Released" : "Fee Due/Recorded"} ($${totalPrice.toFixed(2)})`
                      : "Free Access";
                  return (
                  <tr key={r.id}>
                    <td className="px-5 py-4 font-mono text-xs font-bold text-indigo-700">{r.reference_code}</td>
                    <td className="px-5 py-4 text-xs text-slate-600">
                      <p className="font-medium text-navy-900">{r.user_name}</p>
                      <p>{r.user_email}</p>
                    </td>
                    <td className="px-5 py-4 text-xs">
                      <p className="font-semibold text-navy-900">{r.resource_title}</p>
                      <p className="text-slate-500">
                        Qty {r.quantity}
                        {r.unit_code ? ` • Unit ${r.unit_code}` : ""}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-600">
                      <p className="font-medium text-navy-900">
                        {formatEventDate(r.slot_start || r.created_at)}
                      </p>
                      {r.slot_end && (
                        <p className="text-[11px] text-slate-400">
                          Ends {formatEventDate(r.slot_end)}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 space-y-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusBadge status={r.status} />
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          {paymentLabel}
                        </span>
                      </div>
                      {r.approval_status && r.approval_status !== "not_required" && (
                        <span className="inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                          {r.approval_status.replace(/_/g, " ")}
                        </span>
                      )}
                      {r.checked_in_at && (
                        <span className="ml-1 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          Checked In
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right space-x-1.5">
                      {r.approval_status === "pending_approval" && r.status === "confirmed" && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleApprovalDecision(r.id, "approved")}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApprovalDecision(r.id, "rejected")}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700"
                          >
                            <XCircle className="h-3 w-3" /> Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}

      {tab === "checkin" && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-bold text-navy-900">
              <QrCode className="h-5 w-5 text-indigo-600" />
              Verify Consumer QR Pass
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Paste or scan the cryptographic check-in token from a confirmed consumer reservation pass.
              Duplicate check-ins are rejected automatically.
            </p>
            <form onSubmit={handleVerifyCheckin} className="mt-4 space-y-4">
              <input
                type="text"
                required
                placeholder="Paste QR token (e.g. chk_...)"
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-mono text-sm"
              />
              <button
                type="submit"
                disabled={verifyingQr}
                className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700 disabled:opacity-60"
              >
                {verifyingQr ? "Verifying..." : "Verify & Check In"}
              </button>
            </form>
          </div>

          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Check-In Verification Result
            </h3>
            {checkinResult ? (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <p className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Valid Pass Checked In ({checkinResult.type})
                </p>
                <p className="mt-1 text-xs">
                  Checked in at: {formatEventDate(checkinResult.record?.checked_in_at)}
                </p>
                <p className="mt-1 font-mono text-xs">
                  Ref: {checkinResult.record?.reference_code}
                </p>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">
                Submit a QR token on the left to inspect validation status and timestamp.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === "analytics" && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
                <BarChart3 className="h-5 w-5 text-indigo-600" />
                Demand Trends & Moving-Average Projection
              </h2>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                Statistical Forecast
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
                    <p className="text-[11px] text-indigo-700">Avg / Day</p>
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

                {/* Bar chart of last 7 days */}
                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">Last 7 Days Reservations</p>
                  <div className="flex h-28 items-end gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    {(demand.historical_statistics?.daily_trend || []).map((day) => (
                      <div key={day.date} className="flex flex-1 flex-col items-center gap-1">
                        <div
                          className="w-full rounded-t-md bg-gradient-to-t from-indigo-600 to-violet-500 transition-all"
                          style={{
                            height: `${Math.max(8, Math.round((day.reservations / maxTrend) * 72))}px`,
                          }}
                          title={`${day.date}: ${day.reservations}`}
                        />
                        <span className="text-[9px] text-slate-500">{day.date.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">No analytics data available yet.</p>
            )}
          </div>

          <div className="glass-card rounded-2xl p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
                <Leaf className="h-5 w-5 text-emerald-600" />
                Green Resource Utilization
              </h2>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                Measured Metrics
              </span>
            </div>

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
                    <p className="text-xs font-medium text-indigo-800">Scheduled GPU Compute</p>
                    <p className="mt-1 text-2xl font-extrabold text-indigo-900">
                      {green.scheduled_gpu_hours} hrs
                    </p>
                  </div>
                  <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-600">EV-Compatible Parking Coverage</p>
                    <p className="mt-1 text-lg font-extrabold text-navy-900">
                      {green.ev_compatible_parking_slots} / {green.total_parking_slots} slots (
                      {green.ev_parking_share_percent}%)
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">No green telemetry available yet.</p>
            )}
          </div>
        </div>
      )}

      <ModalShell isOpen={Boolean(editingRes)} onClose={() => setEditingRes(null)} maxWidth="max-w-xl">
        {editingRes && (
          <div className="w-full rounded-2xl border border-indigo-100 bg-white/95 p-5 shadow-2xl backdrop-blur-xl sm:p-6">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-navy-900">Edit Resource & Availability</h2>
                <p className="text-xs text-slate-500">{editingRes.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRes(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label="Close edit modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Title</label>
                <input
                  type="text"
                  required
                  value={editForm.title}
                  onChange={(e) => setEditForm((p) => ({ ...p, title: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Location</label>
                  <input
                    type="text"
                    required
                    value={editForm.location}
                    onChange={(e) => setEditForm((p) => ({ ...p, location: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Status</label>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">Description</label>
                <textarea
                  rows={2}
                  required
                  value={editForm.description}
                  onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Fee Per Unit ($)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editForm.price_per_unit}
                    onChange={(e) => setEditForm((p) => ({ ...p, price_per_unit: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                {editingRes.allocation_strategy === "quantity" && (
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">Total Capacity</label>
                    <input
                      type="number"
                      min="1"
                      value={editForm.capacity}
                      onChange={(e) => setEditForm((p) => ({ ...p, capacity: e.target.value }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                )}
                {editingRes.domain_slug === "smart_parking" && (
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">Allowed Vehicle Type</label>
                    <select
                      value={editForm.vehicle_type}
                      onChange={(e) => setEditForm((p) => ({ ...p, vehicle_type: e.target.value }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="car">Car</option>
                      <option value="bike">Bike</option>
                      <option value="suv">SUV</option>
                      <option value="ev">Electric Vehicle</option>
                      <option value="any">Any Vehicle</option>
                    </select>
                  </div>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-navy-900">
                <input
                  type="checkbox"
                  checked={editForm.requires_approval}
                  onChange={(e) => setEditForm((p) => ({ ...p, requires_approval: e.target.checked }))}
                />
                Require provider approval before check-in
              </label>

              {editForm.units.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold text-navy-900">
                    Individual Unit Availability ({editForm.units.length})
                  </p>
                  <div className="grid max-h-36 grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-3">
                    {editForm.units.map((u, idx) => (
                      <div key={u.id} className="flex items-center justify-between gap-1 rounded-lg bg-white p-2 text-xs">
                        <span className="font-mono font-bold text-navy-900">{u.unit_code}</span>
                        <select
                          value={u.status}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditForm((prev) => ({
                              ...prev,
                              units: prev.units.map((item, i) => (i === idx ? { ...item, status: val } : item)),
                            }));
                          }}
                          className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px]"
                        >
                          <option value="available">available</option>
                          <option value="maintenance">maintenance</option>
                          <option value="inactive">inactive</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRes(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        )}
      </ModalShell>

      <ModalShell
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="w-full rounded-2xl border border-rose-200 bg-white/95 p-5 shadow-2xl backdrop-blur-xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-navy-900">Delete Resource</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Are you sure you want to delete <strong className="text-navy-900">{deleteTarget.title}</strong>?
                </p>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
                aria-label="Close delete confirmation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Location: {deleteTarget.location}. Resources with active temporary holds or confirmed/historical reservations cannot be deleted to preserve audit records.
            </p>
            {deleteError && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                {deleteError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      <RoleSettingsModal isOpen={roleModalOpen} onClose={() => setRoleModalOpen(false)} />
    </PageTransition>
  );
}
