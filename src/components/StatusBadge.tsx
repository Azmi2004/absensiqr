import { AlertTriangle, CheckCircle2, Clock, FileText, Thermometer, XCircle } from 'lucide-react';
import type { AttendanceStatus } from '../types';

interface StatusBadgeProps {
  status: AttendanceStatus | 'Belum Scan';
  size?: 'sm' | 'md';
}

const STATUS_STYLES: Record<
  AttendanceStatus | 'Belum Scan',
  { className: string; icon: typeof CheckCircle2 }
> = {
  Hadir: {
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: CheckCircle2,
  },
  Terlambat: {
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: Clock,
  },
  Sakit: {
    className: 'bg-blue-50 text-blue-800 border-blue-200',
    icon: Thermometer,
  },
  Izin: {
    className: 'bg-violet-50 text-violet-800 border-violet-200',
    icon: FileText,
  },
  Alfa: {
    className: 'bg-red-50 text-red-800 border-red-200',
    icon: XCircle,
  },
  'Belum Scan': {
    className: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: AlertTriangle,
  },
};

export function StatusBadge({ status, size = 'sm' }: StatusBadgeProps) {
  const cfg = STATUS_STYLES[status];
  const Icon = cfg.icon;
  const sizing =
    size === 'md'
      ? 'px-3 py-1 text-sm font-semibold gap-1.5'
      : 'px-2 py-0.5 text-xs font-semibold gap-1';

  return (
    <span
      className={`inline-flex items-center rounded-md border whitespace-nowrap shrink-0 ${sizing} ${cfg.className}`}
    >
      <Icon className={size === 'md' ? 'w-4 h-4 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span>{status}</span>
    </span>
  );
}
