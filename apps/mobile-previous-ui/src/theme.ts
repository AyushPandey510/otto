import { useColorScheme } from 'react-native';

const light = { bg: '#f7f7fb', card: '#ffffff', ink: '#1d1d27', muted: '#6b6b80', line: '#e6e6ef', brand: '#4f46e5', brandInk: '#ffffff', warn: '#b45309', danger: '#dc2626' };
const dark: typeof light = { ...light, bg: '#121218', card: '#1b1b24', ink: '#ececf3', muted: '#9a9ab0', line: '#2a2a38' };

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
