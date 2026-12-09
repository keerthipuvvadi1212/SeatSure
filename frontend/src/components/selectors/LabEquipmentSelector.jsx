import { Clock, FlaskConical, ShieldAlert, UserCheck } from "lucide-react";

const LAB_DURATIONS = [30, 60, 90, 120, 180];

export default function LabEquipmentSelector({
  resource = {},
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
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-950 via-navy-900 to-violet-950 p-4 text-white">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
              {details.laboratory_name || details.lab_name || "Research Laboratory"} • {details.equipment_category || "Instrument"}
            </p>
            <p className="mt-0.5 text-sm font-bold">{resource.title || resource.name}</p>
            {details.supervisor_name && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-indigo-200">
                <UserCheck className="h-3.5 w-3.5" /> Supervisor: {details.supervisor_name}
              </p>
            )}
          </div>
          {resource.requires_approval && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-400/40">
              <ShieldAlert className="h-3.5 w-3.5" /> Supervisor Approval Required
            </span>
          )}
        </div>
      </div>

      {/* Instruments / Bench Units */}
      <div>
        <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">
          Select Instrument Bench
        </span>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {units.map((u) => {
            const effStatus = u.availability_status || u.status;
            const isSelected = unitId === u.id && effStatus === "available";
            const unavailable = effStatus !== "available";
            return (
              <button
                key={u.id}
                type="button"
                disabled={disabled || unavailable}
                onClick={() => setUnitId(u.id)}
                className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? "border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200"
                    : effStatus === "reserved"
                    ? "border-rose-200 bg-rose-50/70 text-rose-900 cursor-not-allowed"
                    : unavailable
                    ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
                    : "border-slate-200 bg-white hover:border-indigo-400"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                      isSelected ? "bg-indigo-600 text-white" : effStatus === "reserved" ? "bg-rose-100 text-rose-600" : "bg-violet-100 text-violet-700"
                    }`}
                  >
                    <FlaskConical className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-navy-900">{u.label || u.unit_code}</p>
                    <p className="text-[11px] text-slate-500">Code: {u.unit_code}</p>
                  </div>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                  effStatus === "available" ? "bg-emerald-100 text-emerald-700" : effStatus === "reserved" ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"
                }`}>
                  {effStatus}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Appointment window */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <Clock className="h-3.5 w-3.5 text-indigo-600" /> Session Start Time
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
          <label className="text-xs font-medium text-slate-600">Session Duration</label>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {LAB_DURATIONS.map((m) => (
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
