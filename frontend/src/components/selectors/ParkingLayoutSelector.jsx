import { useMemo, useState } from "react";
import { Accessibility, ShieldCheck, Umbrella, Zap } from "lucide-react";
import { getVehicleTypeMeta, normalizeVehicleType } from "../../utils/domainMeta";

export default function ParkingLayoutSelector({
  details = {},
  units = [],
  unitId,
  setUnitId,
  slotStart,
  setSlotStart,
  slotEnd,
  setSlotEnd,
  vehicleType,
  setVehicleType,
  requireEv,
  setRequireEv,
  disabled = false,
}) {
  const [onlyCovered, setOnlyCovered] = useState(false);
  const [onlyAccessible, setOnlyAccessible] = useState(false);
  const [zonePref, setZonePref] = useState("all");

  const zones = useMemo(() => {
    const zSet = new Set();
    for (const u of units) {
      if (u.zone_label) zSet.add(u.zone_label);
    }
    return ["all", ...Array.from(zSet)];
  }, [units]);

  const filteredUnits = useMemo(() => {
    return units.filter((u) => {
      if (requireEv && !u.metadata_json?.ev_compatible) return false;
      if (onlyCovered && !u.is_covered) return false;
      if (onlyAccessible && !u.is_accessible) return false;
      if (zonePref !== "all" && u.zone_label !== zonePref) return false;
      return true;
    });
  }, [units, requireEv, onlyCovered, onlyAccessible, zonePref]);

  const facilityVehicleType = normalizeVehicleType(details.vehicle_type);
  const facilityVehicleMeta = getVehicleTypeMeta(facilityVehicleType);
  const VehicleIcon = facilityVehicleMeta.icon;
  const activeVehicleMeta = getVehicleTypeMeta(
    facilityVehicleType === "any" ? vehicleType : facilityVehicleType
  );
  const ActiveVehicleIcon = activeVehicleMeta.icon;

  return (
    <div className="space-y-4">
      {/* Facility header & attribute filters */}
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-bold text-navy-900">
                {details.facility_name || "Smart Parking Facility"} • {details.parking_zone || details.zone || "Main Zone"}
              </p>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                <VehicleIcon className="h-3 w-3" />
                {facilityVehicleType === "any" ? "Any Vehicle" : `${facilityVehicleMeta.label} Only`}
              </span>
            </div>
            <p className="text-[11px] text-slate-600">
              Interactive {facilityVehicleMeta.label.toLowerCase()} bay layout • Click an open bay to lock it for your stay
            </p>
          </div>
          {zones.length > 1 && (
            <select
              value={zonePref}
              onChange={(e) => setZonePref(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-navy-900"
            >
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z === "all" ? "All Entrances / Zones" : z}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={requireEv}
              onChange={(e) => setRequireEv(e.target.checked)}
              disabled={disabled}
            />
            <Zap className="h-3.5 w-3.5 text-emerald-600" /> EV Bay
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={onlyCovered}
              onChange={(e) => setOnlyCovered(e.target.checked)}
            />
            <Umbrella className="h-3.5 w-3.5 text-indigo-600" /> Covered
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={onlyAccessible}
              onChange={(e) => setOnlyAccessible(e.target.checked)}
            />
            <Accessibility className="h-3.5 w-3.5 text-sky-600" /> Accessible
          </label>
        </div>
      </div>

      {/* Parking Bay Map */}
      <div className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-white">
        <div className="mb-3 flex items-center justify-between text-[11px] text-slate-400">
          <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-300">
            ↑ North Entrance
          </span>
          <span>Driving Lane</span>
          <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-semibold text-indigo-300">
            South Exit ↓
          </span>
        </div>

        {filteredUnits.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {filteredUnits.map((u) => {
              const effStatus = u.availability_status || u.status;
              const isAvailable = effStatus === "available";
              const isSelected = unitId === u.id && isAvailable;
              return (
                <button
                  key={u.id}
                  type="button"
                  disabled={disabled || !isAvailable}
                  onClick={() => setUnitId(u.id)}
                  className={`flex flex-col items-start rounded-xl border-2 border-dashed p-3 text-left transition ${
                    isSelected
                      ? "border-indigo-400 bg-indigo-600 text-white shadow-md"
                      : isAvailable
                      ? "border-slate-600 bg-slate-800/80 text-slate-100 hover:border-emerald-400 hover:bg-slate-800"
                      : effStatus === "reserved"
                      ? "border-rose-500/60 bg-rose-950/60 text-rose-200 cursor-not-allowed"
                      : "border-slate-700 bg-slate-800/40 text-slate-500 cursor-not-allowed"
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-xs font-extrabold">{u.label || u.unit_code}</span>
                    <VehicleIcon className="h-3.5 w-3.5 opacity-80" />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1 text-[10px]">
                    <span className={`rounded px-1.5 py-0.5 uppercase font-bold ${isAvailable ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-200"}`}>
                      {effStatus}
                    </span>
                    {u.metadata_json?.ev_compatible && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300">
                        EV
                      </span>
                    )}
                    {u.is_covered && (
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-300">
                        Covered
                      </span>
                    )}
                    {u.is_accessible && (
                      <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-violet-300">
                        ADA
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="py-4 text-center text-xs text-slate-400">
            No parking slots match the selected filters.
          </p>
        )}
      </div>

      {/* Entry/Exit & Vehicle Type */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="text-xs font-medium text-slate-600">Entry Time</label>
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
          <label className="text-xs font-medium text-slate-600">Exit Time</label>
          <input
            type="datetime-local"
            value={slotEnd}
            onChange={(e) => setSlotEnd(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            required
          />
        </div>
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <ActiveVehicleIcon className="h-3.5 w-3.5 text-indigo-600" /> Vehicle Type
          </label>
          {facilityVehicleType === "any" ? (
            <select
              aria-label="Vehicle Type"
              value={normalizeVehicleType(vehicleType) === "any" ? "car" : normalizeVehicleType(vehicleType)}
              onChange={(e) => setVehicleType(e.target.value)}
              disabled={disabled}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="car">Car</option>
              <option value="bike">Bike</option>
              <option value="suv">SUV</option>
              <option value="ev">Electric Vehicle</option>
            </select>
          ) : (
            <div className="mt-1 flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-sm font-semibold text-navy-900">
              <span className="inline-flex items-center gap-1.5">
                <VehicleIcon className="h-4 w-4 text-indigo-600" />
                {facilityVehicleMeta.label}
              </span>
              <span className="text-[10px] font-medium uppercase tracking-wide text-indigo-700">
                Provider Locked
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
