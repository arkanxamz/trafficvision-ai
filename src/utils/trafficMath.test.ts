import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRoadOccupancy,
  calculateSmpScore,
  classifyDensity,
  classifyTrafficDensity3Metrics,
  computeAnalyticsSummary,
  DEFAULT_CONFIDENCE_THRESHOLD,
  DEFAULT_ROI,
  DEFAULT_THRESHOLDS,
  evaluateFramePredictions,
  getEffectiveConfidenceThreshold,
  isPointInRoi,
  logsToCsv,
  TemporalSmoother,
} from './trafficMath';
import { CentroidTracker } from './centroidTracker';
import type { DetectedVehicle, TrafficLog } from '../types/traffic';

test('calculateSmpScore follows exact Indonesian SMP weights', () => {
  assert.equal(calculateSmpScore({ motor: 10, mobil: 5, bus: 1, truk: 1 }), 13);
  assert.equal(calculateSmpScore({ motor: 3, mobil: 2, bus: 0, truk: 0 }), 3.2);
  assert.equal(calculateSmpScore({ motor: 0, mobil: 0, bus: 0, truk: 0 }), 0);
});

test('new default thresholds are batasPadat=4, batasMacet=10, confidence=0.28', () => {
  assert.equal(DEFAULT_THRESHOLDS.batasPadat, 4);
  assert.equal(DEFAULT_THRESHOLDS.batasMacet, 10);
  assert.equal(DEFAULT_CONFIDENCE_THRESHOLD, 0.28);

  assert.equal(classifyDensity(3.9, DEFAULT_THRESHOLDS), 'Lancar');
  assert.equal(classifyDensity(4.0, DEFAULT_THRESHOLDS), 'Padat');
  assert.equal(classifyDensity(10.0, DEFAULT_THRESHOLDS), 'Padat');
  assert.equal(classifyDensity(10.1, DEFAULT_THRESHOLDS), 'Macet');
});

test('getEffectiveConfidenceThreshold lowers threshold in Night Mode with 0.22 floor', () => {
  assert.equal(getEffectiveConfidenceThreshold(0.28, false), 0.28);
  assert.equal(getEffectiveConfidenceThreshold(0.28, true), 0.22);
  assert.equal(getEffectiveConfidenceThreshold(0.40, true), 0.34);
  assert.equal(getEffectiveConfidenceThreshold(0.25, true), 0.22);
  // Respect explicit user threshold below 0.22
  assert.equal(getEffectiveConfidenceThreshold(0.18, true), 0.18);
});

test('calculateRoadOccupancy computes exact 2D union area without double-counting overlap', () => {
  const fullRoi = { enabled: true, top: 0, bottom: 100, left: 0, right: 100 };
  const makeBox = (x: number, y: number, w: number, h: number): DetectedVehicle => ({
    cocoClass: 'car',
    label: 'Mobil',
    color: '#3B82F6',
    score: 0.8,
    bbox: [x, y, w, h],
    centroid: { x: x + w / 2, y: y + h / 2 },
    inRoi: true,
  });

  // Two identical 500x500 boxes on 1000x1000 frame -> union area is still 25% (not 50%)
  const occOverlap = calculateRoadOccupancy(
    [makeBox(0, 0, 500, 500), makeBox(0, 0, 500, 500)],
    1000,
    1000,
    fullRoi
  );
  assert.equal(occOverlap, 25.0);

  // Two disjoint 500x500 boxes -> 50%
  const occDisjoint = calculateRoadOccupancy(
    [makeBox(0, 0, 500, 500), makeBox(500, 500, 500, 500)],
    1000,
    1000,
    fullRoi
  );
  assert.equal(occDisjoint, 50.0);
});

test('TemporalSmoother computes 5-frame moving average and resets cleanly', () => {
  const smoother = new TemporalSmoother(5);
  smoother.push({ motor: 2, mobil: 2, bus: 0, truk: 0 }, 2.8, 10);
  smoother.push({ motor: 2, mobil: 2, bus: 0, truk: 0 }, 2.8, 10);
  smoother.push({ motor: 2, mobil: 2, bus: 0, truk: 0 }, 2.8, 10);
  smoother.push({ motor: 2, mobil: 2, bus: 0, truk: 0 }, 2.8, 10);
  // Single frame spike to 12 mobil
  const res = smoother.push({ motor: 2, mobil: 12, bus: 0, truk: 0 }, 12.8, 60);
  assert.equal(res.counts.mobil, 4); // (2*4 + 12) / 5 = 4
  assert.equal(res.smpScore, 4.8);   // (2.8*4 + 12.8) / 5 = 4.8
  assert.equal(res.occupancy, 20.0); // (10*4 + 60) / 5 = 20

  smoother.reset();
  const afterReset = smoother.push({ motor: 0, mobil: 1, bus: 0, truk: 0 }, 1.0, 5);
  assert.equal(afterReset.counts.mobil, 1);
});

