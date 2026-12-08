import {
  CalendarDays,
  Cpu,
  Zap,
  Microscope,
  Car,
  Warehouse,
} from "lucide-react";

export const DOMAIN_META = {
  event_booking: {
    slug: "event_booking",
    label: "Event Booking",
    shortLabel: "Events",
    icon: CalendarDays,
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    strategyLabel: "Quantity Inventory",
  },
  ai_gpu_compute: {
    slug: "ai_gpu_compute",
    label: "AI & GPU Compute",
    shortLabel: "GPU Compute",
    icon: Cpu,
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
    strategyLabel: "Multi-Resource Compute Pool",
  },
  ev_charging: {
    slug: "ev_charging",
    label: "EV Charging",
    shortLabel: "EV Charging",
    icon: Zap,
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    strategyLabel: "Unique Port + Time Slot",
  },
  lab_equipment: {
    slug: "lab_equipment",
    label: "Research & Lab Equipment",
    shortLabel: "Lab Equipment",
    icon: Microscope,
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    strategyLabel: "Unique Instrument + Time Slot",
  },
  smart_parking: {
    slug: "smart_parking",
    label: "Smart Parking",
    shortLabel: "Smart Parking",
    icon: Car,
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    strategyLabel: "Unique Slot + Time Window",
  },
  warehouse_logistics: {
    slug: "warehouse_logistics",
    label: "Warehouse & Logistics",
    shortLabel: "Logistics Docks",
    icon: Warehouse,
    badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
    strategyLabel: "Dock Window + Capacity",
  },
};

export function getDomainMeta(slug) {
  return DOMAIN_META[slug] || DOMAIN_META.event_booking;
}
