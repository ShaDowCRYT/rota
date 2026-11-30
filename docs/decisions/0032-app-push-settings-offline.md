# 0032: App push, settings, and offline choices

## Status

Accepted

## Date

2026-11-30

## Context

Phase 4 needs the Android app to register for push, route notification taps, sync settings, and show upcoming shifts offline. The locked rules allow AsyncStorage only inside `app/src/features/offline` and forbid storing tokens or secrets there. The app must stay on the approved package list and use the server as the source of truth.

## Decision

- Keep the Expo push token and registered device id in `expo-secure-store`, never AsyncStorage or logs.
- Register on bootstrap, sign-in, and sign-up; remove the device on logout and logout-all.
- Build the EAS development APK with `app/app.config.js`, reading `android.googleServicesFile` from the EAS `GOOGLE_SERVICES_JSON` file variable and falling back to the local ignored file.
- Use the `expo-notifications` config plugin with the `default` channel, and create that channel at runtime before requesting the token.
- Map notification tap URLs `rota://team/<teamId>/schedule`, `rota://team/<teamId>/swaps`, `rota://team/<teamId>/members`, and `rota://billing` to app routes; ignore unknown URLs.
- Keep settings in TanStack Query with a 30-second stale time, refetch on focus and foreground, and optimistic patches that roll back on failure. Mirror the theme in Zustand for immediate rendering.
- Store only the non-sensitive shift display cache in AsyncStorage under `features/offline`, keyed by team and week, with a saved timestamp shown when it is used.

## Why

These choices keep credentials out of AsyncStorage, keep the server authoritative, and give offline users a clear fallback without pretending cached data is live. They also use only the approved packages and existing app state tools.

## Consequences

- `docs/STATE.md` and `docs/ARCHITECTURE.md` record the new data locations and flows.
- SET-2 is proven: with Settings open and the app backgrounded, a server-side language change from `en` to `zz` appeared after foregrounding; the original value was then restored.
- PUSH-5 is proven: with Shift changes Off, a real shift-change job completed with no push and no notification log row; after restoring On, a control job completed and sent the notification.
