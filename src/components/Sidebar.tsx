import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Settings,
  Video,
  X,
} from 'lucide-react';
import type { ModelStatus, PageTab } from '../types/traffic';

interface SidebarProps {
  activeTab: PageTab;
  onSelectTab: (tab: PageTab) => void;
  modelStatus: ModelStatus;
  backendName: string;
  modelError: string | null;
  onRetryModel: () => void;
  apiConfigured: boolean;
  onOpenApiModal: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  modelStatus,
  backendName,
  modelError,
  onRetryModel,
  apiConfigured,
  onOpenApiModal,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: { id: PageTab; label: string; sublabel: string; icon: typeof Video }[] = [
    {
      id: 'studio',
      label: 'Deteksi Live',
      sublabel: 'Computer Vision Studio',
      icon: Video,
    },
    {
      id: 'analytics',
      label: 'Riwayat & Analitik',
      sublabel: 'Dashboard Google Sheets',
      icon: BarChart3,
    },
  ];

  const handleNavClick = (tab: PageTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      {/* Brand Header */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shrink-0">
            <Activity className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
            TrafficVision AI
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu navigasi"
          className="lg:hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Navigasi utama" className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
        <p className="px-3 pb-1 text-xs font-medium text-slate-400">Menu Utama</p>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                isActive
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-sm leading-tight whitespace-nowrap truncate">
                  {item.label}
                </div>
                <div className="text-xs font-normal text-slate-500 whitespace-nowrap truncate mt-0.5">
                  {item.sublabel}
                </div>
              </div>
            </button>
          );
        })}

        {/* AI Model Status Panel */}
        <div className="pt-5">
          <p className="px-3 pb-2 text-xs font-medium text-slate-400">Status Model AI</p>
          <div className="mx-1 rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            {modelStatus === 'loading' && (
              <div className="flex items-start gap-2.5 text-blue-700">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold leading-snug">
                    Memuat model CNN MobileNetV2-SSD...
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Menyiapkan TensorFlow.js di browser
                  </p>
                </div>
              </div>
            )}

            {modelStatus === 'ready' && (
              <div className="flex items-start gap-2.5 text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold leading-snug">Model AI Siap</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    MobileNetV2-SSD · {backendName || 'TF.js'}
                  </p>
                </div>
              </div>
            )}

            {modelStatus === 'error' && (
              <div className="space-y-2">
                <div className="flex items-start gap-2 text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold leading-snug">Gagal Memuat Model</p>
                    <p className="text-[11px] text-slate-600 mt-0.5 break-words">
                      {modelError || 'Periksa koneksi internet Anda.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRetryModel}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Muat Ulang Model
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Google Sheets API Status + Settings Button */}
        <div className="pt-3">
          <p className="px-3 pb-2 text-xs font-medium text-slate-400">Integrasi Google Sheets</p>
          <div className="mx-1 rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
            <div className="text-xs text-slate-600">
              <span className="font-medium text-slate-900">
                {apiConfigured ? 'Apps Script Terhubung' : 'Mode Demo Lokal'}
              </span>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                {apiConfigured
                  ? 'Log kepadatan dikirim langsung ke spreadsheet.'
                  : 'Tempel URL Web App Apps Script untuk sinkronisasi live.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onOpenApiModal();
                onCloseMobile();
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Pengaturan API
            </button>
          </div>
        </div>
      </nav>

      {/* Academic Reference Box */}
      <div className="p-4 border-t border-slate-200 bg-slate-50/80 shrink-0">
        <p className="text-xs font-semibold text-slate-800">Rumus Kepadatan (SMP)</p>
        <p className="mt-1 font-mono text-[11px] leading-relaxed text-slate-600 tabular-nums">
          0.4×Motor + 1.0×Mobil + 2.0×Bus + 2.0×Truk
        </p>
        <p className="mt-1.5 text-[11px] text-slate-500">
          Metode: CNN MobileNetV2-SSD (COCO-SSD)
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu navigasi">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
