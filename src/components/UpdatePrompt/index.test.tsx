import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NoMotion } from "../../test/NoMotion";
import { UpdatePrompt } from ".";

const UPDATED_FROM_KEY = "album-tracker:updated-from";
const OFFER = "A new version of Album Tracker is ready";

/** A built app in a browser where a new version waits to take over. */
function stubWaitingVersion() {
  const waiting = {
    state: "installed",
    postMessage: vi.fn(),
    addEventListener: vi.fn(),
  };
  const registration = Object.assign(new EventTarget(), {
    active: { state: "activated" },
    waiting,
    installing: null,
    update: vi.fn(() => Promise.resolve()),
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register: vi.fn(() => Promise.resolve(registration)) },
  });
  vi.stubEnv("PROD", true);
  return waiting;
}

describe("UpdatePrompt", () => {
  afterEach(() => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    vi.unstubAllEnvs();
    sessionStorage.clear();
  });

  it("offers a new version, and has it take over on Reload", async () => {
    const user = userEvent.setup();
    const waiting = stubWaitingVersion();
    render(<UpdatePrompt />, { wrapper: NoMotion });

    await screen.findByText(OFFER);
    await user.click(screen.getByRole("button", { name: "Reload" }));
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(sessionStorage.getItem(UPDATED_FROM_KEY)).toBe(__APP_VERSION__);
  });

  it("puts the offer away until later", async () => {
    const user = userEvent.setup();
    const waiting = stubWaitingVersion();
    render(<UpdatePrompt />, { wrapper: NoMotion });

    await user.click(await screen.findByRole("button", { name: "Later" }));
    await waitFor(() => expect(screen.queryByText(OFFER)).toBeNull());
    expect(waiting.postMessage).not.toHaveBeenCalled();
  });

  it("says which version is running once it has reloaded to update", async () => {
    sessionStorage.setItem(UPDATED_FROM_KEY, "0.1.0");
    render(<UpdatePrompt />, { wrapper: NoMotion });

    expect(
      await screen.findByText(`Updated to version ${__APP_VERSION__}.`),
    ).toBeInTheDocument();
    expect(sessionStorage.getItem(UPDATED_FROM_KEY)).toBeNull();
  });
});
