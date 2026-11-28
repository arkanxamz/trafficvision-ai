import { useCallback, useEffect, useRef, useState } from 'react';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import type { ModelStatus } from '../types/traffic';

export interface UseTrafficModelResult {
  model: cocoSsd.ObjectDetection | null;
  status: ModelStatus;
  backendName: string;
  errorMessage: string | null;
  retryLoad: () => void;
}

export function useTrafficModel(): UseTrafficModelResult {
  const [status, setStatus] = useState<ModelStatus>('loading');
  const [backendName, setBackendName] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const modelRef = useRef<cocoSsd.ObjectDetection | null>(null);
  const [model, setModel] = useState<cocoSsd.ObjectDetection | null>(null);

  const retryLoad = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadModel() {
      setStatus('loading');
      setErrorMessage(null);

      try {
        await tf.ready();
        const activeBackend = tf.getBackend() || 'cpu';
        if (!cancelled) {
          setBackendName(activeBackend.toUpperCase());
        }

        // Wajib gunakan base: 'mobilenet_v2' untuk akurasi maksimal (macet & malam hari)
        const loaded = await cocoSsd.load({ base: 'mobilenet_v2' });
        if (cancelled) {
          loaded.dispose();
          return;
        }
        modelRef.current = loaded;
        setModel(loaded);
        setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Gagal mengunduh bobot model COCO-SSD. Periksa koneksi internet.';
        setErrorMessage(msg);
        setStatus('error');
      }
    }

    loadModel();

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    return () => {
      if (modelRef.current) {
        try {
          modelRef.current.dispose();
        } catch {
          // Ignore disposal errors
        }
        modelRef.current = null;
      }
    };
  }, []);

  return {
    model,
    status,
    backendName,
    errorMessage,
    retryLoad,
  };
}
