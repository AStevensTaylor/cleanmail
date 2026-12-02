<img src="assets/icon.svg" width="64" height="64" alt="">

# CleanMail — Ad-Free React Native Gmail Client

CleanMail is an ad-free, strictly chronological React Native (Expo SDK 58 + TypeScript) Gmail app clone with full label, filter, and search operator support, **100% on-device AI** summaries and **Magic Cue** contextual intelligence, and a **Smart Selective Notification** engine that silences promotions and surfaces emails you actually care about.

## Key Features

- **Zero Ads & Strictly Chronological Ordering**: Every mailbox view and search result is strictly sorted by timestamp (`newest first`, or `oldest first` in search) — never shuffled by "Most relevant" or interspersed with sponsored ad rows.
- **Full Gmail Labels & Categories**:
  - All System Mailboxes: `All inboxes`, `Primary`, `Social`, `Updates`, `Forums`, `Promotions`, `Starred`, `Snoozed`, `Important`, `Sent`, `Scheduled`, `Outbox`, `Drafts`, `All mail`, `Spam`, `Trash`.
  - Hierarchical **Nested Custom Labels** (`Work/Engineering`, `Travel/SFO-Trip`, etc.) with 20 Gmail colors, drawer visibility settings, and per-label notification overrides.
- **Full Gmail Filter Engine & Search Operators**:
  - Supports `from:`, `to:`, `cc:`, `bcc:`, `subject:`, `label:`, `in:`, `category:`, `is:`, `has:`, `filename:`, `older_than:`, `newer_than:`, `before:`, `after:`, `larger:`, `smaller:`, quotes, `-` negation, `OR`, and `{a b}` brace groups.
  - Create/edit Gmail filters with Skip Inbox, Mark Read, Star, Mark Important, Apply Label, Categorize, Never Spam, Delete, Smart Notification override, and retroactive apply to existing matching conversations.
- **100% On-Device AI & Magic Cue**:
  - Tiered on-device runtime: **Apple Foundation Models** (`@react-native-ai/apple` on iOS 26+), **Gemini Nano** (`@react-native-ai/android` via ML Kit GenAI on Android 8+ AICore), **local GGUF models** (`@react-native-ai/llama` + `llama.rn` on iOS & Android), and a zero-setup **On-Device Fast NLP engine**.
  - **Thread Summaries**: TL;DR, key bullet points, action items, and urgency badge.
  - **Magic Cue**: Extracts flights, hotels, packages, 2FA/OTP codes (1-tap copy), bills, and events locally — and automatically matches cross-email context (e.g., surfacing your `BA 285` flight & `Hotel Kabuki` confirmation when a friend asks *"When does your flight land and where are you staying?"*) with 1-tap reply insertion.
- **Smart Selective Notifications**:
  - Evaluates category, `List-Unsubscribe` / `Precedence: bulk` headers, promotional copy, VIP senders, Magic Cue urgency (2FA codes, flight delays/gate changes, packages out for delivery), active thread participation, Quiet Hours, and local `SenderAffinity` learned from your `"Wanted" / "Don't notify"` feedback.
  - Includes a **Live Simulator** in the Smart Notifications screen to test real-time triage decisions.

## Running the App

```bash
npm install
npm run start       # Expo Go / Dev Client menu
npm run web         # Run in browser
npm run typecheck   # TypeScript verification
npm test            # Vitest unit & integration suite
```

## Connecting a Live Gmail Account (OAuth 2.0 PKCE)

By default, CleanMail launches in offline **Demo Mode** with realistic multi-account sample data persisted locally (`expo-sqlite` on iOS/Android, `localStorage` on Web).

To link a real Google/Gmail account via the Gmail REST API v1:
1. Open [Google Cloud Console → APIs & Services → Library](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and enable the **Gmail API**.
2. Configure the **OAuth consent screen** (`External`, Testing mode, add your Gmail address(es) under **Test users**, and include scopes `gmail.modify` and `gmail.settings.basic`).
3. Under **Credentials → Create Credentials → OAuth client ID**:
   - **Android**: choose **Android**, set Package name to `com.cleanmail.app`, enter the **SHA-1** certificate fingerprint of your signing keystore, and under **Advanced settings** check **"Enable custom URI scheme"**.
   - **iOS / Web** (optional): create matching iOS (`com.cleanmail.app`) and Web clients.
4. Set `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` (and optionally `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` / `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`) either in `.env` for local builds or as **GitHub Actions Repository Secrets** so release APKs bake in the reversed client ID URI scheme (`com.googleusercontent.apps.<id>:/oauth2redirect/google`) at build time.
5. Open **Settings & On-Device AI → Link Gmail Account (OAuth)** inside the app.

## On-Device AI Native Dev Builds

- **iOS (Apple Foundation Models)**: Requires an iOS 26+ Apple Intelligence-capable device built via `npx expo run:ios`.
- **Android (Gemini Nano / ML Kit GenAI)**: Requires `minSdkVersion: 26` (preconfigured in `app.json`) and an AICore-supported Android device built via `npx expo run:android`.
- **Local GGUF Models (`llama.rn`)**: Downloadable directly from **Settings & Local AI** inside an iOS/Android dev client build.
- In Expo Go, simulators without system AI, and Web, CleanMail automatically uses its built-in **On-Device Fast NLP Engine** with zero setup.

## CI & Android APK Releases

GitHub Actions workflows in [.github/workflows](.github/workflows):
- **CI** ([ci.yml](.github/workflows/ci.yml)): Runs `npm run typecheck`, `npm test`, and Expo `web` + `android` bundle exports on pushes to `main` and pull requests.
- **Android APK Release** ([android-apk-release.yml](.github/workflows/android-apk-release.yml)): Runs `expo prebuild --platform android` + `./gradlew assembleRelease`, uploads `cleanmail-<version>.apk` and `SHA256SUMS.txt` as workflow artifacts on every `main` push, and publishes a GitHub Release automatically on `v*` tags.

### Downloading or Cutting a Release
- **Download latest APK**: Open the repository **Releases** page (for tagged releases) or download the `cleanmail-android-apk-*` artifact from the **Actions** tab.
- **Publish a new release**:
  ```bash
  git tag -a v1.0.1 -m "CleanMail v1.0.1"
  git push origin v1.0.1
  ```
- **Optional custom release signing**: By default, release APKs use Expo's standard signing so CI works with zero secret setup. To sign with your own Play Store / distribution keystore, add repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`.
