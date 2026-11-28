import { useCallback, useEffect, useRef, useState } from 'react';
import type * as cocoSsd from '@tensorflow-models/coco-ssd';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudUpload,
  FileVideo,
  Gauge,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Moon,
  OctagonAlert,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Save,
  ScanEye,
  SlidersHorizontal,
  Sparkles,
  StopCircle,
  Upload,
} from 'lucide-react';
import type {
  DensityStatus,
  DensityThresholds,
  DetectedVehicle,
  InputSourceMode,
  ModelStatus,
  MovementStatus,
  NightModeOption,
  RawCocoPrediction,
  RoiConfig,
  SmpTimePoint,
  VehicleCounts,
} from '../types/traffic';
import {
  classifyTrafficDensity3Metrics,
  DEFAULT_CONFIDENCE_THRESHOLD,
  DEFAULT_ROI,
  DEFAULT_THRESHOLDS,
  EMPTY_COUNTS,
  evaluateFramePredictions,
  getEffectiveConfidenceThreshold,
  getRoiBoundsPixels,
  TemporalSmoother,
  VEHICLE_CLASS_MAP,
} from '../utils/trafficMath';
import { CentroidTracker } from '../utils/centroidTracker';
import { preprocessFrameForDetection } from '../utils/imagePreprocess';
import { drawDetectionFrame } from '../utils/canvasRenderer';
import { RealtimeSmpChart } from './RealtimeSmpChart';

const SAMPLE_PHOTOS = [
  {
    id: 'padat',
    label: 'Sampel Jalan Padat',
    roadName: 'Jl. Ahmad Yani',
    src: '/src/assets/images/cctv_jalan_padat_1795851699913.jpg',
  },
  {
    id: 'lancar',
    label: 'Sampel Jalan Lancar',
    roadName: 'Jl. Diponegoro',
    src: '/src/assets/images/cctv_jalan_lancar_1795851700213.jpg',
  },
] as const;

interface LiveDetectionStudioProps {
  model: cocoSsd.ObjectDetection | null;
  modelStatus: ModelStatus;
  apiConfigured: boolean;
  onSaveSnapshot: (payload: {
    lokasi_jalan: string;
    motor: number;
    mobil: number;
    bus: number;
    truk: number;
    skor_smp: number;
    status_kepadatan: DensityStatus;
    sumber_input: string;
  }) => Promise<{ mode: 'remote' | 'demo' }>;
}

