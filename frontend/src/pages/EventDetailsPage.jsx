import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Calendar,
  MapPin,
  Users,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  Minus,
  Plus,
} from "lucide-react";
import { eventService } from "../services/eventService";
import { holdService } from "../services/holdService";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate, generateIdempotencyKey, getEventDisplayStatus } from "../utils/formatters";
import LoadingSpinner from "../components/LoadingSpinner";
import HoldCountdownBadge from "../components/HoldCountdownBadge";
import StatusBadge from "../components/StatusBadge";
import EventSeatMap from "../components/selectors/EventSeatMap";
import { FadeSlideUp, PageTransition } from "../components/MotionPrimitives";

export default function EventDetailsPage() {
  const { id } = useParams();
  const { isAuthenticated } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [event, setEvent] = useState(null);
  const [seatMap, setSeatMap] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [activeHold, setActiveHold] = useState(null);
  const [holdIdemKey, setHoldIdemKey] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(true);
  const [holding, setHolding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadEventAndHold = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError("");

      try {
        const [detail, mapData] = await Promise.all([
          eventService.getById(id),
          eventService.getSeatMap(id).catch(() => null),
        ]);
        setEvent(detail);
        setSeatMap(mapData);
        setQuantity((prev) => {
          const maxAvail = Math.max(1, detail.remaining_seats || 1);
          return Math.min(prev, maxAvail);
        });

        if (isAuthenticated) {
          const myActiveHolds = await holdService.list("active");
          const matching = myActiveHolds.find((h) => h.event_id === id);
          if (matching) {
            setActiveHold(matching);
            setHoldIdemKey((prevKey) => prevKey || generateIdempotencyKey());
          } else {
            setActiveHold(null);
          }
        }
      } catch (err) {
        setError(extractErrorMessage(err, "Unable to load event details."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id, isAuthenticated]
  );

  useEffect(() => {
    loadEventAndHold(false);
    const interval = setInterval(() => {
      loadEventAndHold(true);
    }, 5000);
    return () => clearInterval(interval);
  }, [loadEventAndHold]);

  const handleSeatSelectionChange = (nextSeats) => {
    setSelectedSeats(nextSeats);
    if (nextSeats.length > 0) {
      setQuantity(nextSeats.length);
    }
  };

  const handleHoldSeats = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate("/login", { state: { from: { pathname: `/events/${id}` } } });
      return;
    }

    const effectiveQty = selectedSeats.length > 0 ? selectedSeats.length : Number(quantity);
    setHolding(true);
    try {
      const createdHold = await holdService.create(id, effectiveQty, selectedSeats);
      setActiveHold(createdHold);
      setSelectedSeats([]);
      setHoldIdemKey(generateIdempotencyKey());
      toast.success(`Held ${createdHold.quantity} seat(s) for 120 seconds!`);
      await loadEventAndHold(true);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to hold seats."));
      await loadEventAndHold(true);
    } finally {
      setHolding(false);
    }
  };

  const handleConfirmHold = async () => {
    if (!activeHold) return;
    setConfirming(true);
    try {
      const key = holdIdemKey || generateIdempotencyKey();
      if (!holdIdemKey) setHoldIdemKey(key);
      const res = await holdService.confirm(activeHold.id, key);
      toast.success(`Booking confirmed! Reference: ${res.booking.reference_code}`);
      navigate("/bookings");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to confirm hold."));
      await loadEventAndHold(true);
    } finally {
      setConfirming(false);
    }
  };

  const handleCancelHold = async () => {
    if (!activeHold) return;
    setCancelling(true);
    try {
      await holdService.cancel(activeHold.id);
      setActiveHold(null);
      setHoldIdemKey("");
      toast.info("Hold cancelled and seats returned to inventory.");
      await loadEventAndHold(true);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to cancel hold."));
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading event details..." />;
  }

  if (error || !event) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <h1 className="text-xl font-bold text-navy-900">Event Unavailable</h1>
        <p className="mt-2 text-sm text-slate-600">{error || "Event not found."}</p>
        <Link
          to="/events"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Events
        </Link>
      </div>
    );
  }

  const available = event.remaining_seats ?? 0;
  const maxSelectable = Math.max(1, available);
  const displayStatus = getEventDisplayStatus({ ...event, domain_slug: "event_booking" });
  const isCompleted = displayStatus === "completed";

  return (
    <PageTransition className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/events"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Events
        </Link>
        <button
          type="button"
          onClick={() => loadEventAndHold(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 shadow-sm hover:bg-indigo-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-indigo-600 ${refreshing ? "animate-spin" : ""}`} />
          Refresh Seats
        </button>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-12">
        {/* Left Column: Event Info + Interactive Seat Map */}
        <div className="space-y-6 lg:col-span-7">
          <FadeSlideUp className="glass-card rounded-2xl p-6 sm:p-8 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={displayStatus} />
              {!isCompleted && (
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    available > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                  }`}
                >
                  {available > 0 ? `${available} seats available` : "Sold Out"}
                </span>
              )}
              {event.organizer_name && (
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
                  Hosted by {event.organizer_name}
                </span>
              )}
            </div>

            <h1 className="mt-4 text-2xl font-extrabold text-navy-900 sm:text-3xl">{event.name}</h1>

            <div className="mt-5 grid gap-3 border-y border-slate-100 py-4 text-sm text-slate-700 sm:grid-cols-2">
              <div className="flex items-center gap-2.5">
                <Calendar className="h-4 w-4 text-indigo-600 shrink-0" />
                <span>{formatEventDate(event.event_date)}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <MapPin className="h-4 w-4 text-indigo-600 shrink-0" />
                <span>{event.location}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Users className="h-4 w-4 text-indigo-600 shrink-0" />
                <span>Total Capacity: {event.capacity} seats</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{event.reconciled ? "Live Inventory Verified" : "Syncing inventory"}</span>
              </div>
            </div>

            <div className="mt-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                About This Event
              </h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                {event.description}
              </p>
            </div>
          </FadeSlideUp>

          {/* Interactive Venue Seat Map */}
          <FadeSlideUp delay={0.05} className="glass-card rounded-2xl p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-navy-900">Interactive Venue Seat Map</h2>
                <p className="text-xs text-slate-500">
                  Filter front, center, corner, last-row, aisle, premium or accessible seats.
                </p>
              </div>
            </div>
            <EventSeatMap
              seatMap={seatMap}
              selectedSeats={selectedSeats}
              onChangeSelectedSeats={handleSeatSelectionChange}
              maxSelectable={Math.min(10, maxSelectable)}
              disabled={isCompleted || available <= 0 || holding}
            />
          </FadeSlideUp>

          {/* Live Inventory Breakdown */}
          <div className="grid grid-cols-3 gap-4">
            <div className="glass-card rounded-2xl p-4 text-center shadow-sm">
              <p className="text-xs font-medium text-slate-500">Available</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-700">{available}</p>
            </div>
            <div className="glass-card rounded-2xl p-4 text-center shadow-sm">
              <p className="text-xs font-medium text-slate-500">Active Holds</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-600">
                {event.active_holds_seats ?? 0}
              </p>
            </div>
            <div className="glass-card rounded-2xl p-4 text-center shadow-sm">
              <p className="text-xs font-medium text-slate-500">Confirmed</p>
              <p className="mt-1 text-2xl font-extrabold text-navy-900">
                {event.confirmed_bookings_seats ?? 0}
              </p>
            </div>
          </div>
        </div>

        {/* Right Column: Hold / Confirm Panel */}
        <div className="lg:col-span-5">
          <div className="sticky top-24 space-y-5">
            {activeHold && (
              <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/85 p-6 shadow-md backdrop-blur">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-navy-900">Your Active Seat Hold</h2>
                  <HoldCountdownBadge
                    expiresAt={activeHold.expires_at}
                    onExpire={() => {
                      toast.error("Your seat hold expired and seats were released.");
                      loadEventAndHold(true);
                    }}
                  />
                </div>
                <p className="mt-2 text-sm text-slate-700">
                  Holding <strong className="font-bold">{activeHold.quantity}</strong>{" "}
                  {activeHold.quantity === 1 ? "seat" : "seats"} exclusively for you.
                  {activeHold.seat_labels?.length ? (
                    <span className="mt-1 block font-mono text-xs font-semibold text-indigo-800">
                      Seats: {activeHold.seat_labels.join(", ")}
                    </span>
                  ) : null}
                </p>
                <div className="mt-4 flex flex-col gap-2.5">
                  <button
                    type="button"
                    disabled={confirming}
                    onClick={handleConfirmHold}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60 transition"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {confirming ? "Confirming..." : "Confirm Booking Now"}
                  </button>
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={handleCancelHold}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition"
                  >
                    <XCircle className="h-4 w-4" />
                    {cancelling ? "Releasing..." : "Cancel Hold"}
                  </button>
                </div>
              </div>
            )}

            <div className="glass-card rounded-2xl p-6 shadow-md">
              <h2 className="text-lg font-bold text-navy-900">Reserve Seats</h2>
              <p className="mt-1 text-xs text-slate-500">
                Seats are held atomically for 120 seconds while you complete confirmation.
              </p>

              <form onSubmit={handleHoldSeats} className="mt-5 space-y-5">
                {selectedSeats.length > 0 ? (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-indigo-900">
                      <span>Selected Seats ({selectedSeats.length})</span>
                      <button
                        type="button"
                        onClick={() => setSelectedSeats([])}
                        className="text-indigo-600 hover:underline"
                      >
                        Clear selection
                      </button>
                    </div>
                    <p className="mt-1 font-mono text-sm font-bold text-navy-900">
                      {selectedSeats.join(", ")}
                    </p>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="seat-qty" className="block text-sm font-medium text-navy-900">
                      Number of Seats
                    </label>
                    <div className="mt-2 flex items-center gap-3">
                      <button
                        type="button"
                        disabled={available <= 0 || quantity <= 1}
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 text-navy-900 hover:bg-slate-100 disabled:opacity-40"
                        aria-label="Decrease seats"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        id="seat-qty"
                        type="number"
                        min={1}
                        max={maxSelectable}
                        value={quantity}
                        disabled={available <= 0}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          if (Number.isNaN(val)) setQuantity(1);
                          else setQuantity(Math.min(maxSelectable, Math.max(1, val)));
                        }}
                        className="w-24 rounded-xl border border-slate-300 py-2 text-center text-base font-bold text-navy-900 focus:border-indigo-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={available <= 0 || quantity >= available}
                        onClick={() => setQuantity((q) => Math.min(available, q + 1))}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 text-navy-900 hover:bg-slate-100 disabled:opacity-40"
                        aria-label="Increase seats"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isCompleted || available <= 0 || holding}
                  className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3 text-sm font-semibold text-white shadow-md hover:from-indigo-700 hover:to-violet-700 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300 transition"
                >
                  {isCompleted
                    ? "Event Completed"
                    : available <= 0
                    ? "Event Sold Out"
                    : holding
                    ? "Locking Seats..."
                    : isAuthenticated
                    ? `Hold ${selectedSeats.length > 0 ? selectedSeats.length : quantity} ${
                        (selectedSeats.length || quantity) === 1 ? "Seat" : "Seats"
                      }`
                    : "Sign In to Hold Seats"}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
