export type AttendanceStatus = 'Hadir' | 'Terlambat' | 'Sakit' | 'Izin' | 'Alfa';

export type TabId = 'scanner' | 'students' | 'recap' | 'settings';

export interface Student {
  id: string;
  nis: string;
  name: string;
  className: string;
  major: string;
  parentName: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string; // `${date}_s${sessionNumber}_${student.nis}`
  studentId: string;
  nis: string;
  studentName: string;
  className: string;
  major: string;
  parentName: string;
  date: string; // YYYY-MM-DD (WIB)
  time: string; // HH:mm:ss (WIB)
  timestamp: number;
  status: AttendanceStatus;
  source: 'qr' | 'manual' | 'wali_kelas' | 'sistem_alfa';
  sessionNumber: number; // 1, 2, 3... within a single date
  archived?: boolean; // true when archived by Reset Absen Hari Ini
  archivedAt?: string;
  note?: string;
  gpsDistanceMeters?: number | null;
  updatedAt: string;
}

/** Attendance records grouped by YYYY-MM-DD date key. */
export type AttendanceByDate = Record<string, AttendanceRecord[]>;

/** Active session number per YYYY-MM-DD date key (default 1). */
export type SessionNumbersByDate = Record<string, number>;

export interface FirebaseConfig {
  enabled: boolean;
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  collectionPrefix: string; // e.g. 'absenqr'
}

export interface AppSettings {
  schoolName: string;
  checkInLimit: string; // HH:mm e.g. '07:00'
  lateGraceLimit: string; // HH:mm e.g. '08:00'
  gpsEnabled: boolean;
  schoolLat: number;
  schoolLng: number;
  gpsRadiusMeters: number;
  qrFormat: 'pipe' | 'json'; // NIS|NAMA or JSON
  soundEnabled: boolean;
  ignoreTimeLimit: boolean; // Mode Uji Coba: abaikan batas jam masuk (status default Hadir)
}

export type ScanOutcome =
  | {
      type: 'success';
      record: AttendanceRecord;
      student: Student;
    }
  | {
      type: 'duplicate';
      existingRecord: AttendanceRecord;
      student: Student;
    }
  | {
      type: 'not_found';
      rawValue: string;
    }
  | {
      type: 'gps_error';
      message: string;
      distanceMeters?: number;
    };

export interface ToastMessage {
  id: string;
  type: 'success' | 'warning' | 'error' | 'info';
  title: string;
  description?: string;
}
