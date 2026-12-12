import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Clock, Pause, Play, Sparkles } from "lucide-react";
import { useReducedMotion } from "framer-motion";
import { DOMAIN_META, getDomainMeta } from "../utils/domainMeta";

export const CAROUSEL_DOMAIN_ORDER = [
  "ai_gpu_compute",
  "ev_charging",
  "event_booking",
  "lab_equipment",
  "smart_parking",
  "warehouse_logistics",
];

const DOMAIN_THEME = {
  ai_gpu_compute: {
    code: "01",
    gradient: "from-violet-500/35 via-purple-600/20 to-navy-950",
    ring: "border-violet-400/40 hover:border-violet-300/80",
    glow: "shadow-[0_0_28px_-6px_rgba(139,92,246,0.55)]",
    accentText: "text-violet-300",
    pillBg: "bg-violet-500/20 text-violet-200 border-violet-400/30",
    tagline: "GPU clusters, VRAM, CPU, RAM & priority queues",
  },
  ev_charging: {
    code: "02",
    gradient: "from-emerald-500/30 via-teal-600/20 to-navy-950",
    ring: "border-emerald-400/40 hover:border-emerald-300/80",
    glow: "shadow-[0_0_28px_-6px_rgba(16,185,129,0.5)]",
    accentText: "text-emerald-300",
    pillBg: "bg-emerald-500/20 text-emerald-200 border-emerald-400/30",
    tagline: "Real-time connector ports & overlap-free time slots",
  },
  event_booking: {
    code: "03",
    gradient: "from-indigo-500/35 via-blue-600/20 to-navy-950",
    ring: "border-indigo-400/40 hover:border-indigo-300/80",
    glow: "shadow-[0_0_28px_-6px_rgba(99,102,241,0.55)]",
    accentText: "text-indigo-300",
    pillBg: "bg-indigo-500/20 text-indigo-200 border-indigo-400/30",
    tagline: "Interactive seat maps, zone locks & 120s holds",
  },
  lab_equipment: {
    code: "04",
    gradient: "from-sky-500/35 via-cyan-600/20 to-navy-950",
    ring: "border-sky-400/40 hover:border-sky-300/80",
    glow: "shadow-[0_0_28px_-6px_rgba(56,189,248,0.5)]",
    accentText: "text-sky-300",
    pillBg: "bg-sky-500/20 text-sky-200 border-sky-400/30",
    tagline: "Restricted instruments, lab benches & supervisor sign-off",
  },
  smart_parking: {
    code: "05",
    gradient: "from-amber-500/30 via-orange-600/20 to-navy-950",
    ring: "border-amber-400/40 hover:border-amber-300/80",
    glow: "shadow-[0_0_28px_-6px_rgba(245,158,11,0.48)]",
    accentText: "text-amber-300",
    pillBg: "bg-amber-500/20 text-amber-200 border-amber-400/30",
    tagline: "Vehicle-enforced bays, EV compatibility & entry windows",
  },
  warehouse_logistics: {
    code: "06",
    gradient: "from-blue-500/30 via-indigo-600/20 to-navy-950",
    ring: "border-blue-400/40 hover:border-blue-300/80",
    glow: "shadow-[0_0_28px_-6px_rgba(59,130,246,0.5)]",
    accentText: "text-blue-300",
    pillBg: "bg-blue-500/20 text-blue-200 border-blue-400/30",
    tagline: "Loading dock turnaround slots & freight capacity",
  },
};

export function orderFilmstripDomains(domains = []) {
  const source =
    domains.length > 0
      ? [...domains]
      : Object.values(DOMAIN_META).map((m) => ({
          id: m.slug,
          slug: m.slug,
          name: m.label,
          description: DOMAIN_THEME[m.slug]?.tagline || m.strategyLabel,
          active_resource_count: 0,
          default_hold_ttl_seconds: 120,
        }));

  return source.sort((a, b) => {
    const rankA = CAROUSEL_DOMAIN_ORDER.indexOf(a.slug);
    const rankB = CAROUSEL_DOMAIN_ORDER.indexOf(b.slug);
    const normA = rankA === -1 ? CAROUSEL_DOMAIN_ORDER.length : rankA;
    const normB = rankB === -1 ? CAROUSEL_DOMAIN_ORDER.length : rankB;
    return normA - normB;
  });
}

