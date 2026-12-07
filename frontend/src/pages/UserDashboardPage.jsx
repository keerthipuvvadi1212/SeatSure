import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Ticket, Clock, CalendarDays, ArrowRight, CheckCircle2, XCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { bookingService } from "../services/bookingService";
import { eventService } from "../services/eventService";
import { holdService } from "../services/holdService";
import { extractErrorMessage, formatEventDate, generateIdempotencyKey } from "../utils/formatters";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";
import HoldCountdownBadge from "../components/HoldCountdownBadge";
import StatusBadge from "../components/StatusBadge";

export default function UserDashboardPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [bookings, setBookings] = useState([]);
  const [holds, setHolds] = useState([]);
  const [upcomingEvents, setUpcomingEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyHoldId, setBusyHoldId] = useState(null);
  const [idempotencyKeys, setIdempotencyKeys] = useState({});

  const loadDashboard = useCallback(async () => {
    try {
      const [myBookings, myHolds, events] = await Promise.all([
        bookingService.listMy(),
        holdService.list(),
        eventService.list({ upcoming: "true" }),
      ]);
      setBookings(myBookings);
      setHolds(myHolds);
      setUpcomingEvents(events.slice(0, 4));
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to load dashboard data."));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const getKeyForHold = (holdId) => {
    if (idempotencyKeys[holdId]) return idempotencyKeys[holdId];
    const generated = generateIdempotencyKey();
    setIdempotencyKeys((prev) => ({ ...prev, [holdId]: generated }));
    return generated;
  };

  const handleConfirmHold = async (holdId) => {
    setBusyHoldId(holdId);
    try {
      const key = getKeyForHold(holdId);
      const res = await holdService.confirm(holdId, key);
      toast.success(`Booking confirmed! Reference: ${res.booking.reference_code}`);
      await loadDashboard();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not confirm hold."));
      await loadDashboard();
    } finally {
      setBusyHoldId(null);
    }
  };

  const handleCancelHold = async (holdId) => {
    setBusyHoldId(holdId);
    try {
      await holdService.cancel(holdId);
      toast.info("Hold cancelled and seats returned to inventory.");
      await loadDashboard();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not cancel hold."));
    } finally {
      setBusyHoldId(null);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading your dashboard..." />;
  }

  const activeHolds = holds.filter((h) => h.status === "active");
  const confirmedBookings = bookings.filter((b) => b.status === "confirmed");

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Welcome back, {user?.full_name}</h1>
          <p className="mt-1 text-sm text-slate-600">
            Track your active seat holds, confirmed tickets, and upcoming events.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to="/bookings"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-slate-50 transition"
          >
            All Bookings
          </Link>
          <Link
            to="/events"
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 transition"
          >
            Explore Events
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Confirmed Bookings
            </p>
            <Ticket className="h-5 w-5 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{confirmedBookings.length}</p>
          <p className="mt-1 text-xs text-slate-500">{bookings.length} total historical bookings</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Active Seat Holds
            </p>
            <Clock className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{activeHolds.length}</p>
          <p className="mt-1 text-xs text-slate-500">Confirm before the countdown expires</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Upcoming Events
            </p>
            <CalendarDays className="h-5 w-5 text-brand-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{upcomingEvents.length}</p>
          <p className="mt-1 text-xs text-slate-500">Live availability across open venues</p>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        {/* Active Holds */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-navy-900">Active Holds</h2>
            <Link to="/bookings" className="text-xs font-semibold text-brand-600 hover:underline">
              Manage holds
            </Link>
          </div>

          <div className="mt-4 space-y-3">
            {activeHolds.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="No active holds"
                description="Hold seats on any event page to lock inventory for 120 seconds."
                actionLabel="Browse Events"
                actionTo="/events"
              />
            ) : (
              activeHolds.map((hold) => (
                <div
                  key={hold.id}
                  className="rounded-xl border border-amber-200 bg-amber-50/40 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link
                        to={`/events/${hold.event_id}`}
                        className="font-semibold text-navy-900 hover:text-brand-600"
                      >
                        {hold.event_name}
                      </Link>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {hold.quantity} {hold.quantity === 1 ? "seat" : "seats"} • {hold.event_location}
                      </p>
                    </div>
                    <HoldCountdownBadge expiresAt={hold.expires_at} onExpire={loadDashboard} />
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyHoldId === hold.id}
                      onClick={() => handleConfirmHold(hold.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {busyHoldId === hold.id ? "Processing..." : "Confirm Booking"}
                    </button>
                    <button
                      type="button"
                      disabled={busyHoldId === hold.id}
                      onClick={() => handleCancelHold(hold.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Release Hold
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Recently Booked Events */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-navy-900">Recent Bookings</h2>
            <Link to="/bookings" className="text-xs font-semibold text-brand-600 hover:underline">
              View history
            </Link>
          </div>

          <div className="mt-4 space-y-3">
            {bookings.length === 0 ? (
              <EmptyState
                icon={Ticket}
                title="No bookings yet"
                description="Once you confirm a hold, your booking reference ID will appear here."
                actionLabel="Find an Event"
                actionTo="/events"
              />
            ) : (
              bookings.slice(0, 4).map((booking) => (
                <div
                  key={booking.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-brand-700">
                        {booking.reference_code}
                      </span>
                      <StatusBadge status={booking.status} />
                    </div>
                    <p className="mt-1 text-sm font-semibold text-navy-900">{booking.event_name}</p>
                    <p className="text-xs text-slate-500">
                      {booking.quantity} {booking.quantity === 1 ? "seat" : "seats"} •{" "}
                      {formatEventDate(booking.event_date)}
                    </p>
                  </div>
                  <Link
                    to={`/events/${booking.event_id}`}
                    className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Event
                  </Link>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Upcoming Events Strip */}
      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-navy-900">Upcoming Events Open for Booking</h2>
          <Link to="/events" className="text-xs font-semibold text-brand-600 hover:underline">
            See all events
          </Link>
        </div>
        {upcomingEvents.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No upcoming events right now.</p>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {upcomingEvents.map((ev) => (
              <Link
                key={ev.id}
                to={`/events/${ev.id}`}
                className="rounded-xl border border-slate-200 p-4 hover:border-brand-300 hover:bg-brand-50/20 transition"
              >
                <p className="text-sm font-bold text-navy-900 line-clamp-1">{ev.name}</p>
                <p className="mt-1 text-xs text-slate-500 truncate">{ev.location}</p>
                <p className="mt-2 text-xs font-semibold text-emerald-700">
                  {ev.remaining_seats} / {ev.capacity} seats left
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
