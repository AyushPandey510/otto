import { useCallback, useEffect, useMemo, useState } from 'react'
import { BackHandler, Platform, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent'
import { useFonts } from 'expo-font'
import { Fredoka_600SemiBold } from '@expo-google-fonts/fredoka'
import { Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold } from '@expo-google-fonts/figtree'
import { firstUrl } from '@linkvault/api-client'
import { tokenStore } from './src/api'
import { Icon } from './src/components/Icon'
import { OttoHead } from './src/components/Otto'
import { SaveSheet } from './src/components/SaveSheet'
import { TabBar } from './src/components/TabBar'
import { ToastProvider, useToast } from './src/components/Toast'
import { T } from './src/components/ui'
import { flushOutbox, loadOutbox, useOnline, useOutbox } from './src/lib/offline'
import { prefs } from './src/lib/store'
import { NavCtx, type Nav, type Route, type Tab } from './src/nav'
import { ChangePasswordScreen, DeleteAccountScreen, SessionsScreen } from './src/screens/AccountScreens'
import AuthScreen from './src/screens/AuthScreen'
import { CollectionScreen, CollectionsScreen } from './src/screens/CollectionsScreen'
import ForgotPasswordScreen from './src/screens/ForgotPasswordScreen'
import HomeScreen from './src/screens/HomeScreen'
import ImportScreen from './src/screens/ImportScreen'
import LinkDetailScreen from './src/screens/LinkDetailScreen'
import ListScreen from './src/screens/ListScreen'
import OnboardingScreen from './src/screens/OnboardingScreen'
import RulesScreen from './src/screens/RulesScreen'
import SearchScreen from './src/screens/SearchScreen'
import SettingsScreen from './src/screens/SettingsScreen'
import ShelvesScreen from './src/screens/ShelvesScreen'
import WelcomeScreen from './src/screens/WelcomeScreen'
import { C } from './src/theme'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5000 } } })

/** Logged in: four tabs, a stack of pushed screens, the Save sheet, and links shared from other apps. */
function Main({ onboarding, endOnboarding }: { onboarding: boolean; endOnboarding: () => void }) {
  const [tab, setTab] = useState<Tab>('home')
  const [stack, setStack] = useState<Route[]>([])
  const [save, setSave] = useState<null | { prefill?: string; shared?: string | null }>(null)
  const online = useOnline()
  const outbox = useOutbox()
  const toast = useToast()
  const qc = useQueryClient()
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext()

  const nav: Nav = useMemo(() => ({
    tab,
    setTab: (t) => { setStack([]); setTab(t) },
    push: (r) => setStack((s) => [...s, r]),
    back: () => setStack((s) => s.slice(0, -1)),
    openSave: (prefill) => setSave({ prefill }),
    openLink: (id) => setStack((s) => [...s, { name: 'link', id }]),
  }), [tab])

  // Android back button: close the sheet, then pop the stack, then go to Home.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (save) { setSave(null); return true }
      if (stack.length) { setStack((s) => s.slice(0, -1)); return true }
      if (tab !== 'home') { setTab('home'); return true }
      return false
    })
    return () => sub.remove()
  }, [save, stack.length, tab])

  // Something shared into LinkVault from another app's Share menu.
  useEffect(() => {
    if (!hasShareIntent) return
    setSave({ shared: firstUrl(shareIntent.webUrl, shareIntent.text, shareIntent.meta?.title) })
  }, [hasShareIntent, shareIntent])

  // Send links saved while offline.
  useEffect(() => {
    if (!online || !outbox.length) return
    flushOutbox().then((n) => { if (n) { toast({ text: `Back online. ${n} saved ${n === 1 ? 'link' : 'links'} synced.`, tone: 'ok' }); qc.invalidateQueries() } })
  }, [online, outbox.length, toast, qc])

  const closeSave = useCallback(() => { setSave(null); if (hasShareIntent) resetShareIntent() }, [hasShareIntent, resetShareIntent])
  const top = stack[stack.length - 1]

  if (onboarding) return (
    <NavCtx.Provider value={nav}>
      <OnboardingScreen onDone={endOnboarding} onTry={() => setSave({})} />
      <SaveSheet visible={!!save} prefill={save?.prefill} shared={save?.shared} online={online} onClose={closeSave} onOpen={nav.openLink} />
    </NavCtx.Provider>
  )

  return (
    <NavCtx.Provider value={nav}>
      <View style={{ flex: 1, backgroundColor: C.paper }}>
        {!online && (
          <SafeAreaView edges={['top']} style={{ backgroundColor: C.warnSoft }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 16 }} accessibilityLiveRegion="polite">
              <Icon name="wifi" size={16} color={C.warn} /><T w={600} size={13} color={C.warn}>You're offline. You can still save links.</T>
            </View>
          </SafeAreaView>
        )}
        {top ? (
          top.name === 'link' ? <LinkDetailScreen key={`l${top.id}`} id={top.id} />
            : top.name === 'shelf' ? <ListScreen key={`s${top.shelf}`} shelf={top.shelf} />
            : top.name === 'list' ? <ListScreen key={`k${top.kind}`} kind={top.kind} />
            : top.name === 'password' ? <ChangePasswordScreen />
            : top.name === 'sessions' ? <SessionsScreen />
            : top.name === 'delete' ? <DeleteAccountScreen />
            : top.name === 'rules' ? <RulesScreen />
            : top.name === 'collections' ? <CollectionsScreen />
            : top.name === 'shelves' ? <ShelvesScreen />
            : top.name === 'collection' ? <CollectionScreen key={`c${top.id}`} id={top.id} />
            : <ImportScreen />
        ) : (
          <>
            <SafeAreaView edges={online ? ['top'] : []} style={{ flex: 1 }}>
              {tab === 'home' ? <HomeScreen /> : tab === 'share' ? <CollectionsScreen tab /> : tab === 'search' ? <SearchScreen /> : <SettingsScreen />}
            </SafeAreaView>
            <TabBar />
          </>
        )}
      </View>
      <SaveSheet visible={!!save} prefill={save?.prefill} shared={save?.shared} online={online} onClose={closeSave} onOpen={nav.openLink} />
    </NavCtx.Provider>
  )
}

