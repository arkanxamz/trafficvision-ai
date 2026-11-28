import type { NightModeOption } from '../types/traffic';
import { NIGHT_LUMINANCE_THRESHOLD } from './trafficMath';

export interface PreprocessResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  avgLuminance: number;
  isNightActive: boolean;
}

/**
 * Menghitung rata-rata luminance piksel (0-255) menggunakan sampling cepat
 * pada kanvas kecil 64x36 agar bebas beban CPU/GPU.
 */
export function measureFrameLuminance(
  source: HTMLVideoElement | HTMLImageElement,
  sampleCanvas: HTMLCanvasElement
): number {
  const sw = 64;
  const sh = 36;
  if (sampleCanvas.width !== sw || sampleCanvas.height !== sh) {
    sampleCanvas.width = sw;
    sampleCanvas.height = sh;
  }
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 128;

  ctx.filter = 'none';
  ctx.drawImage(source, 0, 0, sw, sh);
  const { data } = ctx.getImageData(0, 0, sw, sh);

  let sum = 0;
  const pixelCount = sw * sh;
  for (let i = 0; i < data.length; i += 4) {
    // Rec. 601 perceived luminance
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return Math.round(sum / pixelCount);
}

/**
 * Menggambar frame ke offscreen preprocessing canvas sebelum dikirim ke model.detect().
 * Jika Mode Malam aktif (Auto saat gelap atau Aktif manual), terapkan filter peningkatan low-light.
 */
export function preprocessFrameForDetection(
  source: HTMLVideoElement | HTMLImageElement,
  prepCanvas: HTMLCanvasElement,
  sampleCanvas: HTMLCanvasElement,
  nightModeOption: NightModeOption
): PreprocessResult | null {
  const naturalWidth =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const naturalHeight =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;

  if (!naturalWidth || !naturalHeight) {
    return null;
  }

  const avgLuminance = measureFrameLuminance(source, sampleCanvas);
  const isNightActive =
    nightModeOption === 'on' ||
    (nightModeOption === 'auto' && avgLuminance < NIGHT_LUMINANCE_THRESHOLD);

  if (prepCanvas.width !== naturalWidth || prepCanvas.height !== naturalHeight) {
    prepCanvas.width = naturalWidth;
    prepCanvas.height = naturalHeight;
  }

  const ctx = prepCanvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.clearRect(0, 0, naturalWidth, naturalHeight);
  ctx.filter = isNightActive
    ? 'brightness(1.45) contrast(1.35) saturate(1.15)'
    : 'none';
  ctx.drawImage(source, 0, 0, naturalWidth, naturalHeight);
  ctx.filter = 'none';
  ctx.restore();

  return {
    canvas: prepCanvas,
    width: naturalWidth,
    height: naturalHeight,
    avgLuminance,
    isNightActive,
  };
}
