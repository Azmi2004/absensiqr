import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Keyboard,
  MapPin,
  QrCode,
  RotateCcw,
  Search,
  UserX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  AttendanceByDate,
  ScanOutcome,
  SessionNumbersByDate,
  Student,
} from '../types';
import {
  formatDateIndo,
  getTimeWIB,
  getTodayWIB,
  haversineDistanceMeters,
} from '../utils/helpers';
import { ConfirmModal } from './ConfirmModal';
import { StatusBadge } from './StatusBadge';

interface ScannerViewProps {
  students: Student[];
  attendanceByDate: AttendanceByDate;
  sessionNumbers: SessionNumbersByDate;
  settings: AppSettings;
  onScan: (
    rawInput: string,
    source: 'qr' | 'manual',
    gpsDistanceMeters?: number | null
  ) => Promise<ScanOutcome>;
  onToggleIgnoreTimeLimit: (enabled: boolean) => void;
  onResetTodayAttendance: () => void;
}

export function ScannerView({
  students,
  attendanceByDate,
  sessionNumbers,
  settings,
  onScan,
  onToggleIgnoreTimeLimit,
  onResetTodayAttendance,
}: ScannerViewProps) {
  const [clockWib, setClockWib] = useState(getTimeWIB());
  const todayStr = getTodayWIB();

  // Camera scanner state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isStartingCam, setIsStartingCam] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastDecodedRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });

  // Manual NIS input
  const [manualInput, setManualInput] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Instant confirmation card state
  const [lastOutcome, setLastOutcome] = useState<ScanOutcome | null>(null);
  const [resetTodayModalOpen, setResetTodayModalOpen] = useState(false);

  // GPS check state
  const [gpsStatus, setGpsStatus] = useState<{
    checking: boolean;
    distanceMeters: number | null;
    error: string | null;
  }>({ checking: false, distanceMeters: null, error: null });

  // Live WIB clock
  useEffect(() => {
    const id = window.setInterval(() => {
      setClockWib(getTimeWIB());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Active session & records for today (archived sessions stay safely in history)
  const activeSession = sessionNumbers[todayStr] ?? 1;
  const allTodayRecords = useMemo(
    () => attendanceByDate[todayStr] ?? [],
    [attendanceByDate, todayStr]
  );
  const todayRecords = useMemo(
    () =>
      allTodayRecords
        .filter((r) => !r.archived && (r.sessionNumber ?? 1) === activeSession)
        .sort((a, b) => b.timestamp - a.timestamp),
    [allTodayRecords, activeSession]
  );
  const archivedTodayCount = useMemo(
    () => allTodayRecords.filter((r) => r.archived).length,
    [allTodayRecords]
  );

  const stats = useMemo(() => {
    const hadir = todayRecords.filter((r) => r.status === 'Hadir').length;
    const terlambat = todayRecords.filter((r) => r.status === 'Terlambat').length;
    const sakitIzin = todayRecords.filter((r) => r.status === 'Sakit' || r.status === 'Izin').length;
    const scannedSet = new Set(todayRecords.map((r) => r.nis));
    const belumScan = students.filter((s) => !scannedSet.has(s.nis)).length;
    return { total: students.length, hadir, terlambat, sakitIzin, belumScan };
  }, [todayRecords, students]);

  const unscannedSamples = useMemo(() => {
    const scannedSet = new Set(todayRecords.map((r) => r.nis));
    return students.filter((s) => !scannedSet.has(s.nis)).slice(0, 3);
  }, [todayRecords, students]);

  const filteredSuggestions = useMemo(() => {
    const q = manualInput.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter(
        (s) =>
          s.nis.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [manualInput, students]);

  const verifyGpsIfNeeded = useCallback(async (): Promise<{
    allowed: boolean;
    distanceMeters: number | null;
    error?: string;
  }> => {
    if (!settings.gpsEnabled) {
      return { allowed: true, distanceMeters: null };
    }
    if (!navigator.geolocation) {
      return {
        allowed: false,
        distanceMeters: null,
        error: 'Perangkat tidak mendukung GPS/Geolocation.',
      };
    }

    setGpsStatus((prev) => ({ ...prev, checking: true, error: null }));
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const dist = haversineDistanceMeters(
            pos.coords.latitude,
            pos.coords.longitude,
            settings.schoolLat,
            settings.schoolLng
          );
          const allowed = dist <= settings.gpsRadiusMeters;
          setGpsStatus({
            checking: false,
            distanceMeters: dist,
            error: allowed
              ? null
              : `Di luar radius sekolah (${dist} m > batas ${settings.gpsRadiusMeters} m).`,
          });
          resolve({
            allowed,
            distanceMeters: dist,
            error: allowed
              ? undefined
              : `Posisi Anda ${dist} m dari titik sekolah (maksimal ${settings.gpsRadiusMeters} m).`,
          });
        },
        (err) => {
          const message = `Gagal mengambil lokasi GPS: ${err.message}`;
          setGpsStatus({ checking: false, distanceMeters: null, error: message });
          resolve({ allowed: false, distanceMeters: null, error: message });
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });
  }, [settings.gpsEnabled, settings.schoolLat, settings.schoolLng, settings.gpsRadiusMeters]);

  const handleProcessInput = useCallback(
    async (raw: string, source: 'qr' | 'manual') => {
      const gpsCheck = await verifyGpsIfNeeded();
      if (!gpsCheck.allowed) {
        setLastOutcome({
          type: 'gps_error',
          message: gpsCheck.error ?? 'Lokasi di luar radius sekolah.',
          distanceMeters: gpsCheck.distanceMeters ?? undefined,
        });
        return;
      }

      const outcome = await onScan(raw, source, gpsCheck.distanceMeters);
      setLastOutcome(outcome);
    },
    [onScan, verifyGpsIfNeeded]
  );

  // Stop camera helper
  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // ignore cleanup error
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setIsStartingCam(true);
    try {
      await stopCamera();
      const instance = new Html5Qrcode('absen-qr-reader');
      scannerRef.current = instance;

      await instance.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.333,
        },
        (decodedText) => {
          const now = Date.now();
          // Throttle identical QR reads within 3.5 seconds
          if (
            decodedText === lastDecodedRef.current.text &&
            now - lastDecodedRef.current.time < 3500
          ) {
            return;
          }
          lastDecodedRef.current = { text: decodedText, time: now };
          void handleProcessInput(decodedText, 'qr');
        },
        () => {
          // ignore per-frame decode misses
        }
      );
      setCameraActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCameraError(
        msg.includes('NotAllowedError') || msg.includes('Permission')
          ? 'Izin kamera ditolak. Aktifkan izin kamera pada browser atau gunakan input NIS manual di bawah.'
          : 'Kamera tidak tersedia di perangkat ini. Gunakan input NIS manual atau tombol simulasi cepat.'
      );
      setCameraActive(false);
    } finally {
      setIsStartingCam(false);
    }
  }, [handleProcessInput, stopCamera]);

  // Cleanup camera on unmount
  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = manualInput.trim();
    if (!val) return;
    setShowSuggestions(false);
    await handleProcessInput(val, 'manual');
    setManualInput('');
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-teal-700">
            {formatDateIndo(todayStr)} · Sesi #{activeSession}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Scanner QR Absensi
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Batas hadir tepat waktu pukul{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {settings.checkInLimit} WIB
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            Format QR: {settings.qrFormat === 'pipe' ? 'NIS|NAMA' : 'JSON'} atau input NIS manual
          </p>
        </div>

        <div className="text-left sm:text-right">
          <div className="text-xs text-slate-500">Jam WIB Sekarang</div>
          <div className="font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {clockWib}
          </div>
        </div>
      </div>

      {/* Testing Mode Controls Bar */}
      <div
        className={`rounded-xl border px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
          settings.ignoreTimeLimit
            ? 'bg-amber-50 border-amber-300 text-amber-950'
            : 'bg-white border-slate-200 text-slate-800'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertTriangle
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              settings.ignoreTimeLimit ? 'text-amber-700' : 'text-slate-400'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs font-bold leading-snug">
              {settings.ignoreTimeLimit
                ? 'Mode Uji Coba Aktif — Batas Jam Masuk Dinonaktifkan Sementara'
                : 'Mode Normal — Validasi Batas Jam Masuk Aktif'}
            </p>
            <p
              className={`text-xs mt-0.5 leading-relaxed ${
                settings.ignoreTimeLimit ? 'text-amber-900' : 'text-slate-500'
              }`}
            >
              {settings.ignoreTimeLimit
                ? 'Scan QR maupun input manual otomatis tercatat sebagai Hadir (jam scan asli tetap disimpan di riwayat).'
                : `Scan setelah pukul ${settings.checkInLimit} WIB otomatis ditandai sebagai Terlambat.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="min-h-[38px] inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-white border-slate-300 text-xs font-semibold text-slate-800 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={settings.ignoreTimeLimit}
              onChange={(e) => onToggleIgnoreTimeLimit(e.target.checked)}
              className="w-4 h-4 rounded accent-amber-600"
            />
            <span>Abaikan Batas Jam</span>
          </label>

          <button
            type="button"
            onClick={() => setResetTodayModalOpen(true)}
            disabled={todayRecords.length === 0}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Reset Absen Hari Ini (Demo)</span>
          </button>
        </div>
      </div>

      {/* Compact Horizontal KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Total Siswa</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-emerald-700">Hadir Tepat Waktu</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
            {stats.hadir}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-amber-700">Terlambat</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-800 tabular-nums">
            {stats.terlambat}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500">Belum Scan</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {stats.belumScan}
          </p>
        </div>
      </div>

      {/* Main 2-column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Camera Scanner + Manual Input */}
        <div className="lg:col-span-7 space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <QrCode className="w-5 h-5 text-teal-700 shrink-0" />
                <h2 className="text-base font-bold text-slate-900 truncate">
                  Kamera Pemindai QR
                </h2>
              </div>

              <button
                type="button"
                onClick={cameraActive ? () => void stopCamera() : () => void startCamera()}
                disabled={isStartingCam}
                className={`min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 ${
                  cameraActive
                    ? 'bg-slate-900 text-white hover:bg-slate-800'
                    : 'bg-teal-700 text-white hover:bg-teal-800'
                }`}
              >
                {cameraActive ? (
                  <>
                    <CameraOff className="w-4 h-4 shrink-0" />
                    <span>Matikan Kamera</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>{isStartingCam ? 'Membuka...' : 'Aktifkan Kamera'}</span>
                  </>
                )}
              </button>
            </div>

            {/* Scanner Viewport */}
            <div className="relative overflow-hidden rounded-xl bg-slate-900 min-h-[260px] sm:min-h-[300px] flex items-center justify-center">
              <div id="absen-qr-reader" className={cameraActive ? 'w-full' : 'hidden'} />

              {!cameraActive && (
                <div className="flex flex-col items-center justify-center text-center p-6 max-w-sm">
                  <div className="w-16 h-16 rounded-2xl bg-slate-800 text-teal-400 flex items-center justify-center mb-4">
                    <QrCode className="w-8 h-8" />
                  </div>
                  <p className="text-sm font-semibold text-white">
                    {cameraError ? 'Kamera Belum Aktif' : 'Siap Memindai Kartu QR Siswa'}
                  </p>
                  <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                    {cameraError ||
                      'Tekan "Aktifkan Kamera" untuk memindai QR Code siswa secara otomatis menggunakan kamera belakang HP atau webcam.'}
                  </p>
                </div>
              )}

              {cameraActive && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-52 h-52 sm:w-56 sm:h-56 rounded-2xl border-2 border-teal-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.32)]" />
                </div>
              )}
            </div>

            {/* GPS validation notice if enabled */}
            {settings.gpsEnabled && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-3 border-t border-slate-100">
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>
                    Validasi GPS aktif (radius {settings.gpsRadiusMeters} m dari sekolah)
                    {gpsStatus.distanceMeters !== null && (
                      <>
                        {' · '}Jarak terakhir:{' '}
                        <strong className="font-mono">{gpsStatus.distanceMeters} m</strong>
                      </>
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void verifyGpsIfNeeded()}
                  disabled={gpsStatus.checking}
                  className="text-teal-700 font-semibold hover:underline cursor-pointer"
                >
                  {gpsStatus.checking ? 'Memeriksa...' : 'Cek Lokasi'}
                </button>
              </div>
            )}

            {/* Divider */}
            <div className="my-5 border-t border-slate-100" />

            {/* Manual NIS Fallback Form */}
            <form onSubmit={(e) => void handleManualSubmit(e)} className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Keyboard className="w-4 h-4 text-slate-500" />
                <label htmlFor="manual-nis-input">Input Manual NIS / Cari Nama Siswa</label>
              </div>

              <div className="relative flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="manual-nis-input"
                    type="text"
                    value={manualInput}
                    onChange={(e) => {
                      setManualInput(e.target.value);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    placeholder="Ketik NIS (mis. 2401004) atau nama siswa..."
                    autoComplete="off"
                    className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />

                  {showSuggestions && filteredSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden">
                      {filteredSuggestions.map((s) => {
                        const already = todayRecords.some((r) => r.nis === s.nis);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              setShowSuggestions(false);
                              setManualInput('');
                              void handleProcessInput(s.nis, 'manual');
                            }}
                            className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-3 border-b last:border-b-0 border-slate-100 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {s.name}
                              </p>
                              <p className="text-xs text-slate-500">
                                <span className="font-mono">{s.nis}</span> · {s.className}
                              </p>
                            </div>
                            <span className="text-xs font-medium text-teal-700 shrink-0">
                              {already ? 'Sudah absen' : 'Absen'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Catat Absen
                </button>
              </div>
            </form>

            {/* Quick demo scan buttons */}
            {unscannedSamples.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <p className="text-xs font-medium text-slate-500 mb-2">
                  Coba cepat simulasi scan siswa belum absen:
                </p>
                <div className="flex flex-wrap gap-2">
                  {unscannedSamples.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => void handleProcessInput(`${s.nis}|${s.name}`, 'qr')}
                      className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-teal-50 hover:text-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {s.nis} · {s.name.split(' ')[0]} ({s.className})
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right: Instant Confirmation Card + Recent Activity */}
        <div className="lg:col-span-5 space-y-5">
          {/* Instant Confirmation Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-3">
              Konfirmasi Scan Terakhir
            </h2>

            {!lastOutcome && (
              <div className="py-8 text-center">
                <p className="text-sm font-medium text-slate-600">
                  Belum ada hasil scan pada sesi ini
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Arahkan QR Code siswa ke kamera atau ketik NIS untuk melihat konfirmasi kehadiran instan.
                </p>
              </div>
            )}

            {lastOutcome?.type === 'success' && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-lg font-bold text-slate-900 leading-tight">
                      {lastOutcome.student.name}
                    </p>
                    <p className="text-sm text-slate-600 mt-0.5">
                      {lastOutcome.student.className} ·{' '}
                      <span className="font-mono">{lastOutcome.student.nis}</span>
                    </p>
                  </div>
                  <StatusBadge status={lastOutcome.record.status} size="md" />
                </div>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-3 border-t border-slate-100 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Jam Scan</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {lastOutcome.record.time} WIB
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Metode</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">
                      {lastOutcome.record.source === 'qr' ? 'Scan QR' : 'Input Manual'}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-slate-500">Orang Tua / Wali</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">
                      {lastOutcome.student.parentName}
                    </dd>
                  </div>
                </dl>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Kehadiran berhasil dicatat.</span>
                </div>
              </div>
            )}

            {lastOutcome?.type === 'duplicate' && (
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-amber-900">
                      Duplikat Scan Ditolak
                    </p>
                    <p className="text-sm text-slate-700 mt-0.5">
                      <strong>{lastOutcome.student.name}</strong> ({lastOutcome.student.className})
                      sudah tercatat absen hari ini.
                    </p>
                  </div>
                </div>
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Jam tercatat:{' '}
                    <strong className="font-mono text-slate-900">
                      {lastOutcome.existingRecord.time} WIB
                    </strong>
                  </span>
                  <StatusBadge status={lastOutcome.existingRecord.status} />
                </div>
              </div>
            )}

            {lastOutcome?.type === 'not_found' && (
              <div className="flex items-start gap-3">
                <UserX className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-red-900">NIS Tidak Terdaftar</p>
                  <p className="text-xs text-slate-600 mt-1">
                    Kode terbaca: <span className="font-mono">{lastOutcome.rawValue}</span>. Pastikan siswa sudah ditambahkan di menu Data Siswa.
                  </p>
                </div>
              </div>
            )}

            {lastOutcome?.type === 'gps_error' && (
              <div className="flex items-start gap-3">
                <MapPin className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-red-900">Validasi GPS Gagal</p>
                  <p className="text-xs text-slate-600 mt-1">{lastOutcome.message}</p>
                </div>
              </div>
            )}
          </section>

          {/* Recent Today's Scans */}
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Riwayat Sesi #{activeSession} (Aktif)
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {todayRecords.length} tercatat
              </span>
            </div>

            {todayRecords.length === 0 ? (
              <div className="px-5 py-8 text-center space-y-1">
                <p className="text-xs text-slate-500">
                  Belum ada siswa yang tercatat di Sesi #{activeSession}.
                </p>
                {archivedTodayCount > 0 && (
                  <p className="text-[11px] text-teal-700 font-medium">
                    {archivedTodayCount} catatan sesi sebelumnya tetap tersimpan di menu Rekap.
                  </p>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                {todayRecords.slice(0, 8).map((rec) => (
                  <li
                    key={rec.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {rec.studentName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {rec.className} ·{' '}
                        <span className="font-mono tabular-nums">{rec.time}</span>
                      </p>
                    </div>
                    <StatusBadge status={rec.status} />
                  </li>
                ))}
              </ul>
            )}

            <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Anti-duplikat Sesi #{activeSession} aktif
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {archivedTodayCount > 0
                  ? `${archivedTodayCount} diarsipkan`
                  : `Batas ${settings.checkInLimit}`}
              </span>
            </div>
          </section>
        </div>
      </div>

      <ConfirmModal
        open={resetTodayModalOpen}
        title={`Arsipkan Sesi #${activeSession} & Reset Scan?`}
        description={`Sebanyak ${todayRecords.length} catatan pada tanggal ${todayStr} (Sesi #${activeSession}) TIDAK akan dihapus — data dipindahkan ke arsip riwayat, lalu Sesi #${activeSession + 1} dibuka agar siswa bisa discan ulang tanpa terhalang duplikat.`}
        confirmLabel={`Arsipkan & Buka Sesi #${activeSession + 1}`}
        onCancel={() => setResetTodayModalOpen(false)}
        onConfirm={() => {
          onResetTodayAttendance();
          setLastOutcome(null);
          setResetTodayModalOpen(false);
        }}
      />
    </div>
  );
}
