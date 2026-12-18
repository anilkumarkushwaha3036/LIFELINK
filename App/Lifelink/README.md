# LIFELINK for Android

React Native client for the existing LIFELINK Express and Socket.IO service. See [the integration map](CONTRACTS.md) for every API path, event, role and mobile adaptation. No server credentials, database client, matching logic or SMS keys belong in this project.

## Run locally

Use Node 22.11 or later, JDK 17 and the Android SDK versions in [android/build.gradle](android/build.gradle). Run commands in this directory. All Android variants connect directly to the supplied deployment at `http://13.201.19.147`. API requests use `/api`, Socket.IO uses its default `/socket.io/` path, and report links use `/uploads/`. No local backend or port forwarding is required.

```powershell
npm.cmd ci
npm.cmd start
```

In another terminal in this directory run `npm.cmd run android`. To build an installable test APK with JavaScript bundled, run the preview command under Verification. The file is `android/app/build/outputs/apk/preview/app-preview.apk`.

**Use test data only over HTTP.** Passwords, bearer tokens, reports, locations and socket traffic can be read or modified in transit. Android allows HTTP only to the supplied IP, plus local Metro addresses in debug builds. For real use, set `LIFELINK_ORIGIN` or the Gradle property `lifelinkOrigin` to the HTTPS origin of this same service without a trailing slash, path or /api suffix. Rebuild after changing it.

On Android 17, the React Native debug runtime prompts for [local network access](https://developer.android.com/privacy-and-security/local-network-permission). Allow it for emulator access to the development host. If Metro timed out while the prompt was open, reopen the app with Metro running.

Use an external distribution key to sign release builds. Debug and preview builds use the development key and are for testing only. Registration GPS, file selection, sound and local notifications use the Android device module. This project does not supply equivalent native integrations on iOS.

## Operational behavior

- Sign in with existing accounts. Registration returns to sign-in. Hospital access requires approval. Saved JWT sessions are scoped to the server origin and checked against the signed-in profile before reopening the dashboard.
- Donors can respond to real alerts. A decline dismisses locally. The app keeps up to 40 alerts per account in encrypted device storage across sign-ins. Acceptances are not proof of completed donation. Switching apps, losing connectivity or closing LIFELINK may prevent live delivery. Android notifications can only announce received events. See [background constraints](CONTRACTS.md#android-background-constraints).
- Hospital broadcasts use the saved site, the selected blood group and urgency, and the server's radius and timing defaults. Units are a session note. Pulse events have no request ID. The radar shows the latest hospital-wide scan separately. The last five requests come from stats, with live updates retained in memory. The app saves up to 20 read-only request summaries per hospital in encrypted device storage, excluding donor details. A confirmation is only marked fulfilled when the server reports it.
- Admin totals cover the whole grid. Transfer proposals are presets that require independent confirmation. Rejection deletes the selected account. Verify identities and documents before acting.

## Verification

```powershell
node_modules\.bin\tsc.cmd --noEmit
npm.cmd run lint
npm.cmd test -- --runInBand
Set-Location android
.\gradlew.bat :app:assembleDebug -PreactNativeArchitectures=x86_64 --console=plain
.\gradlew.bat :app:assemblePreview "-PreactNativeArchitectures=x86_64,arm64-v8a" --console=plain --max-workers=2
```

Tests use isolated mocks of the fixed contracts. For an end-to-end drill, use an authorized non-production deployment of the same service with designated accounts and phone numbers. Check registration, GPS denial and retry, file selection, verification, availability, simultaneous responses, escalation, match contact, arrival, network interruptions and transfer notifications. Broadcasts can send real SMS. Do not trigger test emergencies in a live grid.

## Known service constraints before rollout

- The hospital stats controller uses $near inside countDocuments when the hospital has coordinates. [MongoDB query restrictions](https://www.mongodb.com/docs/manual/reference/method/db.collection.countDocuments/#query-restrictions) exclude that operator. A stats failure can prevent nearby counts, history and fulfillment checks. The app keeps live matches visible and reports the failure.
- The existing registration controller logs request bodies including passwords. Uploads are served by a public static route. Socket room joins and emergency actions lack server-side identity checks. Mobile role routing and encrypted device storage cannot fix these service-side risks. Avoid real personal data until the service owner has resolved them.
- The service has no device push sender, alert replay, server decline, per-donor delivery logs, voice events or completed-donation history. Background delivery and those records cannot be guaranteed by this app.
