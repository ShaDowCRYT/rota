import { useColorScheme } from 'react-native';

import { useSettingsUiStore } from '../features/settings/settingsUiStore';
import { getTheme } from './tokens';

export function useTheme() {
  const scheme = useColorScheme();
  const mode = useSettingsUiStore((s) => s.themeMode);
  const resolved = mode === 'system' ? (scheme === 'dark' ? 'dark' : 'light') : mode;
  return getTheme(resolved);
}
