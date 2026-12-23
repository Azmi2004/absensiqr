import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  limit,
  query,
  setDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import type { AppSettings, AttendanceRecord, FirebaseConfig, Student } from '../types';

const DYNAMIC_APP_NAME = 'absenqr-smk-dynamic';

let activeApp: FirebaseApp | null = null;
let activeDb: Firestore | null = null;
let activeConfigHash = '';

function hashConfig(config: FirebaseConfig): string {
  return JSON.stringify({
    apiKey: config.apiKey,
    projectId: config.projectId,
    appId: config.appId,
    authDomain: config.authDomain,
    collectionPrefix: config.collectionPrefix,
  });
}

function getCollectionName(
  config: FirebaseConfig,
  key: 'students' | 'attendance' | 'settings'
): string {
  const prefix = (config.collectionPrefix || 'absenqr').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safePrefix = prefix || 'absenqr';
  return `${safePrefix}_${key}`;
}

export async function getFirestoreInstance(config: FirebaseConfig): Promise<Firestore> {
  if (!config.apiKey || !config.projectId || !config.appId) {
    throw new Error('Konfigurasi Firebase belum lengkap (apiKey, projectId, appId wajib diisi).');
  }

  const nextHash = hashConfig(config);
  if (activeDb && activeConfigHash === nextHash) {
    return activeDb;
  }

  const existing = getApps().find((a) => a.name === DYNAMIC_APP_NAME);
  if (existing) {
    await deleteApp(existing);
  }

  activeApp = initializeApp(
    {
      apiKey: config.apiKey.trim(),
      authDomain: config.authDomain?.trim() || `${config.projectId.trim()}.firebaseapp.com`,
      projectId: config.projectId.trim(),
      storageBucket: config.storageBucket?.trim() || `${config.projectId.trim()}.appspot.com`,
      messagingSenderId: config.messagingSenderId?.trim() || '',
      appId: config.appId.trim(),
    },
    DYNAMIC_APP_NAME
  );
  activeDb = getFirestore(activeApp);
  activeConfigHash = nextHash;
  return activeDb;
}

export async function disconnectFirebase(): Promise<void> {
  const existing = getApps().find((a) => a.name === DYNAMIC_APP_NAME);
  if (existing) {
    await deleteApp(existing);
  }
  activeApp = null;
  activeDb = null;
  activeConfigHash = '';
}

export async function testFirebaseConnection(
  config: FirebaseConfig
): Promise<{ ok: boolean; message: string }> {
  try {
    const db = await getFirestoreInstance(config);
    const colName = getCollectionName(config, 'students');
    const q = query(collection(db, colName), limit(1));
    await getDocs(q);
    return {
      ok: true,
      message: `Koneksi Firestore berhasil ke proyek "${config.projectId}" (koleksi: ${colName}).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
      return {
        ok: false,
        message: 'Akses ditolak oleh Security Rules Firestore. Periksa contoh firestore.rules di bawah.',
      };
    }
    return {
      ok: false,
      message: `Gagal terhubung: ${msg}`,
    };
  }
}

export async function loadAllFromFirestore(config: FirebaseConfig): Promise<{
  students: Student[];
  attendance: AttendanceRecord[];
  settings: AppSettings | null;
}> {
  const db = await getFirestoreInstance(config);
  const [stdSnap, attSnap, setSnap] = await Promise.all([
    getDocs(query(collection(db, getCollectionName(config, 'students')), limit(500))),
    getDocs(query(collection(db, getCollectionName(config, 'attendance')), limit(1000))),
    getDocs(query(collection(db, getCollectionName(config, 'settings')), limit(1))),
  ]);

  const students = stdSnap.docs.map((d) => ({ ...(d.data() as Student), id: d.id }));
  const attendance = attSnap.docs.map((d) => {
    const raw = d.data() as Partial<AttendanceRecord>;
    return {
      ...(raw as AttendanceRecord),
      id: d.id,
      sessionNumber: typeof raw.sessionNumber === 'number' ? raw.sessionNumber : 1,
      archived: Boolean(raw.archived),
    };
  });
  const settings = setSnap.docs.length > 0 ? (setSnap.docs[0].data() as AppSettings) : null;

  return { students, attendance, settings };
}

export async function syncStudentToFirestore(config: FirebaseConfig, student: Student): Promise<void> {
  const db = await getFirestoreInstance(config);
  await setDoc(doc(db, getCollectionName(config, 'students'), student.id), student);
}

export async function deleteStudentFromFirestore(
  config: FirebaseConfig,
  studentId: string
): Promise<void> {
  const db = await getFirestoreInstance(config);
  await deleteDoc(doc(db, getCollectionName(config, 'students'), studentId));
}

export async function syncBulkStudentsToFirestore(
  config: FirebaseConfig,
  students: Student[]
): Promise<void> {
  const db = await getFirestoreInstance(config);
  const colName = getCollectionName(config, 'students');
  const batch = writeBatch(db);
  students.slice(0, 400).forEach((s) => {
    batch.set(doc(db, colName, s.id), s);
  });
  await batch.commit();
}

export async function syncAttendanceToFirestore(
  config: FirebaseConfig,
  record: AttendanceRecord
): Promise<void> {
  const db = await getFirestoreInstance(config);
  await setDoc(doc(db, getCollectionName(config, 'attendance'), record.id), record);
}

export async function syncBulkAttendanceToFirestore(
  config: FirebaseConfig,
  records: AttendanceRecord[]
): Promise<void> {
  const db = await getFirestoreInstance(config);
  const colName = getCollectionName(config, 'attendance');
  const batch = writeBatch(db);
  records.slice(0, 400).forEach((r) => {
    batch.set(doc(db, colName, r.id), r);
  });
  await batch.commit();
}

export async function syncSettingsToFirestore(
  config: FirebaseConfig,
  settings: AppSettings
): Promise<void> {
  const db = await getFirestoreInstance(config);
  await setDoc(doc(db, getCollectionName(config, 'settings'), 'school_config'), settings);
}

export function buildSampleFirestoreRules(collectionPrefix: string): string {
  const prefix = (collectionPrefix || 'absenqr').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'absenqr';
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Disarankan: aktifkan Firebase Authentication untuk guru piket / admin
    function isSignedIn() {
      return request.auth != null;
    }

    match /${prefix}_students/{studentId} {
      allow read: if isSignedIn();
      allow create, update: if isSignedIn()
        && request.resource.data.nis is string
        && request.resource.data.name is string;
      allow delete: if isSignedIn();
    }

    match /${prefix}_attendance/{recordId} {
      allow read: if isSignedIn();
      allow create, update: if isSignedIn()
        && request.resource.data.status in ['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alfa']
        && request.resource.data.date.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
      allow delete: if false; // Simpan riwayat audit absensi
    }

    match /${prefix}_settings/{docId} {
      allow read, write: if isSignedIn();
    }

    match /{document=**} {
      allow read, write: if false;
    }
  }
}`;
}
