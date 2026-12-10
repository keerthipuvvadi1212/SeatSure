import { useMemo, useState } from "react";
import { Accessibility, Armchair, Check, Sparkles } from "lucide-react";

const ZONE_OPTIONS = [
  { id: "all", label: "All Zones" },
  { id: "front", label: "Front Rows" },
  { id: "center", label: "Center" },
  { id: "corner", label: "Corner" },
  { id: "last_row", label: "Last Row" },
];

export default function EventSeatMap({
  seatMap,
  selectedSeats = [],
  onChangeSelectedSeats,
  maxSelectable = 10,
  disabled = false,
}) {
  const [zoneFilter, setZoneFilter] = useState("all");
  const [aisleOnly, setAisleOnly] = useState(false);
  const [accessibleOnly, setAccessibleOnly] = useState(false);
  const [premiumOnly, setPremiumOnly] = useState(false);

  const seats = seatMap?.seats || [];

  const seatCounts = useMemo(() => {
    if (seatMap?.summary && typeof seatMap.summary.total_seats === "number") {
      return seatMap.summary;
    }
    const derivedHeld = seats.filter((s) => s.state === "held").length;
    const derivedBooked = seats.filter((s) => s.state === "booked").length;
    const total = Number(seatMap?.capacity ?? seats.length ?? 0);
    const avail =
      seatMap?.remaining_seats != null
        ? Number(seatMap.remaining_seats)
        : Math.max(0, total - derivedHeld - derivedBooked);
    return {
      total_seats: total,
      available_seats: avail,
      held_seats: derivedHeld,
      booked_seats: derivedBooked,
      remaining_seats: avail,
      checked_at: null,
    };
  }, [seatMap, seats]);

  const filteredSeatSet = useMemo(() => {
    const matchIds = new Set();
    for (const s of seats) {
      if (zoneFilter !== "all" && s.zone !== zoneFilter) continue;
      if (aisleOnly && !s.is_aisle) continue;
      if (accessibleOnly && !s.is_accessible) continue;
      if (premiumOnly && !s.is_premium) continue;
      matchIds.add(s.label);
    }
    return matchIds;
  }, [seats, zoneFilter, aisleOnly, accessibleOnly, premiumOnly]);

  const rows = useMemo(() => {
    const grouped = new Map();
    for (const seat of seats) {
      const key = seat.row || seat.label.charAt(0);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(seat);
    }
    return Array.from(grouped.entries());
  }, [seats]);

  const toggleSeat = (seat) => {
    if (disabled || seat.state !== "available") return;
    if (selectedSeats.includes(seat.label)) {
      onChangeSelectedSeats(selectedSeats.filter((l) => l !== seat.label));
      return;
    }
    if (selectedSeats.length >= maxSelectable) {
      return;
    }
    onChangeSelectedSeats([...selectedSeats, seat.label]);
  };

  const quickSelectBest = () => {
    if (disabled) return;
    const candidates = seats.filter(
      (s) => s.state === "available" && filteredSeatSet.has(s.label)
    );
    if (!candidates.length) return;
    const desired = Math.min(Math.max(1, selectedSeats.length || 2), maxSelectable, candidates.length);
    onChangeSelectedSeats(candidates.slice(0, desired).map((c) => c.label));
  };

  if (!seats.length) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs text-slate-600">
        Interactive seat map is unavailable for this venue capacity; quantity-based booking remains active.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Real-time Availability Summary Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total Seats</p>
          <p className="mt-1 text-xl font-extrabold text-navy-900 sm:text-2xl">{seatCounts.total_seats}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Available</p>
          <p className="mt-1 text-xl font-extrabold text-emerald-700 sm:text-2xl">{seatCounts.available_seats}</p>
          <p className="text-[10px] font-medium text-emerald-800/80">Remaining for hold</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Temporarily Held</p>
          <p className="mt-1 text-xl font-extrabold text-amber-700 sm:text-2xl">{seatCounts.held_seats}</p>
          <p className="text-[10px] font-medium text-amber-800/80">120s active holds</p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">Booked</p>
          <p className="mt-1 text-xl font-extrabold text-rose-700 sm:text-2xl">{seatCounts.booked_seats}</p>
          <p className="text-[10px] font-medium text-rose-800/80">Confirmed seats</p>
        </div>
      </div>

      {/* Preferences & filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
        <div className="flex flex-wrap gap-1.5">
          {ZONE_OPTIONS.map((z) => (
            <button
              key={z.id}
              type="button"
              onClick={() => setZoneFilter(z.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                zoneFilter === z.id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-white text-slate-600 hover:bg-indigo-50 border border-slate-200"
              }`}
            >
              {z.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={aisleOnly}
              onChange={(e) => setAisleOnly(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            Aisle
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={premiumOnly}
              onChange={(e) => setPremiumOnly(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <Sparkles className="h-3 w-3 text-amber-500" />
            Premium
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={accessibleOnly}
              onChange={(e) => setAccessibleOnly(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <Accessibility className="h-3 w-3 text-sky-600" />
            Accessible
          </label>
          <button
            type="button"
            onClick={quickSelectBest}
            disabled={disabled}
            className="rounded-lg bg-navy-900 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Auto-pick
          </button>
        </div>
      </div>

      {/* Stage banner */}
      <div className="mx-auto max-w-md rounded-b-2xl border-t-4 border-indigo-600 bg-gradient-to-b from-indigo-950 to-navy-900 py-1.5 text-center text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-100 shadow-sm">
        Stage / Main Screen
      </div>

      {/* Seat grid */}
      <div className="max-h-80 max-w-full overflow-auto rounded-xl border border-slate-200 bg-white p-2.5 sm:p-3">
        <div className="inline-block min-w-full space-y-2">
          {rows.map(([rowLabel, rowSeats]) => (
            <div key={rowLabel} className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-center text-xs font-bold text-slate-400">
                {rowLabel}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {rowSeats.map((seat) => {
                  const isSelected = selectedSeats.includes(seat.label);
                  const matchesFilter = filteredSeatSet.has(seat.label);
                  const normalizedState = String(seat.state || "available").toLowerCase();
                  const isAvailable = normalizedState === "available";
                  const isHeld = normalizedState === "held";
                  const isBooked = normalizedState === "booked" || normalizedState === "confirmed";

                  let styleClass =
                    "border-emerald-400 bg-emerald-50 text-emerald-800 hover:border-indigo-500 hover:bg-emerald-100";
                  if (isSelected) {
                    styleClass =
                      "border-indigo-600 bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-300";
                  } else if (isHeld) {
                    styleClass =
                      "border-amber-300 bg-amber-100 text-amber-800 cursor-not-allowed opacity-90";
                  } else if (isBooked || !isAvailable) {
                    styleClass =
                      "border-red-600 bg-red-500 text-white cursor-not-allowed line-through";
                  } else if (seat.is_premium) {
                    styleClass =
                      "border-emerald-500 bg-emerald-100 text-emerald-900 ring-1 ring-amber-400 hover:border-indigo-600";
                  }

                  return (
                    <button
                      key={seat.label}
                      type="button"
                      disabled={disabled || !isAvailable}
                      onClick={() => toggleSeat(seat)}
                      data-seat-state={normalizedState}
                      title={`${seat.label} • Zone: ${seat.zone}${
                        seat.is_premium ? " • Premium" : ""
                      }${seat.is_aisle ? " • Aisle" : ""}${
                        seat.is_accessible ? " • Accessible" : ""
                      } • ${normalizedState.toUpperCase()}`}
                      className={`relative flex h-8 min-w-[2.25rem] items-center justify-center rounded-lg border px-1.5 text-[11px] font-bold transition ${styleClass} ${
                        !matchesFilter && isAvailable && !isSelected ? "opacity-30" : ""
                      }`}
                    >
                      {isSelected ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <span>{seat.label}</span>
                      )}
                      {seat.is_accessible && (
                        <span className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-sky-600 text-[8px] text-white">
                          A
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Legend & selected summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded border border-emerald-500 bg-emerald-100" /> Available
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded border border-emerald-500 bg-emerald-100 ring-1 ring-amber-400" /> Premium
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded bg-indigo-600" /> Selected
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded border border-amber-400 bg-amber-100" /> Held
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded border border-red-600 bg-red-500" /> Booked
          </span>
          {seatCounts.checked_at && (
            <span className="text-[10px] text-slate-400">
              • Synced {new Date(seatCounts.checked_at).toLocaleTimeString()}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 font-semibold text-navy-900">
          <Armchair className="h-3.5 w-3.5 text-indigo-600" />
          {selectedSeats.length > 0 ? (
            <span>Selected: {selectedSeats.join(", ")}</span>
          ) : (
            <span className="text-slate-500">Click seats or use quantity selector</span>
          )}
        </div>
      </div>
    </div>
  );
}
