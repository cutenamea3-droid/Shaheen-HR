import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Attendance } from "@/admin/components/hr/Attendance";
import { normalizeEmployee, useApp } from "@/admin/lib/store";
import { emptyRec } from "@/admin/lib/types";
import { useWorkDate } from "@/admin/lib/workdate";

const initialApp = useApp.getState();
const initialWorkDate = useWorkDate.getState().date;

afterEach(() => {
  cleanup();
  useApp.setState(initialApp, true);
  useWorkDate.getState().setDate(initialWorkDate);
});

test("both attendance calendars select the day shown and edited in employee cards", () => {
  const employee = normalizeEmployee({ id: "calendar-fixture", name: "Calendar Fixture" });
  const first = "2026-12-27";
  const second = "2026-12-28";
  useApp.setState({
    employees: [employee],
    records: { [first]: { [employee.id]: { ...emptyRec(), status: "half" } } },
  });
  useWorkDate.getState().setDate(first);
  render(<Attendance />);

  const top = screen.getByLabelText("Attendance date", { exact: true });
  const lower = screen.getByLabelText("Attendance date near employee cards");
  const status = within(screen.getByTestId("att-card-calendar-fixture")).getAllByRole("combobox")[0]!;
  expect(top).toHaveValue(first);
  expect(lower).toHaveValue(first);
  expect(status).toHaveValue("half");

  fireEvent.change(lower, { target: { value: second } });
  expect(top).toHaveValue(second);
  expect(status).toHaveValue("present");
  fireEvent.change(status, { target: { value: "absent" } });
  expect(useApp.getState().records[second]?.[employee.id]?.status).toBe("absent");
  expect(useApp.getState().records[first]?.[employee.id]?.status).toBe("half");

  fireEvent.change(top, { target: { value: first } });
  expect(lower).toHaveValue(first);
  expect(status).toHaveValue("half");
});

test("Attendance shows a Sunday shortfall and only disables scheduled autofill on Sundays", () => {
  const employee = normalizeEmployee({ id: "sunday-fixture", name: "Sunday Fixture" });
  const sunday = "2026-12-27";
  useApp.setState({
    employees: [employee],
    records: { [sunday]: { [employee.id]: { ...emptyRec(), status: "present", in: 1200, out: 240 } } },
  });
  useWorkDate.getState().setDate(sunday);
  render(<Attendance />);
  const fill = screen.getByRole("button", { name: "Fill Standard Times" });
  expect(fill).toBeDisabled();
  expect(screen.getByText("Sunday shortfall · 60 min")).toBeVisible();

  fireEvent.change(screen.getByLabelText("Attendance date near employee cards"), {
    target: { value: "2026-12-28" },
  });
  expect(fill).toBeEnabled();
  expect(screen.queryByText("Sunday shortfall · 60 min")).not.toBeInTheDocument();
});
