# MGD Android / Capacitor

MGD keeps Phaser/Vite TypeScript as the gameplay authority and uses Capacitor only as the native Android container.

## Identity

- Capacitor: `9.2.1`
- Android Gradle Plugin: `9.5.3`
- Gradle wrapper: `9.9.4`
- app name: `MGD`
- Android application id: `com.bongohorse.monstergirldelivery`
- web output: `dist/`
- native platform: `android/`
- orientation: `sensorLandscape`
- Android WebView user-agent marker: `MGD-Capacitor/1`
- WebView background: `#121426`

The appended user-agent marker makes Capacitor/WebView captures distinguishable in the existing performance evidence without changing the evidence schema. Browser Chrome captures do not contain this marker.

## Local workflow

Capacitor 9 requires Node 24 or newer and current Android tooling. The official environment guide requires Android Studio plus an Android SDK; this project compiles against and targets API 37 and supports API 26+ (Android 8) through Capacitor's generated Android configuration.

- `bun install`
- `bun run android:sync` builds Vite and syncs `dist/` into Android.
- `bun run android:open` syncs and opens the native project in Android Studio.
- `bun run android:debug` syncs and assembles the debug APK through the platform-correct Gradle wrapper on Windows/Linux/macOS.

The debug APK is produced under `android/app/build/outputs/apk/debug/`.

Do not edit copied web assets under `android/app/src/main/assets/public/`; `cap sync android` owns them.

## CI boundary

[Android distribution](ANDROID_DISTRIBUTION.md#canonical-build) owns the current Android CI build, downloadable test APK evidence, signing and GitHub tester Release paths. Inspect the linked workflows for exact build/runtime modes and triggers; local packaging does not imply public publication.

## Performance evidence

Browser and Capacitor/WebView benchmark captures are separate runtime populations and must not be compared as if they were the same environment. Capacitor Android captures are identifiable because `display.userAgent` contains `MGD-Capacitor/1`.
