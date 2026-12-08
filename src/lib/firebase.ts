import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import firebaseConfig from '../../firebase-applet-config.json';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'qin.qanita@gmail.com';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({
  prompt: 'select_account consent',
  include_granted_scopes: 'true',
});

// In-memory cache only (never persisted to localStorage or sessionStorage)
let cachedDriveAccessToken: string | null = null;

async function verifyTokenHasDriveScope(accessToken: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!res.ok) return true; // Defer to Drive API call if tokeninfo is temporarily unreachable
    const info = (await res.json()) as { scope?: string };
    const granted = (info.scope || '').split(/\s+/).filter(Boolean);
    return (
      granted.includes('https://www.googleapis.com/auth/drive.file') ||
      granted.includes('https://www.googleapis.com/auth/drive')
    );
  } catch {
    return true;
  }
}

export function getCachedDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionProbeStarted = false;
export async function testConnection(): Promise<void> {
  if (connectionProbeStarted) return;
  connectionProbeStarted = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function isBootstrappedAdminUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  );
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isAdminVerified: boolean;
  driveAccessToken: string | null;
  hasDriveAccess: boolean;
  authBusy: boolean;
  authError: string;
  signInWithGoogle: () => Promise<User | null>;
  signOutFirebase: () => Promise<void>;
  clearDriveAccessToken: () => void;
  projectId: string;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(
    cachedDriveAccessToken
  );
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const isSigningInRef = useRef(false);
  const lastUidRef = useRef<string | null>(auth.currentUser?.uid ?? null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      const nextUid = nextUser?.uid ?? null;
      if (!nextUser || (lastUidRef.current && nextUid !== lastUidRef.current)) {
        cachedDriveAccessToken = null;
        setDriveAccessToken(null);
      } else if (!isSigningInRef.current && cachedDriveAccessToken) {
        setDriveAccessToken(cachedDriveAccessToken);
      }
      lastUidRef.current = nextUid;
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const clearDriveAccessToken = useCallback(() => {
    cachedDriveAccessToken = null;
    setDriveAccessToken(null);
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setAuthBusy(true);
    setAuthError('');
    isSigningInRef.current = true;
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const rawToken = credential?.accessToken ?? null;
      lastUidRef.current = result.user.uid;
      setUser(result.user);

      if (!rawToken) {
        cachedDriveAccessToken = null;
        setDriveAccessToken(null);
        setAuthError(
          'Berhasil masuk, tetapi token akses Google Drive tidak diterima. Silakan klik Hubungkan Google Drive lagi dan centang izin Google Drive.'
        );
        return result.user;
      }

      const hasScope = await verifyTokenHasDriveScope(rawToken);
      if (!hasScope) {
        cachedDriveAccessToken = null;
        setDriveAccessToken(null);
        setAuthError(
          'Izin akses Google Drive belum dicentang pada jendela izin Google. Klik Hubungkan Google Drive lagi lalu pastikan Anda mencentang izin Google Drive sebelum menekan Lanjutkan.'
        );
        return result.user;
      }

      cachedDriveAccessToken = rawToken;
      setDriveAccessToken(rawToken);
      return result.user;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Login Google dibatalkan.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'Pop-up login Google diblokir browser. Izinkan pop-up untuk melanjutkan.'
        );
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.'
        );
      }
      return null;
    } finally {
      isSigningInRef.current = false;
      setAuthBusy(false);
    }
  }, []);

  const signOutFirebase = useCallback(async (): Promise<void> => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await signOut(auth);
      cachedDriveAccessToken = null;
      lastUidRef.current = null;
      setDriveAccessToken(null);
      setUser(null);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const isAdminVerified = isBootstrappedAdminUser(user);

  const value = useMemo<FirebaseContextValue>(
    () => ({
      user,
      authReady,
      isAdminVerified,
      driveAccessToken,
      hasDriveAccess: Boolean(user && isAdminVerified && driveAccessToken),
      authBusy,
      authError,
      signInWithGoogle,
      signOutFirebase,
      clearDriveAccessToken,
      projectId: firebaseConfig.projectId,
    }),
    [
      user,
      authReady,
      isAdminVerified,
      driveAccessToken,
      authBusy,
      authError,
      signInWithGoogle,
      signOutFirebase,
      clearDriveAccessToken,
    ]
  );

  return createElement(FirebaseContext.Provider, { value }, children);
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
