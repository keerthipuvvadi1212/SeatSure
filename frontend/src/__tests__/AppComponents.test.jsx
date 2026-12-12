import axios from "axios";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { resolveApiBaseUrl } from "../services/api";
import EventCard from "../components/EventCard";
import ResourceCard from "../components/ResourceCard";
import NotFoundPage from "../pages/NotFoundPage";
import EventSeatMap from "../components/selectors/EventSeatMap";
import ComputeClusterSelector from "../components/selectors/ComputeClusterSelector";
import EvStationSelector from "../components/selectors/EvStationSelector";
import ParkingLayoutSelector from "../components/selectors/ParkingLayoutSelector";
import DomainFilmstripCarousel from "../components/DomainFilmstripCarousel";
import AmbientBackground from "../components/AmbientBackground";
import VerifyEmailPage from "../pages/VerifyEmailPage";
import MainLayout from "../layouts/MainLayout";
import UserDashboardPage from "../pages/UserDashboardPage";
import ProviderDashboardPage from "../pages/ProviderDashboardPage";
import { AuthContext } from "../context/AuthContext";
import { ToastProvider } from "../context/ToastContext";
import { bookingService } from "../services/bookingService";
import { holdService } from "../services/holdService";
import { providerService } from "../services/providerService";
import { reservationService } from "../services/reservationService";
import { resourceService } from "../services/resourceService";
import { domainService } from "../services/domainService";
import { innovationService } from "../services/innovationService";
import { formatCountdown, formatEventDate, getEventDisplayStatus } from "../utils/formatters";
import { getDomainMeta } from "../utils/domainMeta";

describe("formatters and domain metadata", () => {
  it("formats countdown seconds as MM:SS", () => {
    expect(formatCountdown(125)).toBe("02:05");
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(-3)).toBe("00:00");
  });

  it("provides metadata for all 6 SeatSure domains", () => {
    for (const slug of [
      "event_booking",
      "ai_gpu_compute",
      "ev_charging",
      "lab_equipment",
      "smart_parking",
      "warehouse_logistics",
    ]) {
      const meta = getDomainMeta(slug);
      expect(meta.slug).toBe(slug);
      expect(meta.label).toBeTruthy();
    }
  });
});

describe("EventCard", () => {
  it("renders event details, capacity, and available seats", () => {
    const sampleEvent = {
      id: "11111111-1111-1111-1111-111111111111",
      name: "Cloud Native Summit",
      description: "Distributed systems deep dive",
      location: "Bengaluru",
      event_date: "2027-06-15T14:00:00Z",
      capacity: 100,
      remaining_seats: 24,
      available_seats: 24,
    };

    render(
      <MemoryRouter>
        <EventCard event={sampleEvent} />
      </MemoryRouter>
    );

    expect(screen.getByText("Cloud Native Summit")).toBeInTheDocument();
    expect(screen.getByText(/24 available/i)).toBeInTheDocument();
    expect(screen.getByText(/24 of 100 seats open/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Select Seats/i })).toHaveAttribute(
      "href",
      "/events/11111111-1111-1111-1111-111111111111"
    );
  });

  it("shows Sold Out badge when zero seats remain", () => {
    const soldOutEvent = {
      id: "22222222-2222-2222-2222-222222222222",
      name: "Sold Out Concert",
      description: "Full house",
      location: "Mumbai",
      event_date: "2027-07-01T18:00:00Z",
      capacity: 50,
      remaining_seats: 0,
      available_seats: 0,
    };

    render(
      <MemoryRouter>
        <EventCard event={soldOutEvent} />
      </MemoryRouter>
    );

    expect(screen.getByText("Sold Out")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View Details/i })).toBeInTheDocument();
  });
});

