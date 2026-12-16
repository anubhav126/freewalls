export interface AppTheme {
  isDark: boolean;
  bg: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  accentBg: string;
  accentText: string;
  danger: string;
  dangerBg: string;
  success: string;
  successBg: string;
  rose: string;
  roseBg: string;
  glassTint: string;
  glassFallbackBg: string;
  glassBorder: string;
  glassActivePill: string;
}

export const LIGHT_THEME: AppTheme = {
  isDark: false,
  bg: '#FAFAFA',
  surface: '#FFFFFF',
  surfaceElevated: '#F4F4F5',
  border: '#E4E4E7',
  text: '#09090B',
  textMuted: '#52525B',
  textSubtle: '#71717A',
  accentBg: '#09090B',
  accentText: '#FFFFFF',
  danger: '#DC2626',
  dangerBg: '#FEF2F2',
  success: '#047857',
  successBg: '#ECFDF5',
  rose: '#E11D48',
  roseBg: '#FFF1F2',
  glassTint: 'rgba(255, 255, 255, 0.88)',
  glassFallbackBg: 'rgba(255, 255, 255, 0.94)',
  glassBorder: 'rgba(9, 9, 11, 0.14)',
  glassActivePill: 'rgba(9, 9, 11, 0.09)',
};

export const DARK_THEME: AppTheme = {
  isDark: true,
  bg: '#09090B',
  surface: '#111114',
  surfaceElevated: '#18181B',
  border: '#27272A',
  text: '#F4F4F5',
  textMuted: '#A1A1AA',
  textSubtle: '#71717A',
  accentBg: '#F4F4F5',
  accentText: '#09090B',
  danger: '#F87171',
  dangerBg: '#450A0A',
  success: '#34D399',
  successBg: '#064E3B',
  rose: '#FB7185',
  roseBg: '#4C0519',
  glassTint: 'rgba(18, 18, 22, 0.88)',
  glassFallbackBg: 'rgba(18, 18, 22, 0.94)',
  glassBorder: 'rgba(255, 255, 255, 0.18)',
  glassActivePill: 'rgba(255, 255, 255, 0.16)',
};
