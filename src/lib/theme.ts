import { useColorScheme } from 'react-native';

const light = {
  background: '#F5F5F7',
  surface: '#FFFFFF',
  text: '#1D1D1F',
  secondary: '#6E6E73',
  separator: '#E5E5EA',
  accent: '#0071E3',
  keep: '#34C759',
  delete: '#FF3B30',
};

const dark: typeof light = {
  background: '#000000',
  surface: '#1C1C1E',
  text: '#F5F5F7',
  secondary: '#98989D',
  separator: '#38383A',
  accent: '#0A84FF',
  keep: '#30D158',
  delete: '#FF453A',
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