describe("ResourceCard", () => {
  it("renders multi-domain GPU compute specs cleanly", () => {
    const gpuResource = {
      id: "33333333-3333-3333-3333-333333333333",
      domain_slug: "ai_gpu_compute",
      title: "H100 AI Training Cluster",
      description: "Multi-node GPU pool",
      location: "Hyderabad",
      status: "active",
      provider_name: "Horizon Compute",
      default_hold_ttl_seconds: 120,
      details: {
        gpu_model: "NVIDIA H100",
        total_gpu_count: 8,
        remaining_gpu_count: 6,
        remaining_vram_gb: 480,
        remaining_cpu_cores: 96,
      },
    };

    render(
      <MemoryRouter>
        <ResourceCard resource={gpuResource} />
      </MemoryRouter>
    );

    expect(screen.getByText("H100 AI Training Cluster")).toBeInTheDocument();
    expect(screen.getByText(/GPU Compute/i)).toBeInTheDocument();
    expect(screen.getByText(/6\/8× NVIDIA H100/i)).toBeInTheDocument();
  });
});

describe("NotFoundPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders 404 heading and navigation links", () => {
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>
    );
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Browse Events/i })).toBeInTheDocument();
  });
});

describe("Interactive Domain Selectors", () => {
  it("renders EventSeatMap states and prevents clicking booked or held seats", () => {
    const onChange = vi.fn();
    const seatMap = {
      seats: [
        { label: "A1", row: "A", number: 1, zone: "front", is_aisle: true, is_premium: true, is_accessible: true, state: "available" },
        { label: "A2", row: "A", number: 2, zone: "front", is_aisle: false, is_premium: true, is_accessible: false, state: "held" },
        { label: "A3", row: "A", number: 3, zone: "front", is_aisle: true, is_premium: false, is_accessible: false, state: "booked" },
      ],
    };

    render(
      <EventSeatMap seatMap={seatMap} selectedSeats={[]} onChangeSelectedSeats={onChange} />
    );

    const a1 = screen.getByRole("button", { name: /A1/i });
    const a2 = screen.getByRole("button", { name: /A2/i });
    const a3 = screen.getByRole("button", { name: /A3/i });

    expect(a1).not.toBeDisabled();
    expect(a2).toBeDisabled();
    expect(a3).toBeDisabled();
    a1.click();
    expect(onChange).toHaveBeenCalledWith(["A1"]);
  });

  it("renders ComputeClusterSelector with live GPU counts", () => {
    render(
      <ComputeClusterSelector
        details={{ gpu_model: "NVIDIA H100", total_gpu_count: 4, remaining_gpu_count: 3, vram_per_gpu_gb: 80 }}
        gpuCount={1}
        setGpuCount={vi.fn()}
        vramGb={80}
        setVramGb={vi.fn()}
        cpuCores={16}
        setCpuCores={vi.fn()}
        ramGb={64}
        setRamGb={vi.fn()}
        storageGb={500}
        setStorageGb={vi.fn()}
        computeHours={4}
        setComputeHours={vi.fn()}
        jobPriority="normal"
        setJobPriority={vi.fn()}
      />
    );
    expect(screen.getByText(/NVIDIA H100/i)).toBeInTheDocument();
    expect(screen.getByText(/3 \/ 4 GPUs Available/i)).toBeInTheDocument();
  });

  it("disables RESERVED EV charging ports and lets user select AVAILABLE ports", () => {
    const onSelectPort = vi.fn();
    const units = [
      { id: "u1", unit_code: "PORT-01", label: "PORT-01", status: "available", availability_status: "available", is_available: true },
      { id: "u4", unit_code: "PORT-04", label: "PORT-04", status: "available", availability_status: "reserved", is_available: false, conflicts: [{ slot_start: "2027-01-01T16:00:00Z", slot_end: "2027-01-01T17:00:00Z" }] },
    ];

    render(
      <EvStationSelector
        details={{ station_name: "Central Hub", connector_type: "CCS2", power_capacity_kw: 150 }}
        units={units}
        unitId="u1"
        setUnitId={onSelectPort}
        slotStart="2027-01-01T16:00"
        setSlotStart={vi.fn()}
        durationMins={60}
        setDurationMins={vi.fn()}
      />
    );

    const p1Btn = screen.getByRole("button", { name: /PORT-01/i });
    const p4Btn = screen.getByRole("button", { name: /PORT-04/i });
    expect(p1Btn).not.toBeDisabled();
    expect(p4Btn).toBeDisabled();
    expect(p4Btn).toHaveAttribute("data-port-status", "reserved");
    p1Btn.click();
    expect(onSelectPort).toHaveBeenCalledWith("u1");
  });
});

