import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildInitialAttendanceByDate,
  DEFAULT_SETTINGS,
  INITIAL_STUDENTS,
} from '../data/seedData';
import {
  deleteStudentFromFirestore,
  disconnectFirebase,
  loadAllFromFirestore,
  syncAttendanceToFirestore,
  syncBulkAttendanceToFirestore,
  syncBulkStudentsToFirestore,
  syncSettingsToFirestore,
  syncStudentToFirestore,
} from '../services/firebaseService';
import type {
  AppSettings,
  AttendanceByDate,
  AttendanceRecord,
  AttendanceStatus,
  FirebaseConfig,
  ScanOutcome,
  SessionNumbersByDate,
  Student,
  ToastMessage,
} from '../types';
import {
  determineCheckInStatus,
  getTimeWIB,
  getTodayWIB,
  parseQrPayload,
  playScanBeep,
} from '../utils/helpers';

const STORAGE_KEYS = {
  students: 'absenqr_smk_students_v5',
  attendanceByDate: 'absenqr_smk_attendance_by_date_v5',
  sessions: 'absenqr_smk_sessions_v5',
  settings: 'absenqr_smk_settings_v5',
  firebase: 'absenqr_smk_firebase_v5',
};

const EMPTY_FIREBASE_CONFIG: FirebaseConfig = {
  enabled: false,
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
  collectionPrefix: 'absenqr',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function groupRecordsByDate(records: AttendanceRecord[]): AttendanceByDate {
  const grouped: AttendanceByDate = {};
  for (const r of records) {
    const normalized: AttendanceRecord = {
      ...r,
      sessionNumber: typeof r.sessionNumber === 'number' ? r.sessionNumber : 1,
      archived: Boolean(r.archived),
    };
    if (!grouped[normalized.date]) {
      grouped[normalized.date] = [];
    }
    grouped[normalized.date].push(normalized);
  }
  return grouped;
}

function inferSessionsFromGrouped(grouped: AttendanceByDate): SessionNumbersByDate {
  const sessions: SessionNumbersByDate = {};
  for (const [dateStr, recs] of Object.entries(grouped)) {
    let maxSession = 1;
    let hasArchivedInMax = false;
    for (const r of recs) {
      const s = typeof r.sessionNumber === 'number' ? r.sessionNumber : 1;
      if (s > maxSession) {
        maxSession = s;
        hasArchivedInMax = Boolean(r.archived);
      } else if (s === maxSession && r.archived) {
        hasArchivedInMax = true;
      }
    }
    sessions[dateStr] = hasArchivedInMax ? maxSession + 1 : maxSession;
  }
  return sessions;
}

function loadInitialAttendanceByDate(): AttendanceByDate {
  const saved = readStorage<AttendanceByDate | null>(STORAGE_KEYS.attendanceByDate, null);
  if (saved && typeof saved === 'object') {
    return saved;
  }
  return buildInitialAttendanceByDate(getTodayWIB());
}

function loadInitialSessions(initialByDate: AttendanceByDate): SessionNumbersByDate {
  const saved = readStorage<SessionNumbersByDate | null>(STORAGE_KEYS.sessions, null);
  if (saved && typeof saved === 'object') {
    return saved;
  }
  return inferSessionsFromGrouped(initialByDate);
}

export function useAbsenStore() {
  const [students, setStudents] = useState<Student[]>(() => {
    const saved = readStorage<Student[] | null>(STORAGE_KEYS.students, null);
    return saved ?? INITIAL_STUDENTS;
  });

  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...readStorage<Partial<AppSettings>>(STORAGE_KEYS.settings, {}),
  }));

  const [attendanceByDate, setAttendanceByDate] = useState<AttendanceByDate>(
    loadInitialAttendanceByDate
  );

  const [sessionNumbers, setSessionNumbers] = useState<SessionNumbersByDate>(() =>
    loadInitialSessions(loadInitialAttendanceByDate())
  );

  const [firebaseConfig, setFirebaseConfig] = useState<FirebaseConfig>(() => ({
    ...EMPTY_FIREBASE_CONFIG,
    ...readStorage<Partial<FirebaseConfig>>(STORAGE_KEYS.firebase, {}),
  }));

  const [firestoreConnected, setFirestoreConnected] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Flat sorted view of all records across every date & session
  const attendance = useMemo<AttendanceRecord[]>(() => {
    const all: AttendanceRecord[] = [];
    Object.values(attendanceByDate).forEach((list) => {
      all.push(...list);
    });
    return all.sort((a, b) => b.timestamp - a.timestamp);
  }, [attendanceByDate]);

  const pushToast = useCallback(
    (type: ToastMessage['type'], title: string, description?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [{ id, type, title, description }, ...prev].slice(0, 4));
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Persist to localStorage automatically
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.students, JSON.stringify(students));
  }, [students]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.attendanceByDate, JSON.stringify(attendanceByDate));
  }, [attendanceByDate]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.sessions, JSON.stringify(sessionNumbers));
  }, [sessionNumbers]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.firebase, JSON.stringify(firebaseConfig));
  }, [firebaseConfig]);

  // Initial Firestore hydration if enabled
  useEffect(() => {
    if (
      !firebaseConfig.enabled ||
      !firebaseConfig.apiKey ||
      !firebaseConfig.projectId ||
      !firebaseConfig.appId
    ) {
      setFirestoreConnected(false);
      return;
    }

    let cancelled = false;
    setIsSyncing(true);
    loadAllFromFirestore(firebaseConfig)
      .then((data) => {
        if (cancelled) return;
        if (data.students.length > 0) setStudents(data.students);
        if (data.attendance.length > 0) {
          const grouped = groupRecordsByDate(data.attendance);
          setAttendanceByDate(grouped);
          setSessionNumbers((prev) => ({
            ...inferSessionsFromGrouped(grouped),
            ...prev,
          }));
        }
        if (data.settings) setSettings((prev) => ({ ...prev, ...data.settings }));
        setFirestoreConnected(true);
      })
      .catch(() => {
        if (cancelled) return;
        setFirestoreConnected(false);
      })
      .finally(() => {
        if (!cancelled) setIsSyncing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    firebaseConfig.enabled,
    firebaseConfig.apiKey,
    firebaseConfig.projectId,
    firebaseConfig.appId,
    firebaseConfig.collectionPrefix,
  ]);

  const getActiveSession = useCallback(
    (dateStr: string): number => sessionNumbers[dateStr] ?? 1,
    [sessionNumbers]
  );

  const processScanInput = useCallback(
    async (
      rawInput: string,
      source: 'qr' | 'manual',
      gpsDistanceMeters?: number | null
    ): Promise<ScanOutcome> => {
      const parsed = parseQrPayload(rawInput);
      if (!parsed) {
        if (settings.soundEnabled) playScanBeep('error');
        return { type: 'not_found', rawValue: rawInput };
      }

      const student = students.find(
        (s) => s.nis.trim().toLowerCase() === parsed.nis.trim().toLowerCase()
      );
      if (!student) {
        if (settings.soundEnabled) playScanBeep('error');
        pushToast(
          'error',
          'Siswa tidak ditemukan',
          `NIS "${parsed.nis}" tidak terdaftar di database.`
        );
        return { type: 'not_found', rawValue: rawInput };
      }

      const today = getTodayWIB();
      const activeSession = sessionNumbers[today] ?? 1;
      const todayList = attendanceByDate[today] ?? [];

      // Anti-duplikat hanya mengecek sesi aktif hari ini (sesi yang sudah diarsipkan tidak menghalangi scan ulang)
      const existing = todayList.find(
        (r) =>
          !r.archived &&
          (r.sessionNumber ?? 1) === activeSession &&
          r.nis.trim().toLowerCase() === student.nis.trim().toLowerCase()
      );

      if (existing) {
        if (settings.soundEnabled) playScanBeep('warning');
        pushToast(
          'warning',
          `Sudah absen di Sesi #${activeSession}`,
          `${student.name} tercatat ${existing.status} pukul ${existing.time} WIB.`
        );
        return { type: 'duplicate', existingRecord: existing, student };
      }

      const time = getTimeWIB();
      const status = settings.ignoreTimeLimit
        ? 'Hadir'
        : determineCheckInStatus(time, settings.checkInLimit);

      const recordId = `${today}_s${activeSession}_${student.nis}`;
      const newRecord: AttendanceRecord = {
        id: recordId,
        studentId: student.id,
        nis: student.nis,
        studentName: student.name,
        className: student.className,
        major: student.major,
        parentName: student.parentName,
        date: today,
        time,
        timestamp: Date.now(),
        status,
        source,
        sessionNumber: activeSession,
        archived: false,
        note: settings.ignoreTimeLimit
          ? 'Mode Uji Coba (batas jam diabaikan)'
          : undefined,
        gpsDistanceMeters: gpsDistanceMeters ?? null,
        updatedAt: new Date().toISOString(),
      };

      setAttendanceByDate((prev) => ({
        ...prev,
        [today]: [newRecord, ...(prev[today] ?? [])],
      }));
      if (settings.soundEnabled) playScanBeep('success');

      if (firebaseConfig.enabled && firestoreConnected) {
        try {
          await syncAttendanceToFirestore(firebaseConfig, newRecord);
        } catch {
          pushToast(
            'warning',
            'Tersimpan lokal',
            'Gagal menyinkronkan ke Firestore, data tetap aman di perangkat.'
          );
        }
      }

      pushToast(
        'success',
        `${student.name} — ${status}`,
        `Sesi #${activeSession} · pukul ${time} WIB (${source === 'qr' ? 'Scan QR' : 'Input Manual'}).`
      );

      return { type: 'success', record: newRecord, student };
    },
    [
      attendanceByDate,
      firebaseConfig,
      firestoreConnected,
      pushToast,
      sessionNumbers,
      settings,
      students,
    ]
  );

  const upsertManualStatus = useCallback(
    async (
      student: Student,
      date: string,
      status: AttendanceStatus,
      note?: string,
      targetSession?: number
    ) => {
      const sessionNum = targetSession ?? (sessionNumbers[date] ?? 1);
      const dayList = attendanceByDate[date] ?? [];
      const existing = dayList.find(
        (r) =>
          (r.sessionNumber ?? 1) === sessionNum &&
          r.nis.trim().toLowerCase() === student.nis.trim().toLowerCase()
      );
      const recordId = existing?.id ?? `${date}_s${sessionNum}_${student.nis}`;
      const time = existing?.time ?? getTimeWIB();
      const updated: AttendanceRecord = {
        id: recordId,
        studentId: student.id,
        nis: student.nis,
        studentName: student.name,
        className: student.className,
        major: student.major,
        parentName: student.parentName,
        date,
        time,
        timestamp: existing?.timestamp ?? Date.now(),
        status,
        source: 'wali_kelas',
        sessionNumber: sessionNum,
        archived: existing?.archived ?? false,
        archivedAt: existing?.archivedAt,
        note: note?.trim() || existing?.note,
        updatedAt: new Date().toISOString(),
      };

      setAttendanceByDate((prev) => {
        const list = prev[date] ?? [];
        const exists = list.some((r) => r.id === recordId);
        return {
          ...prev,
          [date]: exists
            ? list.map((r) => (r.id === recordId ? updated : r))
            : [updated, ...list],
        };
      });

      if (firebaseConfig.enabled && firestoreConnected) {
        try {
          await syncAttendanceToFirestore(firebaseConfig, updated);
        } catch {
          // silent fallback
        }
      }

      pushToast(
        'success',
        'Status diperbarui',
        `${student.name} diubah menjadi ${status} (${date} · Sesi #${sessionNum}).`
      );
    },
    [attendanceByDate, firebaseConfig, firestoreConnected, pushToast, sessionNumbers]
  );

  const saveStudent = useCallback(
    async (data: Omit<Student, 'id' | 'createdAt'>, existingId?: string) => {
      const duplicateNis = students.find(
        (s) =>
          s.nis.trim().toLowerCase() === data.nis.trim().toLowerCase() &&
          s.id !== existingId
      );
      if (duplicateNis) {
        pushToast(
          'error',
          'NIS sudah digunakan',
          `NIS ${data.nis} sudah dimiliki oleh ${duplicateNis.name}.`
        );
        return false;
      }

      const student: Student = existingId
        ? {
            ...(students.find((s) => s.id === existingId) as Student),
            ...data,
          }
        : {
            id: `std-${data.nis}-${Date.now().toString(36)}`,
            ...data,
            createdAt: new Date().toISOString(),
          };

      setStudents((prev) => {
        if (existingId) {
          return prev.map((s) => (s.id === existingId ? student : s));
        }
        return [student, ...prev];
      });

      if (firebaseConfig.enabled && firestoreConnected) {
        try {
          await syncStudentToFirestore(firebaseConfig, student);
        } catch {
          // keep local
        }
      }

      pushToast(
        'success',
        existingId ? 'Data siswa diperbarui' : 'Siswa baru ditambahkan',
        `${student.name} (${student.className})`
      );
      return true;
    },
    [firebaseConfig, firestoreConnected, pushToast, students]
  );

  const removeStudent = useCallback(
    async (studentId: string) => {
      const target = students.find((s) => s.id === studentId);
      setStudents((prev) => prev.filter((s) => s.id !== studentId));
      if (firebaseConfig.enabled && firestoreConnected) {
        try {
          await deleteStudentFromFirestore(firebaseConfig, studentId);
        } catch {
          // keep local
        }
      }
      if (target) {
        pushToast('info', 'Siswa dihapus', `${target.name} dihapus dari daftar.`);
      }
    },
    [firebaseConfig, firestoreConnected, pushToast, students]
  );

  const removeAllStudents = useCallback(async () => {
    const count = students.length;
    const currentList = [...students];
    setStudents([]);
    if (firebaseConfig.enabled && firestoreConnected) {
      try {
        await Promise.all(
          currentList.map((s) => deleteStudentFromFirestore(firebaseConfig, s.id))
        );
      } catch {
        // keep local cleared
      }
    }
    pushToast(
      'info',
      'Semua data siswa dihapus',
      `${count} siswa berhasil dihapus dari daftar aktif.`
    );
  }, [firebaseConfig, firestoreConnected, pushToast, students]);

  const importStudents = useCallback(
    async (rows: Omit<Student, 'id' | 'createdAt'>[]) => {
      const existingNis = new Set(students.map((s) => s.nis.trim().toLowerCase()));
      const newStudents: Student[] = [];
      let skipped = 0;

      for (const row of rows) {
        const key = row.nis.trim().toLowerCase();
        if (!key || existingNis.has(key)) {
          skipped++;
          continue;
        }
        existingNis.add(key);
        newStudents.push({
          id: `std-${row.nis}-${Math.random().toString(36).slice(2, 6)}`,
          ...row,
          createdAt: new Date().toISOString(),
        });
      }

      if (newStudents.length > 0) {
        setStudents((prev) => [...newStudents, ...prev]);
        if (firebaseConfig.enabled && firestoreConnected) {
          try {
            await syncBulkStudentsToFirestore(firebaseConfig, newStudents);
          } catch {
            // keep local
          }
        }
      }

      pushToast(
        newStudents.length > 0 ? 'success' : 'warning',
        `Import selesai: ${newStudents.length} siswa ditambahkan`,
        skipped > 0
          ? `${skipped} baris dilewati karena NIS kosong atau duplikat.`
          : undefined
      );
      return { added: newStudents.length, skipped };
    },
    [firebaseConfig, firestoreConnected, pushToast, students]
  );

  const updateSettings = useCallback(
    async (next: AppSettings) => {
      setSettings(next);
      if (firebaseConfig.enabled && firestoreConnected) {
        try {
          await syncSettingsToFirestore(firebaseConfig, next);
        } catch {
          // keep local
        }
      }
      pushToast('success', 'Pengaturan disimpan', 'Perubahan berlaku langsung.');
    },
    [firebaseConfig, firestoreConnected, pushToast]
  );

  const saveFirebaseConfig = useCallback(
    async (next: FirebaseConfig) => {
      setFirebaseConfig(next);
      if (!next.enabled) {
        await disconnectFirebase();
        setFirestoreConnected(false);
        pushToast(
          'info',
          'Mode demo lokal aktif',
          'Seluruh data disimpan di localStorage perangkat.'
        );
      }
    },
    [pushToast]
  );

  const pushDemoToFirestore = useCallback(
    async (cfg: FirebaseConfig) => {
      setIsSyncing(true);
      try {
        await syncBulkStudentsToFirestore(cfg, students);
        await syncSettingsToFirestore(cfg, settings);
        pushToast(
          'success',
          'Data siswa & pengaturan diunggah',
          `${students.length} siswa berhasil disinkronkan ke Firestore.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        pushToast('error', 'Gagal mengunggah ke Firestore', msg);
      } finally {
        setIsSyncing(false);
      }
    },
    [pushToast, settings, students]
  );

  /**
   * Non-destructive Reset Hari Ini:
   * Archives all active records in today's current session (Sesi #N) so history stays intact,
   * then increments today's active session number to Sesi #(N+1) so anti-duplicate scan resets cleanly.
   */
  const resetTodayAttendance = useCallback(() => {
    const today = getTodayWIB();
    const activeSession = sessionNumbers[today] ?? 1;
    const todayList = attendanceByDate[today] ?? [];
    const activeRecords = todayList.filter(
      (r) => !r.archived && (r.sessionNumber ?? 1) === activeSession
    );

    if (activeRecords.length === 0) {
      pushToast(
        'info',
        'Tidak ada data aktif untuk diarsipkan',
        `Sesi #${activeSession} tanggal ${today} masih kosong.`
      );
      return;
    }

    const archivedAt = new Date().toISOString();
    const archivedUpdates: AttendanceRecord[] = activeRecords.map((r) => ({
      ...r,
      archived: true,
      archivedAt,
      updatedAt: archivedAt,
    }));

    setAttendanceByDate((prev) => ({
      ...prev,
      [today]: (prev[today] ?? []).map((r) =>
        !r.archived && (r.sessionNumber ?? 1) === activeSession
          ? { ...r, archived: true, archivedAt, updatedAt: archivedAt }
          : r
      ),
    }));

    const nextSession = activeSession + 1;
    setSessionNumbers((prev) => ({
      ...prev,
      [today]: nextSession,
    }));

    if (firebaseConfig.enabled && firestoreConnected) {
      void syncBulkAttendanceToFirestore(firebaseConfig, archivedUpdates).catch(() => {
        // keep local archived snapshot even if Firestore sync fails
      });
    }

    pushToast(
      'info',
      `Sesi #${activeSession} diarsipkan ke riwayat`,
      `${activeRecords.length} catatan tanggal ${today} tetap tersimpan. Sesi aktif baru: Sesi #${nextSession}.`
    );
  }, [attendanceByDate, firebaseConfig, firestoreConnected, pushToast, sessionNumbers]);

  const resetDemoData = useCallback(() => {
    const today = getTodayWIB();
    const initByDate = buildInitialAttendanceByDate(today);
    setStudents(INITIAL_STUDENTS);
    setAttendanceByDate(initByDate);
    setSessionNumbers({});
    setSettings(DEFAULT_SETTINGS);
    pushToast(
      'info',
      'Data lokal dikosongkan',
      'Semua data siswa, riwayat absensi, dan pengaturan telah direset.'
    );
  }, [pushToast]);

  return {
    students,
    attendance,
    attendanceByDate,
    sessionNumbers,
    getActiveSession,
    settings,
    firebaseConfig,
    firestoreConnected,
    isSyncing,
    toasts,
    dismissToast,
    pushToast,
    processScanInput,
    upsertManualStatus,
    saveStudent,
    removeStudent,
    removeAllStudents,
    importStudents,
    updateSettings,
    saveFirebaseConfig,
    setFirestoreConnected,
    pushDemoToFirestore,
    resetTodayAttendance,
    resetDemoData,
  };
}
