import {
  CheckCircle2,
  Copy,
  Database,
  MapPin,
  RotateCcw,
  Save,
  ShieldCheck,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildSampleFirestoreRules,
  testFirebaseConnection,
} from '../services/firebaseService';
import type { AppSettings, FirebaseConfig } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface SettingsViewProps {
  settings: AppSettings;
  firebaseConfig: FirebaseConfig;
  firestoreConnected: boolean;
  isSyncing: boolean;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onSaveFirebaseConfig: (next: FirebaseConfig) => Promise<void>;
  onSetFirestoreConnected: (connected: boolean) => void;
  onPushDemoToFirestore: (cfg: FirebaseConfig) => Promise<void>;
  onResetTodayAttendance: () => void;
  onResetDemo: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}

export function SettingsView({
  settings,
  firebaseConfig,
  firestoreConnected,
  isSyncing,
  onSaveSettings,
  onSaveFirebaseConfig,
  onSetFirestoreConnected,
  onPushDemoToFirestore,
  onResetTodayAttendance,
  onResetDemo,
  onNotify,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [fbDraft, setFbDraft] = useState<FirebaseConfig>(firebaseConfig);
  const [testingFb, setTestingFb] = useState(false);
  const [fbTestResult, setFbTestResult] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [copiedRules, setCopiedRules] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetTodayOpen, setResetTodayOpen] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const sampleRules = useMemo(
    () => buildSampleFirestoreRules(fbDraft.collectionPrefix),
    [fbDraft.collectionPrefix]
  );

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      onNotify('error', 'GPS tidak didukung', 'Browser tidak menyediakan layanan lokasi.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDraft((prev) => ({
          ...prev,
          schoolLat: Number(pos.coords.latitude.toFixed(6)),
          schoolLng: Number(pos.coords.longitude.toFixed(6)),
        }));
        onNotify(
          'success',
          'Koordinat sekolah diperbarui',
          'Jangan lupa klik Simpan Pengaturan.'
        );
      },
      (err) => {
        onNotify('error', 'Gagal mengambil lokasi', err.message);
      }
    );
  };

  const handleTestFirebase = async () => {
    setTestingFb(true);
    setFbTestResult(null);
    try {
      const result = await testFirebaseConnection(fbDraft);
      setFbTestResult(result);
      if (result.ok) {
        onSetFirestoreConnected(true);
        onNotify('success', 'Koneksi Firebase berhasil', result.message);
      } else {
        onSetFirestoreConnected(false);
      }
    } finally {
      setTestingFb(false);
    }
  };

  const handleSaveFirebase = async () => {
    const next: FirebaseConfig = { ...fbDraft };
    await onSaveFirebaseConfig(next);
    if (next.enabled) {
      const res = await testFirebaseConnection(next);
      setFbTestResult(res);
      onSetFirestoreConnected(res.ok);
    } else {
      setFbTestResult(null);
    }
    onNotify('success', 'Konfigurasi Firebase disimpan ke localStorage');
  };

  const handleCopyRules = async () => {
    try {
      await navigator.clipboard.writeText(sampleRules);
      setCopiedRules(true);
      onNotify('info', 'firestore.rules disalin ke clipboard');
      setTimeout(() => setCopiedRules(false), 2000);
    } catch {
      onNotify('error', 'Gagal menyalin teks');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Pengaturan &amp; Koneksi Database
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Atur jam masuk sekolah, mode uji coba, radius GPS opsional, dan koneksi Firebase Firestore.
        </p>
      </div>

      {/* Section 1: Sekolah & Jam Absensi */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-base font-bold text-slate-900">Sekolah &amp; Jam Absensi</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Dipakai otomatis saat menentukan status Hadir atau Terlambat.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Sekolah
            </label>
            <input
              type="text"
              value={draft.schoolName}
              onChange={(e) => setDraft((p) => ({ ...p, schoolName: e.target.value }))}
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Batas Jam Hadir Tepat Waktu (WIB)
            </label>
            <input
              type="time"
              value={draft.checkInLimit}
              onChange={(e) => setDraft((p) => ({ ...p, checkInLimit: e.target.value }))}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Batas Akhir Absensi (WIB)
            </label>
            <input
              type="time"
              value={draft.lateGraceLimit}
              onChange={(e) => setDraft((p) => ({ ...p, lateGraceLimit: e.target.value }))}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Format Kode QR Generator
            </label>
            <select
              value={draft.qrFormat}
              onChange={(e) =>
                setDraft((p) => ({ ...p, qrFormat: e.target.value as 'pipe' | 'json' }))
              }
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            >
              <option value="pipe">Teks Sederhana (NIS|NAMA)</option>
              <option value="json">JSON ({'{"nis","nama","kelas"}'})</option>
            </select>
          </div>

          <div className="flex items-end">
            <label className="flex items-center gap-3 min-h-[42px] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.soundEnabled}
                onChange={(e) => setDraft((p) => ({ ...p, soundEnabled: e.target.checked }))}
                className="w-4 h-4 rounded accent-teal-700"
              />
              <span className="text-sm font-medium text-slate-700">
                Bunyi beep saat scan QR
              </span>
            </label>
          </div>

          <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.ignoreTimeLimit}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, ignoreTimeLimit: e.target.checked }))
                }
                className="w-4 h-4 mt-0.5 rounded accent-amber-600"
              />
              <div>
                <p className="text-sm font-semibold text-amber-950">
                  Mode Uji Coba (Abaikan Batas Jam Masuk)
                </p>
                <p className="text-xs text-amber-900 mt-0.5 leading-relaxed">
                  Saat aktif, hasil scan QR atau input manual tidak ditandai &ldquo;Terlambat&rdquo; dan otomatis berstatus <strong>Hadir</strong> (jam scan asli tetap disimpan di riwayat).
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Optional GPS Radius */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.gpsEnabled}
                onChange={(e) => setDraft((p) => ({ ...p, gpsEnabled: e.target.checked }))}
                className="w-4 h-4 rounded accent-teal-700"
              />
              <MapPin className="w-4 h-4 text-teal-700" />
              <span className="text-sm font-semibold text-slate-900">
                Aktifkan Validasi Radius GPS Sekolah (Opsional)
              </span>
            </label>
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              Ambil Koordinat Perangkat Ini
            </button>
          </div>

          {draft.gpsEnabled && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Latitude
                </label>
                <input
                  type="number"
                  step="any"
                  value={draft.schoolLat}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, schoolLat: Number(e.target.value) }))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Longitude
                </label>
                <input
                  type="number"
                  step="any"
                  value={draft.schoolLng}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, schoolLng: Number(e.target.value) }))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Radius Maksimal (meter)
                </label>
                <input
                  type="number"
                  min={20}
                  max={5000}
                  value={draft.gpsRadiusMeters}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, gpsRadiusMeters: Number(e.target.value) }))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={() => void onSaveSettings(draft)}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Pengaturan</span>
          </button>
        </div>
      </section>

      {/* Section 2: Firebase Firestore Connection */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-teal-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Koneksi Firebase Firestore
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Status saat ini:{' '}
                <strong className={firestoreConnected ? 'text-emerald-700' : 'text-slate-700'}>
                  {firestoreConnected
                    ? `Terhubung ke Firestore (${firebaseConfig.projectId})`
                    : 'Mode Demo Lokal (localStorage)'}
                </strong>
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={fbDraft.enabled}
              onChange={(e) => setFbDraft((p) => ({ ...p, enabled: e.target.checked }))}
              className="w-4 h-4 rounded accent-teal-700"
            />
            <span className="text-sm font-semibold text-slate-800">
              Aktifkan Sinkronisasi Firestore
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">apiKey</label>
            <input
              type="text"
              value={fbDraft.apiKey}
              onChange={(e) => setFbDraft((p) => ({ ...p, apiKey: e.target.value }))}
              placeholder="AIzaSy..."
              className="w-full min-h-[42px] px-3 py-2 text-xs font-mono rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">projectId</label>
            <input
              type="text"
              value={fbDraft.projectId}
              onChange={(e) => setFbDraft((p) => ({ ...p, projectId: e.target.value }))}
              placeholder="absenqr-smk-prod"
              className="w-full min-h-[42px] px-3 py-2 text-xs font-mono rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">appId</label>
            <input
              type="text"
              value={fbDraft.appId}
              onChange={(e) => setFbDraft((p) => ({ ...p, appId: e.target.value }))}
              placeholder="1:1234567890:web:abc123"
              className="w-full min-h-[42px] px-3 py-2 text-xs font-mono rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Prefix Nama Koleksi
            </label>
            <input
              type="text"
              value={fbDraft.collectionPrefix}
              onChange={(e) =>
                setFbDraft((p) => ({ ...p, collectionPrefix: e.target.value }))
              }
              placeholder="absenqr"
              className="w-full min-h-[42px] px-3 py-2 text-xs font-mono rounded-lg border border-slate-300"
            />
          </div>
        </div>

        {fbTestResult && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${
              fbTestResult.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {fbTestResult.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{fbTestResult.message}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={testingFb}
              onClick={() => void handleTestFirebase()}
              className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              {testingFb ? 'Menguji...' : 'Test Koneksi'}
            </button>
            {firestoreConnected && (
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => void onPushDemoToFirestore(fbDraft)}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <UploadCloud className="w-4 h-4" />
                <span>{isSyncing ? 'Mengunggah...' : 'Unggah Data Siswa Lokal'}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleSaveFirebase()}
            className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Konfigurasi</span>
          </button>
        </div>

        {/* Sample firestore.rules */}
        <div className="pt-4 border-t border-slate-100 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              <span>Contoh firestore.rules Dasar (Disarankan)</span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyRules()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedRules ? 'Disalin' : 'Salin Rules'}</span>
            </button>
          </div>
          <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
            {sampleRules}
          </pre>
        </div>
      </section>

      {/* Section 3: Reset Demo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Utilitas Pengujian &amp; Data Lokal</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Reset absen hari ini mengarsipkan sesi aktif ke batch bernomor agar riwayat tetap tersimpan dan scan dapat diulang, atau kosongkan seluruh data lokal di perangkat ini.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setResetTodayOpen(true)}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset Absen Hari Ini (Demo)</span>
          </button>
          <button
            type="button"
            onClick={() => setResetModalOpen(true)}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Kosongkan Data Lokal</span>
          </button>
        </div>
      </section>

      <ConfirmModal
        open={resetTodayOpen}
        title="Arsipkan Sesi Hari Ini (Demo)?"
        description="Catatan sesi aktif hari ini tidak akan dihapus permanen, melainkan diarsipkan ke riwayat bernomor (Sesi #1, Sesi #2, dst.) agar siswa bisa discan ulang di sesi baru. Seluruh riwayat tetap terlihat di menu Rekap dan Riwayat Siswa."
        confirmLabel="Arsipkan & Buka Sesi Baru"
        onCancel={() => setResetTodayOpen(false)}
        onConfirm={() => {
          onResetTodayAttendance();
          setResetTodayOpen(false);
        }}
      />

      <ConfirmModal
        open={resetModalOpen}
        title="Kosongkan Semua Data Lokal?"
        description="Seluruh data siswa, riwayat absensi, dan pengaturan pada perangkat ini akan dikosongkan dan dikembalikan ke awal."
        confirmLabel="Kosongkan Sekarang"
        destructive
        onCancel={() => setResetModalOpen(false)}
        onConfirm={() => {
          onResetDemo();
          setResetModalOpen(false);
        }}
      />
    </div>
  );
}
