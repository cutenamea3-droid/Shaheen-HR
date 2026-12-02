/**
 * Compact Limited/Full pills — DMV DEL/Enrolled size parity.
 * Toggles only set annualQueryType; never run Clearinghouse queries.
 */
import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ClearinghouseQueryControls } from "@/components/tracker/ClearinghouseQueryControls";
import type { Row } from "@/lib/sections";
import * as store from "@/lib/store";

describe("ClearinghouseQueryControls compact pills", () => {
  test("renders Limited/Full pills like DEL/Enrolled; click sets type only", () => {
    const spy = vi.spyOn(store, "setAnnualQueryType").mockImplementation(() => {});
    const row: Row = {
      id: "q1",
      driverId: "d1",
      cells: [
        "Driver",
        "Valid",
        "2027-05-07",
        "Valid",
        " Old",
        "",
        "plan",
        "",
        "Active",
        "",
      ],
    };
    render(<ClearinghouseQueryControls row={row} compact />);

    const limited = screen.getByRole("button", { name: "Limited" });
    const full = screen.getByRole("button", { name: "Full" });
    expect(limited).toHaveAttribute("aria-pressed", "false");
    expect(full).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(/Needs Review/i)).toBeTruthy();
    expect(screen.getByText(/Active:\s*Annual/i)).toBeTruthy();
    // No bulky PRIMARY… chrome
    expect(screen.queryByText(/PRIMARY PRE-EMPLOYMENT FULL/i)).toBeNull();
    expect(screen.queryByText(/ANNUAL QUERY TYPE/i)).toBeNull();

    fireEvent.click(limited);
    expect(spy).toHaveBeenCalledWith("q1", "limited");
    fireEvent.click(full);
    expect(spy).toHaveBeenCalledWith("q1", "full");
  });

  test("pressed Limited shows checkmark state; New driver path label", () => {
    const row: Row = {
      id: "q2",
      driverId: "d2",
      annualQueryType: "limited",
      cells: [
        "New Hire",
        "Missing",
        "New driver",
        "Missing",
        "",
        "",
        "",
        "",
        "Active",
        "",
      ],
    };
    render(<ClearinghouseQueryControls row={row} compact showHistory={false} />);
    expect(screen.getByRole("button", { name: "Limited" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText(/Active:\s*Pre-Employment/i)).toBeTruthy();
    expect(screen.queryByText(/Needs Review/i)).toBeNull();
  });

  test("Reset and re-click clear Limited/Full to unset", () => {
    const spy = vi.spyOn(store, "setAnnualQueryType").mockImplementation(() => {});
    const row: Row = {
      id: "q3",
      driverId: "d3",
      annualQueryType: "full",
      cells: [
        "Driver",
        "Valid",
        "2027-05-07",
        "Valid",
        " Old",
        "",
        "plan",
        "",
        "Active",
        "",
      ],
    };
    render(<ClearinghouseQueryControls row={row} compact showHistory={false} />);

    const reset = screen.getByRole("button", { name: "Reset query type" });
    fireEvent.click(reset);
    expect(spy).toHaveBeenCalledWith("q3", null);

    spy.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Full" }));
    expect(spy).toHaveBeenCalledWith("q3", null);
  });
});
