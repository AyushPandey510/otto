import { StrictMode, useEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Analytics } from '@vercel/analytics/react'
import './styles.css'
import { afterAuth, tokenStore } from './api'
import { AppShell } from './components/AppShell'
import { SaveDialogProvider } from './components/SaveDialog'
import { ShareDialogProvider } from './components/ShareDialog'
import { ToastProvider } from './components/Toasts'
import { beforeSend } from './lib/analytics'
import './lib/install'
import { applyBodyPrefs, prefs } from './lib/store'
import AuthPage from './pages/AuthPage'
import CollectionPage from './pages/CollectionPage'
import CollectionsPage from './pages/CollectionsPage'
import HomePage from './pages/HomePage'
import LibraryPage from './pages/LibraryPage'
import NotFoundPage from './pages/NotFoundPage'
import OnboardingPage from './pages/OnboardingPage'
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordPages'
import PublicCollectionPage from './pages/PublicCollectionPage'
import SavePage from './pages/SavePage'
import SearchPage from './pages/SearchPage'
import RulesPage from './pages/RulesPage'
import SettingsPage from './pages/SettingsPage'
import ShelvesPage from './pages/ShelvesPage'

const queryClient = new QueryClient({
  // networkMode 'always': offline, show "can't reach LinkVault" instead of loading forever.
  defaultOptions: { queries: { networkMode: 'always', refetchOnReconnect: true, retry: 1, refetchOnWindowFocus: true, staleTime: 5000 } },
})

function Title() {
  const { pathname } = useLocation()
  useEffect(() => {
    if (pathname.startsWith('/c/')) return // the public page names itself after the collection
    const t = pathname === '/' ? 'Home' : pathname.startsWith('/shelf/') ? decodeURIComponent(pathname.slice(7))
      : ({ '/all': 'All links', '/unread': 'Not opened yet', '/videos': 'Videos', '/shelves': 'Shelves', '/search': 'Search', '/settings': 'Settings', '/settings/rules': 'Filing rules', '/collections': 'Collections', '/welcome': 'Welcome', '/login': 'Log in', '/signup': 'Create account', '/save': 'Save', '/forgot-password': 'Forgot password', '/reset-password': 'New password' } as Record<string, string>)[pathname]
    document.title = t ? `${t} · LinkVault` : 'LinkVault'
  }, [pathname])
  return null
}

// A new key per shelf resets its filters when you switch shelves.
function ShelfRoute() {
  const { name } = useParams()
  return <LibraryPage key={name} kind="shelf" />
}

function App() {
  const token = useSyncExternalStore(tokenStore.subscribe, tokenStore.get)
  const p = prefs.use()
  useEffect(() => applyBodyPrefs(p), [p])
  const authed = (el: React.ReactElement) => (token ? el : <Navigate to="/login" replace />)

  return (
    <>
      <Title />
      <Analytics beforeSend={beforeSend} />
      <Routes>
        <Route path="/login" element={token ? <Navigate to={afterAuth.path} replace /> : <AuthPage initial="login" />} />
        <Route path="/signup" element={token ? <Navigate to={afterAuth.path} replace /> : <AuthPage initial="signup" />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        {/* Opened from the reset email; works logged in or out. */}
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        {/* Bookmarklet and phone share-target landing page; handles its own logged-out state. */}
        <Route path="/save" element={<SavePage loggedIn={!!token} />} />
        {/* A public collection: open to everyone, signed in or not. */}
        <Route path="/c/:slug" element={<PublicCollectionPage loggedIn={!!token} />} />
        <Route path="/welcome" element={authed(<OnboardingPage />)} />
        <Route element={authed(<AppShell />)}>
          <Route path="/" element={<HomePage />} />
          <Route path="/all" element={<LibraryPage kind="all" />} />
          <Route path="/unread" element={<LibraryPage kind="unread" />} />
          <Route path="/videos" element={<LibraryPage kind="videos" />} />
          <Route path="/shelf/:name" element={<ShelfRoute />} />
          <Route path="/shelves" element={<ShelvesPage />} />
          <Route path="/collections" element={<CollectionsPage />} />
          <Route path="/collections/:id" element={<CollectionPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/rules" element={<RulesPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <SaveDialogProvider>
            <ShareDialogProvider>
              <App />
            </ShareDialogProvider>
          </SaveDialogProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
