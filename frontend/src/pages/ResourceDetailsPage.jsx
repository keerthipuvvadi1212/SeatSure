import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { resourceService } from "../services/resourceService";
import { reservationService } from "../services/reservationService";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate, generateIdempotencyKey } from "../utils/formatters";
import { getDomainMeta } from "../utils/domainMeta";
import LoadingSpinner from "../components/LoadingSpinner";
import HoldCountdownBadge from "../components/HoldCountdownBadge";

function defaultFutureLocal(hoursAhead = 2) {
  const dt = new Date(Date.now() + hoursAhead * 3600 * 1000);
  dt.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export default function ResourceDetailsPage() {
  const { id } = useParams();
  const { isAuthenticated } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [resource, setResource] = useState(null);
  const [activeHold, setActiveHold] = useState(null);
  const [holdIdemKey, setHoldIdemKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Domain-specific hold state
  const [quantity, setQuantity] = useState(1);
  const [unitId, setUnitId] = useState("");
  const [slotStart, setSlotStart] = useState(() => defaultFutureLocal(2));
  const [slotEnd, setSlotEnd] = useState(() => defaultFutureLocal(3));
  const [durationMins, setDurationMins] = useState(60);

  // Compute fields
  const [gpuCount, setGpuCount] = useState(1);
  const [vramGb, setVramGb] = useState(24);
  const [cpuCores, setCpuCores] = useState(8);
  const [ramGb, setRamGb] = useState(32);
  const [storageGb, setStorageGb] = useState(100);
  const [computeHours, setComputeHours] = useState(4);
  const [jobPriority, setJobPriority] = useState("normal");

  // Parking / Warehouse extras
  const [vehicleType, setVehicleType] = useState("car");
  const [requireEv, setRequireEv] = useState(false);
  const [truckId, setTruckId] = useState("");
  const [cargoType, setCargoType] = useState("General Freight");
  const [loadingMins, setLoadingMins] = useState(45);
  const [unloadingMins, setUnloadingMins] = useState(45);

  const loadResource = useCallback(async () => {
    setLoading(true);
    try {
      const detail = await resourceService.getById(id);
      setResource(detail);
      if (detail.details?.vram_per_gpu_gb) {
        setVramGb(detail.details.vram_per_gpu_gb);
      }
      if (detail.details?.default_duration_minutes) {
        setDurationMins(detail.details.default_duration_minutes);
      }
      if (detail.details?.default_loading_minutes) {
        setLoadingMins(detail.details.default_loading_minutes);
      }
      if (detail.details?.default_unloading_minutes) {
        setUnloadingMins(detail.details.default_unloading_minutes);
      }
      if (detail.units?.length && !unitId) {
        const firstAvail = detail.units.find((u) => u.status === "available");
        if (firstAvail) setUnitId(firstAvail.id);
      }

      if (isAuthenticated) {
        const holds = await reservationService.listHolds("active");
        const match = holds.find((h) => h.resource_id === id);
        if (match) {
          setActiveHold(match);
          setHoldIdemKey((prev) => prev || generateIdempotencyKey());
        } else {
          setActiveHold(null);
        }
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to load resource details."));
    } finally {
      setLoading(false);
    }
  }, [id, isAuthenticated, toast, unitId]);

  useEffect(() => {
    loadResource();
  }, [loadResource]);

  const handleCreateHold = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate("/login", { state: { from: { pathname: `/resources/${id}` } } });
      return;
    }

    let payload = {};
    const slug = resource.domain_slug;

    if (slug === "event_booking") {
      payload = { quantity: Number(quantity) };
    } else if (slug === "ai_gpu_compute") {
      payload = {
        gpu_count: Number(gpuCount),
        vram_gb: Number(vramGb),
        cpu_cores: Number(cpuCores),
        ram_gb: Number(ramGb),
        storage_gb: Number(storageGb),
        compute_duration_hours: Number(computeHours),
        job_priority: jobPriority,
      };
    } else if (slug === "ev_charging" || slug === "lab_equipment") {
      payload = {
        unit_id: unitId || undefined,
        slot_start: new Date(slotStart).toISOString(),
        duration_minutes: Number(durationMins),
      };
    } else if (slug === "smart_parking") {
      payload = {
        unit_id: unitId || undefined,
        entry_time: new Date(slotStart).toISOString(),
        exit_time: new Date(slotEnd).toISOString(),
        vehicle_type: vehicleType,
        require_ev: requireEv,
      };
    } else if (slug === "warehouse_logistics") {
      payload = {
        unit_id: unitId || undefined,
        arrival_time: new Date(slotStart).toISOString(),
        loading_duration_minutes: Number(loadingMins),
        unloading_duration_minutes: Number(unloadingMins),
        truck_id: truckId.trim(),
        cargo_type: cargoType.trim(),
        quantity: Number(quantity),
      };
    }

    setSubmitting(true);
    try {
      const hold = await resourceService.hold(id, payload);
      setActiveHold(hold);
      setHoldIdemKey(generateIdempotencyKey());
      toast.success(`Hold created! Confirm within ${resource.default_hold_ttl_seconds || 120}s.`);
      await loadResource();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to create hold."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async () => {
    if (!activeHold) return;
    setConfirming(true);
    try {
      const key = holdIdemKey || generateIdempotencyKey();
      if (!holdIdemKey) setHoldIdemKey(key);
      const res = await reservationService.confirmHold(activeHold.id, key);
      toast.success(`Reservation confirmed! Reference: ${res.reservation.reference_code}`);
      navigate("/bookings");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to confirm hold."));
      await loadResource();
    } finally {
      setConfirming(false);
    }
  };

  const handleCancelHold = async () => {
    if (!activeHold) return;
    setCancelling(true);
    try {
      await reservationService.cancelHold(activeHold.id);
      setActiveHold(null);
      setHoldIdemKey("");
      toast.info("Hold cancelled and inventory restored.");
      await loadResource();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to cancel hold."));
    } finally {
      setCancelling(false);
    }
  };

  if (loading || !resource) {
    return <LoadingSpinner label="Loading resource specifications..." />;
  }

  const meta = getDomainMeta(resource.domain_slug);
  const Icon = meta.icon;
  const d = resource.details || {};

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex items-center justify-between">
        <Link
          to={`/resources?domain=${resource.domain_slug}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {meta.shortLabel}
        </Link>
        <button
          type="button"
          onClick={loadResource}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5 text-brand-600" />
          Sync Inventory
        </button>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-12">
        {/* Details Column */}
        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {meta.label}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                {resource.reconciliation?.reconciled ? "Inventory Reconciled" : "Syncing"}
              </span>
            </div>

            <h1 className="mt-4 text-2xl font-extrabold text-navy-900 sm:text-3xl">
              {resource.title}
            </h1>
            <p className="mt-2 flex items-center gap-2 text-sm text-slate-600">
              <MapPin className="h-4 w-4 text-brand-600" />
              {resource.location} • Provider: <strong>{resource.provider_name}</strong>
            </p>
            <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-slate-700">
              {resource.description}
            </p>

            {/* Domain-specific Specifications */}
            <div className="mt-6 grid gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4 text-xs sm:grid-cols-2">
              {resource.domain_slug === "event_booking" && (
                <>
                  <div><span className="text-slate-500">Event Type:</span> <strong className="capitalize">{d.event_type}</strong></div>
                  <div><span className="text-slate-500">Ticket Category:</span> <strong>{d.ticket_category}</strong></div>
                  <div><span className="text-slate-500">Date:</span> <strong>{formatEventDate(d.event_date)}</strong></div>
                  <div><span className="text-slate-500">Seats Open:</span> <strong>{resource.availability?.remaining_capacity} / {resource.availability?.total_capacity}</strong></div>
                </>
              )}
              {resource.domain_slug === "ai_gpu_compute" && (
                <>
                  <div><span className="text-slate-500">GPU Model:</span> <strong>{d.gpu_model}</strong></div>
                  <div><span className="text-slate-500">GPUs Available:</span> <strong>{d.remaining_gpu_count} / {d.total_gpu_count}</strong></div>
                  <div><span className="text-slate-500">VRAM Available:</span> <strong>{d.remaining_vram_gb} / {d.total_vram_gb} GB</strong></div>
                  <div><span className="text-slate-500">CPU Cores:</span> <strong>{d.remaining_cpu_cores} / {d.total_cpu_cores}</strong></div>
                  <div><span className="text-slate-500">RAM Available:</span> <strong>{d.remaining_ram_gb} / {d.total_ram_gb} GB</strong></div>
                  <div><span className="text-slate-500">Storage Available:</span> <strong>{d.remaining_storage_gb} / {d.total_storage_gb} GB</strong></div>
                </>
              )}
              {resource.domain_slug === "ev_charging" && (
                <>
                  <div><span className="text-slate-500">Station:</span> <strong>{d.station_name}</strong></div>
                  <div><span className="text-slate-500">Connector:</span> <strong>{d.connector_type}</strong></div>
                  <div><span className="text-slate-500">Power Rating:</span> <strong>{d.power_capacity_kw} kW</strong></div>
                  <div><span className="text-slate-500">Ports:</span> <strong>{resource.units?.length || 0}</strong></div>
                </>
              )}
              {resource.domain_slug === "lab_equipment" && (
                <>
                  <div><span className="text-slate-500">Laboratory:</span> <strong>{d.laboratory_name}</strong></div>
                  <div><span className="text-slate-500">Category:</span> <strong>{d.equipment_category}</strong></div>
                  <div><span className="text-slate-500">Supervisor:</span> <strong>{d.supervisor_name}</strong></div>
                  <div><span className="text-slate-500">Max Usage:</span> <strong>{d.max_usage_minutes} mins</strong></div>
                </>
              )}
              {resource.domain_slug === "smart_parking" && (
                <>
                  <div><span className="text-slate-500">Facility:</span> <strong>{d.facility_name}</strong></div>
                  <div><span className="text-slate-500">Zone:</span> <strong>{d.parking_zone}</strong></div>
                  <div><span className="text-slate-500">Vehicle Type:</span> <strong className="capitalize">{d.vehicle_type}</strong></div>
                  <div><span className="text-slate-500">EV Compatible:</span> <strong>{d.is_ev_compatible ? "Yes" : "Standard"}</strong></div>
                </>
              )}
              {resource.domain_slug === "warehouse_logistics" && (
                <>
                  <div><span className="text-slate-500">Warehouse:</span> <strong>{d.warehouse_name}</strong></div>
                  <div><span className="text-slate-500">Dock Capacity:</span> <strong>{d.dock_capacity} units</strong></div>
                  <div><span className="text-slate-500">Load / Unload:</span> <strong>{d.default_loading_minutes}m / {d.default_unloading_minutes}m</strong></div>
                  <div><span className="text-slate-500">Cargo Types:</span> <strong>{(d.supported_cargo_types || []).join(", ")}</strong></div>
                </>
              )}
            </div>
          </div>

          {resource.units && resource.units.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-bold text-navy-900">Available Units / Slots</h2>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                {resource.units.map((u) => (
                  <div
                    key={u.id}
                    className={`rounded-xl border p-3 text-xs ${
                      u.status === "available"
                        ? "border-slate-200 bg-slate-50"
                        : "border-rose-200 bg-rose-50/50 opacity-75"
                    }`}
                  >
                    <p className="font-mono font-bold text-navy-900">{u.unit_code}</p>
                    <p className="mt-0.5 text-slate-500 capitalize">{u.status}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Reservation Action Column */}
        <div className="lg:col-span-5">
          <div className="sticky top-24 space-y-5">
            {activeHold && (
              <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-6 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-navy-900">Your Active Hold</h2>
                  <HoldCountdownBadge
                    expiresAt={activeHold.expires_at}
                    onExpire={() => {
                      toast.error("Your hold expired and inventory was released.");
                      loadResource();
                    }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-700">
                  {activeHold.unit_code ? `Unit: ${activeHold.unit_code} • ` : ""}
                  Quantity: <strong>{activeHold.quantity}</strong>
                  {activeHold.slot_start ? ` • Window: ${formatEventDate(activeHold.slot_start)}` : ""}
                </p>
                <div className="mt-4 flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={confirming}
                    onClick={handleConfirm}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {confirming ? "Confirming..." : "Confirm Reservation"}
                  </button>
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={handleCancelHold}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    <XCircle className="h-4 w-4" />
                    {cancelling ? "Releasing..." : "Cancel Hold"}
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-navy-900">Reserve {meta.shortLabel}</h2>
              <p className="mt-1 text-xs text-slate-500">
                Places a {resource.default_hold_ttl_seconds || 120}-second atomic hold before confirmation.
              </p>

              <form onSubmit={handleCreateHold} className="mt-5 space-y-4">
                {resource.domain_slug === "event_booking" && (
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">Seat Quantity</label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, resource.availability?.remaining_capacity || 1)}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                )}

                {resource.domain_slug === "ai_gpu_compute" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">GPUs</label>
                      <input type="number" min={1} value={gpuCount} onChange={(e) => setGpuCount(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">VRAM (GB)</label>
                      <input type="number" min={1} value={vramGb} onChange={(e) => setVramGb(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">CPU Cores</label>
                      <input type="number" min={1} value={cpuCores} onChange={(e) => setCpuCores(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">RAM (GB)</label>
                      <input type="number" min={1} value={ramGb} onChange={(e) => setRamGb(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Storage (GB)</label>
                      <input type="number" min={1} value={storageGb} onChange={(e) => setStorageGb(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Duration (hrs)</label>
                      <input type="number" min={1} value={computeHours} onChange={(e) => setComputeHours(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-navy-900">Job Priority</label>
                      <select value={jobPriority} onChange={(e) => setJobPriority(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                        {(d.allowed_priorities || ["low", "normal", "high", "urgent"]).map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {resource.units && resource.units.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">Select Unit / Port / Slot / Dock</label>
                    <select
                      value={unitId}
                      onChange={(e) => setUnitId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
                    >
                      <option value="">Auto-assign available unit</option>
                      {resource.units.map((u) => (
                        <option key={u.id} value={u.id} disabled={u.status !== "available"}>
                          {u.unit_code} ({u.status})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {(resource.domain_slug === "ev_charging" || resource.domain_slug === "lab_equipment") && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Start Time</label>
                      <input type="datetime-local" required value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Duration (minutes)</label>
                      <input type="number" min={15} step={15} required value={durationMins} onChange={(e) => setDurationMins(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                    </div>
                  </>
                )}

                {resource.domain_slug === "smart_parking" && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Entry Time</label>
                      <input type="datetime-local" required value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Exit Time</label>
                      <input type="datetime-local" required value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Vehicle Type</label>
                      <select value={vehicleType} onChange={(e) => setVehicleType(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm">
                        <option value="car">Car / Sedan</option>
                        <option value="suv">SUV</option>
                        <option value="two_wheeler">Two-Wheeler</option>
                        <option value="ev">Electric Vehicle</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-medium text-navy-900">
                      <input type="checkbox" checked={requireEv} onChange={(e) => setRequireEv(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
                      Require EV-compatible parking slot
                    </label>
                  </>
                )}

                {resource.domain_slug === "warehouse_logistics" && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Arrival Time</label>
                      <input type="datetime-local" required value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-navy-900">Loading (mins)</label>
                        <input type="number" min={5} required value={loadingMins} onChange={(e) => setLoadingMins(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-navy-900">Unloading (mins)</label>
                        <input type="number" min={5} required value={unloadingMins} onChange={(e) => setUnloadingMins(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-navy-900">Truck ID</label>
                        <input type="text" required placeholder="TRK-402" value={truckId} onChange={(e) => setTruckId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-navy-900">Cargo Type</label>
                        <input type="text" required value={cargoType} onChange={(e) => setCargoType(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-navy-900">Dock Load Quantity</label>
                      <input type="number" min={1} max={d.dock_capacity || 100} value={quantity} onChange={(e) => setQuantity(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm" />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={submitting || resource.status !== "active"}
                  className="w-full rounded-xl bg-brand-600 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60 transition"
                >
                  {submitting
                    ? "Locking Resource..."
                    : isAuthenticated
                    ? "Place Temporary Hold"
                    : "Sign In to Reserve"}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
