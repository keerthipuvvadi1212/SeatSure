import { Link } from "react-router-dom";
import { Compass, ArrowLeft } from "lucide-react";
import { PageTransition } from "../components/MotionPrimitives";

export default function NotFoundPage() {
  return (
    <PageTransition className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center sm:py-24">
      <div className="glass-card glow-border-card w-full rounded-3xl p-8 sm:p-10">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-50 to-violet-100 text-brand-600 ring-1 ring-indigo-200">
          <Compass className="h-8 w-8" />
        </div>
        <p className="mt-5 text-sm font-bold uppercase tracking-wider text-brand-600">404 Error</p>
        <h1 className="mt-2 text-2xl font-extrabold text-navy-900 sm:text-3xl">Page not found</h1>
        <p className="mt-2 text-sm text-slate-600">
          The page or event link you requested does not exist or may have moved.
        </p>
        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            to="/"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-5 py-2.5 text-sm font-semibold text-navy-900 hover:bg-indigo-50 sm:w-auto"
          >
            <ArrowLeft className="h-4 w-4" />
            Go Home
          </Link>
          <Link
            to="/events"
            className="btn-futuristic inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-gradient-to-r from-brand-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:from-brand-700 hover:to-violet-700 sm:w-auto"
          >
            Browse Events
          </Link>
        </div>
      </div>
    </PageTransition>
  );
}
