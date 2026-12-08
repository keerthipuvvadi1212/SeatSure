import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import EventCard from "../components/EventCard";
import ResourceCard from "../components/ResourceCard";
import NotFoundPage from "../pages/NotFoundPage";
import { formatCountdown } from "../utils/formatters";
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
