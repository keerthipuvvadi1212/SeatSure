import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Ticket, Clock, Compass, ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { bookingService } from "../services/bookingService";
import { holdService } from "../services/holdService";
import { reservationService } from "../services/reservationService";
import { domainService } from "../services/domainService";
import { extractErrorMessage, formatEventDate, generateIdempotencyKey } from "../utils/formatters";
import { getDomainMeta } from "../utils/domainMeta";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";
import HoldCountdownBadge from "../components/HoldCountdownBadge";
import StatusBadge from "../components/StatusBadge";

export default function UserDashboardPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [resHolds, setResHolds] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [eventHolds, setEventHolds] = useState([]);
  const [eventBookings, setEventBookings] = useState([]);
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [idemKeys, setIdemKeys] = useState({});

  const loadDashboard = useCallback(async () => {
    try {
      const [rHolds, rList, eHolds, eBookings, doms] = await Promise.all([
        reservationService.listHolds(),
        reservationService.listMy(),
        holdService.list(),
        bookingService.listMy(),
        domainService.list(),
      ]);
      setResHolds(rHolds);
      setReservations(rList);
      setEventHolds(eHolds);
      setEventBookings(eBookings);
      setDomains(doms);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to load dashboard."));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadDashboard();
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
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Welcome back, {user?.full_name}</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage active timed holds, confirmed reservations, and browse all six reservation domains.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to="/bookings"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-slate-50"
          >
            Reservation History
          </Link>
          <Link
            to="/resources"
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Explore Resources <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Confirmed Reservations</span>
            <Ticket className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{allConfirmed.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Active Holds</span>
            <Clock className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{activeHolds.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Active Domains</span>
            <Compass className="h-5 w-5 text-brand-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{domains.length}</p>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-navy-900">Active Timed Holds</h2>
            <Link to="/bookings" className="text-xs font-semibold text-brand-600 hover:underline">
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
                <div key={hold.id} className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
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

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-navy-900">Recent Confirmed Reservations</h2>
            <Link to="/bookings" className="text-xs font-semibold text-brand-600 hover:underline">
              Full history
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {allConfirmed.length === 0 ? (
              <EmptyState
                icon={Ticket}
                title="No confirmed reservations yet"
                description="Confirmed reservations display their SS-reference code here."
                actionLabel="Explore Domains"
                actionTo="/domains"
              />
            ) : (
              allConfirmed.slice(0, 4).map((item) => (
                <div key={item.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-brand-700">{item.reference_code}</span>
                      <StatusBadge status={item.status} />
                    </div>
                    <p className="mt-1 text-sm font-semibold text-navy-900">
                      {item.resource_title || item.event_name}
                    </p>
                    <p className="text-xs text-slate-500">
                      Qty {item.quantity} • {formatEventDate(item.slot_start || item.event_date || item.created_at)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Browse Domains Strip */}
      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-navy-900">Quick Launch by Domain</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {domains.map((dom) => {
            const meta = getDomainMeta(dom.slug);
            const Icon = meta.icon;
            return (
              <Link
                key={dom.id}
                to={`/resources?domain=${dom.slug}`}
                className="flex items-center gap-3 rounded-xl border border-slate-200 p-3.5 hover:border-brand-300 hover:bg-brand-50/20 transition"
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
    </div>
  );
}
