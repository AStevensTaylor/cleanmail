import { useColorScheme } from 'react-native';
import { useMailStore } from '@/store/mailStore';
import { resolveTheme, ThemeTokens } from '@/theme/colors';

export function useTheme(): ThemeTokens {
  const systemScheme = useColorScheme();
  const themeSetting = useMailStore((s) => s.settings.theme);
  return resolveTheme(themeSetting, systemScheme);
}
