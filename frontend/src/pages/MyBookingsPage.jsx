import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Ticket, Clock, CheckCircle2, XCircle, RefreshCw } from "lucide-react";
import { bookingService } from "../services/bookingService";
import { holdService } from "../services/holdService";
import { reservationService } from "../services/reservationService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate, generateIdempotencyKey } from "../utils/formatters";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import HoldCountdownBadge from "../components/HoldCountdownBadge";

export default function MyBookingsPage() {
  const toast = useToast();
  const [holds, setHolds] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [busyId, setBusyId] = useState(null);
  const [idemKeys, setIdemKeys] = useState({});

  const loadData = useCallback(async () => {
    try {
      const [rHolds, rList, eHolds, eBookings] = await Promise.all([
        reservationService.listHolds(),
        reservationService.listMy(),
        holdService.list(),
        bookingService.listMy(),
      ]);

      const mergedHolds = [
        ...rHolds.map((h) => ({ ...h, _source: "resource" })),
        ...eHolds.map((h) => ({ ...h, _source: "legacy_event" })),
      ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      const mergedBookings = [
        ...rList.map((r) => ({ ...r, _source: "resource" })),
        ...eBookings.map((b) => ({ ...b, _source: "legacy_event" })),
      ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      setHolds(mergedHolds);
      setBookings(mergedBookings);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to load reservation history."));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const getHoldKey = (holdId) => {
    if (idemKeys[holdId]) return idemKeys[holdId];
    const generated = generateIdempotencyKey();
    setIdemKeys((prev) => ({ ...prev, [holdId]: generated }));
    return generated;
  };

  const handleConfirmHold = async (hold) => {
    setBusyId(hold.id);
    try {
      if (hold._source === "legacy_event") {
        const res = await holdService.confirm(hold.id, getHoldKey(hold.id));
        toast.success(`Booking confirmed! Reference ID: ${res.booking.reference_code}`);
      } else {
        const res = await reservationService.confirmHold(hold.id, getHoldKey(hold.id));
        toast.success(`Reservation confirmed! Reference ID: ${res.reservation.reference_code}`);
      }
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not confirm hold."));
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelHold = async (hold) => {
    setBusyId(hold.id);
    try {
      if (hold._source === "legacy_event") await holdService.cancel(hold.id);
      else await reservationService.cancelHold(hold.id);
      toast.info("Hold cancelled and inventory restored.");
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not cancel hold."));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelReservation = async (item) => {
    setBusyId(item.id);
    try {
      if (item._source === "legacy_event") await bookingService.cancel(item.id);
      else await reservationService.cancel(item.id);
      toast.info("Reservation cancelled and inventory restored.");
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not cancel reservation."));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading your holds and reservations..." />;
  }

  const activeHolds = holds.filter((h) => h.status === "active");
  const expiredHolds = holds.filter((h) => h.status === "expired");
  const cancelledHolds = holds.filter((h) => h.status === "cancelled");
  const confirmedBookings = bookings.filter((b) => b.status === "confirmed");
  const cancelledBookings = bookings.filter((b) => b.status === "cancelled");

  const tabs = [
    { key: "all", label: "All History" },
    { key: "active_holds", label: `Active Holds (${activeHolds.length})` },
    { key: "confirmed", label: `Confirmed (${confirmedBookings.length})` },
    { key: "cancelled", label: `Cancelled (${cancelledBookings.length + cancelledHolds.length})` },
    { key: "expired", label: `Expired (${expiredHolds.length})` },
  ];

  const showActiveHolds = activeTab === "all" || activeTab === "active_holds";
  const showConfirmed = activeTab === "all" || activeTab === "confirmed";
  const showCancelled = activeTab === "all" || activeTab === "cancelled";
  const showExpired = activeTab === "all" || activeTab === "expired";

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">My Reservations & Holds</h1>
          <p className="mt-1 text-sm text-slate-600">
            Unified reservation history across events, GPU compute, EV charging, labs, parking, and logistics.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4 text-brand-600" />
          Sync Status
        </button>
      </div>

      <div className="mt-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === tab.key
                ? "bg-brand-600 text-white shadow-sm"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {holds.length === 0 && bookings.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            icon={Ticket}
            title="No reservations or holds yet"
            description="Explore any domain and place a hold to reserve resources."
            actionLabel="Browse Domains"
            actionTo="/domains"
          />
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {showActiveHolds && (
            <section>
              <h2 className="flex items-center gap-2 text-lg font-bold text-navy-900">
                <Clock className="h-5 w-5 text-amber-600" />
                Active Holds
              </h2>
              {activeHolds.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No active holds.</p>
              ) : (
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {activeHolds.map((hold) => {
                    const targetPath =
                      hold._source === "legacy_event"
                        ? `/events/${hold.event_id}`
                        : `/resources/${hold.resource_id}`;
                    return (
                      <div key={hold.id} className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-600">
                              {hold.domain_name || "Event Booking"}
                            </span>
                            <Link to={targetPath} className="block text-base font-bold text-navy-900 hover:text-brand-600">
                              {hold.resource_title || hold.event_name}
                            </Link>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {hold.resource_location || hold.event_location}
                              {hold.unit_code ? ` • Unit ${hold.unit_code}` : ""}
                            </p>
                          </div>
                          <HoldCountdownBadge expiresAt={hold.expires_at} onExpire={loadData} />
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                          <span className="text-sm font-semibold text-navy-900">Qty {hold.quantity}</span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={busyId === hold.id}
                              onClick={() => handleConfirmHold(hold)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Confirm
                            </button>
                            <button
                              type="button"
                              disabled={busyId === hold.id}
                              onClick={() => handleCancelHold(hold)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {showConfirmed && (
            <section>
              <h2 className="flex items-center gap-2 text-lg font-bold text-navy-900">
                <Ticket className="h-5 w-5 text-emerald-600" />
                Confirmed Reservations
              </h2>
              {confirmedBookings.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No confirmed reservations yet.</p>
              ) : (
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {confirmedBookings.map((item) => (
                    <div key={item.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-brand-50 px-2 py-0.5 font-mono text-xs font-bold text-brand-700">
                          {item.reference_code}
                        </span>
                        <StatusBadge status={item.status} />
                        <span className="text-xs text-slate-400">{item.domain_name || "Event Booking"}</span>
                      </div>
                      <p className="mt-2 text-base font-bold text-navy-900">
                        {item.resource_title || item.event_name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {item.resource_location || item.event_location}
                        {item.unit_code ? ` • Unit ${item.unit_code}` : ""}
                        {item.slot_start ? ` • ${formatEventDate(item.slot_start)}` : item.event_date ? ` • ${formatEventDate(item.event_date)}` : ""}
                      </p>
                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                        <span className="text-sm font-semibold text-navy-900">Qty {item.quantity}</span>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleCancelReservation(item)}
                          className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          Cancel Reservation
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {showCancelled && (
            <section>
              <h2 className="text-lg font-bold text-navy-900">Cancelled</h2>
              {cancelledBookings.length === 0 && cancelledHolds.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No cancelled reservations or holds.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {[...cancelledBookings, ...cancelledHolds].map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-sm">
                      <div>
                        <div className="flex items-center gap-2">
                          {c.reference_code && <span className="font-mono text-xs text-slate-600">{c.reference_code}</span>}
                          <StatusBadge status="cancelled" />
                        </div>
                        <p className="mt-1 font-semibold text-navy-900">{c.resource_title || c.event_name}</p>
                      </div>
                      <span className="text-xs text-slate-500">Qty {c.quantity}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {showExpired && (
            <section>
              <h2 className="text-lg font-bold text-navy-900">Expired Holds</h2>
              {expiredHolds.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No expired holds.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {expiredHolds.map((h) => (
                    <div key={h.id} className="flex items-center justify-between rounded-xl border border-rose-100 bg-white p-4 text-sm">
                      <div>
                        <StatusBadge status="expired" />
                        <p className="mt-1 font-semibold text-navy-900">{h.resource_title || h.event_name}</p>
                        <p className="text-xs text-slate-500">Expired at {formatEventDate(h.expires_at)}</p>
                      </div>
                      <Link
                        to={h._source === "legacy_event" ? `/events/${h.event_id}` : `/resources/${h.resource_id}`}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-navy-900"
                      >
                        Reserve Again
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
