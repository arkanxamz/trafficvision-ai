import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Link2, RotateCcw, X, Loader2 } from 'lucide-react';
import { DEFAULT_API_URL, fetchTrafficLogs, isApiConfigured } from '../utils/sheetsApi';

interface ApiSettingsModalProps {
  isOpen: boolean;
  currentUrl: string;
  onClose: () => void;
  onSaveUrl: (url: string) => void;
  onResetUrl: () => void;
}

export function ApiSettingsModal({
  isOpen,
  currentUrl,
  onClose,
  onSaveUrl,
  onResetUrl,
}: ApiSettingsModalProps) {
  const [inputUrl, setInputUrl] = useState(currentUrl);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setInputUrl(currentUrl);
      setTestResult(null);
    }
  }, [isOpen, currentUrl]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveUrl(inputUrl.trim() || DEFAULT_API_URL);
    onClose();
  };

  const handleTestConnection = async () => {
    const trimmed = inputUrl.trim();
    if (!isApiConfigured(trimmed)) {
      setTestResult({
        ok: false,
        message: 'Masukkan URL Web App Google Apps Script yang valid (https://script.google.com/...).',
      });
      return;
    }

    setTesting(true);
    setTestResult(null);
    try {
      const result = await fetchTrafficLogs(trimmed);
      setTestResult({
        ok: true,
        message: `Koneksi berhasil! Ditemukan ${result.logs.length} baris log di Google Sheets.`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Gagal terhubung ke endpoint Apps Script.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleReset = () => {
    setInputUrl(DEFAULT_API_URL);
    setTestResult(null);
    onResetUrl();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Link2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 id="api-modal-title" className="text-base font-bold text-slate-900">
              Pengaturan API Google Sheets
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan API"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <label
              htmlFor="apps-script-url-input"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              URL Web App Google Apps Script
            </label>
            <input
              id="apps-script-url-input"
              type="text"
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              Disimpan lokal di <code className="font-mono text-slate-700">localStorage</code> browser Anda. Kosongkan atau klik Reset untuk kembali ke Mode Demo Lokal.
            </p>
          </div>

          {testResult && (
            <div
              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-xs ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          {/* Protocol Spec Summary */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs text-slate-600">
            <p className="font-semibold text-slate-800">Spesifikasi Endpoint (Anti-CORS)</p>
            <ul className="space-y-1 list-disc list-inside leading-relaxed">
              <li>
                <span className="font-mono font-medium text-slate-800">GET</span> mengembalikan{' '}
                <code className="font-mono text-blue-700">{'{ status: "success", logs: [...] }'}</code>
              </li>
              <li>
                <span className="font-mono font-medium text-slate-800">POST</span> memakai{' '}
                <code className="font-mono text-blue-700">Content-Type: text/plain;charset=utf-8</code>
              </li>
              <li>
                Action didukung: <code className="font-mono text-slate-800">add_log</code> &{' '}
                <code className="font-mono text-slate-800">delete_log</code> (sheet{' '}
                <code className="font-mono text-slate-800">Log_Kepadatan</code>)
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Uji Koneksi
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset Default
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                Simpan Pengaturan
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
