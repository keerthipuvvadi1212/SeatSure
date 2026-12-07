import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  ArrowRight,
  Lock,
  Sparkles,
  CalendarDays,
} from "lucide-react";
import { eventService } from "../services/eventService";
import { useAuth } from "../context/AuthContext";
import EventCard from "../components/EventCard";
import LoadingSpinner from "../components/LoadingSpinner";

export default function LandingPage() {
  const { isAuthenticated, isOrganizer } = useAuth();
  const [featuredEvents, setFeaturedEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    eventService
      .list({ upcoming: "true" })
      .then((items) => {
        if (active) setFeaturedEvents(items.slice(0, 3));
      })
      .catch(() => {
        if (active) setFeaturedEvents([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div>
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3.5 py-1 text-xs font-semibold text-brand-700">
                <ShieldCheck className="h-4 w-4" />
                Zero-Overselling Guarantee • Row-Locked Seat Reservations
              </div>
              <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-navy-900 sm:text-5xl lg:text-[3.25rem] lg:leading-[1.1]">
                Reserve seats with{" "}
                <span className="text-brand-600">real-time certainty</span>, never double-booked.
              </h1>
              <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-600">
                SeatSure pairs instant 120-second seat holds with PostgreSQL transactional locking and
                idempotent confirmation—so high-demand concerts, workshops, and conferences stay
                100% accurate under heavy concurrent traffic.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  to="/events"
                  className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 transition"
                >
                  Browse Live Events
                  <ArrowRight className="h-4 w-4" />
                </Link>
                {!isAuthenticated ? (
                  <>
                    <Link
                      to="/register"
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-navy-900 hover:bg-slate-50 transition"
                    >
                      Create Free Account
                    </Link>
                    <Link
                      to="/login"
                      className="px-3 py-2 text-sm font-semibold text-slate-600 hover:text-brand-600 transition"
                    >
                      Already registered? Log in
                    </Link>
                  </>
                ) : (
                  <Link
                    to={isOrganizer ? "/organizer" : "/dashboard"}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-navy-900 hover:bg-slate-50 transition"
                  >
                    Go to {isOrganizer ? "Organizer Console" : "My Dashboard"}
                  </Link>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Reservation Safeguards
                    </p>
                    <p className="mt-0.5 text-base font-bold text-navy-900">
                      Built for Concurrent Demand
                    </p>
                  </div>
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    ACID Enforced
                  </span>
                </div>

                <dl className="mt-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200 text-brand-600">
                      <Lock className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-navy-900">Atomic Row Locking</dt>
                      <dd className="text-xs text-slate-600">
                        Two buyers clicking the last seat at the same millisecond serialize cleanly—zero oversells.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200 text-amber-600">
                      <Clock className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-navy-900">120s Timed Seat Holds</dt>
                      <dd className="text-xs text-slate-600">
                        Seats stay locked during checkout and automatically return to inventory when holds expire.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200 text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-navy-900">Idempotent Confirmations</dt>
                      <dd className="text-xs text-slate-600">
                        Network retries never create duplicate bookings—unique keys are enforced in PostgreSQL.
                      </dd>
                    </div>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Events */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-brand-600">
              Live Inventory
            </span>
            <h2 className="mt-1 text-2xl font-bold text-navy-900 sm:text-3xl">Featured Upcoming Events</h2>
          </div>
          <Link
            to="/events"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            View all events
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-8">
          {loading ? (
            <LoadingSpinner label="Loading featured events..." />
          ) : featuredEvents.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <CalendarDays className="mx-auto h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-base font-semibold text-navy-900">No upcoming events published yet</h3>
              <p className="mt-1 text-sm text-slate-500">
                Sign up as an organizer to publish the first event or check back soon.
              </p>
              <Link
                to="/register"
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                Get Started
              </Link>
            </div>
          ) : (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {featuredEvents.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* How Booking Works */}
      <section className="border-t border-slate-200 bg-white py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-600">
              <Sparkles className="h-3.5 w-3.5" />
              How Booking Works
            </span>
            <h2 className="mt-1 text-2xl font-bold text-navy-900 sm:text-3xl">
              Three steps from discovery to confirmed ticket
            </h2>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              {
                step: "01",
                title: "Hold Your Seats",
                desc: "Select 1 to N seats on any open event. SeatSure atomically locks your inventory for 120 seconds.",
              },
              {
                step: "02",
                title: "Confirm Idempotently",
                desc: "Review your hold countdown and confirm once. Retrying a request safely returns the same booking.",
              },
              {
                step: "03",
                title: "Manage Anytime",
                desc: "View your SS-reference code in My Bookings or cancel anytime to return seats back to live inventory.",
              },
            ].map((item) => (
              <div key={item.step} className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-xs font-bold text-white">
                  {item.step}
                </span>
                <h3 className="mt-4 text-lg font-bold text-navy-900">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
