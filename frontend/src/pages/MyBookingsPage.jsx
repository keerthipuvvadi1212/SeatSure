import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  QrCode,
  RefreshCw,
  Ticket,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { bookingService } from "../services/bookingService";
import { holdService } from "../services/holdService";
import { reservationService } from "../services/reservationService";
import { innovationService } from "../services/innovationService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate, generateIdempotencyKey } from "../utils/formatters";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";
import HoldCountdownBadge from "../components/HoldCountdownBadge";
import { ModalShell, PageTransition } from "../components/MotionPrimitives";

export default function MyBookingsPage() {
  const toast = useToast();
  const [holds, setHolds] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [waitlist, setWaitlist] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [busyId, setBusyId] = useState(null);
  const [idemKeys, setIdemKeys] = useState({});

  // QR Check-In Pass Modal
  const [qrItem, setQrItem] = useState(null);

  // Reschedule Modal
  const [reschedItem, setReschedItem] = useState(null);
  const [newStart, setNewStart] = useState("");
  const [newDuration, setNewDuration] = useState(60);

  const loadData = useCallback(async () => {
    try {
      const [rHolds, rList, eHolds, eBookings, wl, grps] = await Promise.all([
        reservationService.listHolds(),
        reservationService.listMy(),
        holdService.list(),
        bookingService.listMy(),
        innovationService.listMyWaitlist().catch(() => []),
        innovationService.listMyGroups().catch(() => []),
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
      setWaitlist(wl || []);
      setGroups(grps || []);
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

  const openRescheduleModal = (item) => {
    setReschedItem(item);
    const base = item.slot_start ? new Date(item.slot_start) : new Date(Date.now() + 2 * 3600 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    setNewStart(
      `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(
        base.getHours()
      )}:${pad(base.getMinutes())}`
    );
    setNewDuration(60);
  };

  const handleRescheduleSubmit = async (e) => {
    e.preventDefault();
    if (!reschedItem) return;
    setBusyId(reschedItem.id);
    try {
      await innovationService.rescheduleReservation(reschedItem.id, {
        slot_start: new Date(newStart).toISOString(),
        duration_minutes: Number(newDuration),
      });
      toast.success("Reservation rescheduled cleanly! Original slot released.");
      setReschedItem(null);
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Rescheduling unavailable for that slot; original reservation preserved."));
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimWaitlist = async (entry) => {
    setBusyId(entry.id);
    try {
      await innovationService.claimWaitlist(entry.id, {});
      toast.success("Waitlist offer converted to active 120s hold!");
      setActiveTab("active_holds");
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not claim waitlist offer."));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelWaitlist = async (entryId) => {
    setBusyId(entryId);
    try {
      await innovationService.cancelWaitlist(entryId);
      toast.info("Removed from waitlist.");
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to leave waitlist."));
    } finally {
      setBusyId(null);
    }
  };

  const handleGroupAction = async (groupId, action) => {
    setBusyId(groupId);
    try {
      if (action === "accept" || action === "decline") {
        await innovationService.respondGroup(groupId, action === "accept" ? "confirmed" : "declined");
        toast.success(`Response recorded (${action}).`);
      } else if (action === "confirm") {
        await innovationService.confirmGroup(groupId, generateIdempotencyKey());
        toast.success("Group reservation confirmed!");
      } else if (action === "cancel") {
        await innovationService.cancelGroup(groupId);
        toast.info("Group reservation cancelled.");
      }
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Group action failed."));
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
    { key: "waitlist", label: `Waitlist (${waitlist.length})` },
    { key: "groups", label: `Groups (${groups.length})` },
    { key: "cancelled", label: `Cancelled (${cancelledBookings.length + cancelledHolds.length})` },
    { key: "expired", label: `Expired (${expiredHolds.length})` },
  ];

  const showActiveHolds = activeTab === "all" || activeTab === "active_holds";
  const showConfirmed = activeTab === "all" || activeTab === "confirmed";
  const showCancelled = activeTab === "all" || activeTab === "cancelled";
  const showExpired = activeTab === "all" || activeTab === "expired";

  return (
    <PageTransition className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">My Reservations & Passes</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage timed holds, QR check-in passes, flexible rescheduling, waitlists, and group cohorts.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-navy-900 shadow-sm hover:bg-indigo-50"
        >
          <RefreshCw className="h-4 w-4 text-indigo-600" />
          Sync Status
        </button>
      </div>

      <div className="no-scrollbar mt-6 flex gap-2 overflow-x-auto border-b border-indigo-100 pb-3 sm:flex-wrap sm:overflow-visible">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`min-h-[40px] shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === tab.key
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-indigo-50/50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "waitlist" ? (
        <section className="mt-8 space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-navy-900">
            <Bell className="h-5 w-5 text-indigo-600" /> Smart Waitlist Queue
          </h2>
          {waitlist.length === 0 ? (
            <EmptyState
              icon={Bell}
              title="No active waitlist entries"
              description="Join the Smart Waitlist on any resource page to receive automatic release alerts."
              actionLabel="Browse Resources"
              actionTo="/resources"
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {waitlist.map((w) => (
                <div key={w.id} className="glass-card rounded-2xl p-5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold uppercase text-indigo-700">
                      {w.status}
                    </span>
                    <span className="text-xs text-slate-500">Qty {w.requested_quantity}</span>
                  </div>
                  <p className="mt-2 font-bold text-navy-900">{w.resource_title || w.resource_id}</p>
                  {w.expires_at && (
                    <p className="mt-1 text-xs text-amber-700">
                      Offer expires: {formatEventDate(w.expires_at)}
                    </p>
                  )}
                  <div className="mt-4 flex gap-2">
                    {w.status === "offered" && (
                      <button
                        type="button"
                        disabled={busyId === w.id}
                        onClick={() => handleClaimWaitlist(w)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        Claim Offer Now
                      </button>
                    )}
                    {["waiting", "offered"].includes(w.status) && (
                      <button
                        type="button"
                        disabled={busyId === w.id}
                        onClick={() => handleCancelWaitlist(w.id)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        Leave Queue
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : activeTab === "groups" ? (
        <section className="mt-8 space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-navy-900">
            <Users className="h-5 w-5 text-violet-600" /> Group Reservations
          </h2>
          {groups.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No group bookings yet"
              description="Open any resource page and click 'Group Booking' to coordinate participants together."
              actionLabel="Browse Resources"
              actionTo="/resources"
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {groups.map((g) => (
                <div key={g.id} className="glass-card rounded-2xl p-5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-bold uppercase text-violet-700">
                      {g.status}
                    </span>
                    <span className="text-xs font-semibold text-slate-600">{g.total_seats} seats</span>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-navy-900">{g.group_name}</h3>
                  <p className="text-xs text-slate-500">{g.resource_title}</p>
                  <div className="mt-3 space-y-1">
                    {(g.participants || []).map((p) => (
                      <div key={p.id} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">{p.email}</span>
                        <span className="font-semibold capitalize text-indigo-700">{p.status}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    {g.status === "forming" && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === g.id}
                          onClick={() => handleGroupAction(g.id, "accept")}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Confirm My Spot
                        </button>
                        <button
                          type="button"
                          disabled={busyId === g.id}
                          onClick={() => handleGroupAction(g.id, "confirm")}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Finalize Group
                        </button>
                        <button
                          type="button"
                          disabled={busyId === g.id}
                          onClick={() => handleGroupAction(g.id, "cancel")}
                          className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : holds.length === 0 && bookings.length === 0 ? (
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
                      <div key={hold.id} className="glass-card rounded-2xl border-amber-200 p-5 shadow-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                              {hold.domain_name || "Event Booking"}
                            </span>
                            <Link to={targetPath} className="block text-base font-bold text-navy-900 hover:text-indigo-600">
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
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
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
                    <div key={item.id} className="glass-card rounded-2xl p-5 shadow-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">
                          {item.reference_code}
                        </span>
                        <StatusBadge status={item.status} />
                        {item.approval_status && item.approval_status !== "not_required" && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-amber-800">
                            {item.approval_status.replace(/_/g, " ")}
                          </span>
                        )}
                        {item.checked_in_at && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            Checked In
                          </span>
                        )}
                        {item.maintenance_affected && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                            Maintenance Alert
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-base font-bold text-navy-900">
                        {item.resource_title || item.event_name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {item.resource_location || item.event_location}
                        {item.unit_code ? ` • Unit ${item.unit_code}` : ""}
                        {item.seat_labels?.length ? ` • Seats: ${item.seat_labels.join(", ")}` : ""}
                        {item.slot_start
                          ? ` • ${formatEventDate(item.slot_start)}`
                          : item.event_date
                          ? ` • ${formatEventDate(item.event_date)}`
                          : ""}
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <span className="text-sm font-semibold text-navy-900">Qty {item.quantity}</span>
                        <div className="flex flex-wrap gap-2">
                          {item.checkin_token && (
                            <button
                              type="button"
                              onClick={() => setQrItem(item)}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                              QR Pass
                            </button>
                          )}
                          {item._source === "resource" && item.slot_start && (
                            <button
                              type="button"
                              onClick={() => openRescheduleModal(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <CalendarClock className="h-3.5 w-3.5" />
                              Reschedule
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleCancelReservation(item)}
                            className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                          >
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

          {showCancelled && (
            <section>
              <h2 className="text-lg font-bold text-navy-900">Cancelled</h2>
              {cancelledBookings.length === 0 && cancelledHolds.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No cancelled reservations or holds.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {[...cancelledBookings, ...cancelledHolds].map((c) => (
                    <div key={c.id} className="glass-card flex items-center justify-between rounded-xl p-4 text-sm">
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
                    <div key={h.id} className="glass-card flex items-center justify-between rounded-xl border-rose-100 p-4 text-sm">
                      <div>
                        <StatusBadge status="expired" />
                        <p className="mt-1 font-semibold text-navy-900">{h.resource_title || h.event_name}</p>
                        <p className="text-xs text-slate-500">Expired at {formatEventDate(h.expires_at)}</p>
                      </div>
                      <Link
                        to={h._source === "legacy_event" ? `/events/${h.event_id}` : `/resources/${h.resource_id}`}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900"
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

      {/* QR Smart Check-In Pass Modal */}
      <ModalShell isOpen={Boolean(qrItem)} onClose={() => setQrItem(null)} maxWidth="max-w-sm">
        {qrItem && (
          <div className="w-full rounded-2xl border border-indigo-200 bg-white/95 p-5 text-center shadow-2xl backdrop-blur-xl sm:p-6">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                SeatSure Smart Pass
              </span>
              <button
                type="button"
                onClick={() => setQrItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <h3 className="mt-2 text-lg font-bold text-navy-900">
              {qrItem.resource_title || qrItem.event_name}
            </h3>
            <p className="text-xs font-mono font-semibold text-indigo-700">{qrItem.reference_code}</p>

            <div className="mx-auto my-5 inline-flex rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
              <QRCodeSVG value={qrItem.checkin_token} size={180} level="M" />
            </div>

            <p className="break-all rounded-lg bg-slate-50 p-2 font-mono text-[10px] text-slate-500">
              Token: {qrItem.checkin_token}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Present this QR code to the provider for single-use cryptographic check-in verification.
            </p>
          </div>
        )}
      </ModalShell>

      {/* Reschedule Modal */}
      <ModalShell isOpen={Boolean(reschedItem)} onClose={() => setReschedItem(null)} maxWidth="max-w-md">
        {reschedItem && (
          <div className="w-full rounded-2xl border border-indigo-100 bg-white/95 p-5 shadow-2xl backdrop-blur-xl sm:p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-navy-900">Reschedule Reservation</h3>
              <button
                type="button"
                onClick={() => setReschedItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              If the requested slot conflicts or is full, your original confirmed reservation remains untouched.
            </p>
            <form onSubmit={handleRescheduleSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-navy-900">New Start Time</label>
                <input
                  type="datetime-local"
                  required
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">Duration (Minutes)</label>
                <input
                  type="number"
                  min={15}
                  step={15}
                  required
                  value={newDuration}
                  onChange={(e) => setNewDuration(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === reschedItem.id}
                className="btn-futuristic w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 text-sm font-semibold text-white hover:from-indigo-700 hover:to-violet-700"
              >
                {busyId === reschedItem.id ? "Checking Slot..." : "Confirm Reschedule"}
              </button>
            </form>
          </div>
        )}
      </ModalShell>
    </PageTransition>
  );
}
