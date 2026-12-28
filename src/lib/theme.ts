import { useColorScheme } from 'react-native';

const light = {
  background: '#F2F2F7',
  surface: '#FFFFFF',
  fill: '#E9E9EE',
  text: '#1C1C1E',
  secondary: '#8A8A8E',
  separator: '#E3E3E8',
  accent: '#0A7CFF',
  accentDeep: '#0058D6',
  keep: '#34C759',
  delete: '#FF3B30',
};

const dark: typeof light = {
  background: '#000000',
  surface: '#1C1C1E',
  fill: '#2C2C2E',
  text: '#F5F5F7',
  secondary: '#98989D',
  separator: '#38383A',
  accent: '#0A84FF',
  accentDeep: '#0A4FB8',
  keep: '#30D158',
  delete: '#FF453A',
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
