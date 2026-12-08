import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Paste the Firebase Web App configuration from Firebase Console here.
// This web config is intended to be public; protect data with Firestore Rules.
export const firebaseConfig = {
  apiKey: "AIzaSyCj6RSKmIh_ehZTvAD6YPWSduOxxJ3DoNc",
  authDomain: "bet-bugs-f2195.firebaseapp.com",
  projectId: "bet-bugs-f2195",
  storageBucket: "bet-bugs-f2195.firebasestorage.app",
  messagingSenderId: "579534529623",
  appId: "1:579534529623:web:6f163459fbfa4246c0ef12"
};

export const firebaseReady = Boolean(
  firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('PASTE_') &&
  firebaseConfig.projectId && !firebaseConfig.projectId.startsWith('PASTE_')
);

let app, auth, db;
if (firebaseReady) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}
export { auth, db };
