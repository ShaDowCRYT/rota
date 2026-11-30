export type NotificationTarget =
  | { kind: 'schedule'; teamId: string }
  | { kind: 'swaps'; teamId: string }
  | { kind: 'members'; teamId: string }
  | { kind: 'billing' }
  | { kind: 'unknown' };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseNotificationTarget(url: unknown): NotificationTarget {
  if (typeof url !== 'string' || !url.startsWith('rota://')) return { kind: 'unknown' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { kind: 'unknown' };
  }
  if (parsed.protocol !== 'rota:') return { kind: 'unknown' };
  const parts = [parsed.hostname, ...parsed.pathname.split('/').filter(Boolean)];
  if (parts.length === 1 && parts[0] === 'billing') return { kind: 'billing' };
  if (parts.length === 3 && parts[0] === 'team' && UUID_RE.test(parts[1])) {
    const teamId = parts[1];
    if (parts[2] === 'schedule') return { kind: 'schedule', teamId };
    if (parts[2] === 'swaps') return { kind: 'swaps', teamId };
    if (parts[2] === 'members') return { kind: 'members', teamId };
  }
  return { kind: 'unknown' };
}

export function notificationTargetToPath(target: NotificationTarget): string | null {
  switch (target.kind) {
    case 'schedule':
      return `/team/${target.teamId}`;
    case 'swaps':
      return `/team/${target.teamId}/swaps`;
    case 'members':
      return `/team/${target.teamId}/members`;
    case 'billing':
      return '/account';
    default:
      return null;
  }
}
