import { useState } from 'react'
import { Icon } from './Icon'

export function PasswordInput({ id, value, onChange, autoComplete, invalid, describedBy, autoFocus }: {
  id: string; value: string; onChange: (v: string) => void; autoComplete: 'new-password' | 'current-password'
  invalid?: boolean; describedBy?: string; autoFocus?: boolean
}) {
  const [show, setShow] = useState(false)
  return (
    <div style={{ position: 'relative' }}>
      <input id={id} className="input" type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} aria-describedby={describedBy} style={{ paddingRight: 56 }} />
      <button type="button" className="btn btn-q btn-sm btn-ic" style={{ position: 'absolute', right: 6, top: 6 }}
        aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}><Icon name="eye" size={18} /></button>
    </div>
  )
}
