import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'

interface Toast { id: number; text: string; action?: { label: string; run: () => void }; tone?: 'ok' | 'err'; ms?: number }
type Push = (t: Omit<Toast, 'id'>) => void
const Ctx = createContext<Push>(() => {})
export const useToast = () => useContext(Ctx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const seq = useRef(0)
  const drop = (id: number) => setItems((xs) => xs.filter((x) => x.id !== id))
  const push = useCallback<Push>((t) => {
    const id = ++seq.current
    setItems((xs) => [...xs.slice(-2), { ...t, id }])
    setTimeout(() => drop(id), t.ms ?? (t.action ? 6000 : 3500))
  }, [])
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast">
            {t.tone === 'ok' && <Icon name="check" size={18} color="#7FE0B0" />}
            {t.tone === 'err' && <Icon name="alert" size={18} color="#FF9AA5" />}
            <span>{t.text}</span>
            {t.action && <button className="tbtn" onClick={() => { t.action!.run(); drop(t.id) }}>{t.action.label}</button>}
            <button className="tbtn" aria-label="Dismiss" onClick={() => drop(t.id)} style={{ background: 'none', padding: '0 6px' }}><Icon name="close" size={16} /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
