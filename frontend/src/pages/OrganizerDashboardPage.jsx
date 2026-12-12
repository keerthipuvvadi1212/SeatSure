import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  PlusCircle,
  CalendarDays,
  Users,
  Clock,
  Ticket,
  Pencil,
  Trash2,
  ShieldCheck,
  X,
} from "lucide-react";
import { organizerService } from "../services/organizerService";
import { eventService } from "../services/eventService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate, getEventDisplayStatus, toLocalDateTimeInput } from "../utils/formatters";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";
import StatusBadge from "../components/StatusBadge";

export default function OrganizerDashboardPage() {
  const toast = useToast();
  const [summary, setSummary] = useState(null);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  const [quickForm, setQuickForm] = useState({
    name: "",
    description: "",
    location: "",
    event_date: "",
    capacity: 50,
  });
  const [creating, setCreating] = useState(false);

  const [editingEvent, setEditingEvent] = useState(null);
  const [editForm, setEditForm] = useState({
    name: "",
    description: "",
    location: "",
    event_date: "",
    capacity: 1,
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteTargetEvent, setDeleteTargetEvent] = useState(null);
  const [deleteEventError, setDeleteEventError] = useState("");

  const loadDashboard = useCallback(async () => {
    try {
      const data = await organizerService.getDashboard();
      setSummary(data.summary);
      setEvents(data.events);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to load organizer dashboard."));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleQuickCreate = async (e) => {
    e.preventDefault();
    if (!quickForm.name.trim() || !quickForm.location.trim() || !quickForm.event_date) {
      toast.error("Please complete all event fields.");
      return;
    }
    const parsedCap = Number(quickForm.capacity);
    if (!Number.isInteger(parsedCap) || parsedCap <= 0) {
      toast.error("Capacity must be a positive whole number.");
      return;
    }

    setCreating(true);
    try {
      await eventService.create({
        name: quickForm.name.trim(),
        description: quickForm.description.trim() || `${quickForm.name.trim()} at ${quickForm.location.trim()}`,
        location: quickForm.location.trim(),
        event_date: new Date(quickForm.event_date).toISOString(),
        capacity: parsedCap,
      });
      toast.success("Event published!");
      setQuickForm({ name: "", description: "", location: "", event_date: "", capacity: 50 });
      await loadDashboard();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to create event."));
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (ev) => {
    setEditingEvent(ev);
    setEditForm({
      name: ev.name,
      description: ev.description,
      location: ev.location,
      event_date: toLocalDateTimeInput(ev.event_date),
      capacity: ev.capacity,
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingEvent) return;
    setSavingEdit(true);
    try {
      await eventService.update(editingEvent.id, {
        name: editForm.name.trim(),
        description: editForm.description.trim(),
        location: editForm.location.trim(),
        event_date: new Date(editForm.event_date).toISOString(),
        capacity: Number(editForm.capacity),
      });
      toast.success("Event updated successfully.");
      setEditingEvent(null);
      await loadDashboard();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Failed to update event."));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTargetEvent || deletingId) return;
    setDeletingId(deleteTargetEvent.id);
    setDeleteEventError("");
    try {
      await eventService.remove(deleteTargetEvent.id);
      const removedId = deleteTargetEvent.id;
      const removedName = deleteTargetEvent.name;
      setEvents((prev) => prev.filter((item) => item.id !== removedId));
      setDeleteTargetEvent(null);
      toast.success(`Event "${removedName}" deleted.`);
      await loadDashboard();
    } catch (err) {
      const msg = extractErrorMessage(err, "Cannot delete event.");
      setDeleteEventError(msg);
      toast.error(msg);
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading organizer console..." />;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">Organizer Dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create events, monitor real-time seat inventory, and inspect booking statistics.
          </p>
        </div>
        <Link
          to="/organizer/events/new"
          className="inline-flex items-center gap-2 self-start rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 transition"
        >
          <PlusCircle className="h-4 w-4" />
          Full Create Event Page
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Total Events</span>
            <CalendarDays className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">{summary?.total_events ?? 0}</p>
          <p className="mt-1 text-xs text-slate-500">{summary?.upcoming_events ?? 0} upcoming</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Available Seats</span>
            <Users className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-emerald-700">
            {summary?.total_remaining_seats ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">of {summary?.total_capacity ?? 0} total capacity</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Active Holds</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-amber-600">
            {summary?.total_active_holds_seats ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">Seats currently held</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Confirmed Seats</span>
            <Ticket className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-3xl font-extrabold text-navy-900">
            {summary?.total_confirmed_bookings_seats ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary?.total_confirmed_bookings_count ?? 0} confirmed orders
          </p>
        </div>
      </div>

      {/* Quick Create Event Form */}
      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-navy-900">Quick Create Event</h2>
        <form onSubmit={handleQuickCreate} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="text"
            required
            placeholder="Event name"
            value={quickForm.name}
            onChange={(e) => setQuickForm((p) => ({ ...p, name: e.target.value }))}
            className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
          />
          <input
            type="text"
            required
            placeholder="Venue / City"
            value={quickForm.location}
            onChange={(e) => setQuickForm((p) => ({ ...p, location: e.target.value }))}
            className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
          />
          <input
            type="datetime-local"
            required
            value={quickForm.event_date}
            onChange={(e) => setQuickForm((p) => ({ ...p, event_date: e.target.value }))}
            className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
          />
          <input
            type="number"
            min={1}
            required
            placeholder="Capacity"
            value={quickForm.capacity}
            onChange={(e) => setQuickForm((p) => ({ ...p, capacity: e.target.value }))}
            className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={creating}
            className="rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60 transition"
          >
            {creating ? "Publishing..." : "Publish Event"}
          </button>
          <input
            type="text"
            placeholder="Short description (optional)"
            value={quickForm.description}
            onChange={(e) => setQuickForm((p) => ({ ...p, description: e.target.value }))}
            className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-brand-600 focus:outline-none sm:col-span-2 lg:col-span-5"
          />
        </form>
      </section>

      {/* Managed Events Table */}
      <section className="mt-8">
        <h2 className="text-lg font-bold text-navy-900">Your Events & Live Inventory</h2>
        {events.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={CalendarDays}
              title="No events created yet"
              description="Publish your first event using the form above or the Create Event page."
              actionLabel="Create Event"
              actionTo="/organizer/events/new"
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Event</th>
                  <th className="px-5 py-3.5">Date & Venue</th>
                  <th className="px-5 py-3.5">Capacity</th>
                  <th className="px-5 py-3.5">Held / Confirmed</th>
                  <th className="px-5 py-3.5">Available</th>
                  <th className="px-5 py-3.5">Reconciliation</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/events/${ev.id}`}
                          className="font-bold text-navy-900 hover:text-brand-600"
                        >
                          {ev.name}
                        </Link>
                        <StatusBadge status={getEventDisplayStatus({ ...ev, domain_slug: "event_booking" })} />
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-600">
                      <p>{formatEventDate(ev.event_date)}</p>
                      <p className="text-slate-400">{ev.location}</p>
                    </td>
                    <td className="px-5 py-4 font-semibold text-navy-900">{ev.capacity}</td>
                    <td className="px-5 py-4 text-xs">
                      <span className="font-semibold text-amber-700">{ev.active_holds_seats} held</span>
                      {" • "}
                      <span className="font-semibold text-emerald-700">
                        {ev.confirmed_bookings_seats} confirmed
                      </span>
                    </td>
                    <td className="px-5 py-4 font-bold text-brand-700">{ev.remaining_seats}</td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          ev.reconciled
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {ev.reconciled ? "Synced" : "Mismatch"}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(ev)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                          aria-label={`Edit ${ev.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === ev.id}
                          onClick={() => {
                            setDeleteEventError("");
                            setDeleteTargetEvent(ev);
                          }}
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                          aria-label={`Delete ${ev.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit Event Modal */}
      {editingEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/50 px-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-navy-900">Edit Event</h3>
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-navy-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600">Event Name</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">Description</label>
                <textarea
                  rows={3}
                  required
                  value={editForm.description}
                  onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">Venue / Location</label>
                  <input
                    type="text"
                    required
                    value={editForm.location}
                    onChange={(e) => setEditForm((p) => ({ ...p, location: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editForm.capacity}
                    onChange={(e) => setEditForm((p) => ({ ...p, capacity: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">Date & Time</label>
                <input
                  type="datetime-local"
                  required
                  value={editForm.event_date}
                  onChange={(e) => setEditForm((p) => ({ ...p, event_date: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEvent(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {deleteTargetEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/50 px-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-navy-900">Delete Event</h3>
            <p className="mt-1 text-sm text-slate-600">
              Are you sure you want to delete <strong className="text-navy-900">{deleteTargetEvent.name}</strong>?
            </p>
            {deleteEventError && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                {deleteEventError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setDeleteTargetEvent(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={handleDelete}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deletingId ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
