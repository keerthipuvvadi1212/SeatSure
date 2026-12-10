import { BatteryCharging, Calendar, Clock, Gauge, PlugZap, RefreshCw } from "lucide-react";

const DURATION_PRESETS = [30, 45, 60, 90, 120];

function formatConflictWindow(slotStart, slotEnd) {
  if (!slotStart || !slotEnd) return "";
  const s = new Date(slotStart);
  const e = new Date(slotEnd);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return "";
  const fmt = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `${fmt(s)} – ${fmt(e)}`;
}

export default function EvStationSelector({
  details = {},
  units = [],
  unitId,
  setUnitId,
  slotStart,
  setSlotStart,
  durationMins,
  setDurationMins,
  loadingAvailability = false,
  lastSyncedAt = null,
  onRefreshAvailability,
  disabled = false,
}) {
  const powerKw = details.power_capacity_kw || 150;
  const estEnergyKwh = Math.round((powerKw * (Number(durationMins) || 60)) / 60);

  const [datePart, timePart] = (slotStart || "").includes("T")
    ? slotStart.split("T")
    : ["", ""];

  const handleDateChange = (nextDate) => {
    if (!nextDate) return;
    setSlotStart(`${nextDate}T${timePart || "16:00"}`);
  };

  const handleTimeChange = (nextTime) => {
    if (!nextTime) return;
    setSlotStart(`${datePart || new Date().toISOString().slice(0, 10)}T${nextTime}`);
  };

  const availableCount = units.filter(
    (u) => (u.availability_status ? u.availability_status === "available" : u.status === "available")
  ).length;
  const reservedCount = units.filter((u) => u.availability_status === "reserved").length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-950 via-teal-900 to-navy-900 p-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              {details.station_name || "EV Fast Charging Hub"}
            </p>
            <p className="mt-0.5 text-sm font-bold">
              {details.connector_type || "CCS2"} • Up to {powerKw} kW DC
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs">
            <Gauge className="h-3.5 w-3.5 text-emerald-300" />
            <span>Est. Output ~{estEnergyKwh} kWh</span>
          </div>
        </div>
      </div>

      {/* Date, Arrival Time & Duration (triggers live backend availability check) */}
      <div className="grid gap-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 sm:grid-cols-3">
        <div>
          <label htmlFor="ev-date" className="flex items-center gap-1 text-xs font-semibold text-navy-900">
            <Calendar className="h-3.5 w-3.5 text-indigo-600" /> Date
          </label>
          <input
            id="ev-date"
            type="date"
            value={datePart}
            onChange={(e) => handleDateChange(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy-900"
            required
          />
        </div>
        <div>
          <label htmlFor="ev-time" className="flex items-center gap-1 text-xs font-semibold text-navy-900">
            <Clock className="h-3.5 w-3.5 text-indigo-600" /> Arrival Time
          </label>
          <input
            id="ev-time"
            type="time"
            value={timePart}
            onChange={(e) => handleTimeChange(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy-900"
            required
          />
        </div>
        <div>
          <label className="flex items-center gap-1 text-xs font-semibold text-navy-900">
            <BatteryCharging className="h-3.5 w-3.5 text-indigo-600" /> Duration (mins)
          </label>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {DURATION_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                disabled={disabled}
                onClick={() => setDurationMins(m)}
                className={`min-h-[36px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  Number(durationMins) === m
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {m}m
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Charging Port Grid */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <span>
              Charging Ports ({availableCount} available{reservedCount > 0 ? ` • ${reservedCount} reserved` : ""})
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            {lastSyncedAt && (
              <span>
                Synced {new Date(lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </span>
            )}
            {onRefreshAvailability && (
              <button
                type="button"
                onClick={onRefreshAvailability}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
              >
                <RefreshCw className={`h-3 w-3 ${loadingAvailability ? "animate-spin" : ""}`} />
                Live Sync
              </button>
            )}
          </div>
        </div>

        {units.length > 0 ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {units.map((u) => {
              const effStatus = u.availability_status || u.status;
              const isAvailable = effStatus === "available";
              const isReserved = effStatus === "reserved";
              const isSelected = unitId === u.id && isAvailable;
              const firstConflict = u.conflicts?.[0];
              const conflictLabel = firstConflict
                ? formatConflictWindow(firstConflict.slot_start, firstConflict.slot_end)
                : "";

              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={disabled || !isAvailable}
                  onClick={() => setUnitId(u.id)}
                  data-port-code={u.unit_code}
                  data-port-status={effStatus}
                  className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? "border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200"
                      : isReserved
                      ? "border-rose-200 bg-rose-50/70 text-rose-900 cursor-not-allowed opacity-85"
                      : !isAvailable
                      ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                      : "border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/40"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                        isSelected
                          ? "bg-indigo-600 text-white"
                          : isReserved
                          ? "bg-rose-100 text-rose-600"
                          : !isAvailable
                          ? "bg-slate-200 text-slate-400"
                          : "bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      <PlugZap className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-navy-900">{u.label || u.unit_code}</p>
                      <p className="text-[11px] text-slate-500">
                        {isReserved && conflictLabel
                          ? `Booked ${conflictLabel}`
                          : `${details.connector_type || "CCS2"} • ${u.power_kw || powerKw} kW`}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      isAvailable
                        ? "bg-emerald-100 text-emerald-700"
                        : isReserved
                        ? "bg-rose-100 text-rose-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {effStatus}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
            No individual charging ports registered yet.
          </p>
        )}
      </div>
    </div>
  );
}
