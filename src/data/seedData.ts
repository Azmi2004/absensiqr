import type { AppSettings, AttendanceByDate, Student } from '../types';

export const DEFAULT_SETTINGS: AppSettings = {
  schoolName: 'SMK Negeri 1 Nusantara',
  checkInLimit: '07:00',
  lateGraceLimit: '08:00',
  gpsEnabled: false,
  schoolLat: -6.917464,
  schoolLng: 107.619123,
  gpsRadiusMeters: 150,
  qrFormat: 'pipe',
  soundEnabled: true,
  ignoreTimeLimit: false,
};

export const MAJOR_OPTIONS = [
  'RPL (Rekayasa Perangkat Lunak)',
  'TKJ (Teknik Komputer & Jaringan)',
  'DKV (Desain Komunikasi Visual)',
  'TBSM (Teknik Bisnis Sepeda Motor)',
  'AKL (Akuntansi & Keuangan Lembaga)',
];

export const INITIAL_STUDENTS: Student[] = [];

export function buildInitialAttendanceByDate(_todayStr: string): AttendanceByDate {
  return {};
}
