import * as SecureStore from 'expo-secure-store';
import { createClient } from '@linkvault/api-client';

const TOKEN_KEY = 'linkvault_token';
let cached: string | null | undefined;
const listeners = new Set<(t: string | null) => void>();

export const tokenStore = {
  async load(): Promise<string | null> {
    if (cached === undefined) cached = await SecureStore.getItemAsync(TOKEN_KEY);
    return cached;
  },
  async set(token: string | null) {
    cached = token;
    if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
    listeners.forEach((l) => l(token));
  },
  subscribe(l: (t: string | null) => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
  },
};

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8000';

export const api = createClient({
  baseUrl: API_URL,
  getToken: () => tokenStore.load(),
  onUnauthorized: () => { void tokenStore.set(null); },
});
