# LinkVault mobile (React Native, Expo SDK 58)

Login, library (search, category chips, tag filter, pull to refresh, infinite scroll), link details (change category, note, tags, retry, delete, open), and **save from any app's Share menu** via `expo-share-intent` (Android text/URL intent filter, iOS share extension "Save to LinkVault").

## Run

The Share menu integration uses native code, so it needs a **development build**, not Expo Go.

```bash
cd apps/mobile
npm install
cp .env.example .env            # set EXPO_PUBLIC_API_URL (see below)
npx expo run:android            # or: npx expo run:ios   (needs Android Studio / Xcode)
# no local toolchain? npx eas-cli@latest build --profile development
```

`EXPO_PUBLIC_API_URL`:
- Android emulator: `http://10.0.2.2:8000`
- Real phone on the same Wi-Fi: `http://<laptop LAN IP>:8000`, and start the API with `uvicorn linkvault.api:app --host 0.0.0.0`

Then open any app (Chrome, YouTube, X…), tap Share → LinkVault. The app opens, saves the link and shows the category and summary as soon as they're ready.

To try the rest of the app in Expo Go, pass `options={{ disabled: true }}` to `ShareIntentProvider` in `App.tsx`.

## Notes
- Token is stored in the device keychain/keystore (`expo-secure-store`).
- The shared API client lives in `../../packages/api-client`; `metro.config.js` and `tsconfig.json` point to it.
- Release builds need the API on HTTPS (Android blocks plain HTTP in release).
- Checks: `npx tsc --noEmit`, `npx expo export --platform android` (bundles cleanly).
