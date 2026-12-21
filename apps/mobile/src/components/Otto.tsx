import { useEffect, useRef } from 'react'
import { Animated, Easing, View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { OTTO, type OttoPose } from './ottoArt'
import { prefs } from '../lib/store'

const xml = (p: OttoPose) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${OTTO[p].vb}" overflow="visible">${OTTO[p].inner}</svg>`
const CACHE = Object.fromEntries((Object.keys(OTTO) as OttoPose[]).map((p) => [p, xml(p)])) as Record<OttoPose, string>

/** Otto, LinkVault's sea otter. Hidden in calm mode. */
export function Otto({ pose = 'pebble', size = 120, label, bob = false }: { pose?: OttoPose; size?: number; label?: string; bob?: boolean }) {
  const { calm } = prefs.use()
  const y = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!bob || calm) return
    // A gentle float, like Otto on the water.
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(y, { toValue: -5, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(y, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [bob, calm, y])
  if (calm) return null
  return (
    <Animated.View style={bob ? { transform: [{ translateY: y }] } : undefined} accessible={!!label} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label} importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}>
      <SvgXml xml={CACHE[pose]} width={size} height={size} />
    </Animated.View>
  )
}

/** The logo mark (Otto's head) stays visible in calm mode. */
export function OttoHead({ size = 30 }: { size?: number }) {
  return <SvgXml xml={CACHE.head} width={size} height={size} />
}
export type { OttoPose }
