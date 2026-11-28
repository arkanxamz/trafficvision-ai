import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  OctagonAlert,
  RefreshCw,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import type { DensityStatus, TrafficLog } from '../types/traffic';
import {
  computeAnalyticsSummary,
  formatIndonesianDateTime,
  formatShortTime,
  logsToCsv,
} from '../utils/trafficMath';

interface AnalyticsDashboardProps {
  logs: TrafficLog[];
  isLoading: boolean;
  errorMessage: string | null;
  apiConfigured: boolean;
  onRefresh: () => void;
  onDeleteLog: (id_log: string) => Promise<void>;
  onOpenApiModal: () => void;
}

export function AnalyticsDashboard({
  logs,
  isLoading,
  errorMessage,
  apiConfigured,
  onRefresh,
  onDeleteLog,
  onOpenApiModal,
}: AnalyticsDashboardProps) {
  const [selectedRoad, setSelectedRoad] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DensityStatus>('ALL');
  const [compositionChartType, setCompositionChartType] = useState<'bar' | 'donut'>('bar');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Unique road options for filter dropdown
  const roadOptions = useMemo(() => {
    const unique = new Set<string>();
    for (const log of logs) {
      if (log.lokasi_jalan) unique.add(log.lokasi_jalan);
    }
    return Array.from(unique).sort();
  }, [logs]);

  // Filtered logs for table & charts
  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (selectedRoad !== 'ALL' && log.lokasi_jalan !== selectedRoad) return false;
      if (statusFilter !== 'ALL' && log.status_kepadatan !== statusFilter) return false;
      if (q) {
        const matchRoad = log.lokasi_jalan.toLowerCase().includes(q);
        const matchId = log.id_log.toLowerCase().includes(q);
        const matchSource = log.sumber_input.toLowerCase().includes(q);
        if (!matchRoad && !matchId && !matchSource) return false;
      }
      return true;
    });
  }, [logs, selectedRoad, statusFilter, searchQuery]);

  // KPI & Vehicle composition summary
  const summary = useMemo(() => computeAnalyticsSummary(filteredLogs), [filteredLogs]);

  // Chronological trend data for AreaChart
  const trendData = useMemo(() => {
    return [...filteredLogs]
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
      .map((item) => ({
        waktu: formatShortTime(item.timestamp),
        lokasi: item.lokasi_jalan,
        skor_smp: item.skor_smp,
        total_kendaraan: item.total_kendaraan,
      }));
  }, [filteredLogs]);

  const handleExportCsv = () => {
    const csvContent = logsToCsv(filteredLogs);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const stamp = new Date().toISOString().slice(0, 10);
    link.download = `laporan-kepadatan-trafficvision-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDeleteClick = async (id_log: string) => {
    setDeletingId(id_log);
    try {
      await onDeleteLog(id_log);
    } finally {
      setDeletingId(null);
    }
  };

  const renderStatusBadge = (status: DensityStatus) => {
    if (status === 'Macet') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-xs font-semibold text-rose-700 whitespace-nowrap">
          <OctagonAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
          Macet
        </span>
      );
    }
    if (status === 'Padat') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          Padat
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        Lancar
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* API Unconfigured Banner */}
      {!apiConfigured && (
        <div
          role="region"
          aria-label="Informasi konfigurasi API Google Sheets"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/70 px-5 py-4"
        >
          <div className="flex items-start gap-3">
            <Info className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Menampilkan Data Contoh Lokal (URL Apps Script Belum Diisi)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                Tempel URL Web App Google Apps Script Anda melalui Pengaturan API untuk mengambil dan mencatat data langsung ke spreadsheet <span className="font-mono text-slate-800">Log_Kepadatan</span>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenApiModal}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            Atur URL API
          </button>
        </div>
      )}

      {/* Error Alert */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Ringkasan Analitik Kepadatan Jalan
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {apiConfigured
              ? 'Tersinkronisasi langsung dengan Google Sheets Web App API'
              : 'Menggunakan basis data sampel lokal (mendukung tambah & hapus snapshot)'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh Data
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Ekspor Laporan (.CSV)
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <section aria-label="Indikator kinerja utama" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Sesi Log Tercatat</p>
          <p
            data-testid="kpi-total-logs"
            className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums"
          >
            {summary.totalLogs}
          </p>
          <p className="mt-1 text-xs text-slate-500">Baris pengamatan terekam</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Rata-rata Skor SMP</p>
          <p
            data-testid="kpi-avg-smp"
            className="mt-2 font-mono text-2xl font-bold text-blue-700 tabular-nums"
          >
            {summary.averageSmp.toFixed(1)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Satuan Mobil Penumpang</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Kendaraan Terdeteksi</p>
          <p
            data-testid="kpi-total-vehicles"
            className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums"
          >
            {summary.totalVehicles.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-xs text-slate-500">Akumulasi 4 kelas kendaraan</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Jumlah Kejadian Macet</p>
          <p
            data-testid="kpi-macet-count"
            className="mt-2 font-mono text-2xl font-bold text-rose-600 tabular-nums"
          >
            {summary.macetCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Sesi berstatus Macet</p>
        </div>
      </section>

      {/* 2 Interactive Recharts Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Chart 1: SMP Trend Area/Line Chart */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              Tren Skor SMP Berdasarkan Waktu Pengamatan
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Perbandingan tingkat kepadatan lalu lintas lintas waktu pencatatan
            </p>
          </div>
          <div className="h-64 w-full">
            {trendData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
                Tidak ada data tren untuk filter saat ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 8, right: 28, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="historySmpGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="waktu"
                    padding={{ left: 10, right: 14 }}
                    minTickGap={20}
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={{ stroke: '#E2E8F0' }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(15,23,42,0.08)',
                    }}
                    formatter={(val: unknown) => [`${val} SMP`, 'Skor SMP']}
                  />
                  <Area
                    type="monotone"
                    dataKey="skor_smp"
                    stroke="#2563EB"
                    strokeWidth={2.4}
                    fill="url(#historySmpGrad)"
                    activeDot={{ r: 5, fill: '#2563EB' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Chart 2: Vehicle Type Composition (Bar / Donut Toggle) */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Komposisi Total Jenis Kendaraan
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Distribusi Motor, Mobil, Bus, dan Truk
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setCompositionChartType('bar')}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  compositionChartType === 'bar'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Batang
              </button>
              <button
                type="button"
                onClick={() => setCompositionChartType('donut')}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  compositionChartType === 'donut'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Donut
              </button>
            </div>
          </div>

          <div className="h-64 w-full">
            {summary.totalVehicles === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
                Belum ada kendaraan terdeteksi pada filter ini.
              </div>
            ) : compositionChartType === 'bar' ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.composition}
                  margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                    tickLine={false}
                    axisLine={{ stroke: '#E2E8F0' }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown) => [`${val} unit`, 'Jumlah']}
                  />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={48}>
                    {summary.composition.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex flex-col h-full">
                <div className="flex-1 min-h-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={summary.composition}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={82}
                        paddingAngle={3}
                      >
                        {summary.composition.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: unknown, name: unknown) => [`${val} unit`, String(name)]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1 text-xs text-slate-600">
                  {summary.composition.map((item) => (
                    <span key={item.key} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <span
                        className="h-2.5 w-2.5 rounded-xs"
                        style={{ backgroundColor: item.color }}
                        aria-hidden="true"
                      />
                      <span className="font-sans">{item.name}:</span> {item.value}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* History Log Table with Filters */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Histori Log Kepadatan (<span className="font-mono">{filteredLogs.length}</span> baris)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Rekap deteksi kendaraan dan status kepadatan dari tabel Log_Kepadatan
              </p>
            </div>

            {/* Segmented Status Filter */}
            <div
              role="group"
              aria-label="Filter status kepadatan"
              className="inline-flex items-center rounded-lg bg-slate-100 p-1 gap-1 self-start"
            >
              {(['ALL', 'Lancar', 'Padat', 'Macet'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  aria-pressed={statusFilter === status}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    statusFilter === status
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status === 'ALL' ? 'Semua Status' : status}
                </button>
              ))}
            </div>
          </div>

          {/* Search + Road Location Select */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <label htmlFor="log-search-input" className="sr-only">
                Cari lokasi jalan atau ID log
              </label>
              <input
                id="log-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama jalan, ID log, atau sumber input..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="sm:w-64">
              <label htmlFor="road-filter-select" className="sr-only">
                Filter lokasi jalan
              </label>
              <select
                id="road-filter-select"
                value={selectedRoad}
                onChange={(e) => setSelectedRoad(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="ALL">Semua Lokasi Jalan</option>
                {roadOptions.map((road) => (
                  <option key={road} value={road}>
                    {road}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Responsive Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">Waktu</th>
                <th className="py-3 px-4 whitespace-nowrap">Lokasi Jalan</th>
                <th className="py-3 px-4 whitespace-nowrap">Sumber</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Motor</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Mobil</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Bus</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Truk</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Total</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Skor SMP</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {isLoading && logs.length === 0 ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={11} className="py-4 px-4">
                      <div className="h-4 w-full rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 px-4 text-center text-slate-500">
                    Tidak ada baris log yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr
                    key={log.id_log}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                      {formatIndonesianDateTime(log.timestamp)}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {log.lokasi_jalan}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {log.sumber_input}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-800 tabular-nums">
                      {log.motor}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-800 tabular-nums">
                      {log.mobil}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-800 tabular-nums">
                      {log.bus}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-800 tabular-nums">
                      {log.truk}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {log.total_kendaraan}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-blue-700 tabular-nums">
                      {Number(log.skor_smp).toFixed(1)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {renderStatusBadge(log.status_kepadatan)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleDeleteClick(log.id_log)}
                        disabled={deletingId === log.id_log}
                        aria-label={`Hapus log ${log.id_log} di ${log.lokasi_jalan}`}
                        className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 transition-colors"
                      >
                        {deletingId === log.id_log ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
