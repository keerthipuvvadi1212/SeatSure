import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  ArrowRight,
  Lock,
  Sparkles,
} from "lucide-react";
import { domainService } from "../services/domainService";
import { resourceService } from "../services/resourceService";
import { useAuth } from "../context/AuthContext";
import { getDomainMeta } from "../utils/domainMeta";
import ResourceCard from "../components/ResourceCard";
import LoadingSpinner from "../components/LoadingSpinner";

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

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3.5 py-1 text-xs font-semibold text-brand-700">
                <ShieldCheck className="h-4 w-4" />
                Universal Multi-Domain Reservation Platform • ACID Enforced
              </div>
              <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-navy-900 sm:text-5xl lg:text-[3.25rem] lg:leading-[1.1]">
                Reserve events, GPUs, EV chargers, labs & docks with{" "}
                <span className="text-brand-600">zero overselling</span>.
              </h1>
              <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-600">
                One transactional reservation engine across six real-world domains—combining
                PostgreSQL row locking, timed holds, idempotent confirmations, and automatic
                inventory reconciliation.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  to="/domains"
                  className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 transition"
                >
                  Explore 6 Domains
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/resources"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-navy-900 hover:bg-slate-50 transition"
                >
                  Search All Resources
                </Link>
                {!isAuthenticated ? (
                  <Link
                    to="/register"
                    className="px-3 py-2 text-sm font-semibold text-slate-600 hover:text-brand-600 transition"
                  >
                    Sign up free →
                  </Link>
                ) : (
                  <Link
                    to={dashboardTarget}
                    className="px-3 py-2 text-sm font-semibold text-brand-600 hover:text-brand-700 transition"
                  >
                    Open Console →
                  </Link>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Shared Engine Lifecycle
                    </p>
                    <p className="mt-0.5 text-base font-bold text-navy-900">
                      G1–G5 Guarantees Everywhere
                    </p>
                  </div>
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    PostgreSQL Locks
                  </span>
                </div>

                <dl className="mt-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-brand-600">
                      <Lock className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-navy-900">4 Specialized Allocation Models</dt>
                      <dd className="text-xs text-slate-600">
                        Quantity pools, multi-metric GPU compute pools, unique unit time-slots, and warehouse dock windows.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-amber-600">
                      <Clock className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-navy-900">120s Timed Hold & Auto-Expiry</dt>
                      <dd className="text-xs text-slate-600">
                        Lazy + background sweeper expiration restores unconfirmed capacity and frees time slots once.
                      </dd>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-navy-900">Database-Enforced Idempotency</dt>
                      <dd className="text-xs text-slate-600">
                        Unique idempotency constraints guarantee retries return the original reservation with zero duplicates.
                      </dd>
                    </div>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6 Domain Cards */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-brand-600">
              Domain Modules
            </span>
            <h2 className="mt-1 text-2xl font-bold text-navy-900 sm:text-3xl">
              Six Specialized Reservation Workflows
            </h2>
          </div>
          <Link to="/domains" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600">
            Explore all domains <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {domains.map((dom) => {
            const meta = getDomainMeta(dom.slug);
            const Icon = meta.icon;
            return (
              <Link
                key={dom.id}
                to={`/resources?domain=${dom.slug}`}
                className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-300 hover:shadow-md"
              >
                <div className="flex items-center justify-between">
                  <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${meta.badgeClass}`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-semibold text-slate-400">
                    {dom.active_resource_count} active
                  </span>
                </div>
                <h3 className="mt-3 text-base font-bold text-navy-900 group-hover:text-brand-700">
                  {dom.name}
                </h3>
                <p className="mt-1 text-xs text-slate-600 line-clamp-2">{dom.description}</p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Featured Resources */}
      <section className="border-t border-slate-200 bg-white py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-600">
                <Sparkles className="h-3.5 w-3.5" />
                Live Catalog
              </span>
              <h2 className="mt-1 text-2xl font-bold text-navy-900">Featured Resources</h2>
            </div>
            <Link to="/resources" className="text-sm font-semibold text-brand-600 hover:underline">
              View directory →
            </Link>
          </div>

          <div className="mt-8">
            {loading ? (
              <LoadingSpinner label="Loading resources..." />
            ) : featuredResources.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center">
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
    </div>
  );
}
