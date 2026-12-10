import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeftRight,
  ArrowRight,
  Bell,
  Briefcase,
  CheckCircle2,
  Clock,
  Compass,
  Sparkles,
  Ticket,
  Users,
  XCircle,
} from "lucide-react";
import RoleSettingsModal from "../components/RoleSettingsModal";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { bookingService } from "../services/bookingService";
import { holdService } from "../services/holdService";
import { reservationService } from "../services/reservationService";
import { domainService } from "../services/domainService";
import { innovationService } from "../services/innovationService";
import { extractErrorMessage, formatEventDate, generateIdempotencyKey } from "../utils/formatters";
import { getDomainMeta, getVehicleTypeMeta } from "../utils/domainMeta";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";
import HoldCountdownBadge from "../components/HoldCountdownBadge";
import StatusBadge from "../components/StatusBadge";
import {
  AnimatedNumber,
  FadeSlideUp,
  HoverLiftCard,
  PageTransition,
} from "../components/MotionPrimitives";

export default function UserDashboardPage() {
  const { user, isDualRole, hasProviderRole, isAdmin, switchActiveMode } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [resHolds, setResHolds] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [eventHolds, setEventHolds] = useState([]);
  const [eventBookings, setEventBookings] = useState([]);
  const [domains, setDomains] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [waitlistCount, setWaitlistCount] = useState(0);
  const [groupCount, setGroupCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [idemKeys, setIdemKeys] = useState({});

  const loadDashboard = useCallback(
    async (silent = false) => {
      try {
        const [rHolds, rList, eHolds, eBookings, doms, recsData, wl, grps] = await Promise.all([
          reservationService.listHolds(),
          reservationService.listMy(),
          holdService.list(),
          bookingService.listMy(),
          domainService.list(),
          innovationService.getRecommendations().catch(() => ({ recommendations: [] })),
          innovationService.listMyWaitlist().catch(() => []),
          innovationService.listMyGroups().catch(() => []),
        ]);
        setResHolds(rHolds);
        setReservations(rList);
        setEventHolds(eHolds);
        setEventBookings(eBookings);
        setDomains(doms);
        setRecommendations(recsData.recommendations || []);
        setWaitlistCount((wl || []).filter((w) => ["waiting", "offered"].includes(w.status)).length);
        setGroupCount((grps || []).length);
      } catch (err) {
        if (!silent) {
          toast.error(extractErrorMessage(err, "Failed to load dashboard."));
        }
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadDashboard(false);
    const pollTimer = setInterval(() => {
      loadDashboard(true);
    }, 5000);
    return () => clearInterval(pollTimer);
  }, [loadDashboard]);

  const getKey = (holdId) => {
    if (idemKeys[holdId]) return idemKeys[holdId];
    const generated = generateIdempotencyKey();
    setIdemKeys((prev) => ({ ...prev, [holdId]: generated }));
    return generated;
  };

  const handleConfirm = async (hold) => {
    setBusyId(hold.id);
    try {
      if (hold._source === "legacy_event") {
        const res = await holdService.confirm(hold.id, getKey(hold.id));
        toast.success(`Confirmed! Reference: ${res.booking.reference_code}`);
      } else {
        const res = await reservationService.confirmHold(hold.id, getKey(hold.id));
        toast.success(`Confirmed! Reference: ${res.reservation.reference_code}`);
      }
      await loadDashboard();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Confirmation failed."));
      await loadDashboard();
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (hold) => {
    setBusyId(hold.id);
    try {
      if (hold._source === "legacy_event") await holdService.cancel(hold.id);
      else await reservationService.cancelHold(hold.id);
      toast.info("Hold cancelled and inventory restored.");
      await loadDashboard();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Cancellation failed."));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading consumer dashboard..." />;
  }

  const activeHolds = [
    ...resHolds.filter((h) => h.status === "active").map((h) => ({ ...h, _source: "resource" })),
    ...eventHolds.filter((h) => h.status === "active").map((h) => ({ ...h, _source: "legacy_event" })),
  ];

  const allConfirmed = [
    ...reservations.filter((r) => r.status === "confirmed").map((r) => ({ ...r, _source: "resource" })),
    ...eventBookings.filter((b) => b.status === "confirmed").map((b) => ({ ...b, _source: "legacy_event" })),
  ];

  return (
    <PageTransition className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <FadeSlideUp className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">
            Welcome back, {user?.full_name}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage active holds, confirmed QR passes, waitlist offers, and personalized recommendations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {isDualRole && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await switchActiveMode("PROVIDER");
                  navigate("/provider");
                } catch (err) {
                  toast.error(extractErrorMessage(err, "Unable to switch to Provider mode."));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              <ArrowLeftRight className="h-4 w-4" />
              Provider Mode
            </button>
          )}
          {user && hasProviderRole === false && !isAdmin && (
            <button
              type="button"
              onClick={() => setRoleModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-sm font-semibold text-indigo-700 shadow-sm hover:bg-indigo-50"
            >
              <Briefcase className="h-4 w-4" />
              Enable Provider Role
            </button>
          )}
          <Link
            to="/bookings"
            className="rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-navy-900 shadow-sm hover:bg-indigo-50"
          >
            Reservations & QR Passes
          </Link>
          <Link
            to="/resources"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700"
          >
            Explore Resources <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </FadeSlideUp>

      {/* KPIs */}
      <div className="mt-6 grid grid-cols-1 gap-3.5 xs:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Confirmed Reservations</span>
            <Ticket className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={allConfirmed.length} />
          </p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Active Holds</span>
            <Clock className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={activeHolds.length} />
          </p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Waitlist Watches</span>
            <Bell className="h-5 w-5 text-indigo-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={waitlistCount} />
          </p>
        </HoverLiftCard>
        <HoverLiftCard className="glass-card rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Group Bookings</span>
            <Users className="h-5 w-5 text-violet-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            <AnimatedNumber value={groupCount} />
          </p>
        </HoverLiftCard>
      </div>

      {/* Smart Rule-Based Recommendations */}
      {recommendations.length > 0 && (
        <FadeSlideUp delay={0.05} className="mt-8 glass-card rounded-2xl p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-600">
                <Sparkles className="h-3.5 w-3.5" />
                Rule-Based Smart Suggestions
              </span>
              <h2 className="mt-0.5 text-lg font-bold text-navy-900">Recommended For You</h2>
            </div>
            <Link to="/resources" className="text-xs font-semibold text-indigo-600 hover:underline">
              Browse catalog →
            </Link>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {recommendations.slice(0, 3).map((rec) => {
              const resObj = rec.resource || rec;
              const meta = getDomainMeta(resObj.domain_slug);
              const us = resObj.unit_summary;

              let totalLabel = null;
              let totalCount = null;
              let availCount = null;
              let reservedCount = null;

              if (us && typeof us.total_units === "number") {
                const domainTotalLabels = {
                  ev_charging: "Total Charging Ports",
                  smart_parking: "Total Parking Slots",
                  lab_equipment: "Total Units",
                  warehouse_logistics: "Total Loading Docks",
                };
                totalLabel = domainTotalLabels[resObj.domain_slug] || "Total Units";
                totalCount = us.total_units;
                availCount = us.available_units;
                reservedCount = us.reserved_units;
              } else if (resObj.availability?.total_capacity != null) {
                totalLabel = resObj.domain_slug === "event_booking" ? "Total Seats" : "Total Capacity";
                totalCount = resObj.availability.total_capacity;
                availCount = resObj.availability.remaining_capacity ?? 0;
                reservedCount = Math.max(0, totalCount - availCount);
              } else if (resObj.details?.total_gpu_count != null) {
                totalLabel = "Total GPUs";
                totalCount = resObj.details.total_gpu_count;
                availCount = resObj.details.remaining_gpu_count ?? 0;
                reservedCount = Math.max(0, totalCount - availCount);
              }

              const hasStructuredAvailability = totalCount != null;
              const isAvailabilityReason = (text) =>
                /(available|reserved|ready to schedule|\bready\b|open\)|capacity open|currently full)/i.test(text);
              const displayReasons = (rec.reasons || [])
                .filter((reason) => !hasStructuredAvailability || !isAvailabilityReason(reason))
                .slice(0, 2);

              return (
                <Link
                  key={resObj.id}
                  to={`/resources/${resObj.id}`}
                  className="flex flex-col justify-between rounded-xl border border-indigo-100 bg-white/90 p-4 transition hover:border-indigo-300 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                        {meta.shortLabel}
                      </span>
                      {!hasStructuredAvailability && resObj.unit_count > 0 && (
                        <span className="text-[11px] font-semibold text-emerald-700">
                          {resObj.unit_count} unit(s)
                        </span>
                      )}
                    </div>
                    <p className="mt-2.5 text-sm font-bold text-navy-900">{resObj.title}</p>
                    <p className="text-xs text-slate-500">{resObj.location}</p>
                    {resObj.domain_slug === "smart_parking" && resObj.details?.vehicle_type && (() => {
                      const vMeta = getVehicleTypeMeta(resObj.details.vehicle_type);
                      const VehicleIcon = vMeta.icon;
                      return (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800">
                          <VehicleIcon className="h-3.5 w-3.5" />
                          {vMeta.label} Parking
                        </p>
                      );
                    })()}

                    {hasStructuredAvailability && (
                      <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-200/70 pb-1.5">
                          <span className="font-medium text-slate-600">{totalLabel}</span>
                          <span className="rounded-md bg-navy-900/10 px-2 py-0.5 font-bold text-navy-900">
                            {totalCount}
                          </span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <div className="flex items-center justify-between rounded-lg border border-emerald-200/80 bg-emerald-50/80 px-2.5 py-1.5">
                            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                              <span className="h-2 w-2 rounded-full bg-emerald-500" />
                              Available
                            </span>
                            <span className="font-bold text-emerald-700">{availCount}</span>
                          </div>
                          <div
                            className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                              reservedCount > 0
                                ? "border-rose-200/80 bg-rose-50/80"
                                : "border-slate-200/80 bg-white/80"
                            }`}
                          >
                            <span
                              className={`inline-flex items-center gap-1.5 font-medium ${
                                reservedCount > 0 ? "text-rose-800" : "text-slate-600"
                              }`}
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  reservedCount > 0 ? "bg-rose-500" : "bg-slate-400"
                                }`}
                              />
                              Reserved
                            </span>
                            <span
                              className={`font-bold ${
                                reservedCount > 0 ? "text-rose-700" : "text-slate-700"
                              }`}
                            >
                              {reservedCount}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {displayReasons.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {displayReasons.map((reason) => (
                        <span
                          key={reason}
                          className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-800"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        </FadeSlideUp>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section className="glass-card rounded-2xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-navy-900">Active Timed Holds</h2>
            <Link to="/bookings" className="text-xs font-semibold text-indigo-600 hover:underline">
              View all
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {activeHolds.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="No active holds"
                description="Place a temporary hold on any event, GPU cluster, EV charger, lab, parking spot, or dock."
                actionLabel="Browse Resources"
                actionTo="/resources"
              />
            ) : (
              activeHolds.map((hold) => (
                <div key={hold.id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-navy-900">
                        {hold.resource_title || hold.event_name}
                      </p>
                      <p className="text-xs text-slate-600">
                        Qty {hold.quantity} • {hold.domain_name || "Event Booking"}
                      </p>
                    </div>
                    <HoldCountdownBadge expiresAt={hold.expires_at} onExpire={loadDashboard} />
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === hold.id}
                      onClick={() => handleConfirm(hold)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirm
                    </button>
                    <button
                      type="button"
                      disabled={busyId === hold.id}
                      onClick={() => handleCancel(hold)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Release
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="glass-card rounded-2xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-navy-900">Recent Confirmed Reservations</h2>
            <Link to="/bookings" className="text-xs font-semibold text-indigo-600 hover:underline">
              Full history
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {allConfirmed.length === 0 ? (
              <EmptyState
                icon={Ticket}
                title="No confirmed reservations yet"
                description="Confirmed reservations display their SS-reference code and QR check-in pass."
                actionLabel="Explore Domains"
                actionTo="/domains"
              />
            ) : (
              allConfirmed.slice(0, 4).map((item) => (
                <div key={item.id} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-indigo-700">{item.reference_code}</span>
                      <StatusBadge status={item.status} />
                    </div>
                    <p className="mt-1 text-sm font-semibold text-navy-900">
                      {item.resource_title || item.event_name}
                    </p>
                    <p className="text-xs text-slate-500">
                      Qty {item.quantity} • {formatEventDate(item.slot_start || item.event_date || item.created_at)}
                    </p>
                  </div>
                  <Link
                    to="/bookings"
                    className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    Pass
                  </Link>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Browse Domains Strip */}
      <section className="mt-8 glass-card rounded-2xl p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-navy-900">Quick Launch by Domain</h2>
          <Compass className="h-5 w-5 text-indigo-600" />
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {domains.map((dom) => {
            const meta = getDomainMeta(dom.slug);
            const Icon = meta.icon;
            return (
              <Link
                key={dom.id}
                to={`/resources?domain=${dom.slug}`}
                className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white/80 p-3.5 hover:border-indigo-300 hover:bg-indigo-50/40 transition"
              >
                <span className={`flex h-9 w-9 items-center justify-center rounded-lg border ${meta.badgeClass}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-bold text-navy-900">{dom.name}</p>
                  <p className="text-xs text-slate-500">{dom.active_resource_count} active resources</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
      <RoleSettingsModal isOpen={roleModalOpen} onClose={() => setRoleModalOpen(false)} />
    </PageTransition>
  );
}
