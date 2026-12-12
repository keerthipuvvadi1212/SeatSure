export function formatEventDate(isoString) {
  if (!isoString) return "TBD";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function getEventDisplayStatus(item, nowMs = Date.now()) {
  const raw = String(item?.status || "active").trim().toLowerCase();
  if (raw === "maintenance" || raw === "inactive" || raw === "completed") {
    return raw;
  }

  const isEventItem =
    item?.domain_slug === "event_booking" ||
    (!item?.domain_slug && Boolean(item?.event_date || item?.details?.event_date));

  if (!isEventItem) {
    return raw || "active";
  }

  const cutoffRaw =
    item?.details?.end_date ||
    item?.end_date ||
    item?.details?.event_date ||
    item?.event_date;

  if (!cutoffRaw) {
    return "active";
  }

  const cutoffMs = new Date(cutoffRaw).getTime();
  if (Number.isNaN(cutoffMs)) {
    return "active";
  }

  return cutoffMs <= nowMs ? "completed" : "active";
}

export function getSecondsRemaining(expiresAtIso) {
  if (!expiresAtIso) return 0;
  const target = new Date(expiresAtIso).getTime();
  if (Number.isNaN(target)) return 0;
  return Math.max(0, Math.floor((target - Date.now()) / 1000));
}

export function formatCountdown(totalSeconds) {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function extractErrorMessage(err, fallback = "Something went wrong. Please try again.") {
  return (
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    err?.message ||
    fallback
  );
}

export function generateIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export function toLocalDateTimeInput(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}
