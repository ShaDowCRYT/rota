import { describe, expect, it } from 'vitest';

import { notificationTargetToPath, parseNotificationTarget } from './notificationRouting';

const teamId = '11111111-1111-4111-8111-111111111111';

describe('notificationRouting', () => {
  it('parses deep links', () => {
    expect(parseNotificationTarget(`rota://team/${teamId}/schedule`)).toEqual({ kind: 'schedule', teamId });
    expect(parseNotificationTarget(`rota://team/${teamId}/swaps`)).toEqual({ kind: 'swaps', teamId });
    expect(parseNotificationTarget(`rota://team/${teamId}/members`)).toEqual({ kind: 'members', teamId });
    expect(parseNotificationTarget('rota://billing')).toEqual({ kind: 'billing' });
  });

  it('maps targets to app paths', () => {
    expect(notificationTargetToPath({ kind: 'schedule', teamId })).toBe(`/team/${teamId}`);
    expect(notificationTargetToPath({ kind: 'billing' })).toBe('/account');
    expect(notificationTargetToPath({ kind: 'unknown' })).toBeNull();
  });
});
