import { Link } from "react-router-dom";
import { Compass, ArrowLeft } from "lucide-react";

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-20 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
        <Compass className="h-8 w-8" />
      </div>
      <p className="mt-5 text-sm font-bold uppercase tracking-wider text-brand-600">404 Error</p>
      <h1 className="mt-2 text-3xl font-extrabold text-navy-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">
        The page or event link you requested does not exist or may have moved.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Go Home
        </Link>
        <Link
          to="/events"
          className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Browse Events
        </Link>
      </div>
    </div>
  );
}
