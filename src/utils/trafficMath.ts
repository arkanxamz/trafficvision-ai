import type {
  CocoVehicleClass,
  DensityClassification,
  DensityStatus,
  DensityThresholds,
  DetectedVehicle,
  MovementStatus,
  RawCocoPrediction,
  RoiConfig,
  TrafficLog,
  VehicleCounts,
} from '../types/traffic';

export interface VehicleClassMeta {
  cocoClass: CocoVehicleClass;
  countKey: keyof VehicleCounts;
  label: string;
  color: string;
  smpWeight: number;
}

export const VEHICLE_CLASS_MAP: Record<CocoVehicleClass, VehicleClassMeta> = {
  motorcycle: {
    cocoClass: 'motorcycle',
    countKey: 'motor',
    label: 'Motor',
    color: '#F59E0B',
    smpWeight: 0.4,
  },
  car: {
    cocoClass: 'car',
    countKey: 'mobil',
    label: 'Mobil',
    color: '#3B82F6',
    smpWeight: 1.0,
  },
  bus: {
    cocoClass: 'bus',
    countKey: 'bus',
    label: 'Bus',
    color: '#8B5CF6',
    smpWeight: 2.0,
  },
  truck: {
    cocoClass: 'truck',
    countKey: 'truk',
    label: 'Truk',
    color: '#F43F5E',
    smpWeight: 2.0,
  },
};

export const ALLOWED_VEHICLE_CLASSES: CocoVehicleClass[] = [
  'motorcycle',
  'car',
  'bus',
  'truck',
];

export const DEFAULT_CONFIDENCE_THRESHOLD = 0.28;
export const NIGHT_MIN_EFFECTIVE_THRESHOLD = 0.22;
export const NIGHT_LUMINANCE_THRESHOLD = 88; // 0..255 average luminance cutoff

export const DEFAULT_ROI: RoiConfig = {
  enabled: true,
  top: 18,
  bottom: 94,
  left: 5,
  right: 95,
};

export const DEFAULT_THRESHOLDS: DensityThresholds = {
  batasPadat: 4,
  batasMacet: 10,
};

export const EMPTY_COUNTS: VehicleCounts = {
  motor: 0,
  mobil: 0,
  bus: 0,
  truk: 0,
};

/**
 * Rumus Skor Kepadatan (Satuan Mobil Penumpang / SMP):
 * Skor SMP = (0.4 * Motor) + (1.0 * Mobil) + (2.0 * Bus) + (2.0 * Truk)
 */
export function calculateSmpScore(counts: VehicleCounts): number {
  const raw =
    counts.motor * 0.4 +
    counts.mobil * 1.0 +
    counts.bus * 2.0 +
    counts.truk * 2.0;
  return Math.round(raw * 10) / 10;
}

export function getTotalVehicles(counts: VehicleCounts): number {
  return counts.motor + counts.mobil + counts.bus + counts.truk;
}

/**
 * Menentukan confidence threshold efektif.
 * Saat Mode Malam aktif, threshold diturunkan sedikit agar lebih sensitif
 * (minimal 0.22, kecuali pengguna memang menurunkan slider di bawah 0.22).
 */
export function getEffectiveConfidenceThreshold(
  baseThreshold: number,
  isNightActive: boolean
): number {
  if (!isNightActive) {
    return Math.round(baseThreshold * 100) / 100;
  }
  const boosted = Math.max(
    NIGHT_MIN_EFFECTIVE_THRESHOLD,
    Math.round((baseThreshold - 0.06) * 100) / 100
  );
  return Math.min(baseThreshold, boosted);
}

/**
 * Klasifikasi sederhana berbasis Skor SMP saja (dipertahankan untuk kompatibilitas).
 */
export function classifyDensity(
  smpScore: number,
  thresholds: DensityThresholds = DEFAULT_THRESHOLDS
): DensityStatus {
  if (smpScore < thresholds.batasPadat) {
    return 'Lancar';
  }
  if (smpScore <= thresholds.batasMacet) {
    return 'Padat';
  }
  return 'Macet';
}

export interface MultiMetricDensityInput {
  smpScore: number;
  occupancyPercent: number;
  totalVehiclesInRoi: number;
  movementStatus: MovementStatus;
  stagnantDurationMs: number;
  isDynamicSource: boolean; // true for Video & Webcam, false for static Photo
  thresholds?: DensityThresholds;
}

/**
 * Klasifikasi Status Kepadatan Berbasis 3 Parameter (SMP + Okupansi ROI + Gerak):
 * - MACET jika:
 *   * Skor SMP > batasMacet (default 10), ATAU
 *   * Rasio Okupansi ROI >= 45%, ATAU
 *   * >= 4 kendaraan di ROI dengan status gerak "Stagnan" minimal 2 detik.
 * - PADAT jika tidak Macet, dan:
 *   * Skor SMP >= batasPadat (default 4), ATAU
 *   * Rasio Okupansi ROI >= 25%, ATAU
 *   * >= 3 kendaraan di ROI dengan pergerakan lambat/stagnan.
 * - LANCAR: di luar kondisi di atas.
 */
