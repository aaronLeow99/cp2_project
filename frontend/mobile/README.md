# GatherX Android app

Expo 57, React Native 0.86, Android only. The web is the baseline and the App follows it (ADR 0025). The layers,
look and rules are in `docs/design/ui-spec.md`. These steps are for Windows and PowerShell.

## Set up once

- Android Studio's SDK Manager: SDK Platform 36, Build-Tools 36.0.0, Platform-Tools, Emulator, Command-line Tools,
  CMake, NDK 27.1.12297006. The emulator is a Pixel 8 Pro with API 36 and the **Google Play** x86_64 image; without
  Google Play there is no push.
- JDK 17. Newer versions (24 and later) stop the native build. Gradle downloads a JDK 17 into `~\.gradle\jdks`.

In every PowerShell window used for Android:

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = "$env:USERPROFILE\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2"
$env:Path = "$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\emulator;$env:JAVA_HOME\bin;$env:Path"
```

## Develop

Start the backend first (`README.md`, "Run locally"). There is no Expo Go: the App is a development build.

```powershell
pnpm --filter mobile exec expo prebuild --platform android --no-install   # after a change to app.json or a plugin
emulator -avd Pixel_8_Pro
cd frontend\mobile\android; .\gradlew.bat assembleDebug; cd ..\..\..
adb install -r frontend\mobile\android\app\build\outputs\apk\debug\app-debug.apk
adb reverse tcp:8000 tcp:8000                  # the API on this computer
adb reverse tcp:8081 tcp:8081                  # Metro
pnpm --filter mobile start
```

- `android/` is generated and git-ignored. Do not run a Gradle build at the same time as other tests; they time out.
- Tests, types and bundle: `pnpm --filter mobile test`, `typecheck`, `lint`, and
  `pnpm --filter mobile exec expo export --platform android`.
- Screenshots are in English and go to `frontend/mobile/screenshots/` (git-ignored).

**Long paths on Windows.** Native object paths pass Windows' limit of 260 characters under pnpm's folder layout.
`plugins/with-short-cmake-staging.js` moves the staging folders to `<repository>/.cxx/`. Keep the repository in a short
path such as `C:\gatherx`. `.cxx/` can be deleted; the next build is then slower.

## Release APK

The App is installed from the site, not from a store. Android accepts an update only if it is signed with the same
key, and nobody can recover a lost key: then every user must uninstall and install again.

What must be on the computer, outside the repository:

| What | Where |
|---|---|
| Signing key `gatherx-release.jks` | `~\gatherx-secrets\` |
| `google-services.json` (push) | `~\gatherx-secrets\`, or the path in `GATHERX_GOOGLE_SERVICES_FILE` |
| `GATHERX_RELEASE_STORE_FILE`, `GATHERX_RELEASE_STORE_PASSWORD`, `GATHERX_RELEASE_KEY_ALIAS`, `GATHERX_RELEASE_KEY_PASSWORD` | `~\.gradle\gradle.properties`; the file's path with forward slashes |

Keep the key, its password and its SHA-256 fingerprint in an encrypted backup as well, and test that backup once.

1. Raise `version` or `versionCode` in `app.json`. Android refuses an update with an old `versionCode`.
2. Build. It is refused when the address, the key, `google-services.json` or the Expo project ID is missing:

   ```powershell
   $env:EXPO_PUBLIC_API_URL = "https://gatherx.me"
   pnpm --filter mobile exec expo prebuild --platform android --no-install
   cd frontend\mobile\android; .\gradlew.bat assembleRelease; cd ..\..\..
   ```

3. Check the signature of `frontend\mobile\android\app\build\outputs\apk\release\app-release.apk` against the recorded
   fingerprint: `& "$env:ANDROID_HOME\build-tools\36.0.0\apksigner.bat" verify --print-certs <apk>`. Never publish a
   debug build.
4. Publish it: `infra/deploy/runbook.md`, section 4A.

## Push

- The backend sends through Expo to Firebase Cloud Messaging (FCM). The Expo project ID is in `app.json`; the FCM key
  is stored at Expo. `EXPO_ACCESS_TOKEN` on the server is only needed when Expo's extra push security is on.
- The text is one fixed line in the user's language, with no title, place, time or name, because it passes through Expo
  and Google (ADR 0022).
- The App never asks at the first start. After the first place or waitlist, our own sheet explains push once per phone;
  Settings has the same button. The Push switch covers only the reminders a person set.
- Expo's number belongs to the installed App, not to an account. The phone turns it off at every sign-out, lost login
  and deleted account, and before another account is registered (`src/l4-features/notifications/push.ts`).
- Known limit: after a sign-out without a network the server still has the phone under the earlier account. Another
  account then gets 409 `DEVICE_REGISTRATION_CONFLICT` until the next push to the earlier account has failed.

Check on a real phone, because an emulator does not show a maker's background limits: App open, in the background,
screen locked for ten minutes, swiped away, overnight, and with battery saver. A force-stopped App gets nothing until it
is opened again. On ColorOS look at "Allow background activity" and "Allow auto-launch".
