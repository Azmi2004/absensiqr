import QRCode from 'qrcode';
import {
  Download,
  Edit2,
  FileSpreadsheet,
  History,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { MAJOR_OPTIONS } from '../data/seedData';
import type { AppSettings, AttendanceRecord, Student } from '../types';
import {
  buildStudentQrPayload,
  exportStudentHistoryToExcel,
  formatDateIndo,
  parseStudentsCsv,
} from '../utils/helpers';
import { ConfirmModal } from './ConfirmModal';
import { StatusBadge } from './StatusBadge';

interface StudentsViewProps {
  students: Student[];
  attendance: AttendanceRecord[];
  settings: AppSettings;
  onSaveStudent: (
    data: Omit<Student, 'id' | 'createdAt'>,
    existingId?: string
  ) => Promise<boolean>;
  onDeleteStudent: (studentId: string) => Promise<void>;
  onDeleteAllStudents: () => Promise<void>;
  onImportStudents: (
    rows: Omit<Student, 'id' | 'createdAt'>[]
  ) => Promise<{ added: number; skipped: number }>;
}

const SAMPLE_CSV = `NIS,Nama,Kelas,Jurusan,Nama Orang Tua
2406001,Raka Pratama,X RPL 2,RPL,Bapak Andi Pratama
2406002,Salsa Bila Putri,X RPL 2,RPL,Ibu Rini Wulandari
2406003,Yusuf Maulana,X TKJ 1,TKJ,Bapak Hasanudin`;

function QrPreviewImage({
  student,
  format,
  size = 180,
}: {
  student: Student;
  format: 'pipe' | 'json';
  size?: number;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    const payload = buildStudentQrPayload(student, format);
    QRCode.toDataURL(payload, {
      width: size * 2,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [student, format, size]);

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-lg bg-slate-100 text-slate-400"
        style={{ width: size, height: size }}
      >
        <QrCode className="w-8 h-8" />
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`QR Code ${student.name} (${student.nis})`}
      width={size}
      height={size}
      className="rounded-lg border border-slate-200 bg-white"
    />
  );
}

export function StudentsView({
  students,
  attendance,
  settings,
  onSaveStudent,
  onDeleteStudent,
  onDeleteAllStudents,
  onImportStudents,
}: StudentsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState('Semua');

  // CRUD Modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [formState, setFormState] = useState({
    nis: '',
    name: '',
    className: '',
    major: 'RPL',
    parentName: '',
  });
  const [formError, setFormError] = useState<string | null>(null);

  // QR Modal state
  const [qrStudent, setQrStudent] = useState<Student | null>(null);
  const [printAllMode, setPrintAllMode] = useState(false);

  // Per-student attendance history modal
  const [historyStudent, setHistoryStudent] = useState<Student | null>(null);

  const studentHistoryGroups = useMemo(() => {
    if (!historyStudent) return [];
    const recs = attendance.filter((r) => r.nis === historyStudent.nis);
    const map = new Map<string, AttendanceRecord[]>();
    for (const r of recs) {
      const list = map.get(r.date) ?? [];
      list.push(r);
      map.set(r.date, list);
    }
    return Array.from(map.entries())
      .sort(([da], [db]) => db.localeCompare(da))
      .map(([date, list]) => ({
        date,
        records: list.sort((a, b) => {
          const sa = a.sessionNumber ?? 1;
          const sb = b.sessionNumber ?? 1;
          if (sa !== sb) return sb - sa;
          return b.time.localeCompare(a.time);
        }),
      }));
  }, [historyStudent, attendance]);

  const studentHistoryAll = useMemo(
    () => (historyStudent ? attendance.filter((r) => r.nis === historyStudent.nis) : []),
    [historyStudent, attendance]
  );

  const attendanceCountByNis = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of attendance) {
      map.set(r.nis, (map.get(r.nis) ?? 0) + 1);
    }
    return map;
  }, [attendance]);

  // Import Modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);

  const classOptions = useMemo(() => {
    const set = new Set(students.map((s) => s.className));
    return ['Semua', ...Array.from(set).sort()];
  }, [students]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (selectedClass !== 'Semua' && s.className !== selectedClass) return false;
      if (!q) return true;
      return (
        s.nis.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.parentName.toLowerCase().includes(q)
      );
    });
  }, [students, searchQuery, selectedClass]);

  const openAddModal = () => {
    setEditingStudent(null);
    setFormState({
      nis: '',
      name: '',
      className: selectedClass !== 'Semua' ? selectedClass : 'XI RPL 1',
      major: 'RPL',
      parentName: '',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (s: Student) => {
    setEditingStudent(s);
    setFormState({
      nis: s.nis,
      name: s.name,
      className: s.className,
      major: s.major,
      parentName: s.parentName,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.nis.trim() || !formState.name.trim() || !formState.className.trim()) {
      setFormError('NIS, Nama Siswa, dan Kelas wajib diisi.');
      return;
    }

    const ok = await onSaveStudent(
      {
        nis: formState.nis.trim(),
        name: formState.name.trim(),
        className: formState.className.trim(),
        major: formState.major.trim(),
        parentName: formState.parentName.trim() || `Orang Tua ${formState.name.trim()}`,
      },
      editingStudent?.id
    );
    if (ok) {
      setFormOpen(false);
    }
  };

  const handleDownloadQrPng = async (student: Student) => {
    const payload = buildStudentQrPayload(student, settings.qrFormat);
    const canvas = document.createElement('canvas');
    const width = 480;
    const height = 600;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#0f766e';
    ctx.fillRect(0, 0, width, 96);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(settings.schoolName, width / 2, 44);
    ctx.font = '500 14px system-ui, sans-serif';
    ctx.fillStyle = '#ccfbf1';
    ctx.fillText('KARTU ABSENSI QR SISWA', width / 2, 70);

    const qrCanvas = document.createElement('canvas');
    await QRCode.toCanvas(qrCanvas, payload, {
      width: 300,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    ctx.drawImage(qrCanvas, (width - 300) / 2, 126);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(student.name, width / 2, 470);
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillStyle = '#334155';
    ctx.fillText(`${student.className} · ${student.major}`, width / 2, 502);
    ctx.font = '600 18px ui-monospace, monospace';
    ctx.fillStyle = '#0f766e';
    ctx.fillText(`NIS: ${student.nis}`, width / 2, 538);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, width - 2, height - 2);

    const link = document.createElement('a');
    link.download = `QR_${student.nis}_${student.name.replace(/\s+/g, '_')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleImportSubmit = async () => {
    setImportError(null);
    const trimmed = importText.trim();
    if (!trimmed) {
      setImportError('Tempel data CSV atau JSON terlebih dahulu.');
      return;
    }

    let rows: Omit<Student, 'id' | 'createdAt'>[] = [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as Array<Record<string, unknown>>;
        rows = parsed
          .map((item) => ({
            nis: String(item.nis ?? item.NIS ?? '').trim(),
            name: String(item.name ?? item.nama ?? item.Nama ?? '').trim(),
            className: String(item.className ?? item.kelas ?? item.Kelas ?? 'X RPL 1').trim(),
            major: String(item.major ?? item.jurusan ?? item.Jurusan ?? 'RPL').trim(),
            parentName: String(
              item.parentName ?? item.nama_ortu ?? item['Nama Orang Tua'] ?? ''
            ).trim(),
          }))
          .filter((r) => r.nis && r.name);
      } catch {
        setImportError('Format JSON tidak valid. Pastikan berupa array objek [...].');
        return;
      }
    } else {
      rows = parseStudentsCsv(trimmed);
    }

    if (rows.length === 0) {
      setImportError('Tidak ada baris siswa yang valid ditemukan.');
      return;
    }

    await onImportStudents(rows);
    setImportText('');
    setImportOpen(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  const handlePrintSheet = () => {
    setPrintAllMode(true);
    setTimeout(() => {
      window.print();
    }, 250);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="no-print flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Data Siswa &amp; QR Code
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {students.length} siswa terdaftar · format kode QR:{' '}
            <span className="font-mono font-medium text-slate-800">
              {settings.qrFormat === 'pipe' ? 'NIS|NAMA' : '{"nis","nama"}'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {students.length > 0 && (
            <button
              type="button"
              onClick={() => setDeleteAllOpen(true)}
              className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Hapus Semua</span>
            </button>
          )}
          <button
            type="button"
            onClick={handlePrintSheet}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>Cetak Kartu</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setImportOpen(true);
            }}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>Import CSV/JSON</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Tambah Siswa</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari NIS, nama siswa, kelas, atau nama orang tua..."
            className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
          />
        </div>
        <select
          value={selectedClass}
          onChange={(e) => setSelectedClass(e.target.value)}
          className="min-h-[44px] px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 sm:w-48"
        >
          {classOptions.map((cls) => (
            <option key={cls} value={cls}>
              {cls === 'Semua' ? 'Semua Kelas' : cls}
            </option>
          ))}
        </select>
      </div>

      {/* Desktop Table */}
      <div className="no-print hidden md:block rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">NIS</th>
                <th className="py-3 px-4">Nama Siswa</th>
                <th className="py-3 px-4">Kelas / Jurusan</th>
                <th className="py-3 px-4">Nama Orang Tua</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Tidak ada siswa yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                      {s.nis}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{s.name}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {s.className} · {s.major}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{s.parentName}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setHistoryStudent(s)}
                          className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                          title="Lihat riwayat absensi per tanggal"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Riwayat ({attendanceCountByNis.get(s.nis) ?? 0})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrStudent(s)}
                          className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                          title="Lihat & unduh QR"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                          title="Edit siswa"
                          aria-label={`Edit ${s.name}`}
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="p-2 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                          title="Hapus siswa"
                          aria-label={`Hapus ${s.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards List */}
      <div className="no-print md:hidden space-y-2.5">
        {filteredStudents.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white py-10 text-center text-sm text-slate-500">
            Tidak ada siswa yang sesuai dengan filter.
          </div>
        ) : (
          filteredStudents.map((s) => (
            <div
              key={s.id}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{s.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    <span className="font-mono font-medium">{s.nis}</span> · {s.className} ·{' '}
                    {s.major}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQrStudent(s)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 rounded-lg shrink-0 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  <span>QR</span>
                </button>
              </div>
              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
                <span className="truncate font-medium">{s.parentName}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setHistoryStudent(s)}
                    className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 rounded-md cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>{attendanceCountByNis.get(s.nis) ?? 0}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(s)}
                    className="p-2 text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
                    aria-label={`Edit ${s.name}`}
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(s)}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                    aria-label={`Hapus ${s.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Printable Grid */}
      {printAllMode && (
        <div className="hidden print-only">
          <div className="mb-4 text-center">
            <h2 className="text-lg font-bold text-slate-900">{settings.schoolName}</h2>
            <p className="text-xs text-slate-600">
              Kartu QR Absensi Siswa · Kelas: {selectedClass}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-4">
            {filteredStudents.map((s) => (
              <div
                key={s.id}
                className="print-card border border-slate-300 rounded-lg p-3 flex flex-col items-center text-center"
              >
                <p className="text-[10px] font-semibold text-teal-800 uppercase tracking-wide">
                  {settings.schoolName}
                </p>
                <div className="my-2">
                  <QrPreviewImage student={s} format={settings.qrFormat} size={110} />
                </div>
                <p className="text-xs font-bold text-slate-900 leading-tight">{s.name}</p>
                <p className="text-[11px] text-slate-600 mt-0.5">{s.className}</p>
                <p className="font-mono text-[11px] font-semibold text-teal-800 mt-0.5">
                  {s.nis}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Tambah / Edit Siswa */}
      {formOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                aria-label="Tutup form"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleFormSubmit(e)} className="p-6 space-y-4">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    NIS *
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.nis}
                    onChange={(e) => setFormState((p) => ({ ...p, nis: e.target.value }))}
                    placeholder="2401005"
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jurusan
                  </label>
                  <select
                    value={formState.major}
                    onChange={(e) => setFormState((p) => ({ ...p, major: e.target.value }))}
                    className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  >
                    {MAJOR_OPTIONS.map((m) => {
                      const code = m.split(' ')[0];
                      return (
                        <option key={code} value={code}>
                          {m}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Lengkap Siswa *
                </label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Contoh: Bima Sakti Pratama"
                  className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kelas *
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.className}
                    onChange={(e) => setFormState((p) => ({ ...p, className: e.target.value }))}
                    placeholder="XI RPL 1"
                    className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Orang Tua / Wali
                  </label>
                  <input
                    type="text"
                    value={formState.parentName}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, parentName: e.target.value }))
                    }
                    placeholder="Contoh: Bapak Budi Santoso"
                    className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Simpan Data
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Kartu QR Code Siswa */}
      {qrStudent && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="no-print px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Kartu QR Siswa</h3>
              <button
                type="button"
                onClick={() => setQrStudent(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                aria-label="Tutup kartu QR"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 flex flex-col items-center text-center">
              <div className="w-full rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="bg-teal-700 px-4 py-3 text-white">
                  <p className="text-xs font-semibold tracking-wide">{settings.schoolName}</p>
                  <p className="text-[11px] text-teal-100 mt-0.5">Kartu Absensi QR</p>
                </div>
                <div className="p-5 flex flex-col items-center">
                  <QrPreviewImage student={qrStudent} format={settings.qrFormat} size={184} />
                  <p className="mt-4 text-base font-bold text-slate-900">{qrStudent.name}</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {qrStudent.className} · {qrStudent.major}
                  </p>
                  <p className="mt-1.5 font-mono text-sm font-semibold text-teal-800">
                    NIS: {qrStudent.nis}
                  </p>
                </div>
              </div>

              <div className="no-print mt-5 w-full grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleDownloadQrPng(qrStudent)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintAllMode(false);
                    window.print();
                  }}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Import CSV / JSON */}
      {importOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Import Massal Siswa</h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                aria-label="Tutup dialog import"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Unggah file <strong>.csv</strong> atau <strong>.json</strong>, atau tempel daftar dengan urutan kolom:{' '}
                <span className="font-mono text-slate-800">
                  NIS, Nama, Kelas, Jurusan, Nama Orang Tua
                </span>
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[38px] inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Pilih File CSV/JSON</span>
                  <input
                    type="file"
                    accept=".csv,.json,.txt"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setImportText(SAMPLE_CSV)}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer"
                >
                  Muat Contoh CSV
                </button>
              </div>

              <textarea
                rows={7}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={SAMPLE_CSV}
                className="w-full p-3 text-xs font-mono rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />

              {importError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {importError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportSubmit()}
                  className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  Import Sekarang
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Riwayat Absensi per Siswa (per Tanggal & Sesi) */}
      {historyStudent && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  Riwayat Absensi — {historyStudent.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  <span className="font-mono">{historyStudent.nis}</span> · {historyStudent.className}{' '}
                  · {studentHistoryAll.length} catatan di {studentHistoryGroups.length} tanggal
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryStudent(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer shrink-0"
                aria-label="Tutup riwayat siswa"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {studentHistoryGroups.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Belum ada catatan absensi untuk siswa ini.
                </div>
              ) : (
                studentHistoryGroups.map((group) => (
                  <div
                    key={group.date}
                    className="rounded-xl border border-slate-200 overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        <span className="font-mono">{group.date}</span> · {formatDateIndo(group.date)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {group.records.length} sesi tercatat
                      </span>
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {group.records.map((rec) => (
                        <li
                          key={rec.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-slate-800">
                                Sesi #{rec.sessionNumber ?? 1}
                              </span>
                              {rec.archived && (
                                <span className="text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                  Arsip
                                </span>
                              )}
                              <span className="font-mono text-slate-600">{rec.time} WIB</span>
                            </div>
                            <p className="text-slate-500 truncate">
                              {rec.note || `Sumber: ${rec.source}`}
                            </p>
                          </div>
                          <StatusBadge status={rec.status} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() =>
                  exportStudentHistoryToExcel({
                    student: historyStudent,
                    records: studentHistoryAll,
                    settings,
                  })
                }
                disabled={studentHistoryAll.length === 0}
                className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Export Riwayat (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryStudent(null)}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete All */}
      <ConfirmModal
        open={deleteAllOpen}
        title={`Hapus Semua Data Siswa (${students.length})?`}
        description="Seluruh data siswa aktif akan dihapus. Riwayat absensi lama tetap tersimpan aman di menu Rekap."
        confirmLabel="Hapus Semua Siswa"
        destructive
        onCancel={() => setDeleteAllOpen(false)}
        onConfirm={() => {
          void onDeleteAllStudents();
          setDeleteAllOpen(false);
        }}
      />

      {/* Confirm Delete */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Siswa?"
        description={`Siswa "${deleteTarget?.name ?? ''}" (NIS ${deleteTarget?.nis ?? ''}) akan dihapus dari daftar aktif. Riwayat absensi lama tetap tersimpan.`}
        confirmLabel="Hapus"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void onDeleteStudent(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