test('classifyTrafficDensity3Metrics enforces all Macet, Padat, and Lancar rules', () => {
  // 1. Macet via Occupancy >= 45% even if SMP is low
  const occMacet = classifyTrafficDensity3Metrics({
    smpScore: 5.0,
    occupancyPercent: 48,
    totalVehiclesInRoi: 5,
    movementStatus: 'Lancar',
    stagnantDurationMs: 0,
    isDynamicSource: true,
    thresholds: DEFAULT_THRESHOLDS,
  });
  assert.equal(occMacet.status, 'Macet');
  assert.ok(occMacet.reason.includes('Okupansi 48%'));

  // 2. Macet via >= 4 vehicles Stagnan for >= 2000ms
  const stagnantMacet = classifyTrafficDensity3Metrics({
    smpScore: 3.2,
    occupancyPercent: 20,
    totalVehiclesInRoi: 4,
    movementStatus: 'Stagnan',
    stagnantDurationMs: 2200,
    isDynamicSource: true,
    thresholds: DEFAULT_THRESHOLDS,
  });
  assert.equal(stagnantMacet.status, 'Macet');
  assert.ok(stagnantMacet.reason.includes('stagnan'));

  // 3. Stagnan < 2000ms is Padat (>= 3 vehicles slow/stagnan), NOT yet Macet
  const stagnantShort = classifyTrafficDensity3Metrics({
    smpScore: 3.2,
    occupancyPercent: 20,
    totalVehiclesInRoi: 4,
    movementStatus: 'Stagnan',
    stagnantDurationMs: 1200,
    isDynamicSource: true,
    thresholds: DEFAULT_THRESHOLDS,
  });
  assert.equal(stagnantShort.status, 'Padat');

  // 4. Padat via Occupancy >= 25%
  const occPadat = classifyTrafficDensity3Metrics({
    smpScore: 2.0,
    occupancyPercent: 28,
    totalVehiclesInRoi: 2,
    movementStatus: 'Lancar',
    stagnantDurationMs: 0,
    isDynamicSource: true,
    thresholds: DEFAULT_THRESHOLDS,
  });
  assert.equal(occPadat.status, 'Padat');

  // 5. Lancar when below all thresholds
  const lancar = classifyTrafficDensity3Metrics({
    smpScore: 2.4,
    occupancyPercent: 12,
    totalVehiclesInRoi: 2,
    movementStatus: 'Lancar',
    stagnantDurationMs: 0,
    isDynamicSource: true,
    thresholds: DEFAULT_THRESHOLDS,
  });
  assert.equal(lancar.status, 'Lancar');
});

test('isPointInRoi and evaluateFramePredictions filter non-vehicles and outside ROI', () => {
  const roi = { enabled: true, top: 20, bottom: 80, left: 10, right: 90 };
  assert.equal(isPointInRoi(500, 500, 1000, 1000, roi), true);
  assert.equal(isPointInRoi(50, 500, 1000, 1000, roi), false);

  const predictions = [
    { class: 'person', score: 0.95, bbox: [400, 400, 50, 100] as [number, number, number, number] },
    { class: 'car', score: 0.85, bbox: [400, 400, 100, 80] as [number, number, number, number] },
    { class: 'motorcycle', score: 0.25, bbox: [300, 500, 40, 60] as [number, number, number, number] }, // below 0.28
    { class: 'bus', score: 0.78, bbox: [500, 500, 120, 90] as [number, number, number, number] },
    { class: 'truck', score: 0.82, bbox: [10, 10, 40, 40] as [number, number, number, number] }, // outside default ROI
  ];

  const result = evaluateFramePredictions(
    predictions,
    1000,
    1000,
    DEFAULT_CONFIDENCE_THRESHOLD,
    DEFAULT_ROI,
    DEFAULT_THRESHOLDS
  );

  assert.equal(result.counts.mobil, 1);
  assert.equal(result.counts.bus, 1);
  assert.equal(result.totalInFrame, 2);
  assert.equal(result.smpScore, 3.0);
  assert.equal(result.status, 'Lancar');
});

test('CentroidTracker counts line crossings and detects Stagnan traffic over 2+ seconds', () => {
  const tracker = new CentroidTracker(5);
  const makeCar = (cx: number, cy: number): DetectedVehicle => ({
    cocoClass: 'car',
    label: 'Mobil',
    color: '#3B82F6',
    score: 0.9,
    bbox: [cx - 25, cy - 20, 50, 40],
    centroid: { x: cx, y: cy },
    inRoi: true,
  });

  // Crossing test
  let snap = tracker.update([makeCar(200, 260)], 300, 1000, 1000);
  assert.equal(snap.totalCrossed, 0);
  snap = tracker.update([makeCar(204, 315)], 300, 1000, 1200);
  assert.equal(snap.totalCrossed, 1);
  assert.equal(snap.movementStatus, 'Lancar');

  // Stagnation test with 4 stopped vehicles over 2.5 seconds
  tracker.reset();
  const stoppedCars = [
    makeCar(200, 400),
    makeCar(320, 400),
    makeCar(440, 400),
    makeCar(560, 400),
  ];
  tracker.update(stoppedCars, 300, 1000, 0);
  tracker.update(stoppedCars, 300, 1000, 1000);
  const stuckSnap = tracker.update(stoppedCars, 300, 1000, 3500);
  assert.equal(stuckSnap.movementStatus, 'Stagnan');
  assert.ok(stuckSnap.stagnantDurationMs >= 2000);
});

test('computeAnalyticsSummary and logsToCsv remain intact', () => {
  const logs: TrafficLog[] = [
    {
      id_log: 'LOG-1',
      timestamp: '2026-11-27T08:00:00+07:00',
      lokasi_jalan: 'Jl. Ahmad Yani, Utara',
      motor: 10,
      mobil: 5,
      bus: 1,
      truk: 1,
      total_kendaraan: 17,
      skor_smp: 13.0,
      status_kepadatan: 'Macet',
      sumber_input: 'Video MP4',
    },
  ];
  const summary = computeAnalyticsSummary(logs);
  assert.equal(summary.totalLogs, 1);
  assert.equal(summary.macetCount, 1);
  const csv = logsToCsv(logs);
  assert.ok(csv.includes('"Jl. Ahmad Yani, Utara"'));
});
