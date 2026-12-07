import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Ticket, Clock, CheckCircle2, XCircle, RefreshCw } from "lucide-react";
import { bookingService } from "../services/bookingService";
import { holdService } from "../services/holdService";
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
      const [hList, bList] = await Promise.all([holdService.list(), bookingService.listMy()]);
      setHolds(hList);
      setBookings(bList);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to load your holds and bookings."));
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

  const handleConfirmHold = async (holdId) => {
    setBusyId(holdId);
    try {
      const res = await holdService.confirm(holdId, getHoldKey(holdId));
      toast.success(`Booking confirmed! Reference ID: ${res.booking.reference_code}`);
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not confirm hold."));
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelHold = async (holdId) => {
    setBusyId(holdId);
    try {
      await holdService.cancel(holdId);
      toast.info("Hold cancelled and seats released.");
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not cancel hold."));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelBooking = async (bookingId) => {
    setBusyId(bookingId);
    try {
      await bookingService.cancel(bookingId);
      toast.info("Booking cancelled and seats restored to event inventory.");
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not cancel booking."));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading your reservations and bookings..." />;
  }

  const activeHolds = holds.filter((h) => h.status === "active");
  const expiredHolds = holds.filter((h) => h.status === "expired");
  const cancelledHolds = holds.filter((h) => h.status === "cancelled");
  const confirmedBookings = bookings.filter((b) => b.status === "confirmed");
  const cancelledBookings = bookings.filter((b) => b.status === "cancelled");

  const tabs = [
    { key: "all", label: "All Activity" },
    { key: "active_holds", label: `Active Holds (${activeHolds.length})` },
    { key: "confirmed", label: `Confirmed (${confirmedBookings.length})` },
    { key: "cancelled", label: `Cancelled (${cancelledBookings.length + cancelledHolds.length})` },
    { key: "expired", label: `Expired (${expiredHolds.length})` },
  ];

  const showActiveHolds = activeTab === "all" || activeTab === "active_holds";
  const showConfirmed = activeTab === "all" || activeTab === "confirmed";
  const showCancelled = activeTab === "all" || activeTab === "cancelled";
  const showExpired = activeTab === "all" || activeTab === "expired";

  const hasNothing = holds.length === 0 && bookings.length === 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">My Bookings & Holds</h1>
          <p className="mt-1 text-sm text-slate-600">
            Confirm active holds before expiration or manage confirmed ticket reference IDs.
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

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === tab.key
                ? "bg-brand-600 text-white shadow-sm"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {hasNothing ? (
        <div className="mt-8">
          <EmptyState
            icon={Ticket}
            title="No reservations or bookings yet"
            description="Browse live events and hold seats to get started."
            actionLabel="Browse Events"
            actionTo="/events"
          />
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {/* Active Holds */}
          {showActiveHolds && (
            <section>
              <h2 className="flex items-center gap-2 text-lg font-bold text-navy-900">
                <Clock className="h-5 w-5 text-amber-600" />
                Active Holds
              </h2>
              {activeHolds.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No active holds at the moment.</p>
              ) : (
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {activeHolds.map((hold) => (
                    <div
                      key={hold.id}
                      className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <Link
                            to={`/events/${hold.event_id}`}
                            className="text-base font-bold text-navy-900 hover:text-brand-600"
                          >
                            {hold.event_name}
                          </Link>
                          <p className="mt-1 text-xs text-slate-500">
                            {hold.event_location} • {formatEventDate(hold.event_date)}
                          </p>
                        </div>
                        <HoldCountdownBadge expiresAt={hold.expires_at} onExpire={loadData} />
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                        <span className="text-sm font-semibold text-navy-900">
                          {hold.quantity} {hold.quantity === 1 ? "seat" : "seats"} held
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === hold.id}
                            onClick={() => handleConfirmHold(hold.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Confirm
                          </button>
                          <button
                            type="button"
                            disabled={busyId === hold.id}
                            onClick={() => handleCancelHold(hold.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Confirmed Bookings */}
          {showConfirmed && (
            <section>
              <h2 className="flex items-center gap-2 text-lg font-bold text-navy-900">
                <Ticket className="h-5 w-5 text-emerald-600" />
                Confirmed Bookings
              </h2>
              {confirmedBookings.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No confirmed bookings yet.</p>
              ) : (
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {confirmedBookings.map((booking) => (
                    <div
                      key={booking.id}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-md bg-brand-50 px-2 py-0.5 font-mono text-xs font-bold text-brand-700">
                              {booking.reference_code}
                            </span>
                            <StatusBadge status={booking.status} />
                          </div>
                          <Link
                            to={`/events/${booking.event_id}`}
                            className="mt-2 block text-base font-bold text-navy-900 hover:text-brand-600"
                          >
                            {booking.event_name}
                          </Link>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {booking.event_location} • {formatEventDate(booking.event_date)}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                        <span className="text-sm font-semibold text-navy-900">
                          {booking.quantity} {booking.quantity === 1 ? "seat" : "seats"} confirmed
                        </span>
                        <button
                          type="button"
                          disabled={busyId === booking.id}
                          onClick={() => handleCancelBooking(booking.id)}
                          className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          {busyId === booking.id ? "Cancelling..." : "Cancel Booking"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Cancelled Bookings & Holds */}
          {showCancelled && (
            <section>
              <h2 className="text-lg font-bold text-navy-900">Cancelled Bookings & Holds</h2>
              {cancelledBookings.length === 0 && cancelledHolds.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No cancelled bookings or holds.</p>
              ) : (
                <div className="mt-3 space-y-3">
                  {cancelledBookings.map((b) => (
                    <div
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-600">
                            {b.reference_code}
                          </span>
                          <StatusBadge status="cancelled" />
                        </div>
                        <p className="mt-1 text-sm font-semibold text-navy-900">{b.event_name}</p>
                        <p className="text-xs text-slate-500">
                          {b.quantity} seat(s) • {formatEventDate(b.event_date)}
                        </p>
                      </div>
                      <Link
                        to={`/events/${b.event_id}`}
                        className="text-xs font-semibold text-brand-600 hover:underline"
                      >
                        View Event
                      </Link>
                    </div>
                  ))}
                  {cancelledHolds.map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-slate-500">Hold</span>
                          <StatusBadge status="cancelled" />
                        </div>
                        <p className="mt-1 text-sm font-semibold text-navy-900">{h.event_name}</p>
                        <p className="text-xs text-slate-500">
                          {h.quantity} seat(s) released • {formatEventDate(h.created_at)}
                        </p>
                      </div>
                      <Link
                        to={`/events/${h.event_id}`}
                        className="text-xs font-semibold text-brand-600 hover:underline"
                      >
                        Book Again
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Expired Holds */}
          {showExpired && (
            <section>
              <h2 className="text-lg font-bold text-navy-900">Expired Holds</h2>
              {expiredHolds.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No expired holds.</p>
              ) : (
                <div className="mt-3 space-y-3">
                  {expiredHolds.map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-white p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status="expired" />
                          <span className="text-xs text-slate-500">
                            Expired at {formatEventDate(h.expires_at)}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-navy-900">{h.event_name}</p>
                        <p className="text-xs text-slate-500">
                          {h.quantity} seat(s) returned to pool
                        </p>
                      </div>
                      <Link
                        to={`/events/${h.event_id}`}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                      >
                        Hold Again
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
