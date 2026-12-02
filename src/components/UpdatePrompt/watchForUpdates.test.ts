import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchForUpdates } from "./watchForUpdates";

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = "installing";
  postMessage = vi.fn();

  moveTo(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeRegistration extends EventTarget {
  active: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(() => Promise.resolve());

  /** Has a new version start downloading, as the browser does. */
  findUpdate() {
    const worker = new FakeWorker();
    this.installing = worker;
    this.dispatchEvent(new Event("updatefound"));
    return worker;
  }

  /** Finishes downloading it, leaving it waiting while one is active. */
  install(worker: FakeWorker) {
    this.installing = null;
    this.waiting = worker;
    worker.moveTo("installed");
  }
}

/** Watches with this registration, once the page has registered it. */
async function watch(registration: FakeRegistration) {
  const onUpdateReady = vi.fn<(update: () => void) => void>();
  const reload = vi.fn();
  const serviceWorker = {
    register: vi.fn(() => Promise.resolve(registration)),
  } as unknown as ServiceWorkerContainer;
  const stop = watchForUpdates({
    url: "/album-tracker/sw.js",
    scope: "/album-tracker/",
    onUpdateReady,
    serviceWorker,
    reload,
  });
  await vi.waitFor(() => expect(serviceWorker.register).toHaveBeenCalled());
  // Lets the registration finish.
  await new Promise((resolve) => setTimeout(resolve));
  return { onUpdateReady, reload, stop, serviceWorker };
}

describe("watchForUpdates", () => {
  let registration: FakeRegistration;

  beforeEach(() => {
    registration = new FakeRegistration();
    registration.active = new FakeWorker();
    registration.active.state = "activated";
  });

  afterEach(() => vi.restoreAllMocks());

  it("registers the service worker for the app's pages", async () => {
    const { serviceWorker } = await watch(registration);

    expect(serviceWorker.register).toHaveBeenCalledWith(
      "/album-tracker/sw.js",
      {
        scope: "/album-tracker/",
      },
    );
  });

  it("offers a new version once it has downloaded", async () => {
    const { onUpdateReady } = await watch(registration);

    const worker = registration.findUpdate();
    expect(onUpdateReady).not.toHaveBeenCalled();
    registration.install(worker);
    expect(onUpdateReady).toHaveBeenCalledOnce();
  });

  it("offers one that downloaded on an earlier visit", async () => {
    registration.waiting = new FakeWorker();
    registration.waiting.state = "installed";
    const { onUpdateReady } = await watch(registration);

    expect(onUpdateReady).toHaveBeenCalledOnce();
  });

  it("doesn't offer the first version, which takes over by itself", async () => {
    registration.active = null;
    const { onUpdateReady } = await watch(registration);

    registration.install(registration.findUpdate());
    expect(onUpdateReady).not.toHaveBeenCalled();
  });

  it("has the new version take over, then reloads", async () => {
    const { onUpdateReady, reload } = await watch(registration);
    const worker = registration.findUpdate();
    registration.install(worker);

    const [[update]] = onUpdateReady.mock.calls;
    update();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(reload).not.toHaveBeenCalled();
    worker.moveTo("activating");
    worker.moveTo("activated");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("just reloads when another window already had it take over", async () => {
    const { onUpdateReady, reload } = await watch(registration);
    const worker = registration.findUpdate();
    registration.install(worker);
    registration.waiting = null;

    const [[update]] = onUpdateReady.mock.calls;
    update();
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
  });

  // A Home Screen app comes back without loading again, when the browser
  // would look for one.
  it("looks for a new version whenever the app comes back into view", async () => {
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    await watch(registration);

    document.dispatchEvent(new Event("visibilitychange"));
    expect(registration.update).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(registration.update).toHaveBeenCalledOnce();
  });

  it("stops watching when asked", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const { onUpdateReady, stop } = await watch(registration);

    stop();
    document.dispatchEvent(new Event("visibilitychange"));
    registration.install(registration.findUpdate());
    expect(registration.update).not.toHaveBeenCalled();
    expect(onUpdateReady).not.toHaveBeenCalled();
  });
});