export function classifyTrafficDensity3Metrics(
  input: MultiMetricDensityInput
): DensityClassification {
  const thresholds = input.thresholds ?? DEFAULT_THRESHOLDS;
  const occ = Math.round(input.occupancyPercent);
  const smp = input.smpScore;

  const macetBySmp = smp > thresholds.batasMacet;
  const macetByOcc = input.occupancyPercent >= 45;
  const macetByStagnant =
    input.isDynamicSource &&
    input.totalVehiclesInRoi >= 4 &&
    input.movementStatus === 'Stagnan' &&
    input.stagnantDurationMs >= 2000;

  if (macetBySmp || macetByOcc || macetByStagnant) {
    const reasons: string[] = [];
    if (macetByOcc) reasons.push(`Okupansi ${occ}%`);
    if (macetByStagnant) reasons.push('arus stagnan');
    if (macetBySmp) reasons.push(`Skor SMP ${smp.toFixed(1)} (> ${thresholds.batasMacet})`);
    return {
      status: 'Macet',
      reason: `Macet — ${reasons.join(' & ')}`,
    };
  }

  const padatBySmp = smp >= thresholds.batasPadat;
  const padatByOcc = input.occupancyPercent >= 25;
  const padatBySlow =
    input.isDynamicSource &&
    input.totalVehiclesInRoi >= 3 &&
    (input.movementStatus === 'Melambat' || input.movementStatus === 'Stagnan');

  if (padatBySmp || padatByOcc || padatBySlow) {
    const reasons: string[] = [];
    if (padatByOcc) reasons.push(`Okupansi ${occ}%`);
    if (padatBySlow) reasons.push('laju melambat');
    if (padatBySmp) reasons.push(`Skor SMP ${smp.toFixed(1)} (≥ ${thresholds.batasPadat})`);
    return {
      status: 'Padat',
      reason: `Padat — ${reasons.join(' & ')}`,
    };
  }

  if (input.totalVehiclesInRoi === 0) {
    return {
      status: 'Lancar',
      reason: 'Lancar — Area pantau lengang (0 kendaraan)',
    };
  }

  return {
    status: 'Lancar',
    reason: `Lancar — Skor SMP ${smp.toFixed(1)} & okupansi ${occ}%`,
  };
}

export function getRoiBoundsPixels(
  width: number,
  height: number,
  roi: RoiConfig
): { x1: number; y1: number; x2: number; y2: number; midY: number } {
  if (!roi.enabled) {
    return { x1: 0, y1: 0, x2: width, y2: height, midY: height / 2 };
  }
  const x1 = (roi.left / 100) * width;
  const x2 = (roi.right / 100) * width;
  const y1 = (roi.top / 100) * height;
  const y2 = (roi.bottom / 100) * height;
  const midY = (y1 + y2) / 2;
  return { x1, y1, x2, y2, midY };
}

export function isPointInRoi(
  cx: number,
  cy: number,
  width: number,
  height: number,
  roi: RoiConfig
): boolean {
  if (!roi.enabled) {
    return true;
  }
  if (width <= 0 || height <= 0) {
    return false;
  }
  const { x1, y1, x2, y2 } = getRoiBoundsPixels(width, height, roi);
  return cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2;
}

/**
 * Menghitung rasio okupansi jalan (0% - 100%) berdasarkan luas GABUNGAN (union)
 * seluruh bounding box kendaraan di dalam ROI dibagi total luas ROI.
 * Menggunakan sweep-line 2D eksak agar kendaraan yang saling menumpuk tidak dihitung ganda.
 */
