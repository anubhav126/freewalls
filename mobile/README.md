# Free Walls — Expo iOS App (Windows Workflow)

This folder contains the native **Expo (React Native + TypeScript)** iOS app for **Free Walls**. It shares the exact same live **Firebase Firestore database** and **Vercel Blob upload API** (`https://freewalls.vercel.app`) as the web app, so photos uploaded from either web or iPhone appear everywhere immediately.

## 1. Test on your iPhone from Windows (Expo Go — no Mac required)

1. Install **Expo Go** from the Apple App Store on your iPhone.
2. On your Windows laptop, open PowerShell or Terminal inside this repo:
   ```bash
   cd mobile
   npm install
   npx expo start
   ```
3. Scan the QR code with your iPhone Camera app to open **Free Walls** in Expo Go.

## 2. Enable Google Sign-In in Expo Go (no Apple Developer account needed)

Expo Go uses `exp://` callback URLs, which Google OAuth rejects directly. To work around this without needing an iOS standalone build or paid Apple Developer account, the mobile app routes Google Sign-In through your deployed Vercel endpoint (`/api/mobile-auth`):

1. Deploy this repository to Vercel (`https://freewalls.vercel.app`) so `/api/mobile-auth` is live.
2. In **Google Cloud Console → APIs & Services → Credentials** (project `gen-lang-client-0290408139`), open your **Web application** OAuth 2.0 Client ID (`22767603645-sr64lagk462d8bu2uq908oqf6h88fnt9.apps.googleusercontent.com`) and add this URL under **Authorized redirect URIs**:
   ```
   https://freewalls.vercel.app/api/mobile-auth
   ```
3. Run `npx expo start -c` inside `mobile/` and sign in with Google in Expo Go. *(You do not need `mobile/.env` unless you want to override `EXPO_PUBLIC_API_BASE_URL` or add an optional `EXPO_PUBLIC_GEMINI_API_KEY`.)*

## 3. Build a standalone iOS app / TestFlight from Windows (EAS Build)

Because you are on Windows, Expo's cloud build service (**EAS Build**) compiles the iOS `.ipa` in the cloud without needing a Mac:

```bash
npm install -g eas-cli
eas login
cd mobile
eas build --platform ios --profile preview
```

> Note: Building a standalone `.ipa` for TestFlight or the App Store requires an Apple Developer account ($99/year). For day-to-day development and testing on your own iPhone, **Expo Go** is completely free.
