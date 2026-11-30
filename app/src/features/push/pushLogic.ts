export type PushPermissionStatus = 'granted' | 'denied' | 'undetermined';

export type PushRegistrationInput = {
  permission: PushPermissionStatus;
  isDevice: boolean;
  expoPushToken: string | null;
  projectId: string | null;
};

export type PushRegistrationDecision =
  | { kind: 'skip'; reason: 'not-device' | 'permission-denied' | 'no-project-id' | 'no-token' }
  | { kind: 'register'; expoPushToken: string; projectId: string };

export function decidePushRegistration(input: PushRegistrationInput): PushRegistrationDecision {
  if (!input.isDevice) return { kind: 'skip', reason: 'not-device' };
  if (input.permission !== 'granted') return { kind: 'skip', reason: 'permission-denied' };
  if (!input.projectId) return { kind: 'skip', reason: 'no-project-id' };
  if (!input.expoPushToken) return { kind: 'skip', reason: 'no-token' };
  return { kind: 'register', expoPushToken: input.expoPushToken, projectId: input.projectId };
}

export function isExpoPushToken(value: unknown): value is string {
  return typeof value === 'string' && /^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/.test(value);
}
