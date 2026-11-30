import { create } from 'zustand';
import type { ThemeMode } from './settingsApi';

type SettingsUiState = {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
};

export const useSettingsUiStore = create<SettingsUiState>((set) => ({
  themeMode: 'system',
  setThemeMode: (themeMode) => set({ themeMode }),
}));
