import { useEffect, useState } from "react";
import { Button, message, notification, Space } from "antd";

import { watchForUpdates } from "./watchForUpdates";

// The version that reloaded to update, so the page after it can say the update
// worked. Kept for the tab only.
const UPDATED_FROM_KEY = "album-tracker:updated-from";
const NOTICE_KEY = "update";

interface UpdateActionsProps {
  onLater: () => void;
  onReload: () => void;
}

function UpdateActions({ onLater, onReload }: UpdateActionsProps) {
  const [isReloading, setIsReloading] = useState(false);

  return (
    <Space>
      <Button size="small" onClick={onLater}>
        Later
      </Button>
      <Button
        type="primary"
        size="small"
        loading={isReloading}
        onClick={() => {
          setIsReloading(true);
          onReload();
        }}
      >
        Reload
      </Button>
    </Space>
  );
}

/**
 * Offers each new version of the app once it has downloaded, rather than
 * leaving it until the app is next opened, and says when it has taken over.
 */
export function UpdatePrompt() {
  const [notificationApi, notificationContextHolder] =
    notification.useNotification();
  const [messageApi, messageContextHolder] = message.useMessage();

  useEffect(() => {
    const updatedFrom = sessionStorage.getItem(UPDATED_FROM_KEY);
    if (updatedFrom === null) {
      return;
    }
    sessionStorage.removeItem(UPDATED_FROM_KEY);
    if (updatedFrom !== __APP_VERSION__) {
      messageApi.success(`Updated to version ${__APP_VERSION__}.`);
    }
  }, [messageApi]);

  useEffect(() => {
    // There's no service worker in development.
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) {
      return;
    }
    return watchForUpdates({
      url: `${import.meta.env.BASE_URL}sw.js`,
      scope: import.meta.env.BASE_URL,
      onUpdateReady: (update) =>
        notificationApi.open({
          key: NOTICE_KEY,
          title: "A new version of Album Tracker is ready",
          description:
            "Reload to use it now. Otherwise, it's used the next time the app opens.",
          actions: (
            <UpdateActions
              onLater={() => notificationApi.destroy(NOTICE_KEY)}
              onReload={() => {
                try {
                  sessionStorage.setItem(UPDATED_FROM_KEY, __APP_VERSION__);
                } catch {
                  // Only the message after the reload needs it.
                }
                update();
              }}
            />
          ),
          // Kept until it's answered, at the bottom, out of the way.
          duration: false,
          closable: false,
          placement: "bottomRight",
          role: "status",
        }),
    });
  }, [notificationApi]);

  return (
    <>
      {notificationContextHolder}
      {messageContextHolder}
    </>
  );
}
