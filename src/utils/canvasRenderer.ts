import type { DetectedVehicle, RoiConfig } from '../types/traffic';
import { getRoiBoundsPixels } from './trafficMath';

export interface RenderCanvasOptions {
  canvas: HTMLCanvasElement;
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  vehicles: DetectedVehicle[];
  roi: RoiConfig;
  showCountingLine: boolean;
  totalCrossed: number;
  fps?: number;
  inferenceMs?: number;
  isNightActive?: boolean;
}

export function drawDetectionFrame(options: RenderCanvasOptions): void {
  const {
    canvas,
    source,
    vehicles,
    roi,
    showCountingLine,
    totalCrossed,
    fps,
    inferenceMs,
    isNightActive = false,
  } = options;

  const naturalWidth =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const naturalHeight =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!naturalWidth || !naturalHeight) {
    return;
  }

  // Sync internal canvas resolution with native source dimensions to prevent distortion
  if (canvas.width !== naturalWidth || canvas.height !== naturalHeight) {
    canvas.width = naturalWidth;
    canvas.height = naturalHeight;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, naturalWidth, naturalHeight);
  ctx.drawImage(source, 0, 0, naturalWidth, naturalHeight);

  // Scale strokes and fonts proportionally to image resolution so overlays look crisp at 480p or 4K
  const scale = Math.max(0.75, Math.min(2.2, naturalWidth / 1000));
  const { x1, y1, x2, y2, midY } = getRoiBoundsPixels(naturalWidth, naturalHeight, roi);
  const roiW = x2 - x1;
  const roiH = y2 - y1;

  // 1. Draw Region of Interest (ROI) overlay
  if (roi.enabled && roiW > 4 && roiH > 4) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
    ctx.beginPath();
    ctx.rect(0, 0, naturalWidth, naturalHeight);
    ctx.rect(x1, y1, roiW, roiH);
    ctx.fill('evenodd');

    // Semi-transparent blue tint inside ROI
    ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
    ctx.fillRect(x1, y1, roiW, roiH);

    // Dashed ROI border
    ctx.strokeStyle = '#3B82F6';
    ctx.lineWidth = 2.5 * scale;
    ctx.setLineDash([10 * scale, 6 * scale]);
    ctx.strokeRect(x1, y1, roiW, roiH);
    ctx.setLineDash([]);

    // Solid corner brackets
    const corner = Math.min(24 * scale, roiW * 0.2, roiH * 0.2);
    ctx.strokeStyle = '#60A5FA';
    ctx.lineWidth = 3.5 * scale;
    ctx.beginPath();
    ctx.moveTo(x1, y1 + corner);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 + corner, y1);
    ctx.moveTo(x2 - corner, y1);
    ctx.lineTo(x2, y1);
    ctx.lineTo(x2, y1 + corner);
    ctx.moveTo(x1, y2 - corner);
    ctx.lineTo(x1, y2);
    ctx.lineTo(x1 + corner, y2);
    ctx.moveTo(x2 - corner, y2);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2, y2 - corner);
    ctx.stroke();

    // ROI Label badge at top-left of ROI box
    const roiFontSize = Math.round(13 * scale);
    ctx.font = `600 ${roiFontSize}px "Plus Jakarta Sans", sans-serif`;
    const roiLabel = 'Area Pantau (ROI)';
    const labelMetrics = ctx.measureText(roiLabel);
    const padX = 8 * scale;
    const padY = 4 * scale;
    const tagW = labelMetrics.width + padX * 2;
    const tagH = roiFontSize + padY * 2;
    const tagY = Math.max(4, y1 - tagH - 4 * scale);

    ctx.fillStyle = 'rgba(37, 99, 235, 0.92)';
    ctx.beginPath();
    ctx.roundRect(x1, tagY, tagW, tagH, 4 * scale);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'top';
    ctx.fillText(roiLabel, x1 + padX, tagY + padY);
    ctx.restore();
  }

  // 2. Draw Virtual Horizontal Counting Line (Video / Webcam modes)
  if (showCountingLine) {
    const lineLeft = roi.enabled ? x1 : 0;
    const lineRight = roi.enabled ? x2 : naturalWidth;
    const lineY = roi.enabled ? midY : naturalHeight / 2;

    ctx.save();
    ctx.strokeStyle = '#06B6D4';
    ctx.lineWidth = 3 * scale;
    ctx.setLineDash([12 * scale, 6 * scale]);
    ctx.beginPath();
    ctx.moveTo(lineLeft, lineY);
    ctx.lineTo(lineRight, lineY);
    ctx.stroke();
    ctx.setLineDash([]);

    const lineFont = Math.round(12 * scale);
    ctx.font = `600 ${lineFont}px "JetBrains Mono", monospace`;
    const lineText = `Garis Hitung · Melintas: ${totalCrossed}`;
    const textW = ctx.measureText(lineText).width;
    const px = 8 * scale;
    const py = 4 * scale;
    const boxW = textW + px * 2;
    const boxH = lineFont + py * 2;
    const boxX = Math.max(lineLeft + 8 * scale, lineRight - boxW - 8 * scale);
    const boxY = Math.max(4, lineY - boxH - 6 * scale);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 4 * scale);
    ctx.fill();

    ctx.fillStyle = '#22D3EE';
    ctx.textBaseline = 'top';
    ctx.fillText(lineText, boxX + px, boxY + py);
    ctx.restore();
  }

  // 3. Draw Bounding Boxes & Labels
  const labelFontSize = Math.round(13 * scale);
  ctx.font = `600 ${labelFontSize}px "Plus Jakarta Sans", sans-serif`;

  for (const v of vehicles) {
    const [bx, by, bw, bh] = v.bbox;
    ctx.save();

    if (v.inRoi) {
      ctx.strokeStyle = v.color;
      ctx.lineWidth = 2.6 * scale;
      ctx.strokeRect(bx, by, bw, bh);

      ctx.fillStyle = `${v.color}1F`;
      ctx.fillRect(bx, by, bw, bh);

      const pct = Math.round(v.score * 100);
      const text = `${v.label} ${pct}%`;
      const textWidth = ctx.measureText(text).width;
      const padX = 7 * scale;
      const padY = 4 * scale;
      const tagW = textWidth + padX * 2;
      const tagH = labelFontSize + padY * 2;
      const tagX = Math.max(0, Math.min(naturalWidth - tagW, bx));
      const tagY = by - tagH >= 0 ? by - tagH : by + 2 * scale;

      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.roundRect(tagX, tagY, tagW, tagH, 4 * scale);
      ctx.fill();

      ctx.fillStyle = v.cocoClass === 'motorcycle' ? '#0F172A' : '#FFFFFF';
      ctx.textBaseline = 'top';
      ctx.fillText(text, tagX + padX, tagY + padY);

      // Centroid marker
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(v.centroid.x, v.centroid.y, 4 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = v.color;
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
      ctx.lineWidth = 1.5 * scale;
      ctx.setLineDash([5 * scale, 5 * scale]);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  // 4. Draw "Mode Malam Aktif" indicator at top-left of canvas when active
  if (isNightActive) {
    ctx.save();
    const nightFont = Math.round(12 * scale);
    ctx.font = `600 ${nightFont}px "Plus Jakarta Sans", sans-serif`;
    const nightText = 'Mode Malam Aktif · Low-Light Boost';
    const tw = ctx.measureText(nightText).width;
    const px = 10 * scale;
    const py = 5 * scale;
    const w = tw + px * 2;
    const h = nightFont + py * 2;
    const x = 12 * scale;
    const y = 12 * scale;

    ctx.fillStyle = 'rgba(30, 41, 59, 0.88)';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 1.5 * scale;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 5 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FDE68A';
    ctx.textBaseline = 'top';
    ctx.fillText(nightText, x + px, y + py);
    ctx.restore();
  }

  // 5. Draw subtle FPS / Inference HUD badge at top-right of canvas
  if (typeof fps === 'number' || typeof inferenceMs === 'number') {
    ctx.save();
    const hudFont = Math.round(12 * scale);
    ctx.font = `600 ${hudFont}px "JetBrains Mono", monospace`;
    const hudText =
      typeof fps === 'number' && fps > 0
        ? `${fps.toFixed(1)} FPS`
        : typeof inferenceMs === 'number' && inferenceMs > 0
          ? `Inferensi ${Math.round(inferenceMs)} ms`
          : '';
    if (hudText) {
      const tw = ctx.measureText(hudText).width;
      const px = 9 * scale;
      const py = 5 * scale;
      const w = tw + px * 2;
      const h = hudFont + py * 2;
      const x = naturalWidth - w - 12 * scale;
      const y = 12 * scale;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5 * scale);
      ctx.fill();

      ctx.fillStyle = '#F8FAFC';
      ctx.textBaseline = 'top';
      ctx.fillText(hudText, x + px, y + py);
    }
    ctx.restore();
  }
}
