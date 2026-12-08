# BET BUGS — Firebase Spark edition

A responsive football clubhouse website using the original uploaded Bet Bugs logo and the approved monochrome/sepia visual theme. This edition is intentionally configured for **Firebase Spark only**: it does not use Cloud Functions, paid Firebase products, billing accounts, or server-side OTP services.

## Free-to-play scope

The site is for football information and free-to-play predictions using virtual points with no cash value. No deposits, withdrawals, paid entries, cash prizes, or real-money wagering are implemented.

## What is included

- Login with Gmail and password.
- Registration with name, Gmail, unique User ID and password.
- User ID uniqueness reservation in Firestore.
- User profile stored in Firestore.
- Password recovery by Firebase's secure reset email link.
- Firestore rules for private profiles, private username reservations and a user's own predictions.
- Home, match centre, ten-league directory, predictions, leaderboard and profile UI.
- Original logo at `public/assets/bet-bugs-original-logo.jpg`.

## Important Spark-only trade-offs

1. **Login is by Gmail address, not User ID.** Firebase Email/Password Authentication cannot authenticate a username directly. A secure username-to-account sign-in exchange needs a trusted server (for example Cloud Functions), which is excluded to remain Spark-only. User IDs are still collected, checked for uniqueness and shown as account identifiers.
2. **Password recovery uses an email reset link, not a six-digit OTP.** Custom OTP generation and verification requires trusted server-side code and a mail-delivery integration. The Spark-only build uses Firebase's built-in reset email.
3. **Football API data is not connected in this edition.** The interface currently uses clearly labelled sample fixtures. Do not place a paid/private API key in browser code. A provider with a genuinely public browser-safe endpoint, or an external free server, must be evaluated before adding live data.
4. **Prediction records are saved, but scoring/settlement and the leaderboard remain demo UI.** Correct-result settlement must not be trusted to the browser; it needs a trusted server/admin workflow. No virtual points are automatically awarded in this edition.
5. Firebase Hosting and Firestore have Spark quotas. When a Spark quota is exceeded, the relevant service can be paused until the quota resets. Check the current Firebase pricing page before launch.

## Setup on Android or computer

You need Node.js 20+ and a terminal. On Android, Termux can be used if you are comfortable with command-line tools.

### 1. Create Firebase project

1. Open https://console.firebase.google.com/.
2. Create a project named `BET BUGS` (or another project ID you prefer).
3. Keep the project on the **Spark** plan. Do not link a Cloud Billing account.
4. In Project Overview, add a **Web app**. Register it as `bet-bugs-web`.
5. Copy the Firebase web configuration shown by the console.

### 2. Enable Authentication

1. Open **Build → Authentication → Get started**.
2. Open **Sign-in method**.
3. Enable **Email/Password** (the email/password provider, not email-link sign-in).
4. Save.
5. Open Authentication settings and add your eventual website domain to **Authorized domains**. For local Vite testing, `localhost` is normally available by default.

### 3. Create Firestore

1. Open **Build → Firestore Database → Create database**.
2. Choose production mode.
3. Select a nearby location. The database location cannot easily be changed later; choose carefully.
4. After creation, deploy the included rules from the project terminal using Firebase CLI (below), or paste `firestore.rules` into the Firestore Rules editor and publish.

### 4. Add the web config

The supplied Firebase configuration for project `bet-bugs-f2195` is already filled into `src/firebase.js`. If you create a different Firebase project, replace these six values with that project’s Web App configuration:

- `apiKey`
- `authDomain`
- `projectId`
- `storageBucket`
- `messagingSenderId`
- `appId`

The Firebase web config is not an Admin credential. It is expected to be present in the frontend; security comes from Authentication and Firestore Rules. Never put service-account JSON or private server credentials in this file.

### 5. Run the website locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Test signup with a Gmail address you control. Confirm that a `users/{uid}` document and a `usernames/{username}` reservation appear in Firestore. Then log out and sign in using that Gmail and password.

### 6. Install Firebase CLI and deploy Firestore rules / Hosting

```bash
npm install -g firebase-tools
firebase login
firebase use --add
```

Choose the project you created. Then:

```bash
npm run build
firebase deploy --only firestore:rules
firebase deploy --only hosting
```

Firebase Hosting is optional. You can also host the built `dist` folder on another static host, but add that site's domain to Firebase Authentication's authorized domains.

## Firestore data model

- `users/{uid}` — private profile: name, email, username, createdAt, virtualPoints.
- `usernames/{lowercaseUsername}` — private uniqueness reservation: uid, username, createdAt. Client reads are blocked so email addresses cannot be scraped. A duplicate create is rejected by rules.
- `predictions/{uid_matchId}` — a user's own prediction. Client cannot edit or delete it after creation.

## Firebase Spark quotas and billing

Spark does not require a payment method. Firestore and Hosting have no-cost quotas; when a quota is exceeded on Spark, that service can be disabled for the remainder of the quota period. This project deliberately has no Functions configuration and no `firebase-functions` dependency. Do not link a billing account if remaining on Spark is a hard requirement.

Official pricing: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans

## Before public launch

- Add email verification and a clear unverified-account state.
- Add account deletion/export and privacy policy / terms.
- Add App Check and abuse protections where supported.
- Confirm the laws and data-provider terms that apply to the site's audience.
- Connect a verified football data source without exposing private API keys.
- Build trusted match-result settlement before awarding virtual points.
- Replace all sample fixtures and demo leaderboard rows with verified data.
