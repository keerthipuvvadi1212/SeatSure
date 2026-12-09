import { PackageCheck, Truck, Warehouse } from "lucide-react";

export default function WarehouseDockSelector({
  details = {},
  units = [],
  unitId,
  setUnitId,
  slotStart,
  setSlotStart,
  truckId,
  setTruckId,
  cargoType,
  setCargoType,
  loadingMins,
  setLoadingMins,
  unloadingMins,
  setUnloadingMins,
  disabled = false,
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-gradient-to-r from-slate-900 via-navy-900 to-indigo-950 p-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
              {details.warehouse_name || "Logistics Distribution Hub"}
            </p>
            <p className="mt-0.5 text-sm font-bold">
              Dock Capacity: {details.dock_capacity || details.dock_capacity_units || 1} units/bay • Supported:{" "}
              {(details.supported_cargo_types || ["General Freight"]).join(", ")}
            </p>
          </div>
          <Warehouse className="h-6 w-6 text-indigo-300" />
        </div>
      </div>

      {/* Visual Loading Dock Bays */}
      <div>
        <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">
          Select Loading Dock Bay
        </span>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {units.map((u) => {
            const effStatus = u.availability_status || u.status;
            const unavailable = effStatus !== "available";
            const isSelected = unitId === u.id && !unavailable;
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
                      isSelected ? "bg-indigo-600 text-white" : effStatus === "reserved" ? "bg-rose-100 text-rose-600" : "bg-indigo-100 text-indigo-700"
                    }`}
                  >
                    <Truck className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-navy-900">{u.label || u.unit_code}</p>
                    <p className="text-[11px] text-slate-500">Bay Code: {u.unit_code}</p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    effStatus === "available"
                      ? "bg-emerald-100 text-emerald-700"
                      : effStatus === "reserved"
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
      </div>

      {/* Truck & Dock Turnaround Details */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="text-xs font-medium text-slate-600">Scheduled Arrival Time</label>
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
            <Truck className="h-3.5 w-3.5 text-indigo-600" /> Truck / Fleet ID
          </label>
          <input
            type="text"
            placeholder="TRK-4029"
            value={truckId}
            onChange={(e) => setTruckId(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            required
          />
        </div>
        <div>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            <PackageCheck className="h-3.5 w-3.5 text-indigo-600" /> Cargo Type
          </label>
          <input
            type="text"
            value={cargoType}
            onChange={(e) => setCargoType(e.target.value)}
            disabled={disabled}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs font-medium text-slate-600">Loading (min)</label>
            <input
              type="number"
              min={1}
              value={loadingMins}
              onChange={(e) => setLoadingMins(Math.max(1, Number(e.target.value)))}
              disabled={disabled}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Unloading (min)</label>
            <input
              type="number"
              min={0}
              value={unloadingMins}
              onChange={(e) => setUnloadingMins(Math.max(0, Number(e.target.value)))}
              disabled={disabled}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
