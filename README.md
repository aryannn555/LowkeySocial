# Off Campus

A CampusConnect React Native app built with Expo and Supabase.

## Setup Firebase Push Notifications for Android

Download `google-services.json` from Firebase Console → Project Settings → Your Android App → `google-services.json` and place it in the project root.

### Steps to get it:
1. Go to https://console.firebase.google.com
2. Create project → Add Android app
3. Package name: `com.lowkeysocial.app` (must match `app.json`)
4. Download `google-services.json`
5. Place in project root (it is already added to `.gitignore`!)

## Setup Razorpay Secrets on Supabase
Set Razorpay secret via Supabase CLI only:
```bash
npx supabase secrets set RAZORPAY_KEY_SECRET=your_key
```

