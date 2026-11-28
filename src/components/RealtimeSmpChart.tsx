import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DensityThresholds, SmpTimePoint } from '../types/traffic';

interface RealtimeSmpChartProps {
  data: SmpTimePoint[];
  thresholds: DensityThresholds;
  onClearHistory: () => void;
}

export function RealtimeSmpChart({
  data,
  thresholds,
  onClearHistory,
}: RealtimeSmpChartProps) {
  const maxVal = Math.max(
    thresholds.batasMacet + 4,
    ...data.map((d) => d.skor_smp + 2)
  );

  return (
    <section
      aria-label="Grafik perubahan Skor SMP real-time"
      className="rounded-xl border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Grafik Real-Time Skor SMP (30 Detik Terakhir)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Perekaman otomatis setiap 1 detik · Batas Padat {thresholds.batasPadat} · Batas Macet {thresholds.batasMacet}
          </p>
        </div>
        <button
          type="button"
          onClick={onClearHistory}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap"
        >
          Bersihkan Grafik
        </button>
      </div>

      <div className="h-56 w-full">
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 text-xs text-slate-500">
            Menunggu data deteksi untuk mulai menggambar kurva Skor SMP...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="smpGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#2563EB" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                tickLine={false}
                axisLine={{ stroke: '#E2E8F0' }}
                minTickGap={24}
              />
              <YAxis
                domain={[0, Math.ceil(maxVal)]}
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
                formatter={(value: unknown, name: unknown) => [
                  name === 'skor_smp' ? `${value} SMP` : `${value} unit`,
                  name === 'skor_smp' ? 'Skor SMP' : 'Total Kendaraan',
                ]}
              />
              <ReferenceLine
                y={thresholds.batasPadat}
                stroke="#D97706"
                strokeDasharray="4 4"
                label={{
                  value: `Padat (${thresholds.batasPadat})`,
                  position: 'insideTopRight',
                  fill: '#B45309',
                  fontSize: 10,
                }}
              />
              <ReferenceLine
                y={thresholds.batasMacet}
                stroke="#DC2626"
                strokeDasharray="4 4"
                label={{
                  value: `Macet (${thresholds.batasMacet})`,
                  position: 'insideTopRight',
                  fill: '#B91C1C',
                  fontSize: 10,
                }}
              />
              <Area
                type="monotone"
                dataKey="skor_smp"
                stroke="#2563EB"
                strokeWidth={2.2}
                fillOpacity={1}
                fill="url(#smpGradient)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
