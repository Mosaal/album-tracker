interface WatchForUpdatesOptions {
  /** The service worker's script, and the pages it looks after. */
  url: string;
  scope: string;
  /**
   * Called when a new version has downloaded and is waiting, with a function
   * that has it take over and reloads the page.
   */
  onUpdateReady: (update: () => void) => void;
  /** Stand-ins for the browser's own, for tests. */
  serviceWorker?: ServiceWorkerContainer;
  reload?: () => void;
}

/**
 * Registers the service worker, which keeps the app working offline, once the
 * page has loaded, and says when a new version is ready. Returns a function
 * that stops watching.
 *
 * A new version downloads in the background but only takes over by itself
 * once no window has the old one open, and a phone can keep the app open for
 * days. So it's offered as soon as it's ready. The browser only looks for one
 * when the app loads, and a Home Screen app resumes without loading, so it
 * also looks whenever the app comes back into view.
 */
export function watchForUpdates({
  url,
  scope,
  onUpdateReady,
  serviceWorker = navigator.serviceWorker,
  reload = () => window.location.reload(),
}: WatchForUpdatesOptions): () => void {
  let isStopped = false;
  let registration: ServiceWorkerRegistration | undefined;
  let offered: ServiceWorker | undefined;

  const takeOver = () => {
    const waiting = registration?.waiting;
    if (!waiting) {
      // Another window has already had it take over.
      reload();
      return;
    }
    waiting.addEventListener("statechange", () => {
      // Redundant when an even newer version replaced it, which the reload
      // then offers.
      if (waiting.state === "activated" || waiting.state === "redundant") {
        reload();
      }
    });
    // The worker Workbox builds takes over when it's sent this.
    waiting.postMessage({ type: "SKIP_WAITING" });
  };

  // Only an update waits: the first version takes over as soon as it's
  // installed, with none active before it.
  const offer = (worker: ServiceWorker | null | undefined) => {
    if (!isStopped && worker && worker !== offered && registration?.active) {
      offered = worker;
      onUpdateReady(takeOver);
    }
  };

  const watchInstalling = () => {
    const worker = registration?.installing;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed") {
        offer(worker);
      }
    });
  };

  const lookForUpdate = () => {
    if (document.visibilityState === "visible") {
      registration?.update().catch(() => {
        // Offline, or the site is down: it's looked for again next time.
      });
    }
  };

  const register = async () => {
    try {
      registration = await serviceWorker.register(url, { scope });
    } catch {
      // The app still works, just not offline.
      return;
    }
    if (isStopped) {
      return;
    }
    registration.addEventListener("updatefound", watchInstalling);
    document.addEventListener("visibilitychange", lookForUpdate);
    // The browser looks for a new version as the page loads, so one may be
    // downloading already, or have finished, or be left from an earlier visit.
    watchInstalling();
    offer(registration.waiting);
  };

  const start = () => void register();
  if (document.readyState === "complete") {
    start();
  } else {
    // After the page has loaded, so registering doesn't hold anything up.
    window.addEventListener("load", start, { once: true });
  }

  return () => {
    isStopped = true;
    window.removeEventListener("load", start);
    registration?.removeEventListener("updatefound", watchInstalling);
    document.removeEventListener("visibilitychange", lookForUpdate);
  };
}
