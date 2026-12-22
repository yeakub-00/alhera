import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { useAuth } from '../auth/AuthContext';
import { auth, signOutFirebase } from '../lib/firebase';
import {
  ensureCloudStaffAuthorization,
  pullAllFromCloud,
  pushAllToCloud,
} from '../services/firestoreSyncService';
import { queryClient } from '../services/queryClient';

export interface FirebaseSyncContextValue {
  readonly firebaseUser: User | null;
  readonly authReady: boolean;
  readonly cloudAuthorized: boolean;
  readonly isCloudAdmin: boolean;
  readonly isSyncing: boolean;
  readonly lastSyncedAtIso: string | null;
  readonly syncError: string | null;
  syncNow: (direction?: 'two_way' | 'push' | 'pull') => Promise<void>;
  scheduleCloudPush: () => void;
  disconnectCloud: () => Promise<void>;
}

const FirebaseSyncContext = createContext<FirebaseSyncContextValue | null>(null);

export function FirebaseSyncProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const [firebaseUser, setFirebaseUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [cloudAuthorized, setCloudAuthorized] = useState(false);
  const [isCloudAdmin, setIsCloudAdmin] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAtIso, setLastSyncedAtIso] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const pushTimerRef = useRef<number | null>(null);
  const initialSyncDoneUidRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setSyncError(null);

      if (!user) {
        setCloudAuthorized(false);
        setIsCloudAdmin(false);
        initialSyncDoneUidRef.current = null;
        setAuthReady(true);
        return;
      }

      try {
        const res = await ensureCloudStaffAuthorization(user);
        setCloudAuthorized(res.authorized);
        setIsCloudAdmin(res.isAdmin);
        if (!res.authorized && res.reasonBn) {
          setSyncError(res.reasonBn);
        }
      } catch (err) {
        setCloudAuthorized(false);
        setIsCloudAdmin(false);
        setSyncError(
          err instanceof Error ? err.message : 'ক্লাউড অনুমোদন যাচাই করতে সমস্যা হয়েছে।'
        );
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      unsubscribe();
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
      }
    };
  }, []);

  const syncNow = useCallback(
    async (direction: 'two_way' | 'push' | 'pull' = 'two_way') => {
      const user = auth.currentUser;
      if (!user || !cloudAuthorized || !profile) return;

      setIsSyncing(true);
      setSyncError(null);
      try {
        if (direction === 'pull') {
          await pullAllFromCloud();
        } else if (direction === 'push') {
          await pushAllToCloud(user, isCloudAdmin);
        } else {
          // Pull cloud first so remote records merge into local server, then push any local updates
          await pullAllFromCloud();
          await pushAllToCloud(user, isCloudAdmin);
        }
        setLastSyncedAtIso(new Date().toISOString());
        await queryClient.invalidateQueries();
      } catch (err) {
        setSyncError(
          err instanceof Error ? err.message : 'ক্লাউড ডাটাবেস সিঙ্ক করতে সমস্যা হয়েছে।'
        );
        throw err;
      } finally {
        setIsSyncing(false);
      }
    },
    [cloudAuthorized, isCloudAdmin, profile]
  );

  // Automatic initial two-way sync whenever both app profile AND verified cloud user are active
  useEffect(() => {
    if (!authReady || !firebaseUser || !cloudAuthorized || !profile) return;
    if (initialSyncDoneUidRef.current === firebaseUser.uid) return;
    initialSyncDoneUidRef.current = firebaseUser.uid;
    void syncNow('two_way').catch(() => undefined);
  }, [authReady, cloudAuthorized, firebaseUser, profile, syncNow]);

  const scheduleCloudPush = useCallback(() => {
    if (!auth.currentUser || !cloudAuthorized || !profile) return;
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
    }
    pushTimerRef.current = window.setTimeout(() => {
      pushTimerRef.current = null;
      const user = auth.currentUser;
      if (user && cloudAuthorized) {
        void pushAllToCloud(user, isCloudAdmin)
          .then(() => {
            setLastSyncedAtIso(new Date().toISOString());
          })
          .catch(() => undefined);
      }
    }, 1500);
  }, [cloudAuthorized, isCloudAdmin, profile]);

  const disconnectCloud = useCallback(async () => {
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    await signOutFirebase();
    setCloudAuthorized(false);
    setIsCloudAdmin(false);
    setSyncError(null);
  }, []);

  const value = useMemo<FirebaseSyncContextValue>(
    () => ({
      firebaseUser,
      authReady,
      cloudAuthorized,
      isCloudAdmin,
      isSyncing,
      lastSyncedAtIso,
      syncError,
      syncNow,
      scheduleCloudPush,
      disconnectCloud,
    }),
    [
      firebaseUser,
      authReady,
      cloudAuthorized,
      isCloudAdmin,
      isSyncing,
      lastSyncedAtIso,
      syncError,
      syncNow,
      scheduleCloudPush,
      disconnectCloud,
    ]
  );

  return <FirebaseSyncContext.Provider value={value}>{children}</FirebaseSyncContext.Provider>;
}

export function useFirebaseSync(): FirebaseSyncContextValue {
  const ctx = useContext(FirebaseSyncContext);
  if (!ctx) {
    throw new Error('useFirebaseSync must be used inside FirebaseSyncProvider');
  }
  return ctx;
}
