import type {
  CocoVehicleClass,
  DetectedVehicle,
  MovementStatus,
  VehicleCounts,
} from '../types/traffic';
import { VEHICLE_CLASS_MAP } from './trafficMath';

export interface TrackedObject {
  id: number;
  cx: number;
  cy: number;
  prevY: number;
  cocoClass: CocoVehicleClass;
  crossed: boolean;
  missedFrames: number;
}

export interface TrackerUpdateResult {
  totalCrossed: number;
  crossedByClass: VehicleCounts;
  activeTracks: TrackedObject[];
  avgNormalizedSpeed: number; // fraction of frame diagonal moved per second
  movementStatus: MovementStatus;
  stagnantDurationMs: number;
}

// Normalized frame-diagonal speed thresholds (per second):
// < 0.016 diag/sec (~16px/s on 1000px frame) => Stagnan (Berhenti / Merayap)
// < 0.048 diag/sec (~48px/s on 1000px frame) => Melambat
// >= 0.048 diag/sec => Lancar
const STAGNANT_SPEED_THRESHOLD = 0.016;
const SLOW_SPEED_THRESHOLD = 0.048;

/**
 * Nearest-neighbor centroid tracker for:
 * 1. Estimating cumulative vehicles crossing a horizontal virtual counting line.
 * 2. Tracking average centroid movement speed inside ROI and sustained stagnation duration.
 */
export class CentroidTracker {
  private nextId = 1;
  private tracks: Map<number, TrackedObject> = new Map();
  private totalCrossed = 0;
  private crossedByClass: VehicleCounts = { motor: 0, mobil: 0, bus: 0, truk: 0 };
  private readonly maxMissedFrames: number;

  private lastTimestampMs: number | null = null;
  private speedHistory: number[] = [];
  private stagnantStartMs: number | null = null;
  private stagnantDurationMs = 0;
  private lastMovementStatus: MovementStatus = 'Lancar';

  constructor(maxMissedFrames = 10) {
    this.maxMissedFrames = maxMissedFrames;
  }

  public reset(): void {
    this.nextId = 1;
    this.tracks.clear();
    this.totalCrossed = 0;
    this.crossedByClass = { motor: 0, mobil: 0, bus: 0, truk: 0 };
    this.lastTimestampMs = null;
    this.speedHistory = [];
    this.stagnantStartMs = null;
    this.stagnantDurationMs = 0;
    this.lastMovementStatus = 'Lancar';
  }

  public getTotalCrossed(): number {
    return this.totalCrossed;
  }

  public getCrossedByClass(): VehicleCounts {
    return { ...this.crossedByClass };
  }

