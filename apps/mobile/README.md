# LinkVault mobile (React Native, Expo SDK 58)

The phone app, in the LinkVault design language: a cool white canvas, navy ink, a tangerine Save button, pastel "shelves" (categories), Fredoka headings with Figtree body text, and Otto the sea otter. Calm mode hides Otto and all motion.

## Screens

| Design | Screen | File |
|---|---|---|
| M01 | Welcome | `src/screens/WelcomeScreen.tsx` |
| M02 | Sign up / log in | `src/screens/AuthScreen.tsx` |
| M03 | Onboarding (pick shelves, how to save) | `src/screens/OnboardingScreen.tsx` |
| M04 | Home (today, recent saves, shelves strip) | `src/screens/HomeScreen.tsx` |
| M05 | Shelves (add, long-press to remove custom) | `src/screens/ShelvesScreen.tsx` |
| M06 | One shelf / All / Unread / Videos list | `src/screens/ListScreen.tsx` |
| M07 | Search (highlights, filters, recent) | `src/screens/SearchScreen.tsx` |
| M08 | Link detail (summary, shelf, tags, note, actions) | `src/screens/LinkDetailScreen.tsx` |
| M09 | Save sheet (paste, clipboard, share menu) | `src/components/SaveSheet.tsx` |
| M10 | You / settings (calm mode, bigger text, bookmarklet, import) | `src/screens/SettingsScreen.tsx` |
| | Import links | `src/screens/ImportScreen.tsx` |

States covered: loading skeletons, empty shelves, errors with retry, offline banner plus a save outbox that sends when you're back online, processing steps while a link is classified, "needs a check" when the classifier is unsure, duplicate saves, and delete with undo.

Navigation is a small state navigator in `App.tsx` / `src/nav.tsx` (four tabs plus a stack, Android back button handled). It does not use Expo Router.

## Run

The Share menu integration uses native code, so it needs a **development build**, not Expo Go.

```bash
cd apps/mobile
npm install                     # new deps: fonts, svg, async-storage, netinfo, clipboard
cp .env.example .env            # set EXPO_PUBLIC_API_URL (see below)
npx expo run:android            # or: npx expo run:ios   (needs Android Studio / Xcode)
# no local toolchain? npx eas-cli@latest build --profile development
```

`EXPO_PUBLIC_API_URL`:
- Android emulator: `http://10.0.2.2:8000`
- Real phone on the same Wi-Fi: `http://<laptop LAN IP>:8000`, and start the API with `uvicorn linkvault.api:app --host 0.0.0.0`

Then open any app (Chrome, YouTube, X…), tap Share → LinkVault. The save sheet opens, saves the link and shows the shelf and summary as soon as they're ready.

To try the rest of the app in Expo Go, pass `options={{ disabled: true }}` to `ShareIntentProvider` in `App.tsx`.

**Browser preview** (quick look, no share menu): `npx expo install react-native-web react-dom @expo/metro-runtime` then `npx expo start --web`. Add `http://localhost:8081` to `LINKVAULT_CORS_ORIGINS` on the API.

## Notes
- Sign in with Google uses `@react-native-google-signin/google-signin` (native, so rebuild after `npm install`). The button only appears when the API has `LINKVAULT_GOOGLE_CLIENT_ID` set, and Android also needs an Android OAuth client with this build's SHA-1. Steps: "Sign in with Google" in the root README.
- Token is stored in the device keychain/keystore (`expo-secure-store`); preferences and the offline outbox in AsyncStorage.
- The shared API client lives in `../../packages/api-client`; `metro.config.js` and `tsconfig.json` point to it.
- Release builds need the API on HTTPS (Android blocks plain HTTP in release).
- Checks: `npx tsc --noEmit`, `npx expo export --platform android` (bundles cleanly).
- The previous app is kept in `../mobile-previous-ui/` for reference; delete it whenever you like.
