import { useCallback, useEffect, useState } from 'react';
import { Menu, Settings } from 'lucide-react';
import type { DensityStatus, PageTab, TrafficLog } from './types/traffic';
import { useTrafficModel } from './hooks/useTrafficModel';
import {
  addTrafficLog,
  deleteTrafficLog,
  fetchTrafficLogs,
  getStoredApiUrl,
  isApiConfigured,
  resetStoredApiUrl,
  saveStoredApiUrl,
} from './utils/sheetsApi';
import { Sidebar } from './components/Sidebar';
import { LiveDetectionStudio } from './components/LiveDetectionStudio';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { ApiSettingsModal } from './components/ApiSettingsModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<PageTab>('studio');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [apiModalOpen, setApiModalOpen] = useState(false);

  const [apiUrl, setApiUrl] = useState<string>(() => getStoredApiUrl());
  const apiConfigured = isApiConfigured(apiUrl);

  const [logs, setLogs] = useState<TrafficLog[]>([]);
  const [logsLoading, setLogsLoading] = useState<boolean>(false);
  const [logsError, setLogsError] = useState<string | null>(null);

  const {
    model,
    status: modelStatus,
    backendName,
    errorMessage: modelError,
    retryLoad,
  } = useTrafficModel();

  const loadLogs = useCallback(async (urlToUse: string) => {
    setLogsLoading(true);
    setLogsError(null);
    try {
      const result = await fetchTrafficLogs(urlToUse);
      setLogs(result.logs);
    } catch (err) {
      setLogsError(
        err instanceof Error
          ? err.message
          : 'Gagal mengambil riwayat dari Google Sheets.'
      );
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs(apiUrl);
  }, [apiUrl, loadLogs]);

  const handleSaveApiUrl = (nextUrl: string) => {
    const saved = saveStoredApiUrl(nextUrl);
    setApiUrl(saved);
  };

  const handleResetApiUrl = () => {
    const reset = resetStoredApiUrl();
    setApiUrl(reset);
  };

  const handleSaveSnapshot = useCallback(
    async (payload: {
      lokasi_jalan: string;
      motor: number;
      mobil: number;
      bus: number;
      truk: number;
      skor_smp: number;
      status_kepadatan: DensityStatus;
      sumber_input: string;
    }) => {
      const result = await addTrafficLog(apiUrl, payload);
      setLogs((prev) => [result.log, ...prev]);
      return { mode: result.mode };
    },
    [apiUrl]
  );

  const handleDeleteLog = useCallback(
    async (id_log: string) => {
      await deleteTrafficLog(apiUrl, id_log);
      setLogs((prev) => prev.filter((item) => item.id_log !== id_log));
    },
    [apiUrl]
  );

  const pageTitle =
    activeTab === 'studio'
      ? 'Deteksi Live — Computer Vision Studio'
      : 'Dashboard Riwayat & Analitik';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        modelStatus={modelStatus}
        backendName={backendName}
        modelError={modelError}
        onRetryModel={retryLoad}
        apiConfigured={apiConfigured}
        onOpenApiModal={() => setApiModalOpen(true)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Wrapper shifted right on desktop */}
      <div className="lg:pl-64 flex flex-col min-h-screen">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 backdrop-blur-xs px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setApiModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              <Settings className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              Pengaturan API
            </button>
          </div>
        </header>

        {/* Active Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'studio' ? (
            <LiveDetectionStudio
              model={model}
              modelStatus={modelStatus}
              apiConfigured={apiConfigured}
              onSaveSnapshot={handleSaveSnapshot}
            />
          ) : (
            <AnalyticsDashboard
              logs={logs}
              isLoading={logsLoading}
              errorMessage={logsError}
              apiConfigured={apiConfigured}
              onRefresh={() => loadLogs(apiUrl)}
              onDeleteLog={handleDeleteLog}
              onOpenApiModal={() => setApiModalOpen(true)}
            />
          )}
        </main>

        {/* Academic Method & SMP Formula Footer */}
        <footer className="border-t border-slate-200 bg-white px-4 sm:px-6 lg:px-8 py-4">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
            <p>
              <strong className="font-semibold text-slate-700">TrafficVision AI</strong> · Deteksi Kendaraan Real-Time berbasis{' '}
              <span className="font-medium text-slate-700">CNN MobileNetV2-SSD (TensorFlow.js COCO-SSD)</span>
            </p>
            <p className="font-mono text-[11px] text-slate-600 tabular-nums">
              Skor SMP = (0.4×Motor) + (1.0×Mobil) + (2.0×Bus) + (2.0×Truk)
            </p>
          </div>
        </footer>
      </div>

      {/* API Settings Modal */}
      <ApiSettingsModal
        isOpen={apiModalOpen}
        currentUrl={apiUrl}
        onClose={() => setApiModalOpen(false)}
        onSaveUrl={handleSaveApiUrl}
        onResetUrl={handleResetApiUrl}
      />
    </div>
  );
}
