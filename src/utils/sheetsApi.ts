import type { DensityStatus, TrafficLog } from '../types/traffic';

export const DEFAULT_API_URL = 'PASTE_URL_EXEC_KAMU_DISINI';

const STORAGE_API_KEY = 'trafficvision_apps_script_url';
const STORAGE_LOCAL_LOGS_KEY = 'trafficvision_demo_logs_v1';

export const SAMPLE_TRAFFIC_LOGS: TrafficLog[] = [
  {
    id_log: 'LOG-20261127-001',
    timestamp: '2026-11-27T07:15:00+07:00',
    lokasi_jalan: 'Jl. Ahmad Yani',
    motor: 18,
    mobil: 8,
    bus: 1,
    truk: 1,
    total_kendaraan: 28,
    skor_smp: 19.2,
    status_kepadatan: 'Macet',
    sumber_input: 'Video MP4',
  },
  {
    id_log: 'LOG-20261127-002',
    timestamp: '2026-11-27T07:45:00+07:00',
    lokasi_jalan: 'Jl. Ahmad Yani',
    motor: 12,
    mobil: 6,
    bus: 1,
    truk: 0,
    total_kendaraan: 19,
    skor_smp: 12.8,
    status_kepadatan: 'Padat',
    sumber_input: 'Video MP4',
  },
  {
    id_log: 'LOG-20261127-003',
    timestamp: '2026-11-27T08:20:00+07:00',
    lokasi_jalan: 'Jl. Jenderal Sudirman',
    motor: 21,
    mobil: 9,
    bus: 2,
    truk: 1,
    total_kendaraan: 33,
    skor_smp: 23.4,
    status_kepadatan: 'Macet',
    sumber_input: 'Kamera Live',
  },
  {
    id_log: 'LOG-20261127-004',
    timestamp: '2026-11-27T09:10:00+07:00',
    lokasi_jalan: 'Jl. Diponegoro',
    motor: 5,
    mobil: 3,
    bus: 0,
    truk: 0,
    total_kendaraan: 8,
    skor_smp: 5.0,
    status_kepadatan: 'Lancar',
    sumber_input: 'Foto Jalan',
  },
  {
    id_log: 'LOG-20261127-005',
    timestamp: '2026-11-27T10:05:00+07:00',
    lokasi_jalan: 'Jl. Gatot Subroto',
    motor: 9,
    mobil: 5,
    bus: 1,
    truk: 1,
    total_kendaraan: 16,
    skor_smp: 12.6,
    status_kepadatan: 'Padat',
    sumber_input: 'Video MP4',
  },
  {
    id_log: 'LOG-20261127-006',
    timestamp: '2026-11-27T11:30:00+07:00',
    lokasi_jalan: 'Jl. Diponegoro',
    motor: 4,
    mobil: 2,
    bus: 0,
    truk: 0,
    total_kendaraan: 6,
    skor_smp: 3.6,
    status_kepadatan: 'Lancar',
    sumber_input: 'Kamera Live',
  },
  {
    id_log: 'LOG-20261127-007',
    timestamp: '2026-11-27T12:40:00+07:00',
    lokasi_jalan: 'Jl. Ahmad Yani',
    motor: 10,
    mobil: 4,
    bus: 0,
    truk: 1,
    total_kendaraan: 15,
    skor_smp: 10.0,
    status_kepadatan: 'Padat',
    sumber_input: 'Foto Jalan',
  },
  {
    id_log: 'LOG-20261127-008',
    timestamp: '2026-11-27T16:55:00+07:00',
    lokasi_jalan: 'Jl. Jenderal Sudirman',
    motor: 15,
    mobil: 7,
    bus: 2,
    truk: 0,
    total_kendaraan: 24,
    skor_smp: 17.0,
    status_kepadatan: 'Macet',
    sumber_input: 'Video MP4',
  },
];

export function isApiConfigured(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed === DEFAULT_API_URL) {
    return false;
  }
  return /^https?:\/\/.+/i.test(trimmed);
}

export function getStoredApiUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_API_KEY);
    return saved && saved.trim() ? saved.trim() : DEFAULT_API_URL;
  } catch {
    return DEFAULT_API_URL;
  }
}

export function saveStoredApiUrl(url: string): string {
  const cleaned = url.trim() || DEFAULT_API_URL;
  try {
    localStorage.setItem(STORAGE_API_KEY, cleaned);
  } catch {
    // Ignore storage quota issues
  }
  return cleaned;
}

export function resetStoredApiUrl(): string {
  try {
    localStorage.removeItem(STORAGE_API_KEY);
  } catch {
    // Ignore
  }
  return DEFAULT_API_URL;
}