  public update(
    detections: DetectedVehicle[],
    countingLineY: number,
    frameDiagonal: number,
    timestampMs: number = Date.now()
  ): TrackerUpdateResult {
    const dtMs =
      this.lastTimestampMs !== null
        ? Math.max(16, timestampMs - this.lastTimestampMs)
        : 100;
    this.lastTimestampMs = timestampMs;

    // Only track vehicles inside ROI
    const candidates = detections.filter((d) => d.inRoi);
    const safeDiag = Math.max(100, frameDiagonal);
    const maxDistance = Math.max(45, safeDiag * 0.085);

    if (candidates.length === 0) {
      for (const [id, track] of this.tracks.entries()) {
        track.missedFrames += 1;
        if (track.missedFrames > this.maxMissedFrames) {
          this.tracks.delete(id);
        }
      }
      this.stagnantStartMs = null;
      this.stagnantDurationMs = 0;
      this.lastMovementStatus = 'Lancar';
      return this.snapshot(0);
    }

    const trackList = Array.from(this.tracks.values());
    const matchedTrackIds = new Set<number>();
    const matchedCandidateIndices = new Set<number>();

    // Compute all valid candidate-track distance pairs, greedily assign nearest first
    const pairs: { trackId: number; candIdx: number; dist: number }[] = [];
    for (const track of trackList) {
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        const dx = track.cx - cand.centroid.x;
        const dy = track.cy - cand.centroid.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= maxDistance) {
          pairs.push({ trackId: track.id, candIdx: i, dist });
        }
      }
    }

    pairs.sort((a, b) => a.dist - b.dist);

    let speedSum = 0;
    let speedCount = 0;

    for (const pair of pairs) {
      if (matchedTrackIds.has(pair.trackId) || matchedCandidateIndices.has(pair.candIdx)) {
        continue;
      }
      const track = this.tracks.get(pair.trackId)!;
      const cand = candidates[pair.candIdx];

      const prevY = track.cy;
      const newY = cand.centroid.y;

      // Normalized displacement per second for framerate-independent movement estimation
      const normSpeed = (pair.dist / safeDiag) * (1000 / dtMs);
      speedSum += normSpeed;
      speedCount += 1;

      track.prevY = prevY;
      track.cx = cand.centroid.x;
      track.cy = newY;
      track.cocoClass = cand.cocoClass;
      track.missedFrames = 0;

      // Check virtual horizontal counting line crossing (either direction)
      if (!track.crossed) {
        const crossedDown = prevY < countingLineY && newY >= countingLineY;
        const crossedUp = prevY > countingLineY && newY <= countingLineY;
        if (crossedDown || crossedUp) {
          track.crossed = true;
          this.totalCrossed += 1;
          const countKey = VEHICLE_CLASS_MAP[track.cocoClass].countKey;
          this.crossedByClass[countKey] += 1;
        }
      }

      matchedTrackIds.add(pair.trackId);
      matchedCandidateIndices.add(pair.candIdx);
    }

    // Increment missedFrames on unmatched existing tracks
    for (const track of trackList) {
      if (!matchedTrackIds.has(track.id)) {
        track.missedFrames += 1;
        if (track.missedFrames > this.maxMissedFrames) {
          this.tracks.delete(track.id);
        }
      }
    }

    // Register unmatched detections as new tracks
    for (let i = 0; i < candidates.length; i++) {
      if (!matchedCandidateIndices.has(i)) {
        const cand = candidates[i];
        const id = this.nextId++;
        this.tracks.set(id, {
          id,
          cx: cand.centroid.x,
          cy: cand.centroid.y,
          prevY: cand.centroid.y,
          cocoClass: cand.cocoClass,
          crossed: false,
          missedFrames: 0,
        });
      }
    }

    // Smooth average speed across last 5 updates
    let avgSpeed = 0;
    if (speedCount > 0) {
      const frameAvgSpeed = speedSum / speedCount;
      this.speedHistory.push(frameAvgSpeed);
      if (this.speedHistory.length > 5) {
        this.speedHistory.shift();
      }
      avgSpeed =
        this.speedHistory.reduce((acc, s) => acc + s, 0) / this.speedHistory.length;

      if (avgSpeed < STAGNANT_SPEED_THRESHOLD) {
        this.lastMovementStatus = 'Stagnan';
      } else if (avgSpeed < SLOW_SPEED_THRESHOLD) {
        this.lastMovementStatus = 'Melambat';
      } else {
        this.lastMovementStatus = 'Lancar';
      }
    } else if (this.speedHistory.length > 0) {
      avgSpeed =
        this.speedHistory.reduce((acc, s) => acc + s, 0) / this.speedHistory.length;
    }

    // Track sustained stagnation duration when >= 4 vehicles in ROI are Stagnan
    if (candidates.length >= 4 && this.lastMovementStatus === 'Stagnan') {
      if (this.stagnantStartMs === null) {
        this.stagnantStartMs = timestampMs;
        this.stagnantDurationMs = 0;
      } else {
        this.stagnantDurationMs = timestampMs - this.stagnantStartMs;
      }
    } else {
      this.stagnantStartMs = null;
      this.stagnantDurationMs = 0;
    }

    return this.snapshot(avgSpeed);
  }

  private snapshot(avgNormalizedSpeed: number): TrackerUpdateResult {
    return {
      totalCrossed: this.totalCrossed,
      crossedByClass: { ...this.crossedByClass },
      activeTracks: Array.from(this.tracks.values()),
      avgNormalizedSpeed,
      movementStatus: this.lastMovementStatus,
      stagnantDurationMs: this.stagnantDurationMs,
    };
  }
}
