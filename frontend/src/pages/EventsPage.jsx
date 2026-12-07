import { useCallback, useEffect, useState } from "react";
import { Search, RefreshCw, CalendarDays, MapPin } from "lucide-react";
import { eventService } from "../services/eventService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";
import EventCard from "../components/EventCard";
import LoadingSpinner from "../components/LoadingSpinner";
import EmptyState from "../components/EmptyState";

export default function EventsPage() {
  const toast = useToast();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [availability, setAvailability] = useState("all");
  const [upcomingOnly, setUpcomingOnly] = useState(true);

  const fetchEvents = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const params = {};
        if (search.trim()) params.search = search.trim();
        if (locationFilter.trim()) params.location = locationFilter.trim();
        if (availability !== "all") params.availability = availability;
        if (upcomingOnly) params.upcoming = "true";

        const items = await eventService.list(params);
        setEvents(items);
      } catch (err) {
        toast.error(extractErrorMessage(err, "Failed to load events."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [search, locationFilter, availability, upcomingOnly, toast]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchEvents(false);
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchEvents]);

  // Real-time availability refresh every 15 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      fetchEvents(true);
    }, 15000);
    return () => clearInterval(interval);
  }, [fetchEvents]);

  const clearFilters = () => {
    setSearch("");
    setLocationFilter("");
    setAvailability("all");
    setUpcomingOnly(true);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">Explore Events</h1>
          <p className="mt-1 text-sm text-slate-600">
            Live seat inventory updated automatically as holds expire or bookings confirm.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchEvents(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-navy-900 shadow-sm hover:bg-slate-50 disabled:opacity-60 transition"
        >
          <RefreshCw className={`h-4 w-4 text-brand-600 ${refreshing ? "animate-spin" : ""}`} />
          {refreshing ? "Refreshing..." : "Refresh Availability"}
        </button>
      </div>

      {/* Filters Bar */}
      <div className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-12">
        <div className="relative md:col-span-4">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event name or description..."
            className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm text-navy-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>

        <div className="relative md:col-span-3">
          <MapPin className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            placeholder="Filter by city or venue..."
            className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm text-navy-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>

        <div className="md:col-span-3">
          <select
            value={availability}
            onChange={(e) => setAvailability(e.target.value)}
            aria-label="Filter by seat availability"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-navy-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          >
            <option value="all">All Seat Statuses</option>
            <option value="available">Available Seats Only</option>
            <option value="sold_out">Sold Out Only</option>
          </select>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-navy-900 md:col-span-2">
          <input
            type="checkbox"
            checked={upcomingOnly}
            onChange={(e) => setUpcomingOnly(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          <span>Upcoming</span>
        </label>
      </div>

      {/* Results */}
      <div className="mt-8">
        {loading ? (
          <LoadingSpinner label="Fetching live events..." />
        ) : events.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No matching events found"
            description="Try clearing your search filters or unchecking 'Upcoming' to view all events."
            actionLabel="Reset Filters"
            onAction={clearFilters}
          />
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {events.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
