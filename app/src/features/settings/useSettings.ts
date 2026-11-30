import { useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { getSettings, patchSettings, type SettingsPatch, type SettingsView } from './settingsApi';
import { mergeSettingsPatch } from './settingsLogic';
import { useSettingsUiStore } from './settingsUiStore';

export const SETTINGS_QUERY_KEY = ['me', 'settings'] as const;

export function useSettingsQuery(enabled = true) {
  const setThemeMode = useSettingsUiStore((s) => s.setThemeMode);
  return useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: async () => {
      const settings = await getSettings();
      setThemeMode(settings.theme);
      return settings;
    },
    enabled,
    staleTime: 30_000,
  });
}

export function useSettingsMutation() {
  const queryClient = useQueryClient();
  const setThemeMode = useSettingsUiStore((s) => s.setThemeMode);
  return useMutation({
    mutationFn: (patch: SettingsPatch) => patchSettings(patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: SETTINGS_QUERY_KEY });
      const previous = queryClient.getQueryData<SettingsView>(SETTINGS_QUERY_KEY);
      if (previous) {
        const optimistic = mergeSettingsPatch(previous, patch);
        queryClient.setQueryData(SETTINGS_QUERY_KEY, optimistic);
        setThemeMode(optimistic.theme);
      }
      return { previous };
    },
    onError: (_err, _patch, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(SETTINGS_QUERY_KEY, ctx.previous);
        setThemeMode(ctx.previous.theme);
      }
    },
    onSuccess: (data) => {
      queryClient.setQueryData(SETTINGS_QUERY_KEY, data);
      setThemeMode(data.theme);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
    },
  });
}

export function useRefetchSettingsOnForeground(enabled = true) {
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      void queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') void queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
      });
      return () => sub.remove();
    }, [enabled, queryClient]),
  );
}
