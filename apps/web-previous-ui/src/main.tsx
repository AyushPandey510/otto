import { StrictMode, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import { tokenStore } from './api'
import LoginPage from './pages/LoginPage'
import LibraryPage from './pages/LibraryPage'
import SavePage from './pages/SavePage'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } })

function App() {
  const token = useSyncExternalStore(tokenStore.subscribe, tokenStore.get)
  return (
    <Routes>
      <Route path="/login" element={token ? <Navigate to="/" replace /> : <LoginPage />} />
      {/* Bookmarklet and phone share-target landing page; handles its own logged-out state. */}
      <Route path="/save" element={<SavePage loggedIn={!!token} />} />
      <Route path="/" element={token ? <LibraryPage /> : <Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
