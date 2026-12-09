import { BatteryCharging, Clock, Gauge, PlugZap } from "lucide-react";

const DURATION_PRESETS = [30, 45, 60, 90, 120];

export default function EvStationSelector({
  details = {},
  units = [],
  unitId,
  setUnitId,
  slotStart,
  setSlotStart,
  durationMins,
  setDurationMins,
  disabled = false,
}) {
  const powerKw = details.power_capacity_kw || 150;
  const estEnergyKwh = Math.round((powerKw * (Number(durationMins) || 60)) / 60);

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

      {/* Visual Charging Port Cards */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Select Charging Port ({units.filter((u) => u.status === "available").length} ready)
          </span>
        </div>
        {units.length > 0 ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {units.map((u) => {
              const isSelected = unitId === u.id;
              const isMaint = u.status === "maintenance" || u.status === "disabled";
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={disabled || isMaint}
                  onClick={() => setUnitId(u.id)}
                  className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? "border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200"
                      : isMaint
                      ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                      : "border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/40"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                        isSelected
                          ? "bg-indigo-600 text-white"
                          : isMaint
                          ? "bg-slate-200 text-slate-400"
                          : "bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      <PlugZap className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-navy-900">{u.label || u.unit_code}</p>
                      <p className="text-[11px] text-slate-500">
                        {details.connector_type || "CCS2"} • {powerKw} kW
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      u.status === "available"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {u.status}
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

      {/* Time slot & duration */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <Clock className="h-3.5 w-3.5 text-indigo-600" /> Arrival Time Slot
          </label>
          <input
            type="datetime-local"
            value={slotStart}
            onChange={(e) => setSlotStart(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            required
          />
        </div>
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <BatteryCharging className="h-3.5 w-3.5 text-indigo-600" /> Charging Duration
          </label>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {DURATION_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                disabled={disabled}
                onClick={() => setDurationMins(m)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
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
    </div>
  );
}