export function calculateRoadOccupancy(
  vehicles: DetectedVehicle[],
  frameWidth: number,
  frameHeight: number,
  roi: RoiConfig
): number {
  if (frameWidth <= 0 || frameHeight <= 0) return 0;

  const { x1: rx1, y1: ry1, x2: rx2, y2: ry2 } = getRoiBoundsPixels(
    frameWidth,
    frameHeight,
    roi
  );
  const roiArea = (rx2 - rx1) * (ry2 - ry1);
  if (roiArea <= 0) return 0;

  // Clip each in-ROI vehicle bbox to the ROI bounds
  const rects: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const xsSet = new Set<number>();

  for (const v of vehicles) {
    if (!v.inRoi) continue;
    const [bx, by, bw, bh] = v.bbox;
    const cx1 = Math.max(rx1, bx);
    const cy1 = Math.max(ry1, by);
    const cx2 = Math.min(rx2, bx + bw);
    const cy2 = Math.min(ry2, by + bh);
    if (cx2 > cx1 && cy2 > cy1) {
      rects.push({ x1: cx1, y1: cy1, x2: cx2, y2: cy2 });
      xsSet.add(cx1);
      xsSet.add(cx2);
    }
  }

  if (rects.length === 0) return 0;

  const xs = Array.from(xsSet).sort((a, b) => a - b);
  let unionArea = 0;

  for (let i = 0; i < xs.length - 1; i++) {
    const stripLeft = xs[i];
    const stripRight = xs[i + 1];
    const stripWidth = stripRight - stripLeft;
    if (stripWidth <= 0) continue;

    // Collect Y intervals covering this vertical strip
    const yIntervals: [number, number][] = [];
    for (const r of rects) {
      if (r.x1 <= stripLeft && r.x2 >= stripRight) {
        yIntervals.push([r.y1, r.y2]);
      }
    }

    if (yIntervals.length === 0) continue;

    yIntervals.sort((a, b) => a[0] - b[0]);
    let mergedY = 0;
    let curStart = yIntervals[0][0];
    let curEnd = yIntervals[0][1];

    for (let j = 1; j < yIntervals.length; j++) {
      const [nextStart, nextEnd] = yIntervals[j];
      if (nextStart <= curEnd) {
        curEnd = Math.max(curEnd, nextEnd);
      } else {
        mergedY += curEnd - curStart;
        curStart = nextStart;
        curEnd = nextEnd;
      }
    }
    mergedY += curEnd - curStart;
    unionArea += stripWidth * mergedY;
  }

  const percent = (unionArea / roiArea) * 100;
  const clamped = Math.max(0, Math.min(100, percent));
  return Math.round(clamped * 10) / 10;
}

/**
 * Temporal Smoothing (Moving Average N frame terakhir, default 5)
 * untuk menstabilkan jumlah kendaraan, skor SMP, dan persentase okupansi.
 */
export class TemporalSmoother {
  private readonly windowSize: number;
  private buffer: { counts: VehicleCounts; smpScore: number; occupancy: number }[] = [];

  constructor(windowSize = 5) {
    this.windowSize = Math.max(1, windowSize);
  }

  public reset(): void {
    this.buffer = [];
  }

  public push(
    counts: VehicleCounts,
    smpScore: number,
    occupancy: number
  ): {
    counts: VehicleCounts;
    totalInFrame: number;
    smpScore: number;
    occupancy: number;
  } {
    this.buffer.push({ counts: { ...counts }, smpScore, occupancy });
    if (this.buffer.length > this.windowSize) {
      this.buffer.shift();
    }

    const n = this.buffer.length;
    let sumMotor = 0;
    let sumMobil = 0;
    let sumBus = 0;
    let sumTruk = 0;
    let sumSmp = 0;
    let sumOcc = 0;

    for (const sample of this.buffer) {
      sumMotor += sample.counts.motor;
      sumMobil += sample.counts.mobil;
      sumBus += sample.counts.bus;
      sumTruk += sample.counts.truk;
      sumSmp += sample.smpScore;
      sumOcc += sample.occupancy;
    }

    const smoothedCounts: VehicleCounts = {
      motor: Math.round(sumMotor / n),
      mobil: Math.round(sumMobil / n),
      bus: Math.round(sumBus / n),
      truk: Math.round(sumTruk / n),
    };

    return {
      counts: smoothedCounts,
      totalInFrame: getTotalVehicles(smoothedCounts),
      smpScore: Math.round((sumSmp / n) * 10) / 10,
      occupancy: Math.round((sumOcc / n) * 10) / 10,
    };
  }
}

export interface FrameEvaluation {
  vehicles: DetectedVehicle[];
  counts: VehicleCounts;
  totalInFrame: number;
  smpScore: number;
  occupancyPercent: number;
  status: DensityStatus;
  reason: string;
}

