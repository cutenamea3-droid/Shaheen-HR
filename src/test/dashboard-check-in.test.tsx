import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { toast } from "sonner";
import { DashboardCheckIn } from "@/components/DashboardCheckIn";

vi.mock("sonner", () => ({ toast: vi.fn() }));

const questions = [{ id: "review", question: "Have you reviewed the records?" }];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

test("shows the daily prompt once and retains the answer across reloads in this browser", () => {
  const first = render(<DashboardCheckIn storageKey="test-check-in:compliance" questions={questions} />);
  expect(screen.getByText(questions[0]!.question)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Yes, done" }));
  expect(screen.getByText("All caught up for today")).toBeVisible();
  first.unmount();
  render(<DashboardCheckIn storageKey="test-check-in:compliance" questions={questions} />);
  expect(screen.queryByText(questions[0]!.question)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Daily check-in" }));
  expect(screen.getByRole("button", { name: "Done" })).toHaveAttribute("aria-pressed", "true");
});

test("reopens the assistant after snoozing while the dashboard is open", () => {
  vi.useFakeTimers();
  render(<DashboardCheckIn storageKey="test-check-in:attendance" questions={questions} />);
  fireEvent.click(screen.getByRole("button", { name: "Remind me in 30 minutes" }));
  expect(screen.queryByText(questions[0]!.question)).toBeNull();
  act(() => vi.advanceTimersByTime(30 * 60_000));
  expect(screen.getByText(questions[0]!.question)).toBeVisible();
});

test("one-hour quiet mode parks the bot across reloads and allows manual opening", () => {
  vi.useFakeTimers();
  const key = "test-check-in:quiet";
  const first = render(<DashboardCheckIn storageKey={key} questions={questions} />);
  fireEvent.click(screen.getByRole("button", { name: "Stop disturbing me for 1 hour" }));
  expect(screen.queryByText("Open me!")).toBeNull();
  first.unmount();
  render(<DashboardCheckIn storageKey={key} questions={questions} />);
  fireEvent.click(screen.getByRole("button", { name: /Daily check-in/ }));
  expect(screen.getByText("Quiet for 1 hour")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close daily check-in" }));
  act(() => vi.advanceTimersByTime(60 * 60_000 - 1));
  expect(screen.queryByText("Open me!")).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByText("Open me!")).toBeInTheDocument();
});

test("tasks have priority, an in-app reminder, completion, and removable entries", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 21, 13));
  render(<DashboardCheckIn storageKey="test-check-in:tasks" questions={questions} />);
  fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Call dispatch" } });
  fireEvent.change(screen.getByLabelText("Importance"), { target: { value: "High" } });
  fireEvent.change(screen.getByLabelText("Remind me (optional)"), { target: { value: "2026-12-21T13:01" } });
  fireEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(screen.getByRole("checkbox", { name: /Call dispatch.*High/ })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close daily check-in" }));
  act(() => vi.advanceTimersByTime(60_000));
  expect(toast).toHaveBeenCalledWith("Task reminder: Call dispatch", { description: "High priority" });
  fireEvent.click(screen.getByRole("button", { name: /Daily check-in/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Call dispatch/ }));
  fireEvent.click(screen.getByRole("button", { name: "Completed", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Remove Call dispatch" }));
  expect(screen.queryByText("Call dispatch")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(screen.getByText("Call dispatch")).toBeVisible();
});
