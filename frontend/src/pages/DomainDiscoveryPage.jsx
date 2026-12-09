import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Clock, ShieldCheck } from "lucide-react";
import { domainService } from "../services/domainService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";
import { getDomainMeta } from "../utils/domainMeta";
import {
  FadeSlideUp,
  HoverLiftCard,
  PageTransition,
  SkeletonGrid,
} from "../components/MotionPrimitives";

export default function DomainDiscoveryPage() {
  const toast = useToast();
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    domainService
      .list()
      .then(setDomains)
      .catch((err) => toast.error(extractErrorMessage(err, "Failed to load domains.")))
      .finally(() => setLoading(false));
  }, [toast]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <SkeletonGrid count={6} />
      </div>
    );
  }

  return (
    <PageTransition className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <FadeSlideUp className="max-w-3xl">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200/70">
          <ShieldCheck className="h-4 w-4" />
          6 Specialized Domains • 1 Shared Atomic Reservation Engine
        </span>
        <h1 className="mt-3 text-3xl font-extrabold text-navy-900">Explore Reservation Domains</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Each domain enforces its tailored inventory model—interactive seat maps, multi-resource compute
          specs, unique unit time-slots, or warehouse dock schedules—backed by PostgreSQL row locks.
        </p>
      </FadeSlideUp>

      <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {domains.map((dom) => {
          const meta = getDomainMeta(dom.slug);
          const Icon = meta.icon;
          return (
            <HoverLiftCard key={dom.id}>
              <div className="glass-card flex h-full flex-col justify-between rounded-2xl p-6 shadow-sm transition hover:border-indigo-300 hover:shadow-md">
                <div>
                  <div className="flex items-center justify-between">
                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl border ${meta.badgeClass}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                      {dom.active_resource_count} active
                    </span>
                  </div>

                  <h2 className="mt-4 text-xl font-bold text-navy-900">{dom.name}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{dom.description}</p>
                </div>

                <div className="mt-6 border-t border-slate-100 pt-4">
                  <div className="mb-4 flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium text-navy-800">{meta.strategyLabel}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-amber-600" />
                      {dom.default_hold_ttl_seconds}s hold
                    </span>
                  </div>
                  <Link
                    to={`/resources?domain=${dom.slug}`}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-navy-900 to-indigo-900 px-4 py-2.5 text-sm font-semibold text-white hover:from-indigo-700 hover:to-violet-700 transition"
                  >
                    Browse {meta.shortLabel}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </HoverLiftCard>
          );
        })}
      </div>
    </PageTransition>
  );
}
