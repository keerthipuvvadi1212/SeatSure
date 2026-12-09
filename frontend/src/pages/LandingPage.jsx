import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  ArrowRight,
  Lock,
  Sparkles,
  QrCode,
  Activity,
  Layers,
} from "lucide-react";
import { domainService } from "../services/domainService";
import { resourceService } from "../services/resourceService";
import { useAuth } from "../context/AuthContext";
import { getDomainMeta } from "../utils/domainMeta";
import ResourceCard from "../components/ResourceCard";
import {
  FadeSlideUp,
  HoverLiftCard,
  PageTransition,
  SkeletonGrid,
} from "../components/MotionPrimitives";

export default function LandingPage() {
  const { isAuthenticated, isAdmin, isProvider } = useAuth();
  const [domains, setDomains] = useState([]);
  const [featuredResources, setFeaturedResources] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([domainService.list(), resourceService.list()])
      .then(([doms, resList]) => {
        if (!active) return;
        setDomains(doms);
        setFeaturedResources(resList.slice(0, 3));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const dashboardTarget = isAdmin ? "/admin" : isProvider ? "/provider" : "/dashboard";
  const totalActiveResources = domains.reduce(
    (sum, dom) => sum + (dom.active_resource_count || 0),
    0
  );

  return (
    <PageTransition>
      {/* Hero with deep navy & indigo radial treatment */}
      <section className="relative overflow-hidden bg-hero-navy text-white">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-violet-500/20 blur-3xl" />

        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <FadeSlideUp className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3.5 py-1 text-xs font-semibold text-indigo-200 backdrop-blur">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Universal Multi-Domain Reservation Platform • ACID Enforced
              </div>
              <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-[3.35rem] lg:leading-[1.08]">
                Reserve events, GPUs, EV chargers, labs & docks with{" "}
                <span className="bg-gradient-to-r from-indigo-300 via-sky-300 to-violet-300 bg-clip-text text-transparent">
                  zero overselling
                </span>
                .
              </h1>
              <p className="mt-5 max-w-2xl text-lg leading-relaxed text-indigo-100/85">
                One transactional PostgreSQL reservation engine across six real-world domains—combining
                row locks, 120-second holds, idempotent confirmations, interactive resource maps,
                smart waitlists, and QR check-in.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  to="/domains"
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-950/50 hover:from-indigo-400 hover:to-violet-400 transition"
                >
                  Explore 6 Domains
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/resources"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-6 py-3.5 text-sm font-semibold text-white backdrop-blur hover:bg-white/15 transition"
                >
                  Search Live Inventory
                </Link>
                {!isAuthenticated ? (
                  <Link
                    to="/register"
                    className="px-3 py-2 text-sm font-semibold text-indigo-200 hover:text-white transition"
                  >
                    Create free account →
                  </Link>
                ) : (
                  <Link
                    to={dashboardTarget}
                    className="px-3 py-2 text-sm font-semibold text-emerald-300 hover:text-emerald-200 transition"
                  >
                    Open Console →
                  </Link>
                )}
              </div>

              {/* Real platform stats bar */}
              <div className="mt-10 grid max-w-xl grid-cols-3 gap-4 border-t border-white/10 pt-6">
                <div>
                  <p className="text-2xl font-extrabold text-white">{domains.length || 6}</p>
                  <p className="text-xs text-indigo-200">Active Domain Modules</p>
                </div>
                <div>
                  <p className="text-2xl font-extrabold text-white">{totalActiveResources}</p>
                  <p className="text-xs text-indigo-200">Published Resources</p>
                </div>
                <div>
                  <p className="text-2xl font-extrabold text-emerald-300">120s</p>
                  <p className="text-xs text-indigo-200">Atomic Hold Window</p>
                </div>
              </div>
            </FadeSlideUp>

            <FadeSlideUp delay={0.08} className="lg:col-span-5">
              <div className="glass-dark rounded-2xl p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                      Shared Engine Lifecycle
                    </p>
                    <p className="mt-0.5 text-base font-bold text-white">
                      G1–G5 Guarantees Everywhere
                    </p>
                  </div>
                  <span className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30">
                    PostgreSQL Locks
                  </span>
                </div>

                <dl className="mt-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300">
                      <Lock className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-white">4 Specialized Allocation Models</dt>
                      <dd className="text-xs text-indigo-100/75">
                        Seat maps, multi-metric GPU compute pools, unique unit time-slots, and warehouse dock windows.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300">
                      <Clock className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-white">120s Timed Hold & Auto-Expiry</dt>
                      <dd className="text-xs text-indigo-100/75">
                        Lazy + background sweeper expiration restores unconfirmed capacity and frees time slots once.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-white">Database-Enforced Idempotency</dt>
                      <dd className="text-xs text-indigo-100/75">
                        Unique idempotency constraints guarantee retries return the original reservation with zero duplicates.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300">
                      <QrCode className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-white">Waitlists, Groups & QR Check-In</dt>
                      <dd className="text-xs text-indigo-100/75">
                        Priority waitlist offers, group cohorts, approval workflows, and cryptographic QR passes.
                      </dd>
                    </div>
                  </div>
                </dl>
              </div>
            </FadeSlideUp>
          </div>
        </div>
      </section>

      {/* 6 Domain Cards */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
              Domain Modules
            </span>
            <h2 className="mt-1 text-2xl font-bold text-navy-900 sm:text-3xl">
              Six Specialized Reservation Workflows
            </h2>
          </div>
          <Link to="/domains" className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600">
            Explore all domains <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {domains.map((dom) => {
            const meta = getDomainMeta(dom.slug);
            const Icon = meta.icon;
            return (
              <HoverLiftCard key={dom.id}>
                <Link
                  to={`/resources?domain=${dom.slug}`}
                  className="glass-card group block h-full rounded-2xl p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md"
                >
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${meta.badgeClass}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                      {dom.active_resource_count} active
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-bold text-navy-900 group-hover:text-indigo-700">
                    {dom.name}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2">{dom.description}</p>
                </Link>
              </HoverLiftCard>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section className="border-y border-indigo-100/80 bg-white/60 py-14 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
              How SeatSure Works
            </span>
            <h2 className="mt-1 text-2xl font-bold text-navy-900 sm:text-3xl">
              Built for High-Contention Fairness
            </h2>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            <div className="glass-card rounded-2xl p-5 shadow-sm">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 font-bold">
                1
              </div>
              <h3 className="mt-3 text-sm font-bold text-navy-900 flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-600" />
                Discover & Select Interactively
              </h3>
              <p className="mt-1.5 text-xs text-slate-600">
                Choose seats from venue row maps, pick GPU nodes, lock EV ports, reserve lab benches, or schedule loading docks.
              </p>
            </div>
            <div className="glass-card rounded-2xl p-5 shadow-sm">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-100 text-violet-700 font-bold">
                2
              </div>
              <h3 className="mt-3 text-sm font-bold text-navy-900 flex items-center gap-2">
                <Clock className="h-4 w-4 text-violet-600" />
                Atomic 120-Second Hold
              </h3>
              <p className="mt-1.5 text-xs text-slate-600">
                PostgreSQL row locks expire stale holds inside the transaction, validate availability, and decrement remaining capacity atomically.
              </p>
            </div>
            <div className="glass-card rounded-2xl p-5 shadow-sm">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 font-bold">
                3
              </div>
              <h3 className="mt-3 text-sm font-bold text-navy-900 flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-600" />
                Idempotent Confirm & QR Check-In
              </h3>
              <p className="mt-1.5 text-xs text-slate-600">
                Confirm safely with an idempotency key, receive a cryptographic QR pass, reschedule flexibly, or release back to the waitlist.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Resources */}
      <section className="py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-600">
                <Sparkles className="h-3.5 w-3.5" />
                Live Catalog
              </span>
              <h2 className="mt-1 text-2xl font-bold text-navy-900">Featured Resources</h2>
            </div>
            <Link to="/resources" className="text-sm font-semibold text-indigo-600 hover:underline">
              View directory →
            </Link>
          </div>

          <div className="mt-8">
            {loading ? (
              <SkeletonGrid count={3} />
            ) : featuredResources.length === 0 ? (
              <div className="glass-card rounded-2xl p-8 text-center">
                <p className="text-sm font-semibold text-navy-900">No resources published yet.</p>
                <p className="mt-1 text-xs text-slate-500">
                  Register as a Provider to publish events, GPU clusters, EV stations, labs, parking, or docks.
                </p>
              </div>
            ) : (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {featuredResources.map((r) => (
                  <ResourceCard key={r.id} resource={r} />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </PageTransition>
  );
}