function loadDemoLogs(): TrafficLog[] {
  try {
    const raw = localStorage.getItem(STORAGE_LOCAL_LOGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // Fallback to seed data
  }
  return [...SAMPLE_TRAFFIC_LOGS];
}

function saveDemoLogs(logs: TrafficLog[]): void {
  try {
    localStorage.setItem(STORAGE_LOCAL_LOGS_KEY, JSON.stringify(logs));
  } catch {
    // Ignore
  }
}

export interface AddLogPayload {
  lokasi_jalan: string;
  motor: number;
  mobil: number;
  bus: number;
  truk: number;
  skor_smp: number;
  status_kepadatan: DensityStatus;
  sumber_input: string;
}

function normalizeLogItem(raw: Record<string, unknown>, idx: number): TrafficLog {
  const motor = Number(raw.motor) || 0;
  const mobil = Number(raw.mobil) || 0;
  const bus = Number(raw.bus) || 0;
  const truk = Number(raw.truk) || 0;
  const total = Number(raw.total_kendaraan) || motor + mobil + bus + truk;
  const statusRaw = String(raw.status_kepadatan || 'Lancar');
  const status_kepadatan: DensityStatus =
    statusRaw === 'Macet' || statusRaw === 'Padat' ? statusRaw : 'Lancar';

  return {
    id_log: String(raw.id_log || `LOG-${idx + 1}`),
    timestamp: String(raw.timestamp || new Date().toISOString()),
    lokasi_jalan: String(raw.lokasi_jalan || 'Jl. Ahmad Yani'),
    motor,
    mobil,
    bus,
    truk,
    total_kendaraan: total,
    skor_smp: Number(raw.skor_smp) || 0,
    status_kepadatan,
    sumber_input: String(raw.sumber_input || 'Foto Jalan'),
  };
}

export async function fetchTrafficLogs(
  apiUrl: string
): Promise<{ logs: TrafficLog[]; mode: 'remote' | 'demo' }> {
  if (!isApiConfigured(apiUrl)) {
    return { logs: loadDemoLogs(), mode: 'demo' };
  }

  const res = await fetch(apiUrl);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: Gagal mengambil data dari Google Sheets.`);
  }
  const data = await res.json();
  if (data.status !== 'success' || !Array.isArray(data.logs)) {
    throw new Error(data.message || 'Format respons Google Apps Script tidak valid.');
  }

  return {
    logs: data.logs.map((item: Record<string, unknown>, idx: number) =>
      normalizeLogItem(item, idx)
    ),
    mode: 'remote',
  };
}

export async function addTrafficLog(
  apiUrl: string,
  payload: AddLogPayload
): Promise<{ log: TrafficLog; mode: 'remote' | 'demo' }> {
  const total_kendaraan =
    payload.motor + payload.mobil + payload.bus + payload.truk;

  if (!isApiConfigured(apiUrl)) {
    const newLog: TrafficLog = {
      id_log: `LOG-${Date.now().toString().slice(-6)}`,
      timestamp: new Date().toISOString(),
      lokasi_jalan: payload.lokasi_jalan.trim() || 'Jl. Ahmad Yani',
      motor: payload.motor,
      mobil: payload.mobil,
      bus: payload.bus,
      truk: payload.truk,
      total_kendaraan,
      skor_smp: payload.skor_smp,
      status_kepadatan: payload.status_kepadatan,
      sumber_input: payload.sumber_input,
    };
    const existing = loadDemoLogs();
    const updated = [newLog, ...existing];
    saveDemoLogs(updated);
    return { log: newLog, mode: 'demo' };
  }

  // Wajib text/plain;charset=utf-8 agar bebas CORS preflight pada Google Apps Script
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'add_log',
      lokasi_jalan: payload.lokasi_jalan.trim() || 'Jl. Ahmad Yani',
      motor: payload.motor,
      mobil: payload.mobil,
      bus: payload.bus,
      truk: payload.truk,
      skor_smp: payload.skor_smp,
      status_kepadatan: payload.status_kepadatan,
      sumber_input: payload.sumber_input,
    }),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: Gagal menyimpan snapshot ke Google Sheets.`);
  }
  const data = await res.json();
  if (data.status && data.status !== 'success') {
    throw new Error(data.message || 'Apps Script menolak penyimpanan log.');
  }

  const savedLog: TrafficLog = data.log
    ? normalizeLogItem(data.log, 0)
    : {
        id_log: data.id_log || `LOG-${Date.now().toString().slice(-6)}`,
        timestamp: new Date().toISOString(),
        lokasi_jalan: payload.lokasi_jalan.trim() || 'Jl. Ahmad Yani',
        motor: payload.motor,
        mobil: payload.mobil,
        bus: payload.bus,
        truk: payload.truk,
        total_kendaraan,
        skor_smp: payload.skor_smp,
        status_kepadatan: payload.status_kepadatan,
        sumber_input: payload.sumber_input,
      };

  return { log: savedLog, mode: 'remote' };
}

export async function deleteTrafficLog(
  apiUrl: string,
  id_log: string
): Promise<{ mode: 'remote' | 'demo' }> {
  if (!isApiConfigured(apiUrl)) {
    const existing = loadDemoLogs();
    const updated = existing.filter((item) => item.id_log !== id_log);
    saveDemoLogs(updated);
    return { mode: 'demo' };
  }

  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'delete_log',
      id_log,
    }),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: Gagal menghapus log dari Google Sheets.`);
  }
  const data = await res.json();
  if (data.status && data.status !== 'success') {
    throw new Error(data.message || 'Gagal menghapus baris log.');
  }

  return { mode: 'remote' };
}
