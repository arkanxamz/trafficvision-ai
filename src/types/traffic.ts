export type CocoVehicleClass = 'motorcycle' | 'car' | 'bus' | 'truck';

export type DensityStatus = 'Lancar' | 'Padat' | 'Macet';

export type MovementStatus = 'Lancar' | 'Melambat' | 'Stagnan' | 'Statis';

export type NightModeOption = 'auto' | 'on' | 'off';

export type InputSourceMode = 'video' | 'webcam' | 'photo';

export type PageTab = 'studio' | 'analytics';

export type ModelStatus = 'loading' | 'ready' | 'error';

export interface VehicleCounts {
  motor: number;
  mobil: number;
  bus: number;
  truk: number;
}

export interface DetectedVehicle {
  cocoClass: CocoVehicleClass;
  label: string;
  color: string;
  score: number;
  bbox: [number, number, number, number]; // [x, y, width, height] in source pixels
  centroid: { x: number; y: number };
  inRoi: boolean;
}

export interface RoiConfig {
  enabled: boolean;
  top: number;    // 0 - 90 (%)
  bottom: number; // 10 - 100 (%)
  left: number;   // 0 - 90 (%)
  right: number;  // 10 - 100 (%)
}

export interface DensityThresholds {
  batasPadat: number; // default 4
  batasMacet: number; // default 10
}

export interface DensityClassification {
  status: DensityStatus;
  reason: string;
}

export interface TrafficLog {
  id_log: string;
  timestamp: string;
  lokasi_jalan: string;
  motor: number;
  mobil: number;
  bus: number;
  truk: number;
  total_kendaraan: number;
  skor_smp: number;
  status_kepadatan: DensityStatus;
  sumber_input: string;
}

export interface SmpTimePoint {
  time: string;
  skor_smp: number;
  total_kendaraan: number;
}

export interface RawCocoPrediction {
  bbox: [number, number, number, number];
  class: string;
  score: number;
}
