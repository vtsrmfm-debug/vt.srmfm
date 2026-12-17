import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import {
  applyRemoteCacheToLocal,
  createEmptyRemoteCache,
  ensureUserProfile,
  pushLocalSnapshotToFirestore,
  subscribeToRemoteCollections,
  type RemoteCache,
} from '../services/firebaseSync';
import { setStandaloneMutationHandler } from '../services/standaloneApi';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  syncError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  triggerPushSync: () => void;
  forceFullSync: () => Promise<void>;
  onRemoteDataApplied: (cb: () => void) => () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  const cacheRef = useRef<RemoteCache>(createEmptyRemoteCache());
  const settledRef = useRef(false);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const pushDebounceRef = useRef<number | null>(null);
  const remoteListenersRef = useRef(new Set<() => void>());
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const notifyRemoteApplied = useCallback(() => {
    for (const cb of remoteListenersRef.current) {
      try {
        cb();
      } catch {
        // ignore listener callback errors
      }
    }
  }, []);

  const onRemoteDataApplied = useCallback((cb: () => void) => {
    remoteListenersRef.current.add(cb);
    return () => {
      remoteListenersRef.current.delete(cb);
    };
  }, []);

  const handleSyncFailure = useCallback((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    const lower = message.toLowerCase();

    if (lower.includes('quota exceeded') || lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
      setFatalError(err instanceof Error ? err : new Error(message));
      return;
    }

    if (
      lower.includes('client is offline') ||
      lower.includes('failed to get document') ||
      lower.includes('network')
    ) {
      setSyncStatus('offline');
      setSyncError('Mode hors ligne — les données locales restent sauvegardées.');
      return;
    }

    setSyncStatus('error');
    setSyncError(message);
  }, []);

  const enqueueSyncTask = useCallback((task: () => Promise<void>) => {
    const next = syncChainRef.current.then(task).catch((err) => {
      handleSyncFailure(err);
    });
    syncChainRef.current = next;
    return next;
  }, [handleSyncFailure]);

  const runPushSync = useCallback(
    async (activeUser: User) => {
      if (!settledRef.current) return;
      setSyncStatus('syncing');
      setSyncError(null);
      const isAdminUser = activeUser.email?.toLowerCase() === 'hsalmi345@gmail.com';
      await pushLocalSnapshotToFirestore(activeUser.uid, cacheRef.current, isAdminUser);
      setSyncStatus('synced');
      setLastSyncedAt(new Date().toISOString());
    },
    []
  );

  const triggerPushSync = useCallback(() => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    if (pushDebounceRef.current !== null) {
      window.clearTimeout(pushDebounceRef.current);
    }
    pushDebounceRef.current = window.setTimeout(() => {
      pushDebounceRef.current = null;
      const current = userRef.current;
      if (!current) return;
      void enqueueSyncTask(() => runPushSync(current));
    }, 600);
  }, [enqueueSyncTask, runPushSync]);

  const forceFullSync = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    await enqueueSyncTask(async () => {
      setSyncStatus('syncing');
      setSyncError(null);
      const applied = await applyRemoteCacheToLocal(cacheRef.current);
      if (
        applied.changedVehicles ||
        applied.changedCustomFields ||
        applied.changedRepairs ||
        applied.changedSettings
      ) {
        notifyRemoteApplied();
      }
      const isAdminUser = activeUser.email?.toLowerCase() === 'hsalmi345@gmail.com';
      await pushLocalSnapshotToFirestore(activeUser.uid, cacheRef.current, isAdminUser);
      setSyncStatus('synced');
      setLastSyncedAt(new Date().toISOString());
    });
  }, [enqueueSyncTask, notifyRemoteApplied]);

  useEffect(() => {
    setStandaloneMutationHandler(triggerPushSync);
    return () => setStandaloneMutationHandler(null);
  }, [triggerPushSync]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        settledRef.current = false;
        cacheRef.current = createEmptyRemoteCache();
        setSyncStatus('idle');
        setSyncError(null);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;

    let cancelled = false;
    let unsubFirestore: (() => void) | null = null;
    settledRef.current = false;
    cacheRef.current = createEmptyRemoteCache();
    setSyncStatus('syncing');
    setSyncError(null);

    const startSync = async () => {
      try {
        await ensureUserProfile(user);
        if (cancelled) return;

        unsubFirestore = subscribeToRemoteCollections(
          user.uid,
          cacheRef.current,
          (initialSettled) => {
            if (cancelled) return;
            settledRef.current = true;
            void enqueueSyncTask(async () => {
              setSyncStatus('syncing');
              setSyncError(null);
              const applied = await applyRemoteCacheToLocal(cacheRef.current);
              if (
                initialSettled ||
                applied.changedVehicles ||
                applied.changedCustomFields ||
                applied.changedRepairs ||
                applied.changedSettings
              ) {
                notifyRemoteApplied();
              }
              if (initialSettled) {
                const isAdminUser = user.email?.toLowerCase() === 'hsalmi345@gmail.com';
                await pushLocalSnapshotToFirestore(user.uid, cacheRef.current, isAdminUser);
              }
              setSyncStatus('synced');
              setLastSyncedAt(new Date().toISOString());
            });
          },
          (err) => {
            if (!cancelled) {
              handleSyncFailure(err);
            }
          }
        );
      } catch (err) {
        if (!cancelled) {
          handleSyncFailure(err);
        }
      }
    };

    void startSync();

    return () => {
      cancelled = true;
      if (pushDebounceRef.current !== null) {
        window.clearTimeout(pushDebounceRef.current);
        pushDebounceRef.current = null;
      }
      if (unsubFirestore) {
        unsubFirestore();
      }
    };
  }, [authReady, user, enqueueSyncTask, handleSyncFailure, notifyRemoteApplied]);

  useEffect(() => {
    const onOffline = () => {
      if (userRef.current) setSyncStatus('offline');
    };
    const onOnline = () => {
      if (userRef.current) {
        void forceFullSync();
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [forceFullSync]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // User dismissed popup intentionally
      } else if (code === 'auth/popup-blocked') {
        setSyncError('La fenêtre de connexion Google a été bloquée par le navigateur.');
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setSyncError(
          `Domaine non autorisé (${host}) : ajoutez ce domaine dans Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else {
        setSyncError(
          err instanceof Error ? err.message : 'Échec de la connexion Google Firebase.'
        );
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        signingIn,
        syncStatus,
        lastSyncedAt,
        syncError,
        signInWithGoogle,
        signOutUser,
        triggerPushSync,
        forceFullSync,
        onRemoteDataApplied,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase doit être utilisé à l’intérieur de FirebaseProvider.');
  }
  return ctx;
}
