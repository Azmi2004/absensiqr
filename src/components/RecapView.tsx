import {
  Archive,
  Calendar,
  Download,
  FileSpreadsheet,
  Save,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  AppSettings,
  AttendanceByDate,
  AttendanceRecord,
  AttendanceStatus,
  SessionNumbersByDate,
  Student,
} from '../types';
import { exportAttendanceToExcel, formatDateIndo, getTodayWIB } from '../utils/helpers';
import { StatusBadge } from './StatusBadge';

interface RecapViewProps {
  students: Student[];
  attendanceByDate: AttendanceByDate;
  sessionNumbers: SessionNumbersByDate;
  settings: AppSettings;
  onUpdateManualStatus: (
    student: Student,
    date: string,
    status: AttendanceStatus,
    note?: string,
    targetSession?: number
  ) => Promise<void>;
}

const STATUS_FILTERS: Array<'Semua' | AttendanceStatus | 'Belum Scan'> = [
  'Semua',
  'Hadir',
  'Terlambat',
  'Sakit',
  'Izin',
  'Alfa',
  'Belum Scan',
];

export function RecapView({
  students,
  attendanceByDate,
  sessionNumbers,
  settings,
  onUpdateManualStatus,
}: RecapViewProps) {
  const [selectedDate, setSelectedDate] = useState(getTodayWIB());
  const [selectedClass, setSelectedClass] = useState('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | AttendanceStatus | 'Belum Scan'>(
    'Semua'
  );
  const [sessionFilter, setSessionFilter] = useState<'all' | number>(() => {
    const today = getTodayWIB();
    return sessionNumbers[today] ?? 1;
  });
  const [searchQuery, setSearchQuery] = useState('');

  const activeSessionForDate = sessionNumbers[selectedDate] ?? 1;

  // Reset session selector smoothly when switching dates or opening a new session
  useEffect(() => {
    const dayList = attendanceByDate[selectedDate] ?? [];
    const hasArchived = dayList.some((r) => r.archived);
    setSessionFilter(hasArchived ? 'all' : activeSessionForDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, activeSessionForDate]);

  // Manual status modal
  const [editTarget, setEditTarget] = useState<{
    student: Student;
    currentStatus: AttendanceStatus | 'Belum Scan';
    currentNote?: string;
    sessionNumber: number;
  } | null>(null);
  const [nextStatus, setNextStatus] = useState<AttendanceStatus>('Sakit');
  const [noteInput, setNoteInput] = useState('');

  const allRecordsFlat = useMemo<AttendanceRecord[]>(() => {
    const all: AttendanceRecord[] = [];
    Object.values(attendanceByDate).forEach((list) => all.push(...list));
    return all;
  }, [attendanceByDate]);

  // Summary of all stored dates (YYYY-MM-DD, newest first)
  const dateSummaries = useMemo(() => {
    const keySet = new Set<string>([
      ...Object.keys(attendanceByDate),
      getTodayWIB(),
    ]);
    return Array.from(keySet)
      .sort((a, b) => b.localeCompare(a))
      .map((dateStr) => {
        const recs = attendanceByDate[dateStr] ?? [];
        const sessionSet = new Set<number>(recs.map((r) => r.sessionNumber ?? 1));
        const activeSession = sessionNumbers[dateStr] ?? 1;
        sessionSet.add(activeSession);
        return {
          date: dateStr,
          count: recs.length,
          sessionCount: sessionSet.size,
          hasArchived: recs.some((r) => r.archived),
        };
      });
  }, [attendanceByDate, sessionNumbers]);

  const classOptions = useMemo(() => {
    const set = new Set(students.map((s) => s.className));
    return ['Semua', ...Array.from(set).sort()];
  }, [students]);

  const dayRecords = useMemo(
    () => attendanceByDate[selectedDate] ?? [],
    [attendanceByDate, selectedDate]
  );

  // Available sessions for selectedDate (newest first)
  const availableSessions = useMemo(() => {
    const active = sessionNumbers[selectedDate] ?? 1;
    const map = new Map<number, { sessionNumber: number; count: number; archived: boolean }>();
    for (const r of dayRecords) {
      const s = r.sessionNumber ?? 1;
      const cur = map.get(s) ?? { sessionNumber: s, count: 0, archived: true };
      cur.count += 1;
      if (!r.archived && s === active) {
        cur.archived = false;
      }
      map.set(s, cur);
    }
    if (!map.has(active)) {
      map.set(active, { sessionNumber: active, count: 0, archived: false });
    } else {
      const act = map.get(active)!;
      act.archived = false;
    }
    return Array.from(map.values()).sort((a, b) => b.sessionNumber - a.sessionNumber);
  }, [dayRecords, selectedDate, sessionNumbers]);

  // Build rows:
  // - Specific session selected: shows all students (matching Belum Scan for unscanned students in that session).
  // - "all" selected: shows every recorded entry across all sessions on that date (plus unscanned students of active session).
  const rows = useMemo(() => {
    if (sessionFilter === 'all') {
      const recordedEntries = dayRecords
        .slice()
        .sort((a, b) => {
          const sa = a.sessionNumber ?? 1;
          const sb = b.sessionNumber ?? 1;
          if (sa !== sb) return sb - sa;
          return b.timestamp - a.timestamp;
        })
        .map((rec) => {
          const student = students.find((s) => s.nis === rec.nis) ?? {
            id: rec.studentId,
            nis: rec.nis,
            name: rec.studentName,
            className: rec.className,
            major: rec.major,
            parentName: rec.parentName,
            createdAt: rec.updatedAt,
          };
          return {
            rowKey: rec.id,
            student,
            record: rec,
            sessionNumber: rec.sessionNumber ?? 1,
            isArchived: Boolean(rec.archived),
            effectiveStatus: rec.status as AttendanceStatus | 'Belum Scan',
          };
        });

      const activeRecordedSet = new Set(
        dayRecords
          .filter((r) => !r.archived && (r.sessionNumber ?? 1) === activeSessionForDate)
          .map((r) => r.nis)
      );

      const unscannedActive = students
        .filter((s) => !activeRecordedSet.has(s.nis))
        .map((student) => ({
          rowKey: `unscanned_${selectedDate}_s${activeSessionForDate}_${student.nis}`,
          student,
          record: null as AttendanceRecord | null,
          sessionNumber: activeSessionForDate,
          isArchived: false,
          effectiveStatus: 'Belum Scan' as AttendanceStatus | 'Belum Scan',
        }));

      return [...recordedEntries, ...unscannedActive];
    }

    const recordMap = new Map<string, AttendanceRecord>();
    dayRecords
      .filter((r) => (r.sessionNumber ?? 1) === sessionFilter)
      .forEach((r) => recordMap.set(r.nis, r));

    return students.map((student) => {
      const record = recordMap.get(student.nis) ?? null;
      return {
        rowKey: `${selectedDate}_s${sessionFilter}_${student.nis}`,
        student,
        record,
        sessionNumber: sessionFilter,
        isArchived: record ? Boolean(record.archived) : sessionFilter !== activeSessionForDate,
        effectiveStatus: (record?.status ?? 'Belum Scan') as AttendanceStatus | 'Belum Scan',
      };
    });
  }, [dayRecords, sessionFilter, students, selectedDate, activeSessionForDate]);

  // Scoped by class for KPIs
  const classScopedRows = useMemo(() => {
    if (selectedClass === 'Semua') return rows;
    return rows.filter((r) => r.student.className === selectedClass);
  }, [rows, selectedClass]);

  const kpi = useMemo(() => {
    const total = classScopedRows.length;
    const hadir = classScopedRows.filter((r) => r.effectiveStatus === 'Hadir').length;
    const terlambat = classScopedRows.filter((r) => r.effectiveStatus === 'Terlambat').length;
    const sakitIzin = classScopedRows.filter(
      (r) => r.effectiveStatus === 'Sakit' || r.effectiveStatus === 'Izin'
    ).length;
    const alfa = classScopedRows.filter((r) => r.effectiveStatus === 'Alfa').length;
    const belumScan = classScopedRows.filter((r) => r.effectiveStatus === 'Belum Scan').length;
    return { total, hadir, terlambat, sakitIzin, alfa, belumScan };
  }, [classScopedRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classScopedRows.filter((r) => {
      if (statusFilter !== 'Semua' && r.effectiveStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        r.student.nis.toLowerCase().includes(q) ||
        r.student.name.toLowerCase().includes(q) ||
        r.student.className.toLowerCase().includes(q)
      );
    });
  }, [classScopedRows, statusFilter, searchQuery]);

  const openEditStatus = (
    student: Student,
    currentStatus: AttendanceStatus | 'Belum Scan',
    sessionNumber: number,
    currentNote?: string
  ) => {
    setEditTarget({ student, currentStatus, currentNote, sessionNumber });
    setNextStatus(currentStatus === 'Belum Scan' ? 'Sakit' : currentStatus);
    setNoteInput(currentNote ?? '');
  };

  const handleSaveManualStatus = async () => {
    if (!editTarget) return;
    await onUpdateManualStatus(
      editTarget.student,
      selectedDate,
      nextStatus,
      noteInput,
      editTarget.sessionNumber
    );
    setEditTarget(null);
  };

  const exportList =
    selectedClass === 'Semua'
      ? students
      : students.filter((s) => s.className === selectedClass);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-teal-700">
            {formatDateIndo(selectedDate)}
            {sessionFilter === 'all'
              ? ` · Semua Sesi (${availableSessions.length})`
              : ` · Sesi #${sessionFilter}`}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Rekap &amp; Export Kehadiran
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Riwayat tersimpan terpisah per tanggal (YYYY-MM-DD) dan per sesi arsip.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportAttendanceToExcel({
                students: exportList,
                records: allRecordsFlat,
                selectedDate,
                sessionFilter,
                mode: 'harian',
                settings,
              })
            }
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>
              Export Harian{sessionFilter === 'all' ? ' (Semua Sesi)' : ` (Sesi #${sessionFilter})`}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              exportAttendanceToExcel({
                students: exportList,
                records: allRecordsFlat,
                selectedDate,
                mode: 'bulanan',
                settings,
              })
            }
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Bulanan (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Stored Dates Quick Strip */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-800">Riwayat Per Tanggal</p>
          <span className="text-[11px] text-slate-500">
            {dateSummaries.length} tanggal tersimpan
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {dateSummaries.map((item) => {
            const active = item.date === selectedDate;
            return (
              <button
                key={item.date}
                type="button"
                onClick={() => setSelectedDate(item.date)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                  active
                    ? 'bg-teal-700 text-white border-teal-700 font-semibold'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span className="font-mono">{item.date}</span>
                <span className={`text-[11px] ${active ? 'text-teal-100' : 'text-slate-500'}`}>
                  {item.count} data · {item.sessionCount} sesi
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">
            {sessionFilter === 'all' ? 'Total Baris' : 'Total Siswa'}
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpi.total}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-emerald-700">Hadir</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
            {kpi.hadir}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-amber-700">Terlambat</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-800 tabular-nums">
            {kpi.terlambat}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-blue-700">Sakit / Izin</p>
          <p className="mt-1 font-mono text-2xl font-bold text-blue-800 tabular-nums">
            {kpi.sakitIzin}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 col-span-2 sm:col-span-1">
          <p className="text-xs font-medium text-red-700">Belum Scan / Alfa</p>
          <p className="mt-1 font-mono text-2xl font-bold text-red-800 tabular-nums">
            {kpi.belumScan + kpi.alfa}
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full min-h-[42px] pl-10 pr-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </div>

          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="min-h-[42px] px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
          >
            {classOptions.map((cls) => (
              <option key={cls} value={cls}>
                {cls === 'Semua' ? 'Semua Kelas' : cls}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau NIS..."
              className="w-full min-h-[42px] pl-10 pr-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </div>
        </div>

        {/* Session selector bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Sesi:</span>
          <button
            type="button"
            onClick={() => setSessionFilter('all')}
            className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              sessionFilter === 'all'
                ? 'bg-teal-700 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            Semua Sesi ({dayRecords.length})
          </button>
          {availableSessions.map((ses) => (
            <button
              key={ses.sessionNumber}
              type="button"
              onClick={() => setSessionFilter(ses.sessionNumber)}
              className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                sessionFilter === ses.sessionNumber
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {ses.archived && <Archive className="w-3 h-3 shrink-0" />}
              <span>
                Sesi #{ses.sessionNumber} ({ses.archived ? 'Arsip' : 'Aktif'} · {ses.count})
              </span>
            </button>
          ))}
        </div>

        {/* Interactive status filter tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Attendance Table (Desktop) */}
      <div className="hidden md:block rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">NIS</th>
                <th className="py-3 px-4">Nama Siswa</th>
                <th className="py-3 px-4">Kelas</th>
                <th className="py-3 px-4">Sesi</th>
                <th className="py-3 px-4">Jam Scan</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Catatan / Sumber</th>
                <th className="py-3 px-4 text-right">Ubah Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Tidak ada data absensi untuk filter yang dipilih.
                  </td>
                </tr>
              ) : (
                filteredRows.map(({ rowKey, student, record, sessionNumber, isArchived, effectiveStatus }) => (
                  <tr key={rowKey} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                      {student.nis}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{student.name}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {student.className}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-mono font-semibold ${
                          isArchived ? 'text-slate-500' : 'text-teal-800'
                        }`}
                      >
                        Sesi #{sessionNumber}
                      </span>
                      {isArchived && (
                        <span className="ml-1.5 text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                          Arsip
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {record ? record.time : '-'}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={effectiveStatus} />
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 max-w-[220px] truncate">
                      {record?.note ||
                        (record?.source === 'qr'
                          ? 'Scan QR'
                          : record?.source === 'manual'
                            ? 'Input manual'
                            : record?.source === 'wali_kelas'
                              ? 'Wali kelas / BK'
                              : record?.source === 'sistem_alfa'
                                ? 'Ditandai Alfa'
                                : '-')}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          openEditStatus(student, effectiveStatus, sessionNumber, record?.note)
                        }
                        className="min-h-[34px] px-3 py-1 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Ubah
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Attendance Cards (Mobile) */}
      <div className="md:hidden space-y-2.5">
        {filteredRows.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white py-10 text-center text-sm text-slate-500">
            Tidak ada data absensi untuk filter yang dipilih.
          </div>
        ) : (
          filteredRows.map(({ rowKey, student, record, sessionNumber, isArchived, effectiveStatus }) => (
            <div
              key={rowKey}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{student.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    <span className="font-mono">{student.nis}</span> · {student.className} ·{' '}
                    <span className="font-mono">Sesi #{sessionNumber}</span>
                    {isArchived ? ' (Arsip)' : ''}
                    {record ? ` · ${record.time}` : ''}
                  </p>
                </div>
                <StatusBadge status={effectiveStatus} />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <p className="text-xs text-slate-500 truncate">
                  {record?.note || (record ? `Sumber: ${record.source}` : 'Belum ada catatan')}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    openEditStatus(student, effectiveStatus, sessionNumber, record?.note)
                  }
                  className="min-h-[38px] px-3 py-1 text-xs font-semibold text-teal-800 bg-teal-50 rounded-lg shrink-0 cursor-pointer"
                >
                  Ubah Status
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Modal: Ubah Status Manual */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Ubah Status Kehadiran</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                aria-label="Tutup dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <p className="text-sm font-bold text-slate-900">{editTarget.student.name}</p>
                <p className="text-xs text-slate-500">
                  {editTarget.student.className} · NIS{' '}
                  <span className="font-mono">{editTarget.student.nis}</span> · {selectedDate} · Sesi #
                  {editTarget.sessionNumber}
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">Pilih Status Baru</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alfa'] as AttendanceStatus[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setNextStatus(st)}
                        className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                          nextStatus === st
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {st}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan Wali Kelas / BK (opsional)
                </label>
                <textarea
                  rows={3}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Contoh: Surat dokter dari puskesmas, izin acara keluarga..."
                  className="w-full p-3 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveManualStatus()}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Status</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
