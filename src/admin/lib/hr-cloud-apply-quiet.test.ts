import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cloudSyncSrc = readFileSync(join(root, "lib/cloud-sync.ts"), "utf8");
const adminAppSrc = readFileSync(join(root, "AdminApp.tsx"), "utf8");

describe("cloud apply quiet — stop sticky Not Synced after Prefer/Use cloud", () => {
  it("exports isHrCloudApplyQuiet and wraps apply in withCloudApplyQuiet", () => {
    expect(cloudSyncSrc).toContain("export function isHrCloudApplyQuiet");
    expect(cloudSyncSrc).toContain("function withCloudApplyQuiet");
    expect(cloudSyncSrc).toContain("withCloudApplyQuiet(() => {");
    expect(cloudSyncSrc).toContain("rebaseLiveBaseline");
  });

  it("live wire absorbs quiet applies without markHrPendingUnsynced", () => {
    const onChangeIdx = cloudSyncSrc.indexOf("const onChange = () => {");
    const slice = cloudSyncSrc.slice(onChangeIdx, onChangeIdx + 900);
    expect(slice).toContain("isHrCloudApplyQuiet()");
    expect(slice).toContain("absorb without re-dirty");
  });

  it("resolve Use cloud clears pending after quiet apply and cancels push timer", () => {
    const idx = cloudSyncSrc.indexOf('if (choice === "use_cloud")');
    const slice = cloudSyncSrc.slice(idx, idx + 700);
    expect(slice).toContain("applyHrPayload(held)");
    expect(slice).toContain("clearHrPendingUnsynced()");
    expect(slice).toContain("clearTimeout(timer)");
    expect(slice).toContain('setStatus("synced")');
  });

  it("Admin activity log skips cloud-apply mutations", () => {
    expect(adminAppSrc).toContain("isHrCloudApplyQuiet");
    expect(adminAppSrc).toContain("if (isHrCloudApplyQuiet()) return;");
  });

  it("startSync requires attendance diverge for conflict UX", () => {
    expect(cloudSyncSrc).toContain("hrAttendanceSubstantivelyDiverges");
    expect(cloudSyncSrc).toContain("attendanceDiverge");
    expect(cloudSyncSrc).toContain("diverge: fullDiverge && attendanceDiverge");
  });
});