export function LiveDetectionStudio({
  model,
  modelStatus,
  apiConfigured,
  onSaveSnapshot,
}: LiveDetectionStudioProps) {
  // Source & road location state
  const [sourceMode, setSourceMode] = useState<InputSourceMode>('photo');
  const [roadName, setRoadName] = useState<string>('Jl. Ahmad Yani');

  // Video state
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoFileName, setVideoFileName] = useState<string>('');
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(false);
  const [isVideoLoop, setIsVideoLoop] = useState<boolean>(true);

  // Webcam state
  const [isWebcamActive, setIsWebcamActive] = useState<boolean>(false);
  const [webcamError, setWebcamError] = useState<string | null>(null);

  // Photo state
  const [photoSrc, setPhotoSrc] = useState<string>(SAMPLE_PHOTOS[0].src);
  const [photoLabel, setPhotoLabel] = useState<string>(SAMPLE_PHOTOS[0].label);
  const [photoLoaded, setPhotoLoaded] = useState<boolean>(false);
  const [isAnalyzingPhoto, setIsAnalyzingPhoto] = useState<boolean>(false);

  // Calibration, Night Mode & ROI state
  const [confidenceThreshold, setConfidenceThreshold] = useState<number>(
    DEFAULT_CONFIDENCE_THRESHOLD
  );
  const [thresholds, setThresholds] = useState<DensityThresholds>(DEFAULT_THRESHOLDS);
  const [roi, setRoi] = useState<RoiConfig>(DEFAULT_ROI);
  const [nightModeOption, setNightModeOption] = useState<NightModeOption>('auto');
  const [isNightActive, setIsNightActive] = useState<boolean>(false);
  const [avgLuminance, setAvgLuminance] = useState<number | null>(null);

  // Live 3-metric state
  const [counts, setCounts] = useState<VehicleCounts>(EMPTY_COUNTS);
  const [totalInFrame, setTotalInFrame] = useState<number>(0);
  const [totalCrossed, setTotalCrossed] = useState<number>(0);
  const [smpScore, setSmpScore] = useState<number>(0);
  const [occupancyPercent, setOccupancyPercent] = useState<number>(0);
  const [movementStatus, setMovementStatus] = useState<MovementStatus>('Statis');
  const [densityStatus, setDensityStatus] = useState<DensityStatus>('Lancar');
  const [densityReason, setDensityReason] = useState<string>(
    'Lancar — Menunggu deteksi objek kendaraan'
  );
  const [fps, setFps] = useState<number>(0);
  const [inferenceMs, setInferenceMs] = useState<number>(0);
  const [hasFrameContent, setHasFrameContent] = useState<boolean>(false);
  const [smpHistory, setSmpHistory] = useState<SmpTimePoint[]>([]);

  // Google Sheets saving & Auto-Log state
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [autoLogEnabled, setAutoLogEnabled] = useState<boolean>(false);
  const [autoLogCountdown, setAutoLogCountdown] = useState<number>(10);

  // Refs for DOM elements, offscreen preprocessing canvases, and real-time loop
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prepCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);
  const photoFileInputRef = useRef<HTMLInputElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const isInferringRef = useRef<boolean>(false);
  const trackerRef = useRef<CentroidTracker>(new CentroidTracker(10));
  const smootherRef = useRef<TemporalSmoother>(new TemporalSmoother(5));
  const lastVehiclesRef = useRef<DetectedVehicle[]>([]);
  const lastPhotoPredictionsRef = useRef<RawCocoPrediction[]>([]);
  const lastNightActiveRef = useRef<boolean>(false);
  const fpsFrameCountRef = useRef<number>(0);
  const fpsLastStampRef = useRef<number>(performance.now());
  const currentFpsRef = useRef<number>(0);
  const lastInferenceMsRef = useRef<number>(0);

  const getOffscreenCanvases = useCallback(() => {
    if (!prepCanvasRef.current) {
      prepCanvasRef.current = document.createElement('canvas');
    }
    if (!sampleCanvasRef.current) {
      sampleCanvasRef.current = document.createElement('canvas');
    }
    return {
      prepCanvas: prepCanvasRef.current,
      sampleCanvas: sampleCanvasRef.current,
    };
  }, []);

  // Sync calibration settings into refs so rAF loop reads latest values without restarting
  const confidenceRef = useRef(confidenceThreshold);
  const thresholdsRef = useRef(thresholds);
  const roiRef = useRef(roi);
  const nightModeOptionRef = useRef(nightModeOption);
  const modelRef = useRef(model);
  const sourceModeRef = useRef(sourceMode);

  useEffect(() => {
    confidenceRef.current = confidenceThreshold;
  }, [confidenceThreshold]);

  useEffect(() => {
    thresholdsRef.current = thresholds;
  }, [thresholds]);

  useEffect(() => {
    roiRef.current = roi;
  }, [roi]);

  useEffect(() => {
    nightModeOptionRef.current = nightModeOption;
  }, [nightModeOption]);

  useEffect(() => {
    modelRef.current = model;
  }, [model]);

  useEffect(() => {
    sourceModeRef.current = sourceMode;
  }, [sourceMode]);

  // Ref for latest live metrics used by 1-second chart sampler & 10-second Auto-Log
  const liveMetricsRef = useRef({
    counts,
    totalInFrame,
    smpScore,
    densityStatus,
    roadName,
    sourceMode,
    isStreamRunning: false,
  });

  useEffect(() => {
    liveMetricsRef.current = {
      counts,
      totalInFrame,
      smpScore,
      densityStatus,
      roadName,
      sourceMode,
      isStreamRunning:
        (sourceMode === 'video' && isVideoPlaying) ||
        (sourceMode === 'webcam' && isWebcamActive),
    };
  }, [
    counts,
    totalInFrame,
    smpScore,
    densityStatus,
    roadName,
    sourceMode,
    isVideoPlaying,
    isWebcamActive,
  ]);

  const stopLoopAndMedia = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    isInferringRef.current = false;

    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // ignore
      }
      if (videoRef.current.srcObject) {
        videoRef.current.srcObject = null;
      }
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    setIsVideoPlaying(false);
    setIsWebcamActive(false);
    setFps(0);
    currentFpsRef.current = 0;
  }, []);

  // Ensure full cleanup on component unmount (tab switch or page exit)
  useEffect(() => {
    return () => {
      stopLoopAndMedia();
    };
  }, [stopLoopAndMedia]);

  // Revoke object URL when videoUrl changes or unmounts
  useEffect(() => {
    return () => {
      if (videoUrl && videoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [videoUrl]);

  // Helper to re-evaluate ROI / Threshold bounds on cached photo predictions instantly
  const redrawPhotoFromCache = useCallback(() => {
    const img = photoImgRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas || !img.complete || img.naturalWidth === 0) return;

    const { prepCanvas, sampleCanvas } = getOffscreenCanvases();
    const prep = preprocessFrameForDetection(
      img,
      prepCanvas,
      sampleCanvas,
      nightModeOptionRef.current
    );
    const nightOn = prep?.isNightActive ?? false;
    lastNightActiveRef.current = nightOn;
    setIsNightActive(nightOn);
    if (prep) setAvgLuminance(prep.avgLuminance);

    const effectiveThreshold = getEffectiveConfidenceThreshold(
      confidenceRef.current,
      nightOn
    );

    const evaluation = evaluateFramePredictions(
      lastPhotoPredictionsRef.current,
      img.naturalWidth,
      img.naturalHeight,
      effectiveThreshold,
      roiRef.current,
      thresholdsRef.current,
      {
        movementStatus: 'Statis',
        stagnantDurationMs: 0,
        isDynamicSource: false,
      }
    );

    lastVehiclesRef.current = evaluation.vehicles;
    setCounts(evaluation.counts);
    setTotalInFrame(evaluation.totalInFrame);
    setSmpScore(evaluation.smpScore);
    setOccupancyPercent(evaluation.occupancyPercent);
    setMovementStatus('Statis');
    setDensityStatus(evaluation.status);
    setDensityReason(evaluation.reason);
    setHasFrameContent(true);

    drawDetectionFrame({
      canvas,
      source: nightOn && prep ? prep.canvas : img,
      vehicles: evaluation.vehicles,
      roi: roiRef.current,
      showCountingLine: false,
      totalCrossed: 0,
      inferenceMs: lastInferenceMsRef.current,
      isNightActive: nightOn,
    });
  }, [getOffscreenCanvases]);

  // Run COCO-SSD detection once on preprocessed offscreen canvas for static photo
  const runPhotoDetection = useCallback(async () => {
    const img = photoImgRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas || !img.complete || img.naturalWidth === 0) return;

    const { prepCanvas, sampleCanvas } = getOffscreenCanvases();
    const prep = preprocessFrameForDetection(
      img,
      prepCanvas,
      sampleCanvas,
      nightModeOptionRef.current
    );
    if (!prep) return;

    lastNightActiveRef.current = prep.isNightActive;
    setIsNightActive(prep.isNightActive);
    setAvgLuminance(prep.avgLuminance);

    // Paint image immediately even if model is still loading
    drawDetectionFrame({
      canvas,
      source: prep.isNightActive ? prep.canvas : img,
      vehicles: [],
      roi: roiRef.current,
      showCountingLine: false,
      totalCrossed: 0,
      isNightActive: prep.isNightActive,
    });
    setHasFrameContent(true);

    const activeModel = modelRef.current;
    if (!activeModel) return;

    smootherRef.current.reset();
    const effectiveThreshold = getEffectiveConfidenceThreshold(
      confidenceRef.current,
      prep.isNightActive
    );

    setIsAnalyzingPhoto(true);
    try {
      const start = performance.now();
      // Wajib kirim parameter lengkap: (sourceCanvas, 60, effectiveThreshold)
      const rawPreds = await activeModel.detect(prep.canvas, 60, effectiveThreshold);
      const elapsed = performance.now() - start;
      lastInferenceMsRef.current = elapsed;
      setInferenceMs(elapsed);

      lastPhotoPredictionsRef.current = rawPreds.map((p) => ({
        bbox: p.bbox,
        class: p.class,
        score: p.score,
      }));

      const evalNow = evaluateFramePredictions(
        lastPhotoPredictionsRef.current,
        prep.width,
        prep.height,
        effectiveThreshold,
        roiRef.current,
        thresholdsRef.current,
        {
          movementStatus: 'Statis',
          stagnantDurationMs: 0,
          isDynamicSource: false,
        }
      );

      lastVehiclesRef.current = evalNow.vehicles;
      setCounts(evalNow.counts);
      setTotalInFrame(evalNow.totalInFrame);
      setSmpScore(evalNow.smpScore);
      setOccupancyPercent(evalNow.occupancyPercent);
      setMovementStatus('Statis');
      setDensityStatus(evalNow.status);
      setDensityReason(evalNow.reason);

      drawDetectionFrame({
        canvas,
        source: prep.isNightActive ? prep.canvas : img,
        vehicles: evalNow.vehicles,
        roi: roiRef.current,
        showCountingLine: false,
        totalCrossed: 0,
        inferenceMs: elapsed,
        isNightActive: prep.isNightActive,
      });

      const nowLabel = new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(new Date());
      setSmpHistory((prev) => [
        ...prev.slice(-29),
        {
          time: nowLabel,
          skor_smp: evalNow.smpScore,
          total_kendaraan: evalNow.totalInFrame,
        },
      ]);
    } catch {
      // Keep raw photo painted even if inference fails transiently
    } finally {
      setIsAnalyzingPhoto(false);
    }
  }, [getOffscreenCanvases]);

  // Auto-run photo detection when photo loads, model becomes ready, or nightMode / confidence changes
  useEffect(() => {
    if (sourceMode !== 'photo' || !photoLoaded) return;

    if (modelStatus === 'ready' && model) {
      const timer = window.setTimeout(() => {
        runPhotoDetection();
      }, 120);
      return () => window.clearTimeout(timer);
    } else if (photoImgRef.current && canvasRef.current) {
      const { prepCanvas, sampleCanvas } = getOffscreenCanvases();
      const prep = preprocessFrameForDetection(
        photoImgRef.current,
        prepCanvas,
        sampleCanvas,
        nightModeOption
      );
      if (prep) {
        setIsNightActive(prep.isNightActive);
        setAvgLuminance(prep.avgLuminance);
        drawDetectionFrame({
          canvas: canvasRef.current,
          source: prep.isNightActive ? prep.canvas : photoImgRef.current,
          vehicles: [],
          roi: roiRef.current,
          showCountingLine: false,
          totalCrossed: 0,
          isNightActive: prep.isNightActive,
        });
        setHasFrameContent(true);
      }
    }
  }, [
    sourceMode,
    photoLoaded,
    photoSrc,
    modelStatus,
    model,
    confidenceThreshold,
    nightModeOption,
    runPhotoDetection,
    getOffscreenCanvases,
  ]);

  // Instant re-evaluation when ROI or SMP thresholds change in Photo mode
  useEffect(() => {
    if (sourceMode === 'photo' && photoLoaded && lastPhotoPredictionsRef.current.length > 0) {
      redrawPhotoFromCache();
    } else if (sourceMode === 'photo' && photoLoaded && photoImgRef.current && canvasRef.current) {
      drawDetectionFrame({
        canvas: canvasRef.current,
        source: photoImgRef.current,
        vehicles: [],
        roi,
        showCountingLine: false,
        totalCrossed: 0,
        isNightActive: lastNightActiveRef.current,
      });
    }
  }, [sourceMode, photoLoaded, thresholds, roi, redrawPhotoFromCache]);

  // Real-time detection loop for Video & Webcam modes (with offscreen Night preprocessing & 5-frame Temporal Smoothing)
  const startRealtimeLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    fpsFrameCountRef.current = 0;
    fpsLastStampRef.current = performance.now();

    const step = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const mode = sourceModeRef.current;

      if (!video || !canvas || (mode !== 'video' && mode !== 'webcam')) {
        return;
      }

      if (mode === 'video' && (video.paused || video.ended)) {
        if (video.videoWidth > 0) {
          drawDetectionFrame({
            canvas,
            source: video,
            vehicles: lastVehiclesRef.current,
            roi: roiRef.current,
            showCountingLine: true,
            totalCrossed: trackerRef.current.getTotalCrossed(),
            fps: 0,
            isNightActive: lastNightActiveRef.current,
          });
        }
        return;
      }

      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        const { prepCanvas, sampleCanvas } = getOffscreenCanvases();

        // Render smooth frame to display canvas; if night mode is active use enhanced canvas
        const displaySource =
          lastNightActiveRef.current && prepCanvas.width === video.videoWidth
            ? prepCanvas
            : video;

        drawDetectionFrame({
          canvas,
          source: displaySource,
          vehicles: lastVehiclesRef.current,
          roi: roiRef.current,
          showCountingLine: true,
          totalCrossed: trackerRef.current.getTotalCrossed(),
          fps: currentFpsRef.current,
          isNightActive: lastNightActiveRef.current,
        });
        setHasFrameContent(true);

        // Run asynchronous CNN inference on preprocessed offscreen canvas
        const activeModel = modelRef.current;
        if (activeModel && !isInferringRef.current) {
          const prep = preprocessFrameForDetection(
            video,
            prepCanvas,
            sampleCanvas,
            nightModeOptionRef.current
          );
          if (prep) {
            lastNightActiveRef.current = prep.isNightActive;
            setIsNightActive(prep.isNightActive);
            setAvgLuminance(prep.avgLuminance);

            const effectiveThreshold = getEffectiveConfidenceThreshold(
              confidenceRef.current,
              prep.isNightActive
            );

            isInferringRef.current = true;
            const inferStart = performance.now();
            // Wajib parameter lengkap: (prep.canvas, 60, effectiveThreshold)
            activeModel
              .detect(prep.canvas, 60, effectiveThreshold)
              .then((rawPreds) => {
                const now = performance.now();
                lastInferenceMsRef.current = now - inferStart;

                fpsFrameCountRef.current += 1;
                if (now - fpsLastStampRef.current >= 1000) {
                  const measuredFps =
                    (fpsFrameCountRef.current * 1000) / (now - fpsLastStampRef.current);
                  currentFpsRef.current = measuredFps;
                  setFps(measuredFps);
                  fpsFrameCountRef.current = 0;
                  fpsLastStampRef.current = now;
                }

                // Evaluate single frame first to get ROI vehicles & raw occupancy
                const rawEval = evaluateFramePredictions(
                  rawPreds.map((p) => ({
                    bbox: p.bbox,
                    class: p.class,
                    score: p.score,
                  })),
                  prep.width,
                  prep.height,
                  effectiveThreshold,
                  roiRef.current,
                  thresholdsRef.current
                );

                lastVehiclesRef.current = rawEval.vehicles;

                // Update CentroidTracker for crossing count + movement speed + stagnation timer
                const { midY } = getRoiBoundsPixels(
                  prep.width,
                  prep.height,
                  roiRef.current
                );
                const lineY = roiRef.current.enabled ? midY : prep.height / 2;
                const diag = Math.hypot(prep.width, prep.height);
                const trackSnap = trackerRef.current.update(
                  rawEval.vehicles,
                  lineY,
                  diag,
                  now
                );

                // Apply 5-frame Moving Average Temporal Smoothing to counts, SMP, and occupancy
                const smoothed = smootherRef.current.push(
                  rawEval.counts,
                  rawEval.smpScore,
                  rawEval.occupancyPercent
                );

                // Final 3-metric classification using smoothed metrics + real-time movement index
                const finalClass = classifyTrafficDensity3Metrics({
                  smpScore: smoothed.smpScore,
                  occupancyPercent: smoothed.occupancy,
                  totalVehiclesInRoi: smoothed.totalInFrame,
                  movementStatus: trackSnap.movementStatus,
                  stagnantDurationMs: trackSnap.stagnantDurationMs,
                  isDynamicSource: true,
                  thresholds: thresholdsRef.current,
                });

                setCounts(smoothed.counts);
                setTotalInFrame(smoothed.totalInFrame);
                setTotalCrossed(trackSnap.totalCrossed);
                setSmpScore(smoothed.smpScore);
                setOccupancyPercent(smoothed.occupancy);
                setMovementStatus(trackSnap.movementStatus);
                setDensityStatus(finalClass.status);
                setDensityReason(finalClass.reason);
                setInferenceMs(lastInferenceMsRef.current);
              })
              .catch(() => {
                // Ignore single frame inference errors
              })
              .finally(() => {
                isInferringRef.current = false;
              });
          }
        }
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }, [getOffscreenCanvases]);

  // Re-draw paused video frame if ROI or Night Mode changes
  useEffect(() => {
    if (
      sourceMode === 'video' &&
      !isVideoPlaying &&
      videoRef.current &&
      canvasRef.current &&
      videoRef.current.videoWidth > 0
    ) {
      const { prepCanvas, sampleCanvas } = getOffscreenCanvases();
      const prep = preprocessFrameForDetection(
        videoRef.current,
        prepCanvas,
        sampleCanvas,
        nightModeOption
      );
      const nightOn = prep?.isNightActive ?? false;
      lastNightActiveRef.current = nightOn;
      setIsNightActive(nightOn);
      if (prep) setAvgLuminance(prep.avgLuminance);

      drawDetectionFrame({
        canvas: canvasRef.current,
        source: nightOn && prep ? prep.canvas : videoRef.current,
        vehicles: lastVehiclesRef.current,
        roi,
        showCountingLine: true,
        totalCrossed,
        fps: 0,
        isNightActive: nightOn,
      });
    }
  }, [sourceMode, isVideoPlaying, roi, totalCrossed, nightModeOption, getOffscreenCanvases]);

  // 1-second sampler for Real-time SMP Recharts Line Chart (stores last 30 points)
  useEffect(() => {
    const interval = window.setInterval(() => {
      const m = liveMetricsRef.current;
      if (!m.isStreamRunning) return;
      const nowLabel = new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(new Date());

      setSmpHistory((prev) => [
        ...prev.slice(-29),
        {
          time: nowLabel,
          skor_smp: m.smpScore,
          total_kendaraan: m.totalInFrame,
        },
      ]);
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

  // Switch input mode cleanly
  const handleSwitchMode = (nextMode: InputSourceMode) => {
    if (nextMode === sourceMode) return;
    stopLoopAndMedia();
    trackerRef.current.reset();
    smootherRef.current.reset();
    lastVehiclesRef.current = [];
    setTotalCrossed(0);
    setWebcamError(null);
    setSaveFeedback(null);
    setSourceMode(nextMode);

    if (nextMode === 'video') {
      setHasFrameContent(Boolean(videoUrl));
      setMovementStatus('Lancar');
      if (!videoUrl) {
        setCounts(EMPTY_COUNTS);
        setTotalInFrame(0);
        setSmpScore(0);
        setOccupancyPercent(0);
        setDensityStatus('Lancar');
        setDensityReason('Lancar — Unggah video untuk memulai deteksi');
      }
    } else if (nextMode === 'webcam') {
      setHasFrameContent(false);
      setCounts(EMPTY_COUNTS);
      setTotalInFrame(0);
      setSmpScore(0);
      setOccupancyPercent(0);
      setMovementStatus('Lancar');
      setDensityStatus('Lancar');
      setDensityReason('Lancar — Aktifkan kamera untuk memulai deteksi');
    } else if (nextMode === 'photo') {
      setMovementStatus('Statis');
      setPhotoLoaded(Boolean(photoImgRef.current?.complete));
    }
  };

  // Video handlers
  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopLoopAndMedia();
    trackerRef.current.reset();
    smootherRef.current.reset();
    lastVehiclesRef.current = [];
    setTotalCrossed(0);

    const objectUrl = URL.createObjectURL(file);
    setVideoUrl(objectUrl);
    setVideoFileName(file.name);
    setHasFrameContent(true);
    e.target.value = '';
  };

  const handleVideoLoadedData = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || sourceMode !== 'video') return;
    const { prepCanvas, sampleCanvas } = getOffscreenCanvases();
    const prep = preprocessFrameForDetection(
      video,
      prepCanvas,
      sampleCanvas,
      nightModeOptionRef.current
    );
    const nightOn = prep?.isNightActive ?? false;
    lastNightActiveRef.current = nightOn;
    setIsNightActive(nightOn);
    if (prep) setAvgLuminance(prep.avgLuminance);

    drawDetectionFrame({
      canvas,
      source: nightOn && prep ? prep.canvas : video,
      vehicles: [],
      roi: roiRef.current,
      showCountingLine: true,
      totalCrossed: 0,
      isNightActive: nightOn,
    });
    setHasFrameContent(true);
  };

  const handleTogglePlayVideo = async () => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;

    if (video.paused || video.ended) {
      try {
        await video.play();
        setIsVideoPlaying(true);
        startRealtimeLoop();
      } catch {
        setIsVideoPlaying(false);
      }
    } else {
      video.pause();
      setIsVideoPlaying(false);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setFps(0);
    }
  };

  const handleResetVideo = () => {
    const video = videoRef.current;
    trackerRef.current.reset();
    smootherRef.current.reset();
    lastVehiclesRef.current = [];
    setTotalCrossed(0);
    setCounts(EMPTY_COUNTS);
    setTotalInFrame(0);
    setSmpScore(0);
    setOccupancyPercent(0);
    setMovementStatus('Lancar');
    setDensityStatus('Lancar');
    setDensityReason('Lancar — Video direset ke awal');

    if (video && videoUrl) {
      video.pause();
      video.currentTime = 0;
      setIsVideoPlaying(false);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setTimeout(() => {
        if (videoRef.current && canvasRef.current && videoRef.current.videoWidth > 0) {
          drawDetectionFrame({
            canvas: canvasRef.current,
            source: videoRef.current,
            vehicles: [],
            roi: roiRef.current,
            showCountingLine: true,
            totalCrossed: 0,
            isNightActive: lastNightActiveRef.current,
          });
        }
      }, 60);
    }
  };

  // Webcam handlers
  const handleStartWebcam = async () => {
    setWebcamError(null);
    stopLoopAndMedia();
    trackerRef.current.reset();
    smootherRef.current.reset();
    lastVehiclesRef.current = [];
    setTotalCrossed(0);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setWebcamError('Browser Anda tidak mendukung akses Kamera Live (getUserMedia).');
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'environment' },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setIsWebcamActive(true);
      setHasFrameContent(true);
      startRealtimeLoop();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Izin kamera ditolak atau perangkat webcam tidak ditemukan.';
      setWebcamError(
        `Tidak dapat membuka kamera: ${msg}. Pastikan izin kamera diaktifkan atau gunakan mode Upload Foto / Video.`
      );
      setIsWebcamActive(false);
    }
  };

  const handleStopWebcam = () => {
    stopLoopAndMedia();
    setHasFrameContent(false);
  };

  // Photo handlers
  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        lastPhotoPredictionsRef.current = [];
        smootherRef.current.reset();
        setPhotoLoaded(false);
        setPhotoSrc(reader.result);
        setPhotoLabel(file.name);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSelectSamplePhoto = (sample: (typeof SAMPLE_PHOTOS)[number]) => {
    lastPhotoPredictionsRef.current = [];
    smootherRef.current.reset();
    setPhotoLoaded(false);
    setPhotoSrc(sample.src);
    setPhotoLabel(sample.label);
    setRoadName(sample.roadName);
  };

  const getSourceInputLabel = (mode: InputSourceMode): string => {
    if (mode === 'video') return 'Video MP4';
    if (mode === 'webcam') return 'Kamera Live';
    return 'Foto Jalan';
  };

  // Manual Snapshot Save to Google Sheets
  const handleSaveSnapshot = useCallback(
    async (isAuto = false) => {
      const m = liveMetricsRef.current;
      setIsSaving(true);
      if (!isAuto) setSaveFeedback(null);

      try {
        const res = await onSaveSnapshot({
          lokasi_jalan: m.roadName.trim() || 'Jl. Ahmad Yani',
          motor: m.counts.motor,
          mobil: m.counts.mobil,
          bus: m.counts.bus,
          truk: m.counts.truk,
          skor_smp: m.smpScore,
          status_kepadatan: m.densityStatus,
          sumber_input: getSourceInputLabel(m.sourceMode),
        });
        const prefix = isAuto ? 'Auto-Log tersimpan' : 'Snapshot berhasil disimpan';
        const target =
          res.mode === 'remote' ? 'ke Google Sheets.' : 'ke penyimpanan demo lokal.';
        setSaveFeedback({ type: 'success', text: `${prefix} ${target}` });
      } catch (err) {
        setSaveFeedback({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan snapshot ke Google Sheets.',
        });
      } finally {
        setIsSaving(false);
      }
    },
    [onSaveSnapshot]
  );

  // Auto-Log every 10 seconds when active on Video or Webcam
  const isStreamActive =
    (sourceMode === 'video' && isVideoPlaying) ||
    (sourceMode === 'webcam' && isWebcamActive);

  useEffect(() => {
    if (!autoLogEnabled || !isStreamActive) {
      setAutoLogCountdown(10);
      return;
    }

    const tick = window.setInterval(() => {
      setAutoLogCountdown((prev) => {
        if (prev <= 1) {
          handleSaveSnapshot(true);
          return 10;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(tick);
  }, [autoLogEnabled, isStreamActive, handleSaveSnapshot]);

  const effectiveThresholdDisplay = getEffectiveConfidenceThreshold(
    confidenceThreshold,
    isNightActive
  );

  // Density Status styling (always paired with explicit icon + text label)
  const statusConfig: Record<
    DensityStatus,
    {
      container: string;
      badge: string;
      scoreText: string;
      icon: typeof CheckCircle2;
    }
  > = {
    Lancar: {
      container: 'border-emerald-200 bg-emerald-50/70',
      badge: 'bg-emerald-600 text-white',
      scoreText: 'text-emerald-800',
      icon: CheckCircle2,
    },
    Padat: {
      container: 'border-amber-200 bg-amber-50/75',
      badge: 'bg-amber-500 text-slate-950',
      scoreText: 'text-amber-900',
      icon: AlertTriangle,
    },
    Macet: {
      container: 'border-rose-200 bg-rose-50/75',
      badge: 'bg-rose-600 text-white',
      scoreText: 'text-rose-800',
      icon: OctagonAlert,
    },
  };

  const activeStatusStyle = statusConfig[densityStatus];
  const StatusIcon = activeStatusStyle.icon;

  // Movement status presentation
  const movementDisplayMap: Record<
    MovementStatus,
    { label: string; colorClass: string }
  > = {
    Lancar: { label: 'Lancar', colorClass: 'text-emerald-700' },
    Melambat: { label: 'Melambat', colorClass: 'text-amber-700' },
    Stagnan: { label: 'Stagnan', colorClass: 'text-rose-700' },
    Statis: { label: 'Statis (Foto)', colorClass: 'text-slate-600' },
  };
  const movementDisplay = movementDisplayMap[movementStatus];

  const vehicleCards: {
    key: keyof VehicleCounts;
    label: string;
    color: string;
    weight: string;
  }[] = [
    { key: 'motor', label: 'Motor', color: VEHICLE_CLASS_MAP.motorcycle.color, weight: '×0.4 SMP' },
    { key: 'mobil', label: 'Mobil', color: VEHICLE_CLASS_MAP.car.color, weight: '×1.0 SMP' },
    { key: 'bus', label: 'Bus', color: VEHICLE_CLASS_MAP.bus.color, weight: '×2.0 SMP' },
    { key: 'truk', label: 'Truk', color: VEHICLE_CLASS_MAP.truck.color, weight: '×2.0 SMP' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* LEFT COLUMN (2/3 width = 8 cols): Source controls, Canvas, Real-Time Chart */}
      <div className="lg:col-span-8 space-y-6">
        {/* Source Mode Selector + Road Location Name */}
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            {/* Segmented Source Mode Tabs */}
            <div
              role="tablist"
              aria-label="Pilih sumber input visual"
              className="grid grid-cols-3 sm:inline-flex items-center rounded-lg bg-slate-100 p-1 gap-1 w-full sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={sourceMode === 'video'}
                onClick={() => handleSwitchMode('video')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sourceMode === 'video'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileVideo className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Video
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sourceMode === 'webcam'}
                onClick={() => handleSwitchMode('webcam')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sourceMode === 'webcam'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Kamera
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sourceMode === 'photo'}
                onClick={() => handleSwitchMode('photo')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sourceMode === 'photo'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Foto
              </button>
            </div>

            {/* Road Location Input */}
            <div className="flex items-center gap-2 flex-1 md:max-w-xs">
              <label htmlFor="road-location-input" className="sr-only">
                Nama Lokasi Jalan
              </label>
              <div className="relative flex-1">
                <MapPin
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="road-location-input"
                  type="text"
                  value={roadName}
                  onChange={(e) => setRoadName(e.target.value)}
                  placeholder="Nama Lokasi Jalan"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Main Computer Vision Detection Stage */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {/* Contextual Mode Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
            {sourceMode === 'video' && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={videoFileInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/*"
                    onChange={handleVideoFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => videoFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    Pilih Video (.mp4 / .webm)
                  </button>

                  {videoUrl && (
                    <>
                      <button
                        type="button"
                        onClick={handleTogglePlayVideo}
                        disabled={modelStatus !== 'ready'}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        {isVideoPlaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                            Jeda
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            Putar Deteksi
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleResetVideo}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Reset
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsVideoLoop((v) => !v)}
                        aria-pressed={isVideoLoop}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          isVideoLoop
                            ? 'border-blue-200 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                        Loop {isVideoLoop ? 'Aktif' : 'Mati'}
                      </button>
                    </>
                  )}
                </div>

                {videoFileName && (
                  <span className="text-xs text-slate-500 truncate max-w-[200px]">
                    {videoFileName}
                  </span>
                )}
              </>
            )}

            {sourceMode === 'webcam' && (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <div className="flex items-center gap-2">
                  {!isWebcamActive ? (
                    <button
                      type="button"
                      onClick={handleStartWebcam}
                      disabled={modelStatus !== 'ready'}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      Mulai Kamera Live
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStopWebcam}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors whitespace-nowrap"
                    >
                      <StopCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Hentikan Kamera
                    </button>
                  )}
                </div>
                <span className="text-xs text-slate-500">
                  Arahkan kamera ke jalan raya atau layar video lalu lintas
                </span>
              </div>
            )}

            {sourceMode === 'photo' && (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={photoFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => photoFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    Unggah Foto (.jpg / .png)
                  </button>

                  {SAMPLE_PHOTOS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => handleSelectSamplePhoto(sample)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        photoSrc === sample.src
                          ? 'border-blue-200 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      {sample.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={runPhotoDetection}
                  disabled={modelStatus !== 'ready' || isAnalyzingPhoto || !photoLoaded}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {isAnalyzingPhoto ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ScanEye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Deteksi Ulang
                </button>
              </div>
            )}
          </div>

          {/* Canvas Viewport Container */}
          <div
            className={`relative bg-slate-950 flex items-center justify-center overflow-hidden ${
              hasFrameContent ? 'min-h-0' : 'min-h-[320px] sm:min-h-[420px]'
            }`}
          >
            {/* Hidden native video element synced with canvas */}
            <video
              ref={videoRef}
              src={sourceMode === 'video' ? videoUrl || undefined : undefined}
              loop={isVideoLoop}
              muted
              playsInline
              onLoadedData={handleVideoLoadedData}
              onEnded={() => {
                if (!isVideoLoop) {
                  setIsVideoPlaying(false);
                }
              }}
              className="hidden"
            />

            {/* Hidden native img element synced with canvas for photo mode */}
            {sourceMode === 'photo' && (
              <img
                ref={photoImgRef}
                src={photoSrc}
                alt={`Pratinjau foto lalu lintas ${photoLabel}`}
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                onLoad={() => setPhotoLoaded(true)}
                className="hidden"
              />
            )}

            {/* Main Detection Canvas (internal size locked to native videoWidth/naturalWidth) */}
            <canvas
              ref={canvasRef}
              data-testid="detection-canvas"
              data-night-active={isNightActive ? 'true' : 'false'}
              className={`block max-w-full max-h-[540px] w-auto h-auto object-contain ${
                hasFrameContent ? 'opacity-100' : 'opacity-0 absolute pointer-events-none'
              }`}
            />

            {/* Empty / Prompt States inside Viewport */}
            {!hasFrameContent && sourceMode === 'video' && (
              <div className="text-center px-6 py-12 max-w-md">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-800 text-blue-400">
                  <FileVideo className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-white">
                  Unggah Rekaman CCTV / Video Jalan Raya
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Pilih berkas <span className="font-mono text-slate-300">.mp4</span> atau{' '}
                  <span className="font-mono text-slate-300">.webm</span> untuk memulai deteksi real-time hingga 60 objek, analisis gerak, serta Mode Malam otomatis.
                </p>
                <button
                  type="button"
                  onClick={() => videoFileInputRef.current?.click()}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Pilih File Video
                </button>
              </div>
            )}

            {!hasFrameContent && sourceMode === 'webcam' && (
              <div className="text-center px-6 py-12 max-w-md">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-800 text-blue-400">
                  <Camera className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-white">
                  Mode Kamera Live (Webcam)
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Ideal untuk demonstrasi langsung di kelas — arahkan kamera laptop ke video jalan raya (siang atau malam) di ponsel atau monitor lain.
                </p>
                {webcamError && (
                  <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3.5 py-2.5 text-left text-xs text-rose-200">
                    {webcamError}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleStartWebcam}
                  disabled={modelStatus !== 'ready'}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Aktifkan Kamera Live
                </button>
              </div>
            )}

            {/* Loading Overlay when model is still initializing on photo */}
            {hasFrameContent && (modelStatus === 'loading' || isAnalyzingPhoto) && (
              <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-slate-900/85 border border-slate-700 px-3 py-2 text-xs font-medium text-white backdrop-blur-xs">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" aria-hidden="true" />
                <span>
                  {modelStatus === 'loading'
                    ? 'Memuat model CNN MobileNetV2-SSD...'
                    : 'Mendeteksi kendaraan...'}
                </span>
              </div>
            )}
          </div>

          {/* Canvas Legend & Live Performance Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {vehicleCards.map((vc) => (
                <span key={vc.key} className="inline-flex items-center gap-1.5 font-medium">
                  <span
                    className="h-2.5 w-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: vc.color }}
                    aria-hidden="true"
                  />
                  {vc.label}
                </span>
              ))}
              {roi.enabled && (
                <span className="inline-flex items-center gap-1.5 text-blue-700 font-medium">
                  <span
                    className="h-2.5 w-2.5 rounded-xs border border-dashed border-blue-600 bg-blue-100 shrink-0"
                    aria-hidden="true"
                  />
                  Area ROI
                </span>
              )}
              {isNightActive && (
                <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                  <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Mode Malam Aktif
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px] text-slate-500 tabular-nums">
              {sourceMode !== 'photo' ? (
                <span>FPS: {fps > 0 ? fps.toFixed(1) : '0.0'}</span>
              ) : (
                <span>Inferensi: {inferenceMs > 0 ? `${Math.round(inferenceMs)} ms` : '—'}</span>
              )}
              <span aria-hidden="true">·</span>
              <span>
                Threshold Efektif: {Math.round(effectiveThresholdDisplay * 100)}%
              </span>
              {avgLuminance !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Lum: {avgLuminance}</span>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Real-time Recharts Line Chart */}
        <RealtimeSmpChart
          data={smpHistory}
          thresholds={thresholds}
          onClearHistory={() => setSmpHistory([])}
        />
      </div>

      {/* RIGHT COLUMN (1/3 width = 4 cols): Status Card (3 Metrics), 4 Counters, Google Sheets Controls, Calibration */}
      <div className="lg:col-span-4 space-y-5">
        {/* Big Traffic Density Status Card with 3-Metric Breakdown */}
        <section
          aria-label="Status kepadatan lalu lintas saat ini"
          data-testid="density-status-card"
          data-density-status={densityStatus}
          data-smp-score={smpScore}
          data-occupancy={occupancyPercent}
          data-movement={movementStatus}
          className={`rounded-xl border p-5 transition-colors ${activeStatusStyle.container}`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-600">Status Kepadatan Saat Ini</p>
              <div className="mt-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold shadow-xs whitespace-nowrap ${activeStatusStyle.badge}`}
                >
                  <StatusIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {densityStatus}
                </span>
              </div>
            </div>

            <div className="text-right">
              <p className="text-xs font-medium text-slate-600">Skor SMP</p>
              <p
                className={`mt-1 font-mono text-3xl font-bold tracking-tight tabular-nums ${activeStatusStyle.scoreText}`}
              >
                {smpScore.toFixed(1)}
              </p>
            </div>
          </div>

          {/* 2 Additional Real-Time Metrics: Okupansi Jalan (%) & Status Gerak */}
          <div className="mt-4 grid grid-cols-2 gap-2.5 pt-3.5 border-t border-slate-900/10">
            <div className="rounded-lg bg-white/85 border border-slate-200/80 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Layers className="h-3.5 w-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                <span>Okupansi Jalan</span>
              </div>
              <p
                data-testid="metric-occupancy"
                className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums"
              >
                {occupancyPercent.toFixed(1)}%
              </p>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    occupancyPercent >= 45
                      ? 'bg-rose-500'
                      : occupancyPercent >= 25
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, occupancyPercent)}%` }}
                />
              </div>
            </div>

            <div className="rounded-lg bg-white/85 border border-slate-200/80 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Gauge className="h-3.5 w-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                <span>Status Gerak</span>
              </div>
              <p
                data-testid="metric-movement"
                className={`mt-1 text-base font-bold leading-snug ${movementDisplay.colorClass}`}
              >
                {movementDisplay.label}
              </p>
              <p className="mt-1 text-[10px] text-slate-500">
                {sourceMode === 'photo'
                  ? 'Aktif di Video / Kamera'
                  : 'Rata-rata gerak ROI'}
              </p>
            </div>
          </div>

          {/* Dynamic 3-Metric Reason Explanation */}
          <p
            data-testid="density-reason"
            className="mt-3 text-xs font-medium text-slate-700 leading-relaxed"
          >
            {densityReason}
          </p>
        </section>

        {/* 4 Vehicle Counters + Frame Total & Crossing Total */}
        <section
          aria-label="Penghitung kendaraan real-time"
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Kendaraan di Area Pantau</h2>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {sourceMode === 'photo' ? 'Max 60 Objek' : 'Avg 5 Frame'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {vehicleCards.map((vc) => (
              <div
                key={vc.key}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <span
                      className="h-2.5 w-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: vc.color }}
                      aria-hidden="true"
                    />
                    {vc.label}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {vc.weight}
                  </span>
                </div>
                <p
                  data-testid={`count-${vc.key}`}
                  className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums"
                >
                  {counts[vc.key]}
                </p>
              </div>
            ))}
          </div>

          {/* Total in Frame & Cumulative Crossed */}
          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-200">
            <div>
              <p className="text-xs text-slate-500">Total di Frame</p>
              <p
                data-testid="total-in-frame"
                className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums"
              >
                {totalInFrame}{' '}
                <span className="text-xs font-sans font-normal text-slate-500">unit</span>
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500">Estimasi Melintas</p>
                {totalCrossed > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      trackerRef.current.reset();
                      setTotalCrossed(0);
                    }}
                    className="text-[11px] font-medium text-blue-600 hover:text-blue-800"
                  >
                    Reset
                  </button>
                )}
              </div>
              <p
                data-testid="total-crossed"
                className="mt-0.5 font-mono text-lg font-bold text-blue-700 tabular-nums"
              >
                {sourceMode === 'photo' ? '—' : totalCrossed}{' '}
                {sourceMode !== 'photo' && (
                  <span className="text-xs font-sans font-normal text-slate-500">unit</span>
                )}
              </p>
            </div>
          </div>
        </section>

        {/* Google Sheets Snapshot & Auto-Log Controls */}
        <section
          aria-label="Kontrol simpan ke Google Sheets"
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Simpan ke Google Sheets</h2>
            <span className="text-[11px] font-medium text-slate-500">
              {apiConfigured ? 'API Aktif' : 'Mode Demo'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleSaveSnapshot(false)}
            disabled={isSaving}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            Simpan Snapshot ke Google Sheets
          </button>

          {/* Auto-Log Toggle (Every 10s when Video/Webcam active) */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <div className="min-w-0">
              <label
                htmlFor="autolog-toggle"
                className="block text-xs font-semibold text-slate-800 cursor-pointer"
              >
                Auto-Log ke Sheets (tiap 10 detik)
              </label>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {autoLogEnabled
                  ? isStreamActive
                    ? `Kirim otomatis dalam ${autoLogCountdown} dtk`
                    : 'Menunggu video / webcam aktif'
                  : 'Aktif saat mode Video / Webcam berjalan'}
              </p>
            </div>
            <button
              id="autolog-toggle"
              type="button"
              role="switch"
              aria-checked={autoLogEnabled}
              onClick={() => setAutoLogEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
                autoLogEnabled ? 'bg-blue-600' : 'bg-slate-300'
              }`}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-150 ${
                  autoLogEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {saveFeedback && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                saveFeedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <CloudUpload className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{saveFeedback.text}</span>
            </div>
          )}
        </section>

        {/* Calibration, Mode Malam (Low-Light Boost) & ROI Controls Panel */}
        <section
          aria-label="Panel kalibrasi deteksi dan area pantau ROI"
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-blue-600" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900">Panel Kalibrasi & ROI</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setConfidenceThreshold(DEFAULT_CONFIDENCE_THRESHOLD);
                setThresholds(DEFAULT_THRESHOLDS);
                setRoi(DEFAULT_ROI);
                setNightModeOption('auto');
              }}
              className="text-xs font-medium text-slate-500 hover:text-blue-600 transition-colors"
            >
              Reset Default
            </button>
          </div>

          {/* Mode Malam (Low-Light Boost) 3-way selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Moon className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                Mode Malam (Low-Light Boost)
              </span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {isNightActive ? 'Aktif' : 'Normal'}
              </span>
            </div>
            <div
              role="group"
              aria-label="Mode Malam Low-Light Boost"
              className="grid grid-cols-3 rounded-lg bg-slate-100 p-1 gap-1"
            >
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'on', label: 'Aktif' },
                  { id: 'off', label: 'Nonaktif' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={nightModeOption === opt.id}
                  onClick={() => setNightModeOption(opt.id)}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    nightModeOption === opt.id
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Meningkatkan kecerahan & kontras offscreen sebelum deteksi AI saat kondisi gelap/malam.
            </p>
          </div>

          {/* Confidence Threshold (0.15 - 0.75, default 0.28) */}
          <div className="space-y-1.5 pt-3 border-t border-slate-200">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="slider-confidence" className="font-medium text-slate-700">
                Confidence Threshold
              </label>
              <span className="font-mono font-semibold text-blue-700 tabular-nums">
                {confidenceThreshold.toFixed(2)}
                {isNightActive && effectiveThresholdDisplay < confidenceThreshold
                  ? ` → ${effectiveThresholdDisplay.toFixed(2)}`
                  : ` (${Math.round(confidenceThreshold * 100)}%)`}
              </span>
            </div>
            <input
              id="slider-confidence"
              type="range"
              min={0.15}
              max={0.75}
              step={0.01}
              value={confidenceThreshold}
              onChange={(e) => setConfidenceThreshold(parseFloat(e.target.value))}
              className="tv-slider w-full"
            />
          </div>

          {/* Batas Padat (default 4) & Batas Macet (default 10) */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="slider-padat" className="font-medium text-slate-700">
                  Batas Padat
                </label>
                <span className="font-mono font-semibold text-amber-700 tabular-nums">
                  {thresholds.batasPadat}
                </span>
              </div>
              <input
                id="slider-padat"
                type="range"
                min={1}
                max={18}
                step={1}
                value={thresholds.batasPadat}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setThresholds((prev) => ({
                    batasPadat: val,
                    batasMacet: Math.max(val + 2, prev.batasMacet),
                  }));
                }}
                className="tv-slider w-full"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="slider-macet" className="font-medium text-slate-700">
                  Batas Macet
                </label>
                <span className="font-mono font-semibold text-rose-700 tabular-nums">
                  {thresholds.batasMacet}
                </span>
              </div>
              <input
                id="slider-macet"
                type="range"
                min={4}
                max={30}
                step={1}
                value={thresholds.batasMacet}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setThresholds((prev) => ({
                    batasPadat: Math.min(prev.batasPadat, val - 2),
                    batasMacet: val,
                  }));
                }}
                className="tv-slider w-full"
              />
            </div>
          </div>

          {/* ROI Toggle + 4 Sliders */}
          <div className="pt-4 border-t border-slate-200 space-y-3.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="roi-toggle"
                className="text-xs font-semibold text-slate-800 cursor-pointer"
              >
                Area Pantau (Region of Interest / ROI)
              </label>
              <button
                id="roi-toggle"
                type="button"
                role="switch"
                aria-checked={roi.enabled}
                onClick={() => setRoi((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
                  roi.enabled ? 'bg-blue-600' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-150 ${
                    roi.enabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {roi.enabled && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="roi-top" className="text-slate-600">Atas</label>
                    <span className="font-mono text-slate-700 tabular-nums">{roi.top}%</span>
                  </div>
                  <input
                    id="roi-top"
                    type="range"
                    min={0}
                    max={80}
                    step={1}
                    value={roi.top}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setRoi((prev) => ({
                        ...prev,
                        top: Math.min(val, prev.bottom - 10),
                      }));
                    }}
                    className="tv-slider w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="roi-bottom" className="text-slate-600">Bawah</label>
                    <span className="font-mono text-slate-700 tabular-nums">{roi.bottom}%</span>
                  </div>
                  <input
                    id="roi-bottom"
                    type="range"
                    min={20}
                    max={100}
                    step={1}
                    value={roi.bottom}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setRoi((prev) => ({
                        ...prev,
                        bottom: Math.max(val, prev.top + 10),
                      }));
                    }}
                    className="tv-slider w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="roi-left" className="text-slate-600">Kiri</label>
                    <span className="font-mono text-slate-700 tabular-nums">{roi.left}%</span>
                  </div>
                  <input
                    id="roi-left"
                    type="range"
                    min={0}
                    max={80}
                    step={1}
                    value={roi.left}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setRoi((prev) => ({
                        ...prev,
                        left: Math.min(val, prev.right - 10),
                      }));
                    }}
                    className="tv-slider w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="roi-right" className="text-slate-600">Kanan</label>
                    <span className="font-mono text-slate-700 tabular-nums">{roi.right}%</span>
                  </div>
                  <input
                    id="roi-right"
                    type="range"
                    min={20}
                    max={100}
                    step={1}
                    value={roi.right}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setRoi((prev) => ({
                        ...prev,
                        right: Math.max(val, prev.left + 10),
                      }));
                    }}
                    className="tv-slider w-full"
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
