import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';

import { notificationTargetToPath, parseNotificationTarget } from './notificationRouting';

function routeFromResponse(response: Notifications.NotificationResponse | null | undefined): string | null {
  const data = response?.notification.request.content.data as Record<string, unknown> | undefined;
  const target = parseNotificationTarget(data?.url);
  return notificationTargetToPath(target);
}

export function usePushNotificationRouting(enabled: boolean): void {
  const router = useRouter();

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (!active) return;
      const path = routeFromResponse(response);
      if (path) router.push(path as never);
    });

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const path = routeFromResponse(response);
      if (path) router.push(path as never);
    });

    return () => {
      active = false;
      sub.remove();
    };
  }, [enabled, router]);
}
