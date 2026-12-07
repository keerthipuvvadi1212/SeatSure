import { Clock } from "lucide-react";
import { useCountdown } from "../hooks/useCountdown";

export default function HoldCountdownBadge({ expiresAt, onExpire }) {
  const { secondsLeft, formatted, isExpired } = useCountdown(expiresAt, onExpire);

  if (isExpired) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
        <Clock className="h-3.5 w-3.5" />
        Expired
      </span>
    );
  }

  const urgent = secondsLeft <= 30;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums ${
        urgent
          ? "border-rose-200 bg-rose-50 text-rose-700"
          : "border-amber-200 bg-amber-50 text-amber-800"
      }`}
    >
      <Clock className="h-3.5 w-3.5" />
      {formatted} left
    </span>
  );
}