export function evaluateFramePredictions(
  predictions: RawCocoPrediction[],
  frameWidth: number,
  frameHeight: number,
  confidenceThreshold: number,
  roi: RoiConfig,
  thresholds: DensityThresholds,
  motion?: {
    movementStatus: MovementStatus;
    stagnantDurationMs: number;
    isDynamicSource: boolean;
  }
): FrameEvaluation {
  const counts: VehicleCounts = { motor: 0, mobil: 0, bus: 0, truk: 0 };
  const vehicles: DetectedVehicle[] = [];

  for (const pred of predictions) {
    const meta = VEHICLE_CLASS_MAP[pred.class as CocoVehicleClass];
    if (!meta) continue;
    if (pred.score < confidenceThreshold) continue;

    const [x, y, w, h] = pred.bbox;
    const frameArea = frameWidth * frameHeight;
    // Filter degenerate full-frame false positive boxes for small vehicle classes
    if (
      frameArea > 0 &&
      (meta.cocoClass === 'car' || meta.cocoClass === 'motorcycle') &&
      (w * h) / frameArea > 0.45
    ) {
      continue;
    }

    const cx = x + w / 2;
    const cy = y + h / 2;
    const inRoi = isPointInRoi(cx, cy, frameWidth, frameHeight, roi);

    vehicles.push({
      cocoClass: meta.cocoClass,
      label: meta.label,
      color: meta.color,
      score: pred.score,
      bbox: [x, y, w, h],
      centroid: { x: cx, y: cy },
      inRoi,
    });

    if (inRoi) {
      counts[meta.countKey] += 1;
    }
  }

  const smpScore = calculateSmpScore(counts);
  const totalInFrame = getTotalVehicles(counts);
  const occupancyPercent = calculateRoadOccupancy(
    vehicles,
    frameWidth,
    frameHeight,
    roi
  );

  const classification = classifyTrafficDensity3Metrics({
    smpScore,
    occupancyPercent,
    totalVehiclesInRoi: totalInFrame,
    movementStatus: motion?.movementStatus ?? 'Statis',
    stagnantDurationMs: motion?.stagnantDurationMs ?? 0,
    isDynamicSource: motion?.isDynamicSource ?? false,
    thresholds,
  });

  return {
    vehicles,
    counts,
    totalInFrame,
    smpScore,
    occupancyPercent,
    status: classification.status,
    reason: classification.reason,
  };
}

export interface AnalyticsSummary {
  totalLogs: number;
  averageSmp: number;
  totalVehicles: number;
  macetCount: number;
  composition: {
    name: string;
    key: keyof VehicleCounts;
    value: number;
    color: string;
  }[];
}

export function computeAnalyticsSummary(logs: TrafficLog[]): AnalyticsSummary {
  if (logs.length === 0) {
    return {
      totalLogs: 0,
      averageSmp: 0,
      totalVehicles: 0,
      macetCount: 0,
      composition: [
        { name: 'Motor', key: 'motor', value: 0, color: '#F59E0B' },
        { name: 'Mobil', key: 'mobil', value: 0, color: '#3B82F6' },
        { name: 'Bus', key: 'bus', value: 0, color: '#8B5CF6' },
        { name: 'Truk', key: 'truk', value: 0, color: '#F43F5E' },
      ],
    };
  }

  let sumSmp = 0;
  let totalVehicles = 0;
  let macetCount = 0;
  let motor = 0;
  let mobil = 0;
  let bus = 0;
  let truk = 0;

  for (const log of logs) {
    sumSmp += Number(log.skor_smp) || 0;
    const m = Number(log.motor) || 0;
    const c = Number(log.mobil) || 0;
    const b = Number(log.bus) || 0;
    const t = Number(log.truk) || 0;
    motor += m;
    mobil += c;
    bus += b;
    truk += t;
    totalVehicles += Number(log.total_kendaraan) || m + c + b + t;
    if (log.status_kepadatan === 'Macet') {
      macetCount += 1;
    }
  }

  return {
    totalLogs: logs.length,
    averageSmp: Math.round((sumSmp / logs.length) * 10) / 10,
    totalVehicles,
    macetCount,
    composition: [
      { name: 'Motor', key: 'motor', value: motor, color: '#F59E0B' },
      { name: 'Mobil', key: 'mobil', value: mobil, color: '#3B82F6' },
      { name: 'Bus', key: 'bus', value: bus, color: '#8B5CF6' },
      { name: 'Truk', key: 'truk', value: truk, color: '#F43F5E' },
    ],
  };
}

function escapeCsvField(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function logsToCsv(logs: TrafficLog[]): string {
  const headers = [
    'ID Log',
    'Timestamp',
    'Lokasi Jalan',
    'Motor',
    'Mobil',
    'Bus',
    'Truk',
    'Total Kendaraan',
    'Skor SMP',
    'Status Kepadatan',
    'Sumber Input',
  ];

  const rows = logs.map((log) =>
    [
      log.id_log,
      log.timestamp,
      log.lokasi_jalan,
      log.motor,
      log.mobil,
      log.bus,
      log.truk,
      log.total_kendaraan,
      log.skor_smp,
      log.status_kepadatan,
      log.sumber_input,
    ]
      .map(escapeCsvField)
      .join(',')
  );

  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

export function formatIndonesianDateTime(isoOrString: string): string {
  const date = new Date(isoOrString);
  if (Number.isNaN(date.getTime())) {
    return isoOrString;
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

export function formatShortTime(isoOrString: string): string {
  const date = new Date(isoOrString);
  if (Number.isNaN(date.getTime())) {
    return isoOrString.slice(0, 8);
  }
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}
