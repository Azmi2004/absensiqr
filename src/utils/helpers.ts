import * as XLSX from 'xlsx';
import type { AppSettings, AttendanceRecord, Student } from '../types';

/** Return YYYY-MM-DD in Asia/Jakarta (WIB) */
export function getTodayWIB(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/** Return HH:mm:ss in Asia/Jakarta (WIB) */
export function getTimeWIB(): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(new Date())
    .replace(/\./g, ':');
}

/** Format YYYY-MM-DD to readable Indonesian date */
export function formatDateIndo(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** Determine Hadir or Terlambat based on HH:mm limit */
export function determineCheckInStatus(timeHHmmss: string, limitHHmm: string): 'Hadir' | 'Terlambat' {
  const [h, m] = timeHHmmss.split(':').map(Number);
  const [lh, lm] = limitHHmm.split(':').map(Number);
  const currentMins = (h || 0) * 60 + (m || 0);
  const limitMins = (lh || 7) * 60 + (lm || 0);
  return currentMins <= limitMins ? 'Hadir' : 'Terlambat';
}

/** Encode student QR payload based on setting */
export function buildStudentQrPayload(student: Student, format: 'pipe' | 'json'): string {
  if (format === 'json') {
    return JSON.stringify({
      nis: student.nis,
      nama: student.name,
      kelas: student.className,
    });
  }
  return `${student.nis}|${student.name}`;
}

/** Parse scanned QR string: supports JSON, NIS|NAMA, or plain NIS */
export function parseQrPayload(raw: string): { nis: string; name?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const nis = String(obj.nis ?? obj.NIS ?? '').trim();
      const name = String(obj.nama ?? obj.name ?? obj.NAMA ?? '').trim();
      if (nis) return { nis, name: name || undefined };
    } catch {
      // fall through
    }
  }

  if (trimmed.includes('|')) {
    const [nisPart, namePart] = trimmed.split('|');
    const nis = nisPart.trim();
    if (nis) return { nis, name: namePart?.trim() || undefined };
  }

  return { nis: trimmed };
}

/** Calculate distance in meters between two lat/lng coordinates (Haversine) */
export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/** Subtle Web Audio beep feedback on QR scan */
export function playScanBeep(kind: 'success' | 'warning' | 'error'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1174, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.start();
      osc.stop(ctx.currentTime + 0.17);
    } else if (kind === 'warning') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.14, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.23);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
    }
  } catch {
    // ignore audio errors
  }
}

