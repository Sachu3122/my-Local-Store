import { getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
] as const;

// Load local firebase-applet-config.json only if present (gitignored for GitHub safety)
const localConfigModules = import.meta.glob('../../firebase-applet-config.json', {
  eager: true,
}) as Record<string, { default?: FirebaseOptions } | FirebaseOptions>;

function resolveFirebaseConfig(): FirebaseOptions | null {
  const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
  const envAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
  const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
  const envAppId = import.meta.env.VITE_FIREBASE_APP_ID?.trim();

  if (envApiKey && envAuthDomain && envProjectId && envAppId) {
    return {
      apiKey: envApiKey,
      authDomain: envAuthDomain,
      projectId: envProjectId,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || undefined,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || undefined,
      appId: envAppId,
    };
  }

  const firstEntry = Object.values(localConfigModules)[0];
  const cfg = (firstEntry && 'default' in firstEntry ? firstEntry.default : firstEntry) as
    | FirebaseOptions
    | undefined;
  if (cfg?.apiKey && cfg?.projectId && cfg?.appId) {
    return cfg;
  }

  return null;
}

let cachedAuth: Auth | null = null;
function getFirebaseAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const config = resolveFirebaseConfig();
  if (!config) return null;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(config);
  cachedAuth = getAuth(app);
  return cachedAuth;
}

const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
// Keep the OAuth access token strictly in memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;

export function isGoogleAuthConfigured(): boolean {
  return resolveFirebaseConfig() !== null;
}

export function initGoogleAuth(
  onAuthSuccess?: (user: FirebaseUser, token: string) => void,
  onAuthFailure?: () => void
) {
  const auth = getFirebaseAuth();
  if (!auth) {
    cachedAccessToken = null;
    onAuthFailure?.();
    return () => {};
  }
  return onAuthStateChanged(auth, (user: FirebaseUser | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(): Promise<{
  user: FirebaseUser;
  accessToken: string;
}> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error(
      'Google Sign-In is not configured. Set VITE_FIREBASE_* environment variables or provide firebase-applet-config.json locally.'
    );
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain a Google access token. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedAccessToken = null;
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  const auth = getFirebaseAuth();
  if (auth) {
    await auth.signOut();
  }
}

export type { FirebaseUser };
