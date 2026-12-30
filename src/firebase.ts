import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  code: string;
  operationType: OperationType;
  collection: string | null;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || 'firestore-error')
      : 'firestore-error';
  const topCollection = path ? path.split('/')[0] || null : null;
  const safeInfo: FirestoreErrorInfo = {
    code,
    operationType,
    collection: topCollection,
  };

  if (import.meta.env.DEV) {
    console.error('[Firestore Error]', safeInfo, error instanceof Error ? error.message : '');
  } else {
    console.error('[Firestore Error]', safeInfo.operationType, safeInfo.collection, safeInfo.code);
  }

  throw new Error(`Firestore ${safeInfo.operationType} failed (${safeInfo.code})`);
}
