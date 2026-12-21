import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DashboardCheckIn } from "@/components/DashboardCheckIn";

const questions = [{ id: "review", question: "Have you reviewed the records?" }];

afterEach(() => {
  cleanup();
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
