import { Calendar, MapPin, Users, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { formatEventDate, getEventDisplayStatus } from "../utils/formatters";
import StatusBadge from "./StatusBadge";

export default function EventCard({ event }) {
  const available = event.available_seats ?? event.remaining_seats ?? 0;
  const capacity = event.capacity || 1;
  const filledRatio = Math.min(100, Math.max(0, Math.round(((capacity - available) / capacity) * 100)));
  const displayStatus = getEventDisplayStatus({ ...event, domain_slug: "event_booking" });
  const isCompleted = displayStatus === "completed";
  const isSoldOut = available <= 0;
  const isLow = available > 0 && available <= Math.max(5, Math.ceil(capacity * 0.15));

  return (
    <article className="glow-border-card glass-card group flex flex-col justify-between rounded-2xl p-5 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-brand-300 hover:shadow-glass-hover">
      <div>
        <div className="flex items-start justify-between gap-3">
          {isCompleted ? (
            <StatusBadge status="completed" />
          ) : (
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                isSoldOut
                  ? "bg-rose-50 text-rose-700"
                  : isLow
                  ? "bg-amber-50 text-amber-800"
                  : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {isSoldOut ? "Sold Out" : isLow ? `${available} seats left` : `${available} available`}
            </span>
          )}
          <span className="text-xs font-medium text-slate-400">Cap: {capacity}</span>
        </div>

        <h3 className="mt-3 text-lg font-bold text-navy-900 group-hover:text-brand-700 transition line-clamp-2">
          {event.name}
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 line-clamp-2">{event.description}</p>

        <div className="mt-4 space-y-2 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400 shrink-0" />
            <span>{formatEventDate(event.event_date)}</span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-slate-400 shrink-0" />
            <span className="truncate">{event.location}</span>
          </div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-slate-400 shrink-0" />
            <span>
              {available} of {capacity} seats open
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all ${
              isCompleted ? "bg-slate-400" : isSoldOut ? "bg-rose-500" : isLow ? "bg-amber-500" : "bg-brand-600"
            }`}
            style={{ width: `${filledRatio}%` }}
          />
        </div>

        <Link
          to={`/events/${event.id}`}
          className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
            isCompleted || isSoldOut
              ? "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              : "bg-navy-900 text-white hover:bg-brand-600"
          }`}
        >
          {isCompleted || isSoldOut ? "View Details" : "Select Seats"}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </article>
  );
}
