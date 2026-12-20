import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ShareIntentProvider } from 'expo-share-intent';
import { tokenStore } from './src/api';
import LoginScreen from './src/screens/LoginScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import ShareSaveModal from './src/screens/ShareSaveModal';
import { useTheme } from './src/theme';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

function Root() {
  const t = useTheme();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    tokenStore.load().then(setToken);
    return tokenStore.subscribe((tok) => {
      setToken(tok);
      if (!tok) queryClient.clear();
    });
  }, []);

  if (token === undefined) {
    return <View style={{ flex: 1, justifyContent: 'center', backgroundColor: t.bg }}><ActivityIndicator /></View>;
  }
  return (
    <>
      {token ? <LibraryScreen /> : <LoginScreen />}
      {/* Links shared from other apps are saved once the user is logged in. */}
      {token && <ShareSaveModal />}
    </>
  );
}

export default function App() {
  return (
    // ShareIntentProvider must wrap everything else (expo-share-intent requirement).
    <ShareIntentProvider options={{ resetOnBackground: true }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="auto" />
          <Root />
        </QueryClientProvider>
      </SafeAreaProvider>
    </ShareIntentProvider>
  );
}
