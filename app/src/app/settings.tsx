import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Input } from '../components/Input';
import { StateView } from '../components/StateView';
import { Text } from '../components/Text';
import { useSessionStore } from '../features/auth/session';
import type { SettingsPatch } from '../features/settings/settingsApi';
import { parseMinuteInput } from '../features/settings/settingsLogic';
import { useRefetchSettingsOnForeground, useSettingsMutation, useSettingsQuery } from '../features/settings/useSettings';
import { useTheme } from '../theme/useTheme';

function ToggleRow({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      onPress={() => onChange(!value)}
      disabled={disabled}
      style={{
        minHeight: theme.sizes.touchTargetMin,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: theme.spacing.sm,
      }}
    >
      <Text variant="body" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant="label" color={value ? theme.colors.primary : theme.colors.textMuted}>
        {value ? 'On' : 'Off'}
      </Text>
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <Card style={{ gap: theme.spacing.sm }}>
      <Text variant="heading">{title}</Text>
      {children}
    </Card>
  );
}

function MinuteField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  return (
    <Input
      label={label}
      keyboardType="number-pad"
      value={text}
      onChangeText={setText}
      onEndEditing={() => {
        const minute = parseMinuteInput(text);
        if (minute === null) {
          setText(String(value));
          return;
        }
        if (minute === value) setText(String(value));
        else onCommit(minute);
      }}
      accessibilityLabel={label}
    />
  );
}

function TextField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  return (
    <Input
      label={label}
      value={text}
      autoCapitalize="none"
      onChangeText={setText}
      onEndEditing={() => {
        const next = text.trim();
        if (!next) {
          setText(value);
          return;
        }
        if (next === value) setText(value);
        else onCommit(next);
      }}
      accessibilityLabel={label}
    />
  );
}

export default function SettingsRoute() {
  const theme = useTheme();
  const router = useRouter();
  const status = useSessionStore((s) => s.status);
  const enabled = status === 'signedIn';
  const query = useSettingsQuery(enabled);
  const mutation = useSettingsMutation();
  useRefetchSettingsOnForeground(enabled);
  const [saveError, setSaveError] = useState<string | null>(null);

  const settings = query.data;
  const busy = mutation.isPending;

  function apply(patch: SettingsPatch) {
    if (!settings) return;
    setSaveError(null);
    mutation.mutate(patch, {
      onError: () => setSaveError('Could not save settings. Try again.'),
    });
  }

  if (query.isLoading || !settings) {
    return <StateView loading />;
  }
  if (query.isError) {
    return <StateView errorMessage="Could not load settings." onRetry={() => void query.refetch()} />;
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
    >
      <View style={{ gap: theme.spacing.xs }}>
        <Text variant="heading">Settings</Text>
        <Text variant="body" color={theme.colors.textMuted}>
          Changes save to your account.
        </Text>
      </View>

      <Button label="Back" variant="secondary" onPress={() => router.back()} accessibilityLabel="Back" />

      {saveError ? (
        <Text color={theme.colors.error} accessibilityLiveRegion="polite">
          {saveError}
        </Text>
      ) : null}

      <Section title="Appearance">
        {(['system', 'light', 'dark'] as const).map((mode) => (
          <ToggleRow
            key={mode}
            label={`Theme: ${mode}`}
            value={settings.theme === mode}
            onChange={() => apply({ theme: mode })}
            disabled={busy}
          />
        ))}
      </Section>

      <Section title="Notifications">
        <ToggleRow
          label="Shift changes"
          value={settings.notifTypes.shift_changes}
          onChange={(v) => apply({ notifTypes: { shift_changes: v } })}
          disabled={busy}
        />
        <ToggleRow
          label="Swaps"
          value={settings.notifTypes.swaps}
          onChange={(v) => apply({ notifTypes: { swaps: v } })}
          disabled={busy}
        />
        <ToggleRow
          label="Billing"
          value={settings.notifTypes.billing}
          onChange={(v) => apply({ notifTypes: { billing: v } })}
          disabled={busy}
        />
      </Section>

      <Section title="Quiet hours">
        <ToggleRow
          label="Quiet hours enabled"
          value={settings.quietEnabled}
          onChange={(v) => apply({ quietEnabled: v })}
          disabled={busy}
        />
        <MinuteField
          key={`start-${settings.updatedAt}-${settings.quietStartMin}`}
          label="Start minute (0-1439)"
          value={settings.quietStartMin}
          onCommit={(quietStartMin) => apply({ quietStartMin })}
        />
        <MinuteField
          key={`end-${settings.updatedAt}-${settings.quietEndMin}`}
          label="End minute (0-1439)"
          value={settings.quietEndMin}
          onCommit={(quietEndMin) => apply({ quietEndMin })}
        />
      </Section>

      <Section title="Region and language">
        <TextField
          key={`timeZone-${settings.updatedAt}-${settings.timeZone}`}
          label="Time zone (IANA)"
          value={settings.timeZone}
          onCommit={(timeZone) => apply({ timeZone })}
        />
        <TextField
          key={`language-${settings.updatedAt}-${settings.language}`}
          label="Language"
          value={settings.language}
          onCommit={(language) => apply({ language })}
        />
      </Section>
    </ScrollView>
  );
}
