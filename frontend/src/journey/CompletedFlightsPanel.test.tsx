// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CompletedFlightsPanel } from "./CompletedFlightsPanel";

afterEach(() => { cleanup(); vi.useRealTimers(); });

it("offers the seven prior UTC dates and submits yesterday with no callsign", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-05-19T00:30:00+14:00"));
  const onSearch = vi.fn();
  render(<CompletedFlightsPanel state={{ phase: "idle" }} onSearch={onSearch}
    onOpenLeg={vi.fn()} onBack={vi.fn()} onClose={vi.fn()} />);

  const date = screen.getByLabelText<HTMLInputElement>("UTC date");
  expect(date.value).toBe("2026-05-17");
  expect(date.min).toBe("2026-05-11");
  expect(date.max).toBe("2026-05-17");
  expect(screen.queryByLabelText("Callsign")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Find flights" }));
  expect(onSearch).toHaveBeenCalledExactlyOnceWith("2026-05-17");
});

it("labels a leg with missing fields and presents the archive notice and attribution", () => {
  const leg = {
    icao: "abcdef", start: 1778979900, callsign: null, origin: null, destination: null,
    direction: "departure" as const, eventTime: null,
  };
  const onOpenLeg = vi.fn();
  render(<CompletedFlightsPanel state={{ phase: "results", date: "2026-05-17", legs: [leg], message: "Arrivals unavailable." }}
    onSearch={vi.fn()} onOpenLeg={onOpenLeg} onBack={vi.fn()} onClose={vi.fn()} />);

  expect(screen.getByRole("status").textContent).toContain("Arrivals unavailable.");
  expect(screen.getByRole("link", { name: "FlyItalyADSB" })).toBeDefined();
  expect(screen.getByRole("link", { name: "CC BY-SA 4.0" })).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Aircraft ABCDEF, Time unavailable, Departure, Unknown airport to Unknown airport" }));
  expect(onOpenLeg).toHaveBeenCalledExactlyOnceWith(leg);
});

it("qualifies an empty result when one direction is unavailable", () => {
  render(<CompletedFlightsPanel state={{ phase: "results", date: "2026-05-17", legs: [], message: "Arrivals unavailable." }}
    onSearch={vi.fn()} onOpenLeg={vi.fn()} onBack={vi.fn()} onClose={vi.fn()} />);

  expect(screen.getByRole("status").textContent).toContain("No flights were found in the available archive data.");
});
