/**
 * Firebase web config (public – it ends up in the browser anyway; access is guarded by
 * firestore.rules). Fill in the values from Firebase console → Project settings → "Your apps"
 * (Web app), or set VITE_FIREBASE_* environment variables at build time.
 * Empty values = cloud features hidden, the app stays fully local.
 */
const env = import.meta.env

/** Paste the values from the Firebase console here (or use the env variables). */
const BUILT_IN = {
  apiKey: 'AIzaSyB-KYxh8iRjndq1GGhBo8OGAiW6_opzZPA',
  authDomain: 'magic-deckbuilder-b4dfe.firebaseapp.com',
  projectId: 'magic-deckbuilder-b4dfe',
  storageBucket: 'magic-deckbuilder-b4dfe.firebasestorage.app',
  messagingSenderId: '668202552837',
  appId: '1:668202552837:web:62e96237f718f49dad566c',
}

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || BUILT_IN.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || BUILT_IN.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || BUILT_IN.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || BUILT_IN.storageBucket,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || BUILT_IN.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID || BUILT_IN.appId,
}

export const firebaseConfigured = !!(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId)
