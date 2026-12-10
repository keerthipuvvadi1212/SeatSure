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
  Cpu,
} from "lucide-react";
import { domainService } from "../services/domainService";
import { resourceService } from "../services/resourceService";
import { useAuth } from "../context/AuthContext";
import { getDomainMeta } from "../utils/domainMeta";
import ResourceCard from "../components/ResourceCard";
import AmbientBackground from "../components/AmbientBackground";
import DomainFilmstripCarousel from "../components/DomainFilmstripCarousel";
import {
  AnimatedNumber,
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
      {/* Futuristic Immersive Hero */}
      <section className="relative overflow-hidden bg-hero-navy text-white">
        <AmbientBackground variant="hero" />

        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <FadeSlideUp className="lg:col-span-7">
              <div className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-3.5 py-1.5 text-[11px] font-semibold text-indigo-100 backdrop-blur-md sm:text-xs">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>Universal Multi-Domain Reservation Platform • ACID Enforced</span>
              </div>

              <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08]">
                Reserve events, GPUs, EV chargers, labs &amp; docks with{" "}
                <span className="bg-gradient-to-r from-indigo-300 via-sky-300 to-violet-300 bg-clip-text text-transparent">
                  zero overselling
                </span>
                .
              </h1>

              <p className="mt-5 max-w-2xl text-base leading-relaxed text-indigo-100/85 sm:text-lg">
                One transactional PostgreSQL reservation engine across six real-world domains—combining
                row locks, 120-second holds, idempotent confirmations, interactive resource maps,
                smart waitlists, and QR check-in.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3.5">
                <Link
                  to="/domains"
                  className="btn-futuristic inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 via-brand-600 to-violet-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/60 hover:from-indigo-400 hover:to-violet-500"
                >
                  Explore 6 Domains
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/resources"
                  className="btn-futuristic inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur-md hover:bg-white/15"
                >
                  Search Live Inventory
                </Link>
                {!isAuthenticated ? (
                  <Link
                    to="/register"
                    className="inline-flex min-h-[44px] items-center justify-center px-3 py-2 text-sm font-semibold text-indigo-200 hover:text-white transition"
                  >
                    Create free account →
                  </Link>
                ) : (
                  <Link
                    to={dashboardTarget}
                    className="inline-flex min-h-[44px] items-center justify-center px-3 py-2 text-sm font-semibold text-emerald-300 hover:text-emerald-200 transition"
                  >
                    Open Console →
                  </Link>
                )}
              </div>

              {/* Real platform stats bar */}
              <div className="mt-10 grid max-w-xl grid-cols-3 gap-3 border-t border-white/10 pt-6 sm:gap-4">
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 backdrop-blur-sm">
                  <p className="text-xl font-extrabold text-white sm:text-2xl">
                    <AnimatedNumber value={domains.length || 6} />
                  </p>
                  <p className="mt-0.5 text-[11px] text-indigo-200 sm:text-xs">Active Domain Modules</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 backdrop-blur-sm">
                  <p className="text-xl font-extrabold text-white sm:text-2xl">
                    <AnimatedNumber value={totalActiveResources} />
                  </p>
                  <p className="mt-0.5 text-[11px] text-indigo-200 sm:text-xs">Published Resources</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 backdrop-blur-sm">
                  <p className="text-xl font-extrabold text-emerald-300 sm:text-2xl">120s</p>
                  <p className="mt-0.5 text-[11px] text-indigo-200 sm:text-xs">Atomic Hold Window</p>
                </div>
              </div>
            </FadeSlideUp>

            <FadeSlideUp delay={0.1} className="lg:col-span-5">
              <div className="glow-border-card glass-dark rounded-2xl p-5 shadow-2xl sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                      <Cpu className="h-3.5 w-3.5 text-sky-300" />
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
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/25">
                      <Lock className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-white">4 Specialized Allocation Models</dt>
                      <dd className="text-xs leading-relaxed text-indigo-100/75">
                        Seat maps, multi-metric GPU compute pools, unique unit time-slots, and warehouse dock windows.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/25">
                      <Clock className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-white">120s Timed Hold &amp; Auto-Expiry</dt>
                      <dd className="text-xs leading-relaxed text-indigo-100/75">
                        Lazy + background sweeper expiration restores unconfirmed capacity and frees time slots once.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/25">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-white">Database-Enforced Idempotency</dt>
                      <dd className="text-xs leading-relaxed text-indigo-100/75">
                        Unique idempotency constraints guarantee retries return the original reservation with zero duplicates.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300 ring-1 ring-violet-400/25">
                      <QrCode className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-white">Waitlists, Groups &amp; QR Check-In</dt>
                      <dd className="text-xs leading-relaxed text-indigo-100/75">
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

      {/* ThreeUI-Inspired Horizontal Filmstrip Showcase */}
      <DomainFilmstripCarousel domains={domains} />

      {/* 6 Domain Cards Directory */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <FadeSlideUp className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
              Domain Modules
            </span>
            <h2 className="mt-1 text-2xl font-bold text-navy-900 sm:text-3xl">
              Six Specialized Reservation Workflows
            </h2>
          </div>
          <Link to="/domains" className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-800 transition">
            Explore all domains <ArrowRight className="h-4 w-4" />
          </Link>
        </FadeSlideUp>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {domains.map((dom) => {
            const meta = getDomainMeta(dom.slug);
            const Icon = meta.icon;
            return (
              <HoverLiftCard key={dom.id} tilt>
                <Link
                  to={`/resources?domain=${dom.slug}`}
                  className="glow-border-card glass-card group block h-full rounded-2xl p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-glass-hover"
                >
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${meta.badgeClass}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                      {dom.active_resource_count} active
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-bold text-navy-900 group-hover:text-indigo-700 transition">
                    {dom.name}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 line-clamp-2">{dom.description}</p>
                </Link>
              </HoverLiftCard>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section className="border-y border-indigo-100/80 bg-white/65 py-12 backdrop-blur-md sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <FadeSlideUp className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
              How SeatSure Works
            </span>
            <h2 className="mt-1 text-2xl font-bold text-navy-900 sm:text-3xl">
              Built for High-Contention Fairness
            </h2>
          </FadeSlideUp>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            <HoverLiftCard>
              <div className="glass-card h-full rounded-2xl p-5 shadow-sm">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 font-bold text-indigo-700">
                  1
                </div>
                <h3 className="mt-3 flex items-center gap-2 text-sm font-bold text-navy-900">
                  <Layers className="h-4 w-4 text-indigo-600" />
                  Discover &amp; Select Interactively
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  Choose seats from venue row maps, pick GPU nodes, lock EV ports, reserve lab benches, or schedule loading docks.
                </p>
              </div>
            </HoverLiftCard>
            <HoverLiftCard>
              <div className="glass-card h-full rounded-2xl p-5 shadow-sm">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-100 font-bold text-violet-700">
                  2
                </div>
                <h3 className="mt-3 flex items-center gap-2 text-sm font-bold text-navy-900">
                  <Clock className="h-4 w-4 text-violet-600" />
                  Atomic 120-Second Hold
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  PostgreSQL row locks expire stale holds inside the transaction, validate availability, and decrement remaining capacity atomically.
                </p>
              </div>
            </HoverLiftCard>
            <HoverLiftCard>
              <div className="glass-card h-full rounded-2xl p-5 shadow-sm">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 font-bold text-emerald-700">
                  3
                </div>
                <h3 className="mt-3 flex items-center gap-2 text-sm font-bold text-navy-900">
                  <Activity className="h-4 w-4 text-emerald-600" />
                  Idempotent Confirm &amp; QR Check-In
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  Confirm safely with an idempotency key, receive a cryptographic QR pass, reschedule flexibly, or release back to the waitlist.
                </p>
              </div>
            </HoverLiftCard>
          </div>
        </div>
      </section>

      {/* Featured Resources */}
      <section className="py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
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
