import {
  ClipboardList,
  Database,
  QrCode,
  Settings,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { RecapView } from './components/RecapView';
import { ScannerView } from './components/ScannerView';
import { SettingsView } from './components/SettingsView';
import { StudentsView } from './components/StudentsView';
import { ToastContainer } from './components/ToastContainer';
import { useAbsenStore } from './hooks/useAbsenStore';
import type { TabId } from './types';

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  shortLabel: string;
  icon: typeof QrCode;
}> = [
  { id: 'scanner', label: 'Scanner', shortLabel: 'Scanner', icon: QrCode },
  { id: 'students', label: 'Siswa', shortLabel: 'Siswa', icon: Users },
  { id: 'recap', label: 'Rekap', shortLabel: 'Rekap', icon: ClipboardList },
  { id: 'settings', label: 'Atur', shortLabel: 'Atur', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('scanner');
  const store = useAbsenStore();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-white border-r border-slate-200 z-30">
        {/* Brand */}
        <div className="h-16 px-6 flex items-center gap-3 border-b border-slate-100">
          <div className="w-9 h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            AbsenQR SMK
          </span>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Navigasi utama">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-5 h-5 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Footer School Info & DB Mode */}
        <div className="p-4 border-t border-slate-100 space-y-2">
          <p className="text-xs font-semibold text-slate-900 truncate">
            {store.settings.schoolName}
          </p>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="w-full flex items-center gap-2 text-xs text-slate-500 hover:text-teal-700 transition-colors cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {store.firestoreConnected
                ? `Firestore: ${store.firebaseConfig.projectId}`
                : 'Mode Demo Lokal'}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Mobile Compact Top Bar (<= 52px) */}
        <header className="no-print lg:hidden sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-md bg-teal-700 text-white flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <span className="text-sm font-bold tracking-tight text-slate-900 truncate">
              AbsenQR SMK
            </span>
          </div>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            {store.firestoreConnected ? 'Firestore' : 'Demo Lokal'}
          </span>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 pb-24 lg:pb-10">
          {activeTab === 'scanner' && (
            <ScannerView
              students={store.students}
              attendanceByDate={store.attendanceByDate}
              sessionNumbers={store.sessionNumbers}
              settings={store.settings}
              onScan={store.processScanInput}
              onToggleIgnoreTimeLimit={(enabled) =>
                void store.updateSettings({ ...store.settings, ignoreTimeLimit: enabled })
              }
              onResetTodayAttendance={store.resetTodayAttendance}
            />
          )}

          {activeTab === 'students' && (
            <StudentsView
              students={store.students}
              attendance={store.attendance}
              settings={store.settings}
              onSaveStudent={store.saveStudent}
              onDeleteStudent={store.removeStudent}
              onDeleteAllStudents={store.removeAllStudents}
              onImportStudents={store.importStudents}
            />
          )}

          {activeTab === 'recap' && (
            <RecapView
              students={store.students}
              attendanceByDate={store.attendanceByDate}
              sessionNumbers={store.sessionNumbers}
              settings={store.settings}
              onUpdateManualStatus={store.upsertManualStatus}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={store.settings}
              firebaseConfig={store.firebaseConfig}
              firestoreConnected={store.firestoreConnected}
              isSyncing={store.isSyncing}
              onSaveSettings={store.updateSettings}
              onSaveFirebaseConfig={store.saveFirebaseConfig}
              onSetFirestoreConnected={store.setFirestoreConnected}
              onPushDemoToFirestore={store.pushDemoToFirestore}
              onResetTodayAttendance={store.resetTodayAttendance}
              onResetDemo={store.resetDemoData}
              onNotify={store.pushToast}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        aria-label="Navigasi bawah"
      >
        <div className="grid grid-cols-4 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                  active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span
                  className={`text-[10px] leading-none whitespace-nowrap ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Non-blocking Toasts */}
      <ToastContainer toasts={store.toasts} onDismiss={store.dismissToast} />
    </div>
  );
}
