import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";

const HERO_PARTICLES = [
  { id: "hp1", left: "8%", top: "22%", size: 4, dur: "8s", delay: "0s", color: "bg-indigo-300/70" },
  { id: "hp2", left: "18%", top: "68%", size: 3, dur: "11s", delay: "1.2s", color: "bg-sky-300/70" },
  { id: "hp3", left: "31%", top: "18%", size: 5, dur: "9.5s", delay: "0.5s", color: "bg-violet-300/60" },
  { id: "hp4", left: "44%", top: "76%", size: 3, dur: "10s", delay: "2.1s", color: "bg-indigo-200/70" },
  { id: "hp5", left: "58%", top: "14%", size: 4, dur: "12s", delay: "0.8s", color: "bg-sky-200/70" },
  { id: "hp6", left: "69%", top: "58%", size: 5, dur: "8.5s", delay: "1.7s", color: "bg-violet-300/70" },
  { id: "hp7", left: "82%", top: "28%", size: 3, dur: "10.5s", delay: "2.6s", color: "bg-indigo-300/80" },
  { id: "hp8", left: "91%", top: "72%", size: 4, dur: "9s", delay: "0.4s", color: "bg-sky-300/65" },
  { id: "hp9", left: "26%", top: "45%", size: 3, dur: "13s", delay: "1.4s", color: "bg-emerald-300/60" },
  { id: "hp10", left: "74%", top: "82%", size: 4, dur: "11.5s", delay: "2.3s", color: "bg-indigo-300/65" },
];

const INTERNAL_PARTICLES = [
  { id: "ip1", left: "10%", top: "16%", size: 5, dur: "11s", delay: "0s", color: "bg-indigo-400/20" },
  { id: "ip2", left: "28%", top: "62%", size: 4, dur: "14s", delay: "1.5s", color: "bg-violet-400/20" },
  { id: "ip3", left: "55%", top: "24%", size: 6, dur: "12s", delay: "0.9s", color: "bg-sky-400/20" },
  { id: "ip4", left: "78%", top: "48%", size: 4, dur: "13s", delay: "2.2s", color: "bg-indigo-500/20" },
  { id: "ip5", left: "88%", top: "18%", size: 5, dur: "15s", delay: "0.4s", color: "bg-violet-400/20" },
  { id: "ip6", left: "42%", top: "82%", size: 4, dur: "11.5s", delay: "1.9s", color: "bg-sky-500/15" },
];

function useIsCompactViewport() {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onResize = () => setCompact(window.innerWidth < 768);
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return compact;
}

export default function AmbientBackground({ variant = "internal" }) {
  const reduced = useReducedMotion();
  const isMobile = useIsCompactViewport();

  if (variant === "hero") {
    const visibleParticles = isMobile ? HERO_PARTICLES.slice(0, 4) : HERO_PARTICLES;
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      >
        {/* Perspective tech grid */}
        <div className="bg-tech-grid absolute inset-0 opacity-45 [mask-image:radial-gradient(ellipse_at_center,black_45%,transparent_85%)]" />

        {/* Glowing GPU-friendly ambient orbs */}
        <div
          className={`absolute -right-28 -top-28 h-80 w-80 rounded-full bg-indigo-500/25 blur-3xl sm:h-[28rem] sm:w-[28rem] ${
            reduced || isMobile ? "" : "animate-orb-slow"
          }`}
        />
        <div
          className={`absolute -bottom-28 -left-24 h-72 w-72 rounded-full bg-violet-600/25 blur-3xl sm:h-[26rem] sm:w-[26rem] ${
            reduced || isMobile ? "" : "animate-orb-slow"
          }`}
          style={{ animationDelay: "3s" }}
        />
        {!isMobile && (
          <div className="absolute left-1/2 top-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500/15 blur-3xl" />
        )}

        {/* Abstract 3D-style geometric orbital wireframes (desktop/tablet) */}
        {!isMobile && (
          <svg
            viewBox="0 0 400 400"
            className={`absolute -right-12 top-6 h-80 w-80 opacity-20 lg:right-12 lg:top-8 lg:h-[25rem] lg:w-[25rem] ${
              reduced ? "" : "animate-geo-spin"
            }`}
            fill="none"
          >
            <circle cx="200" cy="200" r="150" stroke="url(#seatGeoGrad)" strokeWidth="1.2" strokeDasharray="8 6" />
            <ellipse cx="200" cy="200" rx="165" ry="72" transform="rotate(-24 200 200)" stroke="rgba(165,180,252,0.55)" strokeWidth="1" />
            <ellipse cx="200" cy="200" rx="165" ry="72" transform="rotate(34 200 200)" stroke="rgba(125,211,252,0.45)" strokeWidth="1" />
            <polygon points="200,72 311,136 311,264 200,328 89,264 89,136" stroke="rgba(196,181,253,0.45)" strokeWidth="1" />
            <defs>
              <linearGradient id="seatGeoGrad" x1="0" y1="0" x2="400" y2="400">
                <stop offset="0%" stopColor="#818CF8" />
                <stop offset="50%" stopColor="#38BDF8" />
                <stop offset="100%" stopColor="#C084FC" />
              </linearGradient>
            </defs>
          </svg>
        )}

        {/* Lightweight floating particles */}
        {visibleParticles.map((p) => (
          <span
            key={p.id}
            style={{
              left: p.left,
              top: p.top,
              width: `${p.size}px`,
              height: `${p.size}px`,
              "--p-dur": p.dur,
              "--p-delay": p.delay,
            }}
            className={`absolute rounded-full ${p.color} ${
              reduced ? "opacity-40" : "animate-particle-float"
            }`}
          />
        ))}
      </div>
    );
  }

  // Internal pages: subtle, bright, distraction-free SaaS canvas
  const visibleInternal = isMobile ? INTERNAL_PARTICLES.slice(0, 2) : INTERNAL_PARTICLES;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      <div
        className={`absolute -left-24 top-20 h-72 w-72 rounded-full bg-indigo-400/10 blur-3xl sm:h-96 sm:w-96 ${
          reduced || isMobile ? "" : "animate-orb-slow"
        }`}
      />
      <div
        className={`absolute -right-24 bottom-12 h-72 w-72 rounded-full bg-violet-400/10 blur-3xl sm:h-96 sm:w-96 ${
          reduced || isMobile ? "" : "animate-orb-slow"
        }`}
        style={{ animationDelay: "4s" }}
      />
      {!isMobile && (
        <div className="bg-dot-pattern absolute inset-0 opacity-35" />
      )}
      {visibleInternal.map((p) => (
        <span
          key={p.id}
          style={{
            left: p.left,
            top: p.top,
            width: `${p.size}px`,
            height: `${p.size}px`,
            "--p-dur": p.dur,
            "--p-delay": p.delay,
          }}
          className={`absolute rounded-full ${p.color} ${
            reduced || isMobile ? "opacity-30" : "animate-particle-float"
          }`}
        />
      ))}
    </div>
  );
}
