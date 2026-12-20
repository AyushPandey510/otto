import { View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { OTTO, type OttoPose } from './ottoArt'
import { prefs } from '../lib/store'

const xml = (p: OttoPose) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${OTTO[p].vb}" overflow="visible">${OTTO[p].inner}</svg>`
const CACHE = Object.fromEntries((Object.keys(OTTO) as OttoPose[]).map((p) => [p, xml(p)])) as Record<OttoPose, string>

/** Otto, LinkVault's sea otter. Hidden in calm mode. */
export function Otto({ pose = 'pebble', size = 120, label }: { pose?: OttoPose; size?: number; label?: string }) {
  const { calm } = prefs.use()
  if (calm) return null
  return (
    <View accessible={!!label} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label} importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}>
      <SvgXml xml={CACHE[pose]} width={size} height={size} />
    </View>
  )
}

/** The logo mark (Otto's head) stays visible in calm mode. */
export function OttoHead({ size = 30 }: { size?: number }) {
  return <SvgXml xml={CACHE.head} width={size} height={size} />
}
export type { OttoPose }
