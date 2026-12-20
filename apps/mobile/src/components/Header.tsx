import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useNav } from '../nav'
import { IconButton, T } from './ui'

export function Header({ title, back, right, sub }: { title?: string; back?: boolean; right?: ReactNode; sub?: string }) {
  const nav = useNav()
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
        {back && <IconButton icon="back" label="Back" onPress={nav.back} />}
        {title ? <T head size={26} accessibilityRole="header" style={{ flex: 1 }} numberOfLines={1}>{title}</T> : <View style={{ flex: 1 }} />}
        {right}
      </View>
      {sub ? <T size={14} color="#46506B">{sub}</T> : null}
    </View>
  )
}
