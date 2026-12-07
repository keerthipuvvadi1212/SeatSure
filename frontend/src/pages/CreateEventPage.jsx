import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarPlus, ArrowLeft, AlertCircle } from "lucide-react";
import { eventService } from "../services/eventService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";

export default function CreateEventPage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: "",
    description: "",
    event_date: "",
    location: "",
    capacity: "100",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (error) setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!form.name.trim()) {
      setError("Event name is required.");
      return;
    }
    if (!form.description.trim()) {
      setError("Event description is required.");
      return;
    }
    if (!form.location.trim()) {
      setError("Venue / location is required.");
      return;
    }
    if (!form.event_date) {
      setError("Event date and time are required.");
      return;
    }
    const parsedDate = new Date(form.event_date);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
      setError("Event date and time must be in the future.");
      return;
    }
    const capacityInt = Number(form.capacity);
    if (!Number.isInteger(capacityInt) || capacityInt <= 0) {
      setError("Capacity must be a positive integer greater than zero.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await eventService.create({
        name: form.name.trim(),
        description: form.description.trim(),
        location: form.location.trim(),
        event_date: parsedDate.toISOString(),
        capacity: capacityInt,
      });
      toast.success(`Event "${created.name}" created with ${created.capacity} seats!`);
      navigate(`/events/${created.id}`);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to create event."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <Link
        to="/organizer"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-navy-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Organizer Console
      </Link>

      <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <CalendarPlus className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-navy-900">Create New Event</h1>
            <p className="text-xs text-slate-500">
              Publish a new event with fixed, concurrency-protected seat capacity
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="ev-name" className="block text-sm font-medium text-navy-900">
              Event Name
            </label>
            <input
              id="ev-name"
              name="name"
              type="text"
              required
              value={form.name}
              onChange={handleChange}
              placeholder="e.g., Cloud Engineering Summit 2027"
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div>
            <label htmlFor="ev-desc" className="block text-sm font-medium text-navy-900">
              Description
            </label>
            <textarea
              id="ev-desc"
              name="description"
              rows={4}
              required
              value={form.description}
              onChange={handleChange}
              placeholder="Describe the agenda, speakers, or seating details..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ev-date" className="block text-sm font-medium text-navy-900">
                Date & Time
              </label>
              <input
                id="ev-date"
                name="event_date"
                type="datetime-local"
                required
                value={form.event_date}
                onChange={handleChange}
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="ev-cap" className="block text-sm font-medium text-navy-900">
                Total Seat Capacity
              </label>
              <input
                id="ev-cap"
                name="capacity"
                type="number"
                min={1}
                required
                value={form.capacity}
                onChange={handleChange}
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ev-loc" className="block text-sm font-medium text-navy-900">
              Venue / Location
            </label>
            <input
              id="ev-loc"
              name="location"
              type="text"
              required
              value={form.location}
              onChange={handleChange}
              placeholder="e.g., Convention Hall B, Hyderabad"
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Link
              to="/organizer"
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60 transition"
            >
              {submitting ? "Publishing..." : "Publish Event"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
