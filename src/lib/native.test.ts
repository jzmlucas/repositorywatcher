import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openPath: vi.fn(), openUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-notification", () => ({
  isPermissionGranted: vi.fn(),
  requestPermission: vi.fn(),
  sendNotification: vi.fn(),
}));

import { native } from "./native";

describe("secure token bridge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses the native credential commands to save and retrieve the GitHub token", async () => {
    mocks.invoke.mockResolvedValueOnce(undefined).mockResolvedValueOnce("stored-token");

    await native.setGithubToken("stored-token");
    const token = await native.getGithubToken();

    expect(mocks.invoke).toHaveBeenNthCalledWith(1, "set_github_token", { token: "stored-token" });
    expect(mocks.invoke).toHaveBeenNthCalledWith(2, "get_github_token");
    expect(token).toBe("stored-token");
  });
});
