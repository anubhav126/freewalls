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

## 2. Enable Google Sign-In on iOS

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. In **Google Cloud Console → APIs & Services → Credentials** (project `gen-lang-client-0290408139`), click **Create Credentials → OAuth client ID → iOS**, enter Bundle ID `com.freewalls.app`, and paste the generated iOS Client ID into `mobile/.env`:
   ```env
   EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=your-ios-client-id.apps.googleusercontent.com
   ```
3. Restart `npx expo start -c`.

## 3. Build a standalone iOS app / TestFlight from Windows (EAS Build)

Because you are on Windows, Expo's cloud build service (**EAS Build**) compiles the iOS `.ipa` in the cloud without needing a Mac:

```bash
npm install -g eas-cli
eas login
cd mobile
eas build --platform ios --profile preview
```

> Note: Building a standalone `.ipa` for TestFlight or the App Store requires an Apple Developer account ($99/year). For day-to-day development and testing on your own iPhone, **Expo Go** is completely free.
