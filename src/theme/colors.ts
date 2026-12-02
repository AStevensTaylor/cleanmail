import { useColorScheme } from 'react-native';
import { GmailLabelColor } from '@/types/mail';

export interface ThemeTokens {
  isDark: boolean;
  background: string;
  surface: string;
  surfaceVariant: string;
  surfaceElevated: string;
  card: string;
  drawerBackground: string;
  drawerActivePill: string;
  drawerActiveText: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  divider: string;
  primary: string;
  primaryContainer: string;
  onPrimary: string;
  onPrimaryContainer: string;
  danger: string;
  dangerContainer: string;
  warning: string;
  warningContainer: string;
  success: string;
  successContainer: string;
  starActive: string;
  importantActive: string;
  unreadDot: string;
  cueSurface: string;
  cueBorder: string;
  cueAccent: string;
  badgePromotions: string;
  badgeSocial: string;
  badgeUpdates: string;
  badgeForums: string;
  chipBackground: string;
  chipSelectedBackground: string;
  chipSelectedText: string;
  swipeArchive: string;
  swipeDelete: string;
  swipeSnooze: string;
  swipeRead: string;
  fabBackground: string;
  fabForeground: string;
}

export const LIGHT_THEME: ThemeTokens = {
  isDark: false,
  background: '#F6F8FC',
  surface: '#FFFFFF',
  surfaceVariant: '#EDF2FA',
  surfaceElevated: '#FFFFFF',
  card: '#FFFFFF',
  drawerBackground: '#F6F8FC',
  drawerActivePill: '#C2E7FF',
  drawerActiveText: '#001D35',
  textPrimary: '#1F1F1F',
  textSecondary: '#444746',
  textMuted: '#747775',
  border: '#E0E3E7',
  divider: '#ECEFF4',
  primary: '#0B57D0',
  primaryContainer: '#D3E3FD',
  onPrimary: '#FFFFFF',
  onPrimaryContainer: '#041E49',
  danger: '#B3261E',
  dangerContainer: '#FCEAE8',
  warning: '#B06000',
  warningContainer: '#FEF7E0',
  success: '#137333',
  successContainer: '#E6F4EA',
  starActive: '#F4B400',
  importantActive: '#F9AB00',
  unreadDot: '#0B57D0',
  cueSurface: '#F0F4FF',
  cueBorder: '#C6D9FC',
  cueAccent: '#1A73E8',
  badgePromotions: '#137333',
  badgeSocial: '#1A73E8',
  badgeUpdates: '#E37400',
  badgeForums: '#8430CE',
  chipBackground: '#EEF2F8',
  chipSelectedBackground: '#C2E7FF',
  chipSelectedText: '#001D35',
  swipeArchive: '#137333',
  swipeDelete: '#B3261E',
  swipeSnooze: '#E37400',
  swipeRead: '#0B57D0',
  fabBackground: '#C2E7FF',
  fabForeground: '#001D35',
};

export const DARK_THEME: ThemeTokens = {
  isDark: true,
  background: '#111318',
  surface: '#1A1C22',
  surfaceVariant: '#252830',
  surfaceElevated: '#21242B',
  card: '#1E2027',
  drawerBackground: '#16181D',
  drawerActivePill: '#004A77',
  drawerActiveText: '#C2E7FF',
  textPrimary: '#E3E3E3',
  textSecondary: '#C4C7C5',
  textMuted: '#8E918F',
  border: '#2F333C',
  divider: '#252830',
  primary: '#A8C7FA',
  primaryContainer: '#0842A0',
  onPrimary: '#062E6F',
  onPrimaryContainer: '#D3E3FD',
  danger: '#F2B8B5',
  dangerContainer: '#5C1B17',
  warning: '#FDD663',
  warningContainer: '#423315',
  success: '#81C995',
  successContainer: '#143D24',
  starActive: '#FDD663',
  importantActive: '#FCC934',
  unreadDot: '#A8C7FA',
  cueSurface: '#182436',
  cueBorder: '#2B4263',
  cueAccent: '#8AB4F8',
  badgePromotions: '#81C995',
  badgeSocial: '#8AB4F8',
  badgeUpdates: '#F6AD55',
  badgeForums: '#C58AF9',
  chipBackground: '#262A34',
  chipSelectedBackground: '#004A77',
  chipSelectedText: '#C2E7FF',
  swipeArchive: '#1E8E3E',
  swipeDelete: '#C5221F',
  swipeSnooze: '#EA8600',
  swipeRead: '#1A73E8',
  fabBackground: '#004A77',
  fabForeground: '#C2E7FF',
};

