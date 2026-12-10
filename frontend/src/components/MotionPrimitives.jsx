import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

export function PageTransition({ children, className = "" }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function FadeSlideUp({ children, delay = 0, className = "" }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{
        duration: reduced ? 0 : 0.36,
        delay: reduced ? 0 : delay,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function HoverLiftCard({ children, className = "", tilt = false }) {
  const reduced = useReducedMotion();
  const cardRef = useRef(null);
  const [tiltStyle, setTiltStyle] = useState(undefined);

  const canTilt =
    tilt &&
    !reduced &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  const handleMouseMove = (e) => {
    if (!canTilt || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTiltStyle({
      transform: `perspective(900px) rotateX(${(-y * 4.5).toFixed(2)}deg) rotateY(${(x * 5.5).toFixed(2)}deg) translateY(-4px)`,
    });
  };

  const handleMouseLeave = () => {
    if (canTilt) setTiltStyle(undefined);
  };

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={tiltStyle}
      whileHover={reduced || canTilt ? undefined : { y: -3 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className={`transition-transform duration-200 ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function ModalShell({ isOpen, onClose, maxWidth = "max-w-lg", children }) {
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!isOpen || typeof document === "undefined") return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduced ? undefined : { opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/55 p-3 sm:p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={reduced ? false : { opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={`max-h-[90vh] w-full ${maxWidth} overflow-y-auto`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function AnimatedNumber({ value }) {
  const reduced = useReducedMotion();
  const target = Number(value) || 0;
  const [display, setDisplay] = useState(reduced ? target : 0);

  useEffect(() => {
    if (reduced) {
      setDisplay(target);
      return undefined;
    }
    let frame;
    const start = performance.now();
    const duration = 450;
    const step = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      setDisplay(Math.round(target * progress));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, reduced]);

  return <span className="tabular-nums">{display}</span>;
}

export function SkeletonGrid({ count = 3 }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="relative h-56 overflow-hidden rounded-2xl border border-indigo-100 bg-white/80 p-6 shadow-sm"
        >
          <div className="animate-pulse space-y-3">
            <div className="h-5 w-24 rounded-full bg-indigo-100" />
            <div className="mt-4 h-6 w-3/4 rounded bg-slate-200" />
            <div className="mt-2 h-4 w-full rounded bg-slate-100" />
            <div className="mt-6 h-10 w-full rounded-xl bg-indigo-50" />
          </div>
        </div>
      ))}
    </div>
  );
}
