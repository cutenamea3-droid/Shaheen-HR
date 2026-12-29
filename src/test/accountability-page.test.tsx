import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AccountabilityCenter } from "@/components/accountability/AccountabilityCenter";
import { newAccount, shiftDay, type AccountData, type WorkItem } from "@/lib/accountability/model";

afterEach(() => {
  cleanup();
  document.querySelector("[data-test-accountability-slot]")?.remove();
});

it("renders directly in the sidebar page and requires a reason for each outstanding priority task", async () => {
  const now = Date.now();
  const base = newAccount("driver", now);
  const day = shiftDay(now, base.settings);
  const task: WorkItem = {
    id: "notice", day, name: "Review a missing notice", category: "Driver Compliance",
    due: new Date(now - 60_000).toISOString(), priority: "Critical", status: "Pending",
    description: "", notes: "", history: [],
  };
  let data: AccountData = { ...base, templates: {}, work: { notice: task } };
  const repository = {
    currentUser: async () => "fixture",
    load: async () => ({ revision: 0, state: data, user_id: "fixture" }),
    update: vi.fn(async (_user: string, change: (value: AccountData) => AccountData) => {
      data = change(data);
      return data;
    }),
  };
  const target = document.createElement("main");
  target.setAttribute("data-test-accountability-slot", "");
  document.body.append(target);
  render(<AccountabilityCenter repository={repository} scope="driver" ready sourceReady={false}
    sources={() => []} reviewSource={() => {}} pageTarget={target} openPage={() => {}}>
    {(launcher) => launcher.panel}
  </AccountabilityCenter>);
  const page = within(target);
  expect(page.getByRole("heading", { level: 1, name: "Daily Accountability" })).toBeVisible();
  fireEvent.click(await page.findByRole("button", { name: "End of shift" }));
  const finalize = page.getByRole("button", { name: "Finalize review" });
  expect(finalize).toBeDisabled();
  fireEvent.change(page.getByRole("textbox", { name: "Review a missing notice" }), {
    target: { value: "Waiting for the updated notice." },
  });
  fireEvent.click(finalize);
  await waitFor(() => expect(data.reviews[day]?.at(-1)?.exceptions?.[0]?.reason).toBe("Waiting for the updated notice."));
  expect(data.work.notice?.status).toBe("Pending");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
