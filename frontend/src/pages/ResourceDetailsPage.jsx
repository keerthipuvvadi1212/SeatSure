import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  BellPlus,
  CheckCircle2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { resourceService } from "../services/resourceService";
import { reservationService } from "../services/reservationService";
import { eventService } from "../services/eventService";
import { innovationService } from "../services/innovationService";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage, formatEventDate, generateIdempotencyKey, getEventDisplayStatus } from "../utils/formatters";
import { getDomainMeta, normalizeVehicleType } from "../utils/domainMeta";
import LoadingSpinner from "../components/LoadingSpinner";
import HoldCountdownBadge from "../components/HoldCountdownBadge";
import StatusBadge from "../components/StatusBadge";
import EventSeatMap from "../components/selectors/EventSeatMap";
import ComputeClusterSelector from "../components/selectors/ComputeClusterSelector";
import EvStationSelector from "../components/selectors/EvStationSelector";
import LabEquipmentSelector from "../components/selectors/LabEquipmentSelector";
import ParkingLayoutSelector from "../components/selectors/ParkingLayoutSelector";
import WarehouseDockSelector from "../components/selectors/WarehouseDockSelector";
import { FadeSlideUp, ModalShell, PageTransition } from "../components/MotionPrimitives";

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
  const { isAuthenticated, hasConsumerRole, isAdmin, enableSecondaryRole } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const canReserveAsConsumer = !isAuthenticated || isAdmin || hasConsumerRole !== false;
  const [enablingConsumer, setEnablingConsumer] = useState(false);

  const [resource, setResource] = useState(null);
  const [seatMap, setSeatMap] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [activeHold, setActiveHold] = useState(null);
  const [holdIdemKey, setHoldIdemKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [joiningWaitlist, setJoiningWaitlist] = useState(false);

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

  // Group reservation modal state
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupSeats, setGroupSeats] = useState(2);
  const [groupEmails, setGroupEmails] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);

  const [slotAvailability, setSlotAvailability] = useState(null);
  const [availLoading, setAvailLoading] = useState(false);
  const [slotConflictBanner, setSlotConflictBanner] = useState("");
  const unitIdRef = useRef("");
  const selectedSeatsRef = useRef([]);

  useEffect(() => {
    unitIdRef.current = unitId;
  }, [unitId]);

  useEffect(() => {
    selectedSeatsRef.current = selectedSeats;
  }, [selectedSeats]);

  const syncEventSeatAvailability = useCallback(
    async (legacyEventId) => {
      if (!legacyEventId) return null;
      setAvailLoading(true);
      try {
        const [detail, mapData] = await Promise.all([
          resourceService.getById(id),
          eventService.getSeatMap(legacyEventId),
        ]);
        setResource(detail);
        setSeatMap(mapData);

        const currentSelected = selectedSeatsRef.current;
        if (currentSelected.length > 0 && Array.isArray(mapData?.seats)) {
          const availableSet = new Set(
            mapData.seats.filter((s) => s.state === "available").map((s) => s.label)
          );
          const stillAvail = currentSelected.filter((lbl) => availableSet.has(lbl));
          const lost = currentSelected.filter((lbl) => !availableSet.has(lbl));
          if (lost.length > 0) {
            setSelectedSeats(stillAvail);
            setQuantity(stillAvail.length > 0 ? stillAvail.length : 1);
            setSlotConflictBanner(
              `Seat(s) ${lost.join(", ")} became held or booked by another consumer and were deselected.`
            );
          }
        }
        return mapData;
      } catch {
        return null;
      } finally {
        setAvailLoading(false);
      }
    },
    [id]
  );

  const buildTimeQueryParams = useCallback(
    (slug) => {
      if (!slotStart) return {};
      const startDt = new Date(slotStart);
      if (Number.isNaN(startDt.getTime())) return {};
      if (slug === "ev_charging" || slug === "lab_equipment") {
        return {
          slot_start: startDt.toISOString(),
          duration_minutes: Number(durationMins) || 60,
        };
      }
      if (slug === "smart_parking") {
        const endDt = slotEnd ? new Date(slotEnd) : null;
        return {
          entry_time: startDt.toISOString(),
          ...(endDt && !Number.isNaN(endDt.getTime()) ? { exit_time: endDt.toISOString() } : {}),
        };
      }
      if (slug === "warehouse_logistics") {
        return {
          arrival_time: startDt.toISOString(),
          duration_minutes: (Number(loadingMins) || 45) + (Number(unloadingMins) || 45),
        };
      }
      return {};
    },
    [slotStart, slotEnd, durationMins, loadingMins, unloadingMins]
  );

  const syncSlotAvailability = useCallback(
    async (slug) => {
      if (!slug || !["ev_charging", "lab_equipment", "smart_parking", "warehouse_logistics"].includes(slug)) {
        return null;
      }
      const params = buildTimeQueryParams(slug);
      setAvailLoading(true);
      try {
        const snap = await resourceService.getAvailability(id, params);
        setSlotAvailability(snap);

        const unitsList = snap?.units || [];
        const currentSelected = unitIdRef.current;
        if (currentSelected) {
          const match = unitsList.find((u) => u.id === currentSelected);
          if (match && !match.is_available) {
            setUnitId("");
            setSlotConflictBanner(
              `${match.unit_code} is RESERVED for this time window. Choose another available port/slot or adjust your time.`
            );
          } else if (match && match.is_available) {
            setSlotConflictBanner("");
          }
        } else {
          const firstAvail = unitsList.find((u) => u.is_available);
          if (firstAvail) {
            setUnitId(firstAvail.id);
            setSlotConflictBanner("");
          }
        }
        return snap;
      } catch {
        return null;
      } finally {
        setAvailLoading(false);
      }
    },
    [id, buildTimeQueryParams]
  );

  const loadResource = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const detail = await resourceService.getById(id);
        setResource(detail);

        if (detail.domain_slug === "event_booking" && detail.legacy_event_id) {
          const mapData = await eventService.getSeatMap(detail.legacy_event_id).catch(() => null);
          setSeatMap(mapData);
        } else {
          setSeatMap(null);
        }

        if (!silent) {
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
        }
        if (detail.domain_slug === "smart_parking" && detail.details?.vehicle_type) {
          const authoritativeType = normalizeVehicleType(detail.details.vehicle_type);
          setVehicleType((prev) =>
            authoritativeType === "any" ? (prev || "car") : authoritativeType
          );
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
        if (!silent) {
          toast.error(extractErrorMessage(err, "Unable to load resource details."));
        }
      } finally {
        setLoading(false);
      }
    },
    [id, isAuthenticated, toast]
  );

  useEffect(() => {
    loadResource(false);
  }, [loadResource]);

  // Real-time availability sync when date, time, duration, or station changes
  useEffect(() => {
    if (!resource?.domain_slug) return undefined;
    const timer = setTimeout(() => {
      syncSlotAvailability(resource.domain_slug);
    }, 150);
    return () => clearTimeout(timer);
  }, [resource?.domain_slug, syncSlotAvailability]);

  // Periodic background polling (every 5s) so concurrent bookings/holds by other users sync promptly
  useEffect(() => {
    const slug = resource?.domain_slug;
    if (!slug) return undefined;
    if (slug === "event_booking" && resource.legacy_event_id) {
      const interval = setInterval(() => {
        syncEventSeatAvailability(resource.legacy_event_id);
      }, 5000);
      return () => clearInterval(interval);
    }
    if (["ev_charging", "lab_equipment", "smart_parking", "warehouse_logistics"].includes(slug)) {
      const interval = setInterval(() => {
        syncSlotAvailability(slug);
      }, 5000);
      return () => clearInterval(interval);
    }
    return undefined;
  }, [resource?.domain_slug, resource?.legacy_event_id, syncSlotAvailability, syncEventSeatAvailability]);

  const buildDomainPayload = () => {
    const slug = resource.domain_slug;
    if (slug === "event_booking") {
      const qty = selectedSeats.length > 0 ? selectedSeats.length : Number(quantity);
      return selectedSeats.length > 0 ? { quantity: qty, seat_labels: selectedSeats } : { quantity: qty };
    }
    if (slug === "ai_gpu_compute") {
      return {
        gpu_count: Number(gpuCount),
        vram_gb: Number(vramGb),
        cpu_cores: Number(cpuCores),
        ram_gb: Number(ramGb),
        storage_gb: Number(storageGb),
        compute_duration_hours: Number(computeHours),
        job_priority: jobPriority,
      };
    }
    if (slug === "ev_charging" || slug === "lab_equipment") {
      return {
        unit_id: unitId || undefined,
        slot_start: new Date(slotStart).toISOString(),
        duration_minutes: Number(durationMins),
      };
    }
    if (slug === "smart_parking") {
      const authoritative = normalizeVehicleType(resource.details?.vehicle_type);
      const selectedType = authoritative === "any" ? normalizeVehicleType(vehicleType) : authoritative;
      return {
        unit_id: unitId || undefined,
        entry_time: new Date(slotStart).toISOString(),
        exit_time: new Date(slotEnd).toISOString(),
        vehicle_type: selectedType,
        require_ev: requireEv,
      };
    }
    if (slug === "warehouse_logistics") {
      return {
        unit_id: unitId || undefined,
        arrival_time: new Date(slotStart).toISOString(),
        loading_duration_minutes: Number(loadingMins),
        unloading_duration_minutes: Number(unloadingMins),
        truck_id: truckId.trim(),
        cargo_type: cargoType.trim(),
        quantity: Number(quantity),
      };
    }
    return { quantity: Number(quantity) };
  };

  const handleCreateHold = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate("/login", { state: { from: { pathname: `/resources/${id}` } } });
      return;
    }

    const payload = buildDomainPayload();
    setSubmitting(true);
    try {
      const hold = await resourceService.hold(id, payload);
      setActiveHold(hold);
      setSelectedSeats([]);
      setSlotConflictBanner("");
      setHoldIdemKey(generateIdempotencyKey());
      toast.success(`Hold created! Confirm within ${resource.default_hold_ttl_seconds || 120}s.`);
      await Promise.all([
        loadResource(true),
        syncSlotAvailability(resource.domain_slug),
        syncEventSeatAvailability(resource.legacy_event_id),
      ]);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to create hold."));
      await Promise.all([
        syncSlotAvailability(resource?.domain_slug),
        syncEventSeatAvailability(resource?.legacy_event_id),
      ]);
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
      await Promise.all([loadResource(true), syncEventSeatAvailability(resource?.legacy_event_id)]);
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
      await Promise.all([
        loadResource(true),
        syncSlotAvailability(resource?.domain_slug),
        syncEventSeatAvailability(resource?.legacy_event_id),
      ]);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to cancel hold."));
    } finally {
      setCancelling(false);
    }
  };

  const handleJoinWaitlist = async () => {
    if (!isAuthenticated) {
      navigate("/login", { state: { from: { pathname: `/resources/${id}` } } });
      return;
    }
    setJoiningWaitlist(true);
    try {
      const wlPayload = { requested_quantity: Number(quantity) || 1 };
      if (
        slotStart &&
        ["ev_charging", "lab_equipment", "smart_parking", "warehouse_logistics"].includes(resource.domain_slug)
      ) {
        const startIso = new Date(slotStart).toISOString();
        const endDate =
          resource.domain_slug === "smart_parking" && slotEnd
            ? new Date(slotEnd)
            : new Date(new Date(slotStart).getTime() + (Number(durationMins) || 60) * 60000);
        wlPayload.slot_start = startIso;
        wlPayload.slot_end = endDate.toISOString();
      }
      await innovationService.joinWaitlist(id, wlPayload);
      toast.success("Added to Smart Waitlist! You will be notified as soon as capacity opens.");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to join waitlist."));
    } finally {
      setJoiningWaitlist(false);
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate("/login", { state: { from: { pathname: `/resources/${id}` } } });
      return;
    }
    setCreatingGroup(true);
    try {
      const emails = groupEmails
        .split(/[,\n]/)
        .map((item) => item.trim())
        .filter(Boolean);
      const holdParams = buildDomainPayload();
      holdParams.quantity = Number(groupSeats);
      await innovationService.createGroup({
        resource_id: id,
        group_name: groupName.trim(),
        total_seats: Number(groupSeats),
        participant_emails: emails,
        hold_params: holdParams,
      });
      toast.success("Group reservation created! Invitations sent to participants.");
      setShowGroupModal(false);
      navigate("/bookings");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Unable to create group reservation."));
    } finally {
      setCreatingGroup(false);
    }
  };

  if (loading || !resource) {
    return <LoadingSpinner label="Loading resource specifications..." />;
  }

  const meta = getDomainMeta(resource.domain_slug);
  const Icon = meta.icon;
  const d = resource.details || {};
  const displayStatus = getEventDisplayStatus(resource);
  const isMaintenance = displayStatus === "maintenance";
  const isCompleted = displayStatus === "completed";
  const remainingCap = resource.availability?.remaining_capacity ?? 0;
  const liveUnits = slotAvailability?.units || resource.units || [];
  const isTimeSlotDomain = [
    "ev_charging",
    "lab_equipment",
    "smart_parking",
    "warehouse_logistics",
  ].includes(resource.domain_slug);
  const availableUnitsCount = liveUnits.filter((u) =>
    u.availability_status ? u.availability_status === "available" : u.status === "available"
  ).length;
  const noUnitsAvailableForSlot =
    isTimeSlotDomain && liveUnits.length > 0 && availableUnitsCount === 0;

  return (
    <PageTransition className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/resources?domain=${resource.domain_slug}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {meta.shortLabel}
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowGroupModal(true)}
            disabled={isMaintenance}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
          >
            <Users className="h-3.5 w-3.5" />
            Group Booking
          </button>
          <button
            type="button"
            onClick={() => {
              loadResource(true);
              syncSlotAvailability(resource.domain_slug);
              syncEventSeatAvailability(resource.legacy_event_id);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-indigo-600 ${availLoading ? "animate-spin" : ""}`} />
            Sync Inventory
          </button>
        </div>
      </div>

      {isCompleted && (
        <div className="mt-5 flex items-start gap-3 rounded-2xl border border-slate-300 bg-slate-100/90 p-4 text-sm text-slate-800 shadow-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" />
          <div>
            <p className="font-bold">Event Completed</p>
            <p className="mt-0.5 text-xs">
              This event took place on {formatEventDate(d.event_date)} IST and is no longer accepting new reservations.
            </p>
          </div>
        </div>
      )}

      {isMaintenance && (
        <div className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 shadow-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold">Scheduled Maintenance Active</p>
            <p className="mt-0.5 text-xs">
              {resource.maintenance_reason ||
                "This resource is temporarily under maintenance and new reservations are paused."}
            </p>
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-12">
        {/* Details + Interactive Domain Selector */}
        <div className="space-y-6 lg:col-span-7">
          <FadeSlideUp className="glass-card rounded-2xl p-6 sm:p-8 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${meta.badgeClass}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {meta.label}
              </span>
              <StatusBadge status={displayStatus} />
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                {resource.reconciliation?.reconciled ? "Inventory Reconciled" : "Syncing"}
              </span>
              {resource.requires_approval && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Provider Approval Required
                </span>
              )}
            </div>

            <h1 className="mt-4 text-2xl font-extrabold text-navy-900 sm:text-3xl">
              {resource.title}
            </h1>
            <p className="mt-2 flex items-center gap-2 text-sm text-slate-600">
              <MapPin className="h-4 w-4 text-indigo-600" />
              {resource.location} • Provider: <strong>{resource.provider_name}</strong>
              {resource.price_per_unit > 0 && (
                <span className="ml-2 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700">
                  ${Number(resource.price_per_unit).toFixed(2)} / unit
                </span>
              )}
            </p>
            <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-slate-700">
              {resource.description}
            </p>
          </FadeSlideUp>

          {/* Interactive Domain Selection Canvas */}
          <FadeSlideUp delay={0.05} className="glass-card rounded-2xl p-6 shadow-sm">
            <h2 className="mb-3 text-base font-bold text-navy-900">
              Configure {meta.shortLabel} Selection
            </h2>

            {resource.domain_slug === "event_booking" && (
              <EventSeatMap
                seatMap={seatMap}
                selectedSeats={selectedSeats}
                onChangeSelectedSeats={(next) => {
                  setSelectedSeats(next);
                  if (next.length > 0) setQuantity(next.length);
                }}
                maxSelectable={Math.min(10, Math.max(1, remainingCap))}
                disabled={isMaintenance || isCompleted || submitting || remainingCap <= 0}
              />
            )}

            {resource.domain_slug === "ai_gpu_compute" && (
              <ComputeClusterSelector
                details={d}
                gpuCount={gpuCount}
                setGpuCount={setGpuCount}
                vramGb={vramGb}
                setVramGb={setVramGb}
                cpuCores={cpuCores}
                setCpuCores={setCpuCores}
                ramGb={ramGb}
                setRamGb={setRamGb}
                storageGb={storageGb}
                setStorageGb={setStorageGb}
                computeHours={computeHours}
                setComputeHours={setComputeHours}
                jobPriority={jobPriority}
                setJobPriority={setJobPriority}
                disabled={isMaintenance || submitting}
              />
            )}

            {resource.domain_slug === "ev_charging" && (
              <EvStationSelector
                details={d}
                units={liveUnits}
                unitId={unitId}
                setUnitId={(nextId) => {
                  setUnitId(nextId);
                  setSlotConflictBanner("");
                }}
                slotStart={slotStart}
                setSlotStart={setSlotStart}
                durationMins={durationMins}
                setDurationMins={setDurationMins}
                loadingAvailability={availLoading}
                lastSyncedAt={slotAvailability?.checked_at}
                onRefreshAvailability={() => syncSlotAvailability(resource.domain_slug)}
                disabled={isMaintenance || submitting}
              />
            )}

            {resource.domain_slug === "lab_equipment" && (
              <LabEquipmentSelector
                resource={resource}
                details={d}
                units={liveUnits}
                unitId={unitId}
                setUnitId={(nextId) => {
                  setUnitId(nextId);
                  setSlotConflictBanner("");
                }}
                slotStart={slotStart}
                setSlotStart={setSlotStart}
                durationMins={durationMins}
                setDurationMins={setDurationMins}
                disabled={isMaintenance || submitting}
              />
            )}

            {resource.domain_slug === "smart_parking" && (
              <ParkingLayoutSelector
                details={d}
                units={liveUnits}
                unitId={unitId}
                setUnitId={(nextId) => {
                  setUnitId(nextId);
                  setSlotConflictBanner("");
                }}
                slotStart={slotStart}
                setSlotStart={setSlotStart}
                slotEnd={slotEnd}
                setSlotEnd={setSlotEnd}
                vehicleType={vehicleType}
                setVehicleType={setVehicleType}
                requireEv={requireEv}
                setRequireEv={setRequireEv}
                disabled={isMaintenance || submitting}
              />
            )}

            {resource.domain_slug === "warehouse_logistics" && (
              <WarehouseDockSelector
                details={d}
                units={liveUnits}
                unitId={unitId}
                setUnitId={(nextId) => {
                  setUnitId(nextId);
                  setSlotConflictBanner("");
                }}
                slotStart={slotStart}
                setSlotStart={setSlotStart}
                truckId={truckId}
                setTruckId={setTruckId}
                cargoType={cargoType}
                setCargoType={setCargoType}
                loadingMins={loadingMins}
                setLoadingMins={setLoadingMins}
                unloadingMins={unloadingMins}
                setUnloadingMins={setUnloadingMins}
                disabled={isMaintenance || submitting}
              />
            )}
          </FadeSlideUp>
        </div>

        {/* Reservation Action Column */}
        <div className="lg:col-span-5">
          <div className="space-y-5 lg:sticky lg:top-24">
            {activeHold && (
              <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/85 p-6 shadow-md backdrop-blur">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-navy-900">Your Active Hold</h2>
                  <HoldCountdownBadge
                    expiresAt={activeHold.expires_at}
                    onExpire={() => {
                      toast.error("Your hold expired and inventory was released.");
                      loadResource(true);
                      syncEventSeatAvailability(resource.legacy_event_id);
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

            <div className="glass-card rounded-2xl p-6 shadow-md">
              <h2 className="text-lg font-bold text-navy-900">Lock {meta.shortLabel}</h2>
              <p className="mt-1 text-xs text-slate-500">
                Places a {resource.default_hold_ttl_seconds || 120}-second atomic PostgreSQL hold before confirmation.
              </p>

              <form onSubmit={handleCreateHold} className="mt-5 space-y-4">
                {resource.domain_slug === "event_booking" && selectedSeats.length === 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">Seat Quantity</label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, remainingCap)}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                )}

                {resource.domain_slug === "event_booking" && selectedSeats.length > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs">
                    <div>
                      <span className="font-semibold text-indigo-800">Selected Seats:</span>{" "}
                      <span className="font-mono font-bold text-navy-900">
                        {selectedSeats.join(", ")}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSeats([]);
                        setQuantity(1);
                      }}
                      className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {resource.domain_slug === "warehouse_logistics" && (
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">Dock Load Quantity</label>
                    <input
                      type="number"
                      min={1}
                      max={d.dock_capacity || 100}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                    />
                  </div>
                )}

                {slotConflictBanner && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                    {slotConflictBanner}
                  </div>
                )}

                {!canReserveAsConsumer && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="font-semibold">Provider-Only Account</p>
                    <p className="mt-0.5">
                      Enable Consumer access on your account to reserve resources across domains.
                    </p>
                    <button
                      type="button"
                      disabled={enablingConsumer}
                      onClick={async () => {
                        setEnablingConsumer(true);
                        try {
                          await enableSecondaryRole({ role: "CONSUMER", switch_to_enabled: false });
                          toast.success("Consumer access enabled! You can now hold and confirm reservations.");
                        } catch (err) {
                          toast.error(extractErrorMessage(err, "Unable to enable Consumer role."));
                        } finally {
                          setEnablingConsumer(false);
                        }
                      }}
                      className="mt-2 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                    >
                      {enablingConsumer ? "Enabling..." : "Enable Consumer Access Now"}
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || isMaintenance || isCompleted || noUnitsAvailableForSlot || !canReserveAsConsumer}
                  className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3 text-sm font-semibold text-white shadow-md hover:from-indigo-700 hover:to-violet-700 disabled:opacity-60 transition"
                >
                  {isCompleted
                    ? "Event Completed"
                    : isMaintenance
                    ? "Under Maintenance"
                    : noUnitsAvailableForSlot
                    ? "All Ports / Slots Reserved for Window"
                    : submitting
                    ? "Locking Resource..."
                    : isAuthenticated
                    ? "Place Temporary Hold"
                    : "Sign In to Reserve"}
                </button>
              </form>

              {/* Smart Waitlist Fallback */}
              <div className="mt-5 border-t border-slate-100 pt-4">
                <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-xs font-semibold text-navy-900">Need backup availability?</p>
                    <p className="text-[11px] text-slate-500">
                      Join the priority waitlist to get notified automatically on release.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={joiningWaitlist}
                    onClick={handleJoinWaitlist}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <BellPlus className="h-3.5 w-3.5" />
                    {joiningWaitlist ? "Joining..." : "Join Waitlist"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Group Reservation Modal */}
      <ModalShell isOpen={showGroupModal} onClose={() => setShowGroupModal(false)} maxWidth="max-w-md">
        {showGroupModal && (
          <div className="w-full rounded-2xl border border-indigo-100 bg-white/95 p-5 shadow-2xl backdrop-blur-xl sm:p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-navy-900">Create Group Reservation</h3>
              <button
                type="button"
                onClick={() => setShowGroupModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Lock capacity atomically for your entire group and track participant confirmations.
            </p>
            <form onSubmit={handleCreateGroup} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Group Name</label>
                <input
                  type="text"
                  required
                  placeholder="AI Research Cohort"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">Total Seats / Units</label>
                <input
                  type="number"
                  min={2}
                  max={25}
                  required
                  value={groupSeats}
                  onChange={(e) => setGroupSeats(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Participant Emails (comma or newline separated)
                </label>
                <textarea
                  rows={3}
                  placeholder="teammate1@domain.com, teammate2@domain.com"
                  value={groupEmails}
                  onChange={(e) => setGroupEmails(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={creatingGroup}
                className="btn-futuristic w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 text-sm font-semibold text-white hover:from-indigo-700 hover:to-violet-700 disabled:opacity-60"
              >
                {creatingGroup ? "Creating Group Hold..." : "Lock Group & Send Invites"}
              </button>
            </form>
          </div>
        )}
      </ModalShell>
    </PageTransition>
  );
}