describe("Navigation and Dashboard Recommendation UI", () => {
  it("renders Domains and Resources in top navigation without duplicate Events item", () => {
    render(
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user: null,
            canonicalRole: "consumer",
            isAuthenticated: false,
            isProvider: false,
            isAdmin: false,
            logout: vi.fn(),
          }}
        >
          <MemoryRouter>
            <MainLayout />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );

    expect(screen.getByRole("link", { name: /^Domains$/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Resources$/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Events$/i })).not.toBeInTheDocument();
  });

  it("renders Dashboard recommendation cards without numerical Score labels", async () => {
    vi.spyOn(reservationService, "listHolds").mockResolvedValue([]);
    vi.spyOn(reservationService, "listMy").mockResolvedValue([]);
    vi.spyOn(holdService, "list").mockResolvedValue([]);
    vi.spyOn(bookingService, "listMy").mockResolvedValue([]);
    vi.spyOn(domainService, "list").mockResolvedValue([]);
    vi.spyOn(innovationService, "listMyWaitlist").mockResolvedValue([]);
    vi.spyOn(innovationService, "listMyGroups").mockResolvedValue([]);
    vi.spyOn(innovationService, "getRecommendations").mockResolvedValue({
      methodology: "Rule-based scoring",
      recommendations: [
        {
          score: 80,
          reasons: ["High live availability (90% open)"],
          resource: {
            id: "rec-1",
            domain_slug: "ev_charging",
            title: "Central Fast-Charge Hub",
            location: "Bengaluru",
            unit_count: 4,
          },
        },
      ],
    });

    render(
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user: { full_name: "Tester", email: "t@example.com" },
            canonicalRole: "consumer",
            isAuthenticated: true,
            isProvider: false,
            isAdmin: false,
            logout: vi.fn(),
          }}
        >
          <MemoryRouter>
            <UserDashboardPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );

    expect(await screen.findByText("Central Fast-Charge Hub")).toBeInTheDocument();
    expect(screen.getByText("Bengaluru")).toBeInTheDocument();
    expect(screen.getByText(/4 unit\(s\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/Score\s*80/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Score/i)).not.toBeInTheDocument();
  });

  it("renders clean structured EV availability without duplicated availability labels on Dashboard and ResourceCard", async () => {
    const evWithLiveSummary = {
      id: "ev-live-1",
      domain_slug: "ev_charging",
      title: "Smart EV Fast Charging Station",
      description: "CCS2 fast charging bays",
      location: "Hitech City, Hyderabad",
      status: "active",
      provider_name: "GridVolt",
      default_hold_ttl_seconds: 120,
      unit_count: 4,
      unit_summary: {
        total_units: 4,
        available_units: 3,
        reserved_units: 1,
        maintenance_units: 0,
      },
      details: {
        connector_type: "CCS2",
        power_capacity_kw: 150,
      },
    };

    vi.spyOn(reservationService, "listHolds").mockResolvedValue([]);
    vi.spyOn(reservationService, "listMy").mockResolvedValue([]);
    vi.spyOn(holdService, "list").mockResolvedValue([]);
    vi.spyOn(bookingService, "listMy").mockResolvedValue([]);
    vi.spyOn(domainService, "list").mockResolvedValue([]);
    vi.spyOn(innovationService, "listMyWaitlist").mockResolvedValue([]);
    vi.spyOn(innovationService, "listMyGroups").mockResolvedValue([]);
    vi.spyOn(innovationService, "getRecommendations").mockResolvedValue({
      methodology: "Rule-based scoring",
      recommendations: [
        {
          score: 65,
          reasons: ["3 of 4 available (1 reserved)", "Matches your prior reservation preferences"],
          resource: evWithLiveSummary,
        },
      ],
    });

    const { unmount } = render(
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user: { full_name: "Driver", email: "driver@example.com" },
            canonicalRole: "consumer",
            isAuthenticated: true,
            isProvider: false,
            isAdmin: false,
            logout: vi.fn(),
          }}
        >
          <MemoryRouter>
            <UserDashboardPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );

    expect(await screen.findByText("Smart EV Fast Charging Station")).toBeInTheDocument();
    expect(screen.getByText("Hitech City, Hyderabad")).toBeInTheDocument();
    expect(screen.getByText("Total Charging Ports")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("Available")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Reserved")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("Matches your prior reservation preferences")).toBeInTheDocument();

    // Ensure duplicated availability labels are NOT rendered
    expect(screen.queryByText(/3 available, 1 reserved/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/3 of 4 available \(1 reserved\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Total charging ports:\s*4/i)).not.toBeInTheDocument();
    unmount();

    render(
      <MemoryRouter>
        <ResourceCard resource={evWithLiveSummary} />
      </MemoryRouter>
    );
    expect(screen.getByText(/Total 4 ports • 3 available, 1 reserved/i)).toBeInTheDocument();
  });

  it("hides switcher for single-role accounts and enables Provider <-> Consumer switching for dual-role accounts", async () => {
    const switchActiveMode = vi.fn().mockResolvedValue({});

    // Single-role Consumer: sees Dashboard + Reservations, NO mode switcher
    const { rerender } = render(
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user: { full_name: "Consumer User", email: "c@example.com" },
            canonicalRole: "consumer",
            assignedRoles: ["CONSUMER"],
            activeMode: "CONSUMER",
            isDualRole: false,
            hasConsumerRole: true,
            hasProviderRole: false,
            isAuthenticated: true,
            isProvider: false,
            isAdmin: false,
            switchActiveMode,
            logout: vi.fn(),
          }}
        >
          <MemoryRouter>
            <MainLayout />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );
    expect(screen.getByRole("link", { name: /^Dashboard$/i })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /Switch dashboard mode/i })).not.toBeInTheDocument();

    // Dual-role account in PROVIDER mode: shows switcher & Provider links only
    rerender(
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user: { full_name: "Dual User", email: "d@example.com" },
            canonicalRole: "consumer",
            assignedRoles: ["CONSUMER", "PROVIDER"],
            activeMode: "PROVIDER",
            isDualRole: true,
            hasConsumerRole: true,
            hasProviderRole: true,
            isAuthenticated: true,
            isProvider: true,
            isAdmin: false,
            switchActiveMode,
            logout: vi.fn(),
          }}
        >
          <MemoryRouter>
            <MainLayout />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );

    const switcher = screen.getByRole("group", { name: /Switch dashboard mode/i });
    expect(switcher).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Provider$/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Dashboard$/i })).not.toBeInTheDocument();

    screen.getByRole("button", { name: /^Consumer$/i }).click();
    expect(switchActiveMode).toHaveBeenCalledWith("CONSUMER");
  });

  it("renders Provider Console summary cards, tabs, and resource edit action", async () => {
    vi.spyOn(providerService, "getDashboard").mockResolvedValue({
      provider: { id: "prov-1", organization_name: "GridVolt Hub", status: "approved" },
      summary: { total_resources: 1, active_resources: 1, active_holds: 1, confirmed_reservations: 2 },
      resources: [
        {
          id: "res-ev-1",
          title: "Smart EV Fast Charging Station",
          location: "Hitech City, Hyderabad",
          domain_slug: "ev_charging",
          status: "active",
          unit_count: 4,
          price_per_unit: 20,
          reconciliation: { reconciled: true },
          units: [{ id: "u1", unit_code: "PORT-01", status: "available" }],
        },
      ],
    });
    vi.spyOn(providerService, "getReservations").mockResolvedValue([
      {
        id: "rsv-1",
        reference_code: "SS-1001",
        resource_title: "Smart EV Fast Charging Station",
        user_name: "Asha Rao",
        user_email: "asha@example.com",
        quantity: 1,
        unit_code: "PORT-01",
        total_price: 20,
        slot_start: "2027-01-01T10:00:00Z",
        slot_end: "2027-01-01T11:00:00Z",
        status: "confirmed",
        approval_status: "not_required",
      },
    ]);
    vi.spyOn(innovationService, "getDemandAnalytics").mockResolvedValue(null);
    vi.spyOn(innovationService, "getGreenAnalytics").mockResolvedValue(null);

    render(
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user: { full_name: "GridVolt Admin", email: "g@example.com" },
            canonicalRole: "provider",
            assignedRoles: ["PROVIDER"],
            activeMode: "PROVIDER",
            isDualRole: false,
            hasConsumerRole: false,
            hasProviderRole: true,
            isAuthenticated: true,
            isProvider: true,
            isAdmin: false,
            switchActiveMode: vi.fn(),
            logout: vi.fn(),
          }}
        >
          <MemoryRouter>
            <ProviderDashboardPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );

    expect(await screen.findByText("Provider Console")).toBeInTheDocument();
    expect(screen.getByText("My Resources")).toBeInTheDocument();
    expect(screen.getByText("Active Holds")).toBeInTheDocument();
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
    expect(screen.getByText("Pending Approvals")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Enable Consumer Role/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Edit Smart EV Fast Charging Station/i })).toBeInTheDocument();
  });

  it("renders EventSeatMap real-time summary cards and ProviderDashboardPage delete confirmation flow", async () => {
    const seatMapWithSummary = {
      capacity: 150,
      remaining_seats: 120,
      summary: {
        total_seats: 150,
        available_seats: 120,
        held_seats: 10,
        booked_seats: 20,
        remaining_seats: 120,
      },
      seats: [
        { label: "A1", row: "A", number: 1, zone: "front", is_aisle: true, is_premium: true, is_accessible: true, state: "available" },
        { label: "A2", row: "A", number: 2, zone: "front", is_aisle: false, is_premium: true, is_accessible: false, state: "held" },
        { label: "A3", row: "A", number: 3, zone: "front", is_aisle: true, is_premium: false, is_accessible: false, state: "booked" },
        { label: "A4", row: "A", number: 4, zone: "front", is_aisle: false, is_premium: false, is_accessible: false, state: "confirmed" },
      ],
    };

    const { unmount } = render(
      <EventSeatMap seatMap={seatMapWithSummary} selectedSeats={[]} onChangeSelectedSeats={vi.fn()} />
    );
    expect(screen.getByText("Total Seats")).toBeInTheDocument();
    expect(screen.getByText("150")).toBeInTheDocument();
    expect(screen.getByText("120")).toBeInTheDocument();
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.getByText("20")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: /A1/i }).className).toContain("bg-emerald-");
    expect(screen.getByRole("button", { name: /A2/i }).className).toContain("bg-amber-");
    const a3 = screen.getByRole("button", { name: /A3/i });
    const a4 = screen.getByRole("button", { name: /A4/i });
    expect(a3.className).toContain("bg-red-500");
    expect(a4.className).toContain("bg-red-500");
    expect(a3).toBeDisabled();
    expect(a4).toBeDisabled();
    unmount();

    const removeSpy = vi.spyOn(resourceService, "remove").mockResolvedValue({ success: true });
    vi.spyOn(providerService, "getDashboard").mockResolvedValue({
      provider: { id: "prov-1", organization_name: "GridVolt Hub", status: "approved" },
      summary: { total_resources: 1, active_resources: 1, active_holds: 0, confirmed_reservations: 0 },
      resources: [
        {
          id: "res-del-1",
          title: "TechFest 2026",
          location: "Delhi",
          domain_slug: "event_booking",
          status: "active",
          unit_count: 0,
          reconciliation: { reconciled: true },
          units: [],
        },
      ],
    });
    vi.spyOn(providerService, "getReservations").mockResolvedValue([]);
    vi.spyOn(innovationService, "getDemandAnalytics").mockResolvedValue(null);
    vi.spyOn(innovationService, "getGreenAnalytics").mockResolvedValue(null);

    render(
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user: { full_name: "Provider", email: "p@example.com" },
            canonicalRole: "provider",
            assignedRoles: ["PROVIDER"],
            activeMode: "PROVIDER",
            isDualRole: false,
            hasConsumerRole: false,
            hasProviderRole: true,
            isAuthenticated: true,
            isProvider: true,
            isAdmin: false,
            logout: vi.fn(),
          }}
        >
          <MemoryRouter>
            <ProviderDashboardPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );

    const delBtn = await screen.findByRole("button", { name: /Delete TechFest 2026/i });
    delBtn.click();

    expect(await screen.findByText(/Delete Resource/i)).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.textContent === "Are you sure you want to delete TechFest 2026?")).toBeInTheDocument();
    screen.getByRole("button", { name: /Confirm Delete/i }).click();

    await vi.waitFor(() => expect(removeSpy).toHaveBeenCalledWith("res-del-1"));
    expect(await screen.findByText("TechFest 2026 has been deleted successfully.")).toBeInTheDocument();
  });

  it("enforces Smart Parking Provider vehicle type options and icons for Car-only and Bike-only facilities", () => {
    const units = [{ id: "bay-1", unit_code: "SLOT-01", label: "SLOT-01", availability_status: "available" }];

    const { rerender } = render(
      <ParkingLayoutSelector
        details={{ facility_name: "Car Plaza", parking_zone: "Z1", vehicle_type: "car" }}
        units={units}
        unitId="bay-1"
        setUnitId={vi.fn()}
        slotStart="2027-01-01T10:00"
        setSlotStart={vi.fn()}
        slotEnd="2027-01-01T12:00"
        setSlotEnd={vi.fn()}
        vehicleType="car"
        setVehicleType={vi.fn()}
        requireEv={false}
        setRequireEv={vi.fn()}
      />
    );
    expect(screen.getByText("Car Only")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Bike/i })).not.toBeInTheDocument();

    rerender(
      <ParkingLayoutSelector
        details={{ facility_name: "Bike Deck", parking_zone: "Z2", vehicle_type: "bike" }}
        units={units}
        unitId="bay-1"
        setUnitId={vi.fn()}
        slotStart="2027-01-01T10:00"
        setSlotStart={vi.fn()}
        slotEnd="2027-01-01T12:00"
        setSlotEnd={vi.fn()}
        vehicleType="bike"
        setVehicleType={vi.fn()}
        requireEv={false}
        setRequireEv={vi.fn()}
      />
    );
    expect(screen.getByText("Bike Only")).toBeInTheDocument();
    expect(screen.queryByText(/^Car$/)).not.toBeInTheDocument();
  });

  it("renders ThreeUI-inspired DomainFilmstripCarousel with all 6 domains and AmbientBackground", () => {
    const mockDomains = [
      { id: "d1", slug: "event_booking", name: "Event Booking", active_resource_count: 3, default_hold_ttl_seconds: 120 },
      { id: "d2", slug: "ai_gpu_compute", name: "AI & GPU Compute", active_resource_count: 2, default_hold_ttl_seconds: 120 },
      { id: "d3", slug: "ev_charging", name: "EV Charging", active_resource_count: 1, default_hold_ttl_seconds: 120 },
      { id: "d4", slug: "lab_equipment", name: "Research & Lab Equipment", active_resource_count: 1, default_hold_ttl_seconds: 120 },
      { id: "d5", slug: "smart_parking", name: "Smart Parking", active_resource_count: 1, default_hold_ttl_seconds: 120 },
      { id: "d6", slug: "warehouse_logistics", name: "Warehouse & Logistics", active_resource_count: 1, default_hold_ttl_seconds: 120 },
    ];

    render(
      <MemoryRouter>
        <AmbientBackground variant="hero" />
        <DomainFilmstripCarousel domains={mockDomains} />
      </MemoryRouter>
    );

    expect(screen.getByRole("region", { name: /SeatSure Multi-Domain Filmstrip/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next domain frame/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Previous domain frame/i })).toBeInTheDocument();
    for (const dom of mockDomains) {
      expect(screen.getAllByText(dom.name).length).toBeGreaterThanOrEqual(1);
    }

    const expectedSequence = [
      { frame: "01", slug: "ai_gpu_compute", title: "AI & GPU Compute" },
      { frame: "02", slug: "ev_charging", title: "EV Charging" },
      { frame: "03", slug: "event_booking", title: "Event Booking" },
      { frame: "04", slug: "lab_equipment", title: "Research & Lab Equipment" },
      { frame: "05", slug: "smart_parking", title: "Smart Parking" },
      { frame: "06", slug: "warehouse_logistics", title: "Warehouse & Logistics" },
    ];

    // Mobile strip: exact 1 -> 2 -> 3 -> 4 -> 5 -> 6 order
    const mobileCards = Array.from(
      document.querySelectorAll(".md\\:hidden a[data-frame-number]")
    );
    expect(mobileCards).toHaveLength(6);
    expect(
      mobileCards.map((el) => ({
        frame: el.getAttribute("data-frame-number"),
        slug: el.getAttribute("data-domain-slug"),
      }))
    ).toEqual(expectedSequence.map(({ frame, slug }) => ({ frame, slug })));

    // Desktop infinite-loop track: 6 primary frames + 6 cloned frames in identical 01..06 order
    const desktopCards = Array.from(
      document.querySelectorAll(".filmstrip-track a[data-frame-number]")
    );
    expect(desktopCards).toHaveLength(12);
    expect(
      desktopCards.map((el) => ({
        frame: el.getAttribute("data-frame-number"),
        slug: el.getAttribute("data-domain-slug"),
        label: el.textContent.match(/FRAME \d{2}/)?.[0],
      }))
    ).toEqual(
      [...expectedSequence, ...expectedSequence].map(({ frame, slug }) => ({
        frame,
        slug,
        label: `FRAME ${frame}`,
      }))
    );

    // Fallback when domains=[] still preserves 1..6 sequence
    const { container: fallbackContainer } = render(
      <MemoryRouter>
        <DomainFilmstripCarousel domains={[]} />
      </MemoryRouter>
    );
    const fallbackDesktopCards = Array.from(
      fallbackContainer.querySelectorAll(".filmstrip-track a[data-frame-number]")
    );
    expect(fallbackDesktopCards.map((el) => el.getAttribute("data-domain-slug"))).toEqual(
      [...expectedSequence, ...expectedSequence].map((item) => item.slug)
    );
  });

  it("toggles mobile hamburger navigation, reduces particles on compact screens, and renders 6 OTP boxes", async () => {
    // 1. Mobile particle reduction (<768px vs 1440px)
    const originalInnerWidth = window.innerWidth;
    window.innerWidth = 1440;
    const { container: desktopBg, unmount: unmountDesktop } = render(<AmbientBackground variant="hero" />);
    const desktopParticles = desktopBg.querySelectorAll("span.rounded-full").length;
    unmountDesktop();

    window.innerWidth = 375;
    const { container: mobileBg, unmount: unmountMobile } = render(<AmbientBackground variant="hero" />);
    const mobileParticles = mobileBg.querySelectorAll("span.rounded-full").length;
    unmountMobile();
    window.innerWidth = originalInnerWidth;

    expect(desktopParticles).toBe(10);
    expect(mobileParticles).toBe(4);

    // 2. Mobile hamburger menu toggle
    render(
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user: { full_name: "Mobile Tester", email: "m@example.com" },
            canonicalRole: "consumer",
            assignedRoles: ["CONSUMER", "PROVIDER"],
            activeMode: "CONSUMER",
            isDualRole: true,
            hasConsumerRole: true,
            hasProviderRole: true,
            isAuthenticated: true,
            isProvider: false,
            isAdmin: false,
            switchActiveMode: vi.fn(),
            logout: vi.fn(),
          }}
        >
          <MemoryRouter initialEntries={["/domains"]}>
            <MainLayout />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );

    const toggleBtn = screen.getByRole("button", { name: /Toggle navigation menu/i });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
    toggleBtn.click();
    expect(await screen.findByText(/Switch to Provider Console/i)).toBeInTheDocument();

    // 3. VerifyEmailPage renders all 6 responsive OTP inputs
    render(
      <ToastProvider>
        <AuthContext.Provider value={{ verifyEmail: vi.fn(), logout: vi.fn() }}>
          <MemoryRouter>
            <VerifyEmailPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    );
    for (let i = 1; i <= 6; i++) {
      expect(screen.getByLabelText(`OTP digit ${i}`)).toBeInTheDocument();
    }
  });

  it("preserves and normalizes /api base URL for Axios login and API requests", () => {
    expect(resolveApiBaseUrl("https://seatsure-wve2.onrender.com/api")).toBe(
      "https://seatsure-wve2.onrender.com/api"
    );
    expect(resolveApiBaseUrl("https://seatsure-wve2.onrender.com/api/")).toBe(
      "https://seatsure-wve2.onrender.com/api"
    );
    expect(resolveApiBaseUrl("https://seatsure-wve2.onrender.com")).toBe(
      "https://seatsure-wve2.onrender.com/api"
    );
    expect(resolveApiBaseUrl("")).toBe("http://localhost:5000/api");
    expect(resolveApiBaseUrl(undefined)).toBe("http://localhost:5000/api");

    const clientWithApi = axios.create({
      baseURL: resolveApiBaseUrl("https://seatsure-wve2.onrender.com/api"),
    });
    expect(clientWithApi.getUri({ url: "/auth/login" })).toBe(
      "https://seatsure-wve2.onrender.com/api/auth/login"
    );

    const clientWithoutApi = axios.create({
      baseURL: resolveApiBaseUrl("https://seatsure-wve2.onrender.com"),
    });
    expect(clientWithoutApi.getUri({ url: "/auth/login" })).toBe(
      "https://seatsure-wve2.onrender.com/api/auth/login"
    );
  });

  it("derives Completed vs Active status in Asia/Kolkata for past, ongoing, and upcoming events", () => {
    const nowMs = new Date("2026-12-12T21:32:00+05:30").getTime();

    // Past Dec 10 event -> completed
    expect(
      getEventDisplayStatus(
        {
          id: "ev-past",
          domain_slug: "event_booking",
          status: "active",
          details: { event_date: "2026-12-10T21:01:00+05:30" },
        },
        nowMs
      )
    ).toBe("completed");

    // Ongoing event (started earlier, end_date still ahead) -> active
    expect(
      getEventDisplayStatus(
        {
          id: "ev-ongoing",
          domain_slug: "event_booking",
          status: "active",
          details: {
            event_date: "2026-12-12T20:00:00+05:30",
            end_date: "2026-12-12T23:00:00+05:30",
          },
        },
        nowMs
      )
    ).toBe("active");

    // Upcoming event -> active
    expect(
      getEventDisplayStatus(
        {
          id: "ev-upcoming",
          domain_slug: "event_booking",
          status: "active",
          details: { event_date: "2026-12-15T18:00:00+05:30" },
        },
        nowMs
      )
    ).toBe("active");

    // Non-event domains remain untouched
    expect(
      getEventDisplayStatus({ id: "park-1", domain_slug: "smart_parking", status: "active" }, nowMs)
    ).toBe("active");

    // ResourceCard and EventCard show Completed badge for past Dec 10 event
    const { unmount } = render(
      <MemoryRouter>
        <ResourceCard
          resource={{
            id: "ev-past-res",
            title: "Tech Fest 2026",
            description: "Annual fest",
            location: "Hyderabad",
            domain_slug: "event_booking",
            status: "active",
            availability: { total_capacity: 100, remaining_capacity: 50 },
            details: { event_date: "2026-12-10T21:01:00+05:30", ticket_category: "General" },
          }}
        />
      </MemoryRouter>
    );
    expect(screen.getByText(/completed/i)).toBeInTheDocument();
    expect(formatEventDate("2026-12-10T15:31:00Z")).toContain("Dec");
    unmount();

    render(
      <MemoryRouter>
        <EventCard
          event={{
            id: "ev-past-legacy",
            name: "Tech Innovation Summit 2026",
            description: "Summit",
            location: "Bengaluru",
            event_date: "2026-12-10T22:00:00+05:30",
            capacity: 100,
            remaining_seats: 20,
            available_seats: 20,
          }}
        />
      </MemoryRouter>
    );
    expect(screen.getByText(/completed/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View Details/i })).toBeInTheDocument();
  });
});
