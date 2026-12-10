import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, PlusCircle, AlertCircle } from "lucide-react";
import { resourceService } from "../services/resourceService";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";
import { PageTransition } from "../components/MotionPrimitives";

export default function AddResourcePage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [domainSlug, setDomainSlug] = useState("event_booking");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [pricePerUnit, setPricePerUnit] = useState(0);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Event
  const [eventType, setEventType] = useState("conference");
  const [ticketCategory, setTicketCategory] = useState("General");
  const [eventDate, setEventDate] = useState("");
  const [capacity, setCapacity] = useState(100);

  // Compute
  const [gpuModel, setGpuModel] = useState("NVIDIA H100 80GB");
  const [gpuCount, setGpuCount] = useState(8);
  const [vramPerGpu, setVramPerGpu] = useState(80);
  const [cpuCores, setCpuCores] = useState(128);
  const [ramGb, setRamGb] = useState(512);
  const [storageGb, setStorageGb] = useState(4000);
  const [maxComputeHours, setMaxComputeHours] = useState(48);

  // EV Charging
  const [stationName, setStationName] = useState("");
  const [connectorType, setConnectorType] = useState("CCS2");
  const [powerKw, setPowerKw] = useState(150);
  const [portCount, setPortCount] = useState(4);

  // Lab Equipment
  const [labName, setLabName] = useState("");
  const [eqCategory, setEqCategory] = useState("Electron Microscopy");
  const [supervisorName, setSupervisorName] = useState("");
  const [maxUsageMins, setMaxUsageMins] = useState(180);
  const [eqUnitCount, setEqUnitCount] = useState(2);

  // Smart Parking
  const [facilityName, setFacilityName] = useState("");
  const [parkingZone, setParkingZone] = useState("Level-B1");
  const [vehicleType, setVehicleType] = useState("car");
  const [isEvCompatible, setIsEvCompatible] = useState(true);
  const [slotCount, setSlotCount] = useState(10);

  // Warehouse
  const [warehouseName, setWarehouseName] = useState("");
  const [cargoTypes, setCargoTypes] = useState("Pallets, Cold Chain, General Freight");
  const [dockCapacity, setDockCapacity] = useState(20);
  const [loadMins, setLoadMins] = useState(45);
  const [unloadMins, setUnloadMins] = useState(45);
  const [dockCount, setDockCount] = useState(4);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    let details = {};
    if (domainSlug === "event_booking") {
      if (!eventDate) {
        setError("Event date is required.");
        return;
      }
      details = {
        event_type: eventType,
        ticket_category: ticketCategory,
        event_date: new Date(eventDate).toISOString(),
        capacity: Number(capacity),
      };
    } else if (domainSlug === "ai_gpu_compute") {
      details = {
        gpu_model: gpuModel,
        gpu_count: Number(gpuCount),
        vram_per_gpu_gb: Number(vramPerGpu),
        cpu_cores: Number(cpuCores),
        ram_gb: Number(ramGb),
        storage_gb: Number(storageGb),
        max_compute_duration_hours: Number(maxComputeHours),
      };
    } else if (domainSlug === "ev_charging") {
      details = {
        station_name: stationName || title,
        connector_type: connectorType,
        power_capacity_kw: Number(powerKw),
        port_count: Number(portCount),
      };
    } else if (domainSlug === "lab_equipment") {
      details = {
        laboratory_name: labName,
        equipment_category: eqCategory,
        supervisor_name: supervisorName,
        max_usage_minutes: Number(maxUsageMins),
        unit_count: Number(eqUnitCount),
      };
    } else if (domainSlug === "smart_parking") {
      details = {
        facility_name: facilityName || title,
        parking_zone: parkingZone,
        vehicle_type: vehicleType,
        is_ev_compatible: isEvCompatible,
        slot_count: Number(slotCount),
      };
    } else if (domainSlug === "warehouse_logistics") {
      details = {
        warehouse_name: warehouseName || title,
        supported_cargo_types: cargoTypes,
        dock_capacity: Number(dockCapacity),
        default_loading_minutes: Number(loadMins),
        default_unloading_minutes: Number(unloadMins),
        dock_count: Number(dockCount),
      };
    }

    setSubmitting(true);
    try {
      const created = await resourceService.create({
        domain_slug: domainSlug,
        title: title.trim(),
        description: description.trim(),
        location: location.trim(),
        price_per_unit: Number(pricePerUnit) || 0,
        requires_approval: Boolean(requiresApproval),
        details,
      });
      toast.success(`Published "${created.title}"!`);
      navigate(`/resources/${created.id}`);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to publish resource."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageTransition className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Link
        to="/provider"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-navy-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Provider Console
      </Link>

      <div className="mt-5 glass-card rounded-2xl p-6 sm:p-8 shadow-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <PlusCircle className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-navy-900">Publish Reservable Resource</h1>
            <p className="text-xs text-slate-500">
              Choose a domain module and configure capacity or reservable units
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label className="block text-sm font-medium text-navy-900">Domain Module</label>
            <select
              value={domainSlug}
              onChange={(e) => setDomainSlug(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-navy-900"
            >
              <option value="event_booking">A. Event Booking</option>
              <option value="ai_gpu_compute">B. AI & GPU Compute Reservation</option>
              <option value="ev_charging">C. EV Charging Reservation</option>
              <option value="lab_equipment">D. Research & Laboratory Equipment</option>
              <option value="smart_parking">E. Smart Parking Allocation</option>
              <option value="warehouse_logistics">F. Warehouse & Logistics Scheduling</option>
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-navy-900">Resource Title</label>
              <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Central Fast-Charge Hub" className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-navy-900">Location / Venue</label>
              <input type="text" required value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g., Bengaluru Tech Park" className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-navy-900">Description</label>
            <textarea rows={3} required value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm" />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-navy-900">Price Per Unit (USD, optional)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={pricePerUnit}
                onChange={(e) => setPricePerUnit(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
            <label className="flex items-center gap-2.5 self-end rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-2.5 text-xs font-semibold text-navy-900 cursor-pointer">
              <input
                type="checkbox"
                checked={requiresApproval}
                onChange={(e) => setRequiresApproval(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              Require provider approval before check-in
            </label>
          </div>

          {/* Domain-specific Configuration */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Domain Specifications
            </h2>

            {domainSlug === "event_booking" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Event Type</label>
                  <select value={eventType} onChange={(e) => setEventType(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                    <option value="conference">Conference</option>
                    <option value="workshop">Workshop</option>
                    <option value="college_fest">College Fest</option>
                    <option value="hackathon">Hackathon</option>
                    <option value="seminar">Seminar</option>
                    <option value="concert">Concert</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Ticket Category</label>
                  <input type="text" required value={ticketCategory} onChange={(e) => setTicketCategory(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Event Date & Time</label>
                  <input type="datetime-local" required value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Seat Capacity</label>
                  <input type="number" min={1} required value={capacity} onChange={(e) => setCapacity(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
              </div>
            )}

            {domainSlug === "ai_gpu_compute" && (
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-navy-900">GPU Model</label>
                  <input type="text" required value={gpuModel} onChange={(e) => setGpuModel(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">GPU Count</label>
                  <input type="number" min={1} required value={gpuCount} onChange={(e) => setGpuCount(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">VRAM / GPU (GB)</label>
                  <input type="number" min={1} required value={vramPerGpu} onChange={(e) => setVramPerGpu(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Total CPU Cores</label>
                  <input type="number" min={1} required value={cpuCores} onChange={(e) => setCpuCores(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Total RAM (GB)</label>
                  <input type="number" min={1} required value={ramGb} onChange={(e) => setRamGb(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Storage (GB)</label>
                  <input type="number" min={1} required value={storageGb} onChange={(e) => setStorageGb(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Max Duration (hrs)</label>
                  <input type="number" min={1} required value={maxComputeHours} onChange={(e) => setMaxComputeHours(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
              </div>
            )}

            {domainSlug === "ev_charging" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Station Name</label>
                  <input type="text" required value={stationName} onChange={(e) => setStationName(e.target.value)} placeholder="GridCharge Plaza" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Connector Type</label>
                  <select value={connectorType} onChange={(e) => setConnectorType(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                    <option value="CCS2">CCS2</option>
                    <option value="CHAdeMO">CHAdeMO</option>
                    <option value="Type2">Type2</option>
                    <option value="NACS">Tesla NACS</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Power Capacity (kW)</label>
                  <input type="number" min={1} required value={powerKw} onChange={(e) => setPowerKw(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Number of Ports</label>
                  <input type="number" min={1} max={50} required value={portCount} onChange={(e) => setPortCount(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
              </div>
            )}

            {domainSlug === "lab_equipment" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Laboratory Name</label>
                  <input type="text" required value={labName} onChange={(e) => setLabName(e.target.value)} placeholder="Materials Nano Lab" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Equipment Category</label>
                  <input type="text" required value={eqCategory} onChange={(e) => setEqCategory(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Supervisor Name</label>
                  <input type="text" required value={supervisorName} onChange={(e) => setSupervisorName(e.target.value)} placeholder="Dr. Meera Nair" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Max Usage (mins) & Units</label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input type="number" min={15} required value={maxUsageMins} onChange={(e) => setMaxUsageMins(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    <input type="number" min={1} max={50} required value={eqUnitCount} onChange={(e) => setEqUnitCount(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                </div>
              </div>
            )}

            {domainSlug === "smart_parking" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Facility Name</label>
                  <input type="text" required value={facilityName} onChange={(e) => setFacilityName(e.target.value)} placeholder="Metro Central Garage" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Parking Zone</label>
                  <input type="text" required value={parkingZone} onChange={(e) => setParkingZone(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Vehicle Type</label>
                  <select value={vehicleType} onChange={(e) => setVehicleType(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                    <option value="car">Car</option>
                    <option value="bike">Bike</option>
                    <option value="suv">SUV</option>
                    <option value="ev">Electric Vehicle</option>
                    <option value="any">Any Vehicle</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Number of Parking Slots</label>
                  <input type="number" min={1} max={200} required value={slotCount} onChange={(e) => setSlotCount(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-navy-900 sm:col-span-2">
                  <input type="checkbox" checked={isEvCompatible} onChange={(e) => setIsEvCompatible(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
                  Slots are EV-compatible
                </label>
              </div>
            )}

            {domainSlug === "warehouse_logistics" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Warehouse Name</label>
                  <input type="text" required value={warehouseName} onChange={(e) => setWarehouseName(e.target.value)} placeholder="North Freight Hub" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Supported Cargo Types</label>
                  <input type="text" required value={cargoTypes} onChange={(e) => setCargoTypes(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Dock Capacity & Dock Count</label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input type="number" min={1} required value={dockCapacity} onChange={(e) => setDockCapacity(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    <input type="number" min={1} max={50} required value={dockCount} onChange={(e) => setDockCount(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-navy-900">Default Load / Unload (mins)</label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input type="number" min={5} required value={loadMins} onChange={(e) => setLoadMins(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    <input type="number" min={5} required value={unloadMins} onChange={(e) => setUnloadMins(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link to="/provider" className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="btn-futuristic min-h-[44px] rounded-xl bg-gradient-to-r from-brand-600 to-violet-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-brand-700 hover:to-violet-700 disabled:opacity-60"
            >
              {submitting ? "Publishing..." : "Publish Resource"}
            </button>
          </div>
        </form>
      </div>
    </PageTransition>
  );
}