/** Export attendance recap to Excel (.xlsx) preserving session numbers and archived status */
export function exportAttendanceToExcel(params: {
  students: Student[];
  records: AttendanceRecord[];
  selectedDate: string;
  sessionFilter?: 'all' | number;
  mode: 'harian' | 'bulanan';
  settings: AppSettings;
}): void {
  const { students, records, selectedDate, sessionFilter = 'all', mode, settings } = params;
  const wb = XLSX.utils.book_new();

  if (mode === 'harian') {
    const dayRecords = records
      .filter((r) => r.date === selectedDate)
      .filter((r) => (sessionFilter === 'all' ? true : (r.sessionNumber ?? 1) === sessionFilter));

    if (sessionFilter === 'all') {
      // Include every session snapshot for the date + unscanned students for the active session
      const sessionRows = dayRecords
        .slice()
        .sort((a, b) => {
          const sa = a.sessionNumber ?? 1;
          const sb = b.sessionNumber ?? 1;
          if (sa !== sb) return sb - sa;
          return a.studentName.localeCompare(b.studentName);
        })
        .map((rec, idx) => ({
          No: idx + 1,
          Tanggal: rec.date,
          Sesi: `Sesi #${rec.sessionNumber ?? 1}`,
          'Status Sesi': rec.archived ? 'Arsip' : 'Aktif',
          NIS: rec.nis,
          'Nama Siswa': rec.studentName,
          Kelas: rec.className,
          Jurusan: rec.major,
          Status: rec.status,
          'Jam Scan': rec.time,
          Sumber: rec.source,
          'Nama Orang Tua': rec.parentName,
          Catatan: rec.note ?? '-',
        }));

      const wsSessions = XLSX.utils.json_to_sheet(
        sessionRows.length > 0
          ? sessionRows
          : [{ Info: `Belum ada catatan absensi pada ${selectedDate}` }]
      );
      wsSessions['!cols'] = [
        { wch: 5 },
        { wch: 12 },
        { wch: 10 },
        { wch: 12 },
        { wch: 12 },
        { wch: 26 },
        { wch: 12 },
        { wch: 10 },
        { wch: 12 },
        { wch: 10 },
        { wch: 12 },
        { wch: 22 },
        { wch: 26 },
      ];
      XLSX.utils.book_append_sheet(wb, wsSessions, `Harian ${selectedDate}`);
    } else {
      const recordMap = new Map<string, AttendanceRecord>();
      dayRecords.forEach((r) => recordMap.set(r.nis, r));

      const rows = students.map((s, idx) => {
        const rec = recordMap.get(s.nis);
        return {
          No: idx + 1,
          Tanggal: selectedDate,
          Sesi: `Sesi #${sessionFilter}`,
          'Status Sesi': rec ? (rec.archived ? 'Arsip' : 'Aktif') : '-',
          NIS: s.nis,
          'Nama Siswa': s.name,
          Kelas: s.className,
          Jurusan: s.major,
          Status: rec ? rec.status : 'Belum Scan',
          'Jam Scan': rec ? rec.time : '-',
          Sumber: rec ? rec.source : '-',
          'Nama Orang Tua': s.parentName,
          Catatan: rec?.note ?? '-',
        };
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!cols'] = [
        { wch: 5 },
        { wch: 12 },
        { wch: 10 },
        { wch: 12 },
        { wch: 12 },
        { wch: 26 },
        { wch: 12 },
        { wch: 10 },
        { wch: 12 },
        { wch: 10 },
        { wch: 12 },
        { wch: 22 },
        { wch: 26 },
      ];
      XLSX.utils.book_append_sheet(wb, ws, `Sesi ${sessionFilter} ${selectedDate}`);
    }

    const suffix = sessionFilter === 'all' ? 'SemuaSesi' : `Sesi${sessionFilter}`;
    XLSX.writeFile(
      wb,
      `AbsenQR_${settings.schoolName.replace(/\s+/g, '_')}_Harian_${selectedDate}_${suffix}.xlsx`
    );
  } else {
    const monthPrefix = selectedDate.slice(0, 7);
    const monthRecords = records.filter((r) => r.date.startsWith(monthPrefix));

    const summaryRows = students.map((s, idx) => {
      const studentRecs = monthRecords.filter((r) => r.nis === s.nis);
      const hadir = studentRecs.filter((r) => r.status === 'Hadir').length;
      const terlambat = studentRecs.filter((r) => r.status === 'Terlambat').length;
      const sakit = studentRecs.filter((r) => r.status === 'Sakit').length;
      const izin = studentRecs.filter((r) => r.status === 'Izin').length;
      const alfa = studentRecs.filter((r) => r.status === 'Alfa').length;
      const totalMasuk = hadir + terlambat;
      const totalHari = totalMasuk + sakit + izin + alfa;
      const pct = totalHari > 0 ? Math.round((totalMasuk / totalHari) * 100) : 0;

      return {
        No: idx + 1,
        Periode: monthPrefix,
        NIS: s.nis,
        'Nama Siswa': s.name,
        Kelas: s.className,
        Jurusan: s.major,
        Hadir: hadir,
        Terlambat: terlambat,
        Sakit: sakit,
        Izin: izin,
        Alfa: alfa,
        'Total Tercatat': totalHari,
        'Persentase Masuk (%)': pct,
      };
    });

    const detailRows = monthRecords
      .slice()
      .sort((a, b) =>
        `${a.date}_${String(a.sessionNumber ?? 1).padStart(3, '0')}_${a.time}`.localeCompare(
          `${b.date}_${String(b.sessionNumber ?? 1).padStart(3, '0')}_${b.time}`
        )
      )
      .map((r, idx) => ({
        No: idx + 1,
        Tanggal: r.date,
        Sesi: `Sesi #${r.sessionNumber ?? 1}`,
        'Status Sesi': r.archived ? 'Arsip' : 'Aktif',
        Jam: r.time,
        NIS: r.nis,
        'Nama Siswa': r.studentName,
        Kelas: r.className,
        Status: r.status,
        Sumber: r.source,
        Catatan: r.note ?? '-',
      }));

    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    const wsDetail = XLSX.utils.json_to_sheet(detailRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, `Rekap ${monthPrefix}`);
    XLSX.utils.book_append_sheet(wb, wsDetail, `Log Detail ${monthPrefix}`);
    XLSX.writeFile(wb, `AbsenQR_${settings.schoolName.replace(/\s+/g, '_')}_Bulanan_${monthPrefix}.xlsx`);
  }
}

/** Export a single student's full attendance history grouped by date & session */
export function exportStudentHistoryToExcel(params: {
  student: Student;
  records: AttendanceRecord[];
  settings: AppSettings;
}): void {
  const { student, records, settings } = params;
  const wb = XLSX.utils.book_new();
  const rows = records
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      const sa = a.sessionNumber ?? 1;
      const sb = b.sessionNumber ?? 1;
      if (sa !== sb) return sb - sa;
      return b.time.localeCompare(a.time);
    })
    .map((r, idx) => ({
      No: idx + 1,
      Tanggal: r.date,
      Sesi: `Sesi #${r.sessionNumber ?? 1}`,
      'Status Sesi': r.archived ? 'Arsip' : 'Aktif',
      Jam: r.time,
      Status: r.status,
      Sumber: r.source,
      Catatan: r.note ?? '-',
    }));

  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [{ Info: `Belum ada riwayat absensi untuk ${student.name} (${student.nis})` }]
  );
  ws['!cols'] = [
    { wch: 5 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, `Riwayat ${student.nis}`);
  XLSX.writeFile(
    wb,
    `AbsenQR_${student.nis}_${student.name.replace(/\s+/g, '_')}_Riwayat.xlsx`
  );
}

/** Parse CSV text for bulk student import (NIS, Nama, Kelas, Jurusan, Nama Orang Tua) */
export function parseStudentsCsv(csvText: string): Omit<Student, 'id' | 'createdAt'>[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const result: Omit<Student, 'id' | 'createdAt'>[] = [];
  const startIdx = /nis|nama/i.test(lines[0]) ? 1 : 0;

  for (let i = startIdx; i < lines.length; i++) {
    const delimiter = lines[i].includes(';') ? ';' : ',';
    const cols = lines[i].split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) continue;
    const [nis, name, className, major = '', parentName = ''] = cols;
    if (!nis || !name) continue;
    result.push({
      nis,
      name,
      className: className || 'X RPL 1',
      major: major || className.split(' ')[1] || 'RPL',
      parentName: parentName || `Orang Tua ${name}`,
    });
  }
  return result;
}
