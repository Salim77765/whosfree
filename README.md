# Who's Free - Android & iOS App

Native Android and iOS applications built with Capacitor.

## App Overview

Who's Free is a location-based social app that lets users post what they're doing nearby and see spontaneous activities around them. The web app (Next.js, in `src/`) is deployed on Railway; the native shell loads it in a WebView.

## Environment Variables

- `ORS_API_KEY` — OpenRouteService key (get one at openrouteservice.org). Tried first for `/api/directions`; global OSM coverage.
- `FREEROUTE_API_KEY` — FreeRoute key, used as fallback when ORS fails or isn't set. FreeRoute only covers US/Canada.

## Building the Android APK

### Prerequisites
- Android Studio or Android SDK
- Node.js and npm
- Capacitor CLI

### Build Steps

1. Install dependencies:
```bash
npm install
```

2. Sync Capacitor with native projects:
```bash
npx cap sync android
```

3. Build the debug APK:
```bash
cd android
./gradlew assembleDebug
```

The APK will be located at:
```
android/app/build/outputs/apk/debug/app-debug.apk
```

### Building a Release APK

For distribution, build a signed release APK or AAB:

```bash
cd android
./gradlew assembleRelease
```

You'll need to configure signing in `android/app/build.gradle` with your keystore.

## Building for iOS

### Prerequisites
- macOS with Xcode
- Node.js and npm
- Capacitor CLI
- CocoaPods

### Build Steps

1. Install dependencies:
```bash
npm install
```

2. Sync Capacitor with iOS:
```bash
npx cap sync ios
```

3. Open the project in Xcode:
```bash
npx cap open ios
```

Build and run from Xcode. For App Store distribution, you'll need an Apple Developer account and proper provisioning profiles.

## Project Structure

- `src/` - Next.js web app (deployed on Railway)
- `android/` - Android native project (Gradle-based)
- `ios/` - iOS native project (Xcode)
- `capacitor.config.ts` - Capacitor configuration (app URL, plugins, settings)

## Permissions

### Android
- `ACCESS_FINE_LOCATION` - Precise location for map features
- `ACCESS_COARSE_LOCATION` - Approximate location

### iOS
- `NSLocationWhenInUseUsageDescription` - Location permission description in Info.plist

## License

Proprietary
