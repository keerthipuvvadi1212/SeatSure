import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import EventCard from "../components/EventCard";
import NotFoundPage from "../pages/NotFoundPage";
import { formatCountdown } from "../utils/formatters";

describe("formatters", () => {
  it("formats countdown seconds as MM:SS", () => {
    expect(formatCountdown(125)).toBe("02:05");
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(-3)).toBe("00:00");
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