export interface NamedLabelColor extends GmailLabelColor {
  id: string;
  name: string;
}

export const GMAIL_LABEL_COLORS: NamedLabelColor[] = [
  { id: 'slate', name: 'Slate', backgroundColor: '#E8EAED', textColor: '#3C4043' },
  { id: 'charcoal', name: 'Charcoal', backgroundColor: '#DADCE0', textColor: '#202124' },
  { id: 'red', name: 'Cherry', backgroundColor: '#FCE8E6', textColor: '#C5221F' },
  { id: 'crimson', name: 'Crimson', backgroundColor: '#F6AEA9', textColor: '#601410' },
  { id: 'orange', name: 'Tangerine', backgroundColor: '#FEEFE3', textColor: '#B06000' },
  { id: 'amber', name: 'Amber', backgroundColor: '#FEF7E0', textColor: '#A36A00' },
  { id: 'gold', name: 'Marigold', backgroundColor: '#FDE293', textColor: '#5F4300' },
  { id: 'lime', name: 'Lime', backgroundColor: '#E8F5E9', textColor: '#2E7D32' },
  { id: 'green', name: 'Emerald', backgroundColor: '#E6F4EA', textColor: '#137333' },
  { id: 'mint', name: 'Mint', backgroundColor: '#CEEAD6', textColor: '#0D652D' },
  { id: 'teal', name: 'Teal', backgroundColor: '#E4F7FB', textColor: '#007B83' },
  { id: 'cyan', name: 'Sky', backgroundColor: '#DDF3FF', textColor: '#026AA7' },
  { id: 'blue', name: 'Cobalt', backgroundColor: '#E8F0FE', textColor: '#1967D2' },
  { id: 'navy', name: 'Royal', backgroundColor: '#D2E3FC', textColor: '#174EA6' },
  { id: 'indigo', name: 'Indigo', backgroundColor: '#E8EAF6', textColor: '#3949AB' },
  { id: 'purple', name: 'Violet', backgroundColor: '#F3E8FD', textColor: '#8430CE' },
  { id: 'plum', name: 'Plum', backgroundColor: '#E9D2FD', textColor: '#681DA8' },
  { id: 'pink', name: 'Rose', backgroundColor: '#FCE8F3', textColor: '#B80672' },
  { id: 'coral', name: 'Coral', backgroundColor: '#FDE7E9', textColor: '#A50E0E' },
  { id: 'espresso', name: 'Espresso', backgroundColor: '#EFEBE9', textColor: '#5D4037' },
];

export const AVATAR_PALETTE = [
  '#1A73E8',
  '#D93025',
  '#188038',
  '#E37400',
  '#8430CE',
  '#007B83',
  '#B80672',
  '#3949AB',
  '#5D4037',
  '#0B8043',
];

export function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

export function getInitials(name: string, email: string): string {
  const clean = (name || '').trim();
  if (clean.length > 0) {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }
  const local = (email || '?').split('@')[0];
  return local.slice(0, 2).toUpperCase();
}

export function resolveTheme(
  setting: 'system' | 'light' | 'dark',
  systemScheme: ReturnType<typeof useColorScheme>
): ThemeTokens {
  if (setting === 'dark') return DARK_THEME;
  if (setting === 'light') return LIGHT_THEME;
  return systemScheme === 'dark' ? DARK_THEME : LIGHT_THEME;
}