function FilmstripCard({ dom, frameNumber, isActive, onFocusCard }) {
  const meta = getDomainMeta(dom.slug);
  const Icon = meta.icon;
  const theme = DOMAIN_THEME[dom.slug] || DOMAIN_THEME.event_booking;
  const frameCode = String(frameNumber ?? Number(theme.code || 1)).padStart(2, "0");

  return (
    <Link
      to={`/resources?domain=${dom.slug}`}
      onMouseEnter={() => onFocusCard(dom.slug)}
      onFocus={() => onFocusCard(dom.slug)}
      data-frame-number={frameCode}
      data-domain-slug={dom.slug}
      className={`group relative flex w-[268px] shrink-0 snap-center flex-col justify-between overflow-hidden rounded-2xl border bg-gradient-to-br p-5 text-white transition-all duration-300 sm:w-[295px] md:w-[310px] ${
        theme.gradient
      } ${theme.ring} ${isActive ? `${theme.glow} md:-translate-y-1.5 md:scale-[1.02]` : "opacity-90 hover:opacity-100"}`}
      style={{
        transformStyle: "preserve-3d",
      }}
    >
      {/* Top shine bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />

      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-bold tracking-widest text-white/55">
            FRAME {frameCode}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${theme.pillBg}`}
          >
            {dom.active_resource_count ?? 0} live
          </span>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 backdrop-blur-md transition-transform duration-300 group-hover:scale-110">
            <Icon className={`h-5 w-5 ${theme.accentText}`} />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-white">{dom.name || meta.label}</h3>
            <p className="truncate text-[11px] font-medium text-indigo-200/80">{meta.strategyLabel}</p>
          </div>
        </div>

        <p className="mt-3.5 line-clamp-2 text-xs leading-relaxed text-slate-200/85">
          {dom.description || theme.tagline}
        </p>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-3.5 text-xs">
        <span className="inline-flex items-center gap-1 text-indigo-200/80">
          <Clock className="h-3.5 w-3.5 text-amber-300" />
          {dom.default_hold_ttl_seconds || 120}s hold
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-white transition-transform duration-200 group-hover:translate-x-1">
          Explore
          <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </Link>
  );
}

export default function DomainFilmstripCarousel({ domains = [] }) {
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [activeSlug, setActiveSlug] = useState(CAROUSEL_DOMAIN_ORDER[0]);
  const mobileRailRef = useRef(null);

  const items = orderFilmstripDomains(domains);

  const stepActive = (dir) => {
    const idx = items.findIndex((item) => item.slug === activeSlug);
    const nextIdx = (idx + dir + items.length) % items.length;
    setActiveSlug(items[nextIdx].slug);
    if (mobileRailRef.current) {
      mobileRailRef.current.scrollBy({ left: dir * 280, behavior: reduced ? "auto" : "smooth" });
    }
  };

  return (
    <section
      aria-label="SeatSure Multi-Domain Filmstrip"
      className="relative overflow-hidden border-y border-indigo-400/20 bg-navy-950 py-12 text-white sm:py-16"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(99,102,241,0.22),transparent_48%),radial-gradient(circle_at_75%_80%,rgba(139,92,246,0.22),transparent_48%)]" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-indigo-200">
              <Sparkles className="h-3.5 w-3.5 text-sky-300" />
              Cinematic Multi-Domain Reel
            </span>
            <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Six Specialized Modules, One Engine
            </h2>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-indigo-200/80 sm:text-sm">
              Hover any frame to inspect allocation strategy and live availability, or select a domain to reserve.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => stepActive(-1)}
              aria-label="Previous domain frame"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white hover:bg-white/15 transition"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => stepActive(1)}
              aria-label="Next domain frame"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white hover:bg-white/15 transition"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {!reduced && (
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? "Resume filmstrip reel" : "Pause filmstrip reel"}
                className="hidden h-10 items-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-500/15 px-3.5 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/25 transition md:inline-flex"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {paused ? "Play Reel" : "Pause"}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Top Filmstrip Sprocket Border */}
      <div className="relative mt-7 border-y border-white/10 bg-white/[0.02] py-5">
        <div className="filmstrip-perforations pointer-events-none mx-auto mb-4 h-2.5 w-full opacity-55" />

        {/* Mobile/Tablet Touch-Snap Horizontal Strip (lightweight GPU path) */}
        <div
          ref={mobileRailRef}
          className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 md:hidden"
        >
          {items.map((dom, idx) => (
            <FilmstripCard
              key={dom.slug}
              dom={dom}
              frameNumber={idx + 1}
              isActive={activeSlug === dom.slug}
              onFocusCard={setActiveSlug}
            />
          ))}
        </div>

        {/* Desktop Continuous Infinite Perspective Filmstrip */}
        <div className="filmstrip-viewport hidden overflow-hidden py-2 md:block" style={{ perspective: "1200px" }}>
          <div className={`filmstrip-track gap-5 px-4 ${paused || reduced ? "is-paused" : ""}`}>
            {[...items, ...items].map((dom, idx) => (
              <FilmstripCard
                key={`${dom.slug}-${idx}`}
                dom={dom}
                frameNumber={(idx % items.length) + 1}
                isActive={activeSlug === dom.slug}
                onFocusCard={setActiveSlug}
              />
            ))}
          </div>
        </div>

        {/* Bottom Filmstrip Sprocket Border */}
        <div className="filmstrip-perforations pointer-events-none mx-auto mt-4 h-2.5 w-full opacity-55" />
      </div>
    </section>
  );
}
