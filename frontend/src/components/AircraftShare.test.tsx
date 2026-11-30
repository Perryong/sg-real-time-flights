// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AircraftShare from "./AircraftShare";

const url = "https://example.test/#aircraft=abc123&region=singapore&callsign=SIA320&at=1790000000000";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shares the link through the browser share sheet when available", () => {
  const share = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { share });

  render(<AircraftShare url={url} />);
  fireEvent.click(screen.getByRole("button", { name: "Share this aircraft" }));

  expect(share).toHaveBeenCalledWith({ url });
  expect(screen.queryByRole("textbox", { name: "Aircraft link" })).toBeNull();
});

it("selects the link for manual copying if sharing and clipboard access fail", async () => {
  const share = vi.fn().mockRejectedValue(new DOMException("Sharing unavailable", "NotAllowedError"));
  const writeText = vi.fn().mockRejectedValue(new DOMException("Clipboard denied", "NotAllowedError"));
  vi.stubGlobal("navigator", { share, clipboard: { writeText } });

  render(<AircraftShare url={url} />);
  fireEvent.click(screen.getByRole("button", { name: "Share this aircraft" }));
  const link = await screen.findByRole<HTMLInputElement>("textbox", { name: "Aircraft link" });
  expect(link.value).toBe(url);
  expect(link.readOnly).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
  await screen.findByText("Copy the selected link.");
  expect(writeText).toHaveBeenCalledWith(url);
  expect(document.activeElement).toBe(link);
  expect(link.selectionStart).toBe(0);
  expect(link.selectionEnd).toBe(url.length);
});