function Root() {
  const [fonts] = useFonts({ Fredoka_600SemiBold, Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold })
  const [token, setToken] = useState<string | null | undefined>(undefined)
  const [screen, setScreen] = useState<'welcome' | 'signup' | 'login' | 'forgot'>('welcome')
  const [forgotEmail, setForgotEmail] = useState('')
  const [newEmail, setNewEmail] = useState<string | null>(null)
  const p = prefs.use()

  useEffect(() => {
    Promise.all([prefs.load(), loadOutbox()]).then(() => tokenStore.load()).then((t) => {
      setToken(t)
      if (prefs.get().welcomed) setScreen('login')
    })
    return tokenStore.subscribe((tok) => { setToken(tok); if (!tok) { queryClient.clear(); setScreen('login') } })
  }, [])

  if (token === undefined || !fonts) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.lagSoft }}><OttoHead size={72} /></View>
  }
  if (!token) {
    if (screen === 'welcome') return <WelcomeScreen onStart={() => { prefs.set({ welcomed: true }); setScreen('signup') }} onLogin={() => { prefs.set({ welcomed: true }); setScreen('login') }} />
    if (screen === 'forgot') return <ForgotPasswordScreen initialEmail={forgotEmail} onBack={() => setScreen('login')} />
    return <AuthScreen key={screen} initial={screen} onBack={() => setScreen('welcome')} onSignedUp={setNewEmail} onForgot={(e) => { setForgotEmail(e); setScreen('forgot') }} />
  }
  const onboarding = !!newEmail && !p.onboarded.includes(newEmail)
  return <Main onboarding={onboarding} endOnboarding={() => setNewEmail(null)} />
}

export default function App() {
  return (
    // ShareIntentProvider must wrap everything else (expo-share-intent requirement). Not available on web.
    <ShareIntentProvider options={{ resetOnBackground: true, disabled: Platform.OS === 'web' }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <StatusBar style="dark" />
            <Root />
          </ToastProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </ShareIntentProvider>
  )
}
