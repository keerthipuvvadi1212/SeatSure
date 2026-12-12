import { MapPin, ArrowRight, Layers } from "lucide-react";
import { Link } from "react-router-dom";
import { getDomainMeta, getVehicleTypeMeta } from "../utils/domainMeta";
import { formatEventDate, getEventDisplayStatus } from "../utils/formatters";
import StatusBadge from "./StatusBadge";

function formatUnitMetric(resource, unitWord) {
  const us = resource.unit_summary;
  if (us && typeof us.total_units === "number") {
    if (us.reserved_units > 0) {
      return `Total ${us.total_units} ${unitWord} • ${us.available_units} available, ${us.reserved_units} reserved`;
    }
    return `${us.available_units} / ${us.total_units} ${unitWord} available`;
  }
  return `${resource.unit_count || 0} ${unitWord}`;
}

function renderKeyMetrics(resource) {
  const d = resource.details || {};
  switch (resource.domain_slug) {
    case "event_booking": {
      const rem = resource.availability?.remaining_capacity ?? 0;
      const tot = resource.availability?.total_capacity ?? 0;
      return `${rem} / ${tot} seats open • ${d.ticket_category || "General"} • ${formatEventDate(d.event_date)}`;
    }
    case "ai_gpu_compute":
      return `${d.remaining_gpu_count ?? 0}/${d.total_gpu_count ?? 0}× ${d.gpu_model || "GPU"} • ${d.remaining_vram_gb ?? 0} GB VRAM • ${d.remaining_cpu_cores ?? 0} vCPU`;
    case "ev_charging":
      return `${d.connector_type || "Fast Charge"} • ${d.power_capacity_kw || 0} kW • ${formatUnitMetric(resource, "ports")}`;
    case "lab_equipment":
      return `${d.equipment_category || "Instrument"} • Supervisor: ${d.supervisor_name || "Assigned"} • ${formatUnitMetric(resource, "units")}`;
    case "smart_parking": {
      const vMeta = getVehicleTypeMeta(d.vehicle_type);
      return `Zone ${d.parking_zone || "-"} • ${vMeta.label} Parking${d.is_ev_compatible ? " • EV Ready" : ""} • ${formatUnitMetric(resource, "slots")}`;
    }
    case "warehouse_logistics":
      return `Cap ${d.dock_capacity || 0} • ${formatUnitMetric(resource, "docks")} • Cargo: ${(d.supported_cargo_types || []).slice(0, 2).join(", ")}`;
    default:
      return formatUnitMetric(resource, "units");
  }
}

export default function ResourceCard({ resource }) {
  const meta = getDomainMeta(resource.domain_slug);
  const Icon = meta.icon;
  const displayStatus = getEventDisplayStatus(resource);

  return (
    <article className="glow-border-card glass-card group flex flex-col justify-between rounded-2xl p-5 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-brand-300 hover:shadow-glass-hover">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
          >
            <Icon className="h-3.5 w-3.5" />
            {meta.shortLabel}
          </span>
          <StatusBadge status={displayStatus} />
        </div>

        <h3 className="mt-3 text-lg font-bold text-navy-900 group-hover:text-brand-700 transition line-clamp-2">
          {resource.title}
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 line-clamp-2">{resource.description}</p>

        <div className="mt-4 space-y-2 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate">{resource.location}</span>
          </div>
          <div className="flex items-start gap-2">
            <Layers className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
            <span className="font-medium text-navy-800">{renderKeyMetrics(resource)}</span>
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-3 flex items-center justify-between text-[11px] text-slate-400">
          <span>Provider: {resource.provider_name || "Verified"}</span>
          <span>Hold TTL: {resource.default_hold_ttl_seconds || 120}s</span>
        </div>
        <Link
          to={`/resources/${resource.id}`}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 transition"
        >
          Check Availability & Reserve
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </article>
  );
}
