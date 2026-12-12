import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, MapPin, RefreshCw, Layers } from "lucide-react";
import { domainService } from "../services/domainService";
import { resourceService } from "../services/resourceService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";
import ResourceCard from "../components/ResourceCard";
import EmptyState from "../components/EmptyState";
import { PageTransition, SkeletonGrid } from "../components/MotionPrimitives";

export default function ResourcesPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [domains, setDomains] = useState([]);
  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedDomain, setSelectedDomain] = useState(searchParams.get("domain") || "");
  const [search, setSearch] = useState(searchParams.get("q") || "");
  const [locationFilter, setLocationFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  useEffect(() => {
    domainService.list().then(setDomains).catch(() => {});
  }, []);

  useEffect(() => {
    const paramDomain = searchParams.get("domain") || "";
    setSelectedDomain(paramDomain);
  }, [searchParams]);

  const fetchResources = useCallback(
    async (silent = false, showRefreshing = silent) => {
      if (showRefreshing) setRefreshing(true);
      else if (!silent) setLoading(true);

      try {
        const params = { status: statusFilter };
        if (selectedDomain) params.domain = selectedDomain;
        if (search.trim()) params.search = search.trim();
        if (locationFilter.trim()) params.location = locationFilter.trim();

        const items = await resourceService.list(params);
        setResources(items.filter((item) => item.status !== "inactive"));
      } catch (err) {
        if (!silent) {
          toast.error(extractErrorMessage(err, "Failed to load resources."));
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedDomain, search, locationFilter, statusFilter, toast]
  );

  useEffect(() => {
    const timer = setTimeout(() => fetchResources(false, false), 180);
    const pollTimer = setInterval(() => fetchResources(true, false), 8000);
    return () => {
      clearTimeout(timer);
      clearInterval(pollTimer);
    };
  }, [fetchResources]);

  const handleDomainSelect = (slug) => {
    setSelectedDomain(slug);
    if (slug) setSearchParams({ domain: slug });
    else setSearchParams({});
  };

  return (
    <PageTransition className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 sm:text-3xl">Resource Directory</h1>
          <p className="mt-1 text-sm text-slate-600">
            Search and filter across events, GPU compute, EV charging, labs, parking, and warehouse docks.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchResources(true)}
          disabled={refreshing}
          className="inline-flex min-h-[42px] items-center gap-2 self-start rounded-xl border border-indigo-200 bg-white/90 px-4 py-2 text-sm font-semibold text-navy-900 shadow-sm backdrop-blur hover:bg-indigo-50/70 transition"
        >
          <RefreshCw className={`h-4 w-4 text-brand-600 ${refreshing ? "animate-spin" : ""}`} />
          Refresh Availability
        </button>
      </div>

      {/* Domain Pills */}
      <div className="no-scrollbar mt-6 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        <button
          type="button"
          onClick={() => handleDomainSelect("")}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
            selectedDomain === ""
              ? "bg-brand-600 text-white shadow-sm"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
          }`}
        >
          All Domains
        </button>
        {domains.map((dom) => (
          <button
            key={dom.id}
            type="button"
            onClick={() => handleDomainSelect(dom.slug)}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              selectedDomain === dom.slug
                ? "bg-brand-600 text-white shadow-sm"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {dom.name} ({dom.active_resource_count})
          </button>
        ))}
      </div>

      {/* Search, Location & Status Filter */}
      <div className="glass-card mt-4 grid gap-3 rounded-2xl p-4 shadow-sm sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, GPU model, equipment, or station..."
            className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm focus:border-brand-600 focus:outline-none"
          />
        </div>
        <div className="relative">
          <MapPin className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            placeholder="Filter by city, campus, or facility..."
            className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3.5 text-sm focus:border-brand-600 focus:outline-none"
          />
        </div>
        <div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by resource status"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-navy-900 focus:border-brand-600 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="completed">Completed Events</option>
          </select>
        </div>
      </div>

      <div className="mt-8">
        {loading ? (
          <SkeletonGrid count={6} />
        ) : resources.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No resources match your filters"
            description="Try selecting another domain or clearing your search query."
            actionLabel="Show All Resources"
            onAction={() => {
              handleDomainSelect("");
              setSearch("");
              setLocationFilter("");
              setStatusFilter("all");
            }}
          />
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {resources.map((res) => (
              <ResourceCard key={res.id} resource={res} />
            ))}
          </div>
        )}
      </div>
    </PageTransition>
  );
}
