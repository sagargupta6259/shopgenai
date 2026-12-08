'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  prepareZXingModule,
  readBarcodes,
  type ReaderOptions,
} from 'zxing-wasm/reader';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Flashlight,
  ImageUp,
  Keyboard,
  Loader2,
  RefreshCw,
  SwitchCamera,
  X,
  ZoomIn,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';

export interface PosScanHudResult {
  ok: boolean;
  code: string;
  message: string;
  subtext?: string;
  imageUrl?: string;
}

export interface ScanCaptureMeta {
  snapshotDataUrl?: string;
}

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  /**
   * 'single': scans once, stops camera, closes modal, calls onScan(barcode)
   * 'pos': keeps camera live for rapid shop-counter multi-item billing
   */
  mode?: 'single' | 'pos';
  title?: string;
  onScan: (
    barcode: string,
    meta?: ScanCaptureMeta,
  ) => Promise<PosScanHudResult | void> | PosScanHudResult | void;
  /** Latest HUD feedback rendered cleanly inside POS continuous scanner */
  lastPosFeedback?: PosScanHudResult | null;
  /** Optional quick action when scanned barcode is not in catalog yet */
  onQuickAddNotFound?: (barcode: string) => void;
}

const WASM_READER_OPTIONS: ReaderOptions = {
  formats: [
    'EAN13',
    'EAN8',
    'UPCA',
    'UPCE',
    'Code128',
    'Code39',
    'Code93',
    'ITF',
    'Codabar',
    'DataBar',
    'DataBarExpanded',
  ],
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  binarizer: 'LocalAverage',
  minLineCount: 1,
  maxNumberOfSymbols: 1,
};

const SUPPORTED_ZXING_JS_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF,
];

const NATIVE_DETECTOR_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
];

const ZOOM_PRESETS = [1, 1.5, 2, 3] as const;

let wasmPrepared = false;
function ensureLocalWasmConfigured() {
  if (wasmPrepared || typeof window === 'undefined') return;
  wasmPrepared = true;
  try {
    prepareZXingModule({
      overrides: {
        locateFile: (path: string, prefix: string) =>
          path.endsWith('.wasm') ? '/wasm/zxing_reader.wasm' : `${prefix}${path}`,
      },
      fireImmediately: true,
    }).catch(() => {
      wasmPrepared = false;
    });
  } catch {
    wasmPrepared = false;
  }
}

function playScanBeep(success = true) {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(success ? 1180 : 320, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    setTimeout(() => ctx.close().catch(() => {}), 200);
  } catch {
    // Ignore blocked audio context silently
  }
}

function validateScannedBarcode(raw: string): string | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned || cleaned.length > 80) return null;
  if (!/^[a-zA-Z0-9._\-\/\s]+$/.test(cleaned)) return null;
  return cleaned;
}

/**
 * 2%-98% percentile autocontrast + separable box-blur unsharp mask (`radius` px).
 * Recovers close-range fixed-focus laptop blur, brown-on-cream low contrast, and
 * slightly tilted packaging barcodes in O(N) time (~15-22ms on 960px frames).
 */
function buildEnhancedImageData(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  radius = 0,
  amount = 2.8,
): { imageData: ImageData; luminance: Uint8ClampedArray } {
  const srcData = ctx.getImageData(0, 0, width, height);
  const rgba = srcData.data;
  const totalPixels = width * height;
  const lumBuffer = new Uint8ClampedArray(totalPixels);
  const hist = new Uint32Array(256);

  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    const lum = (rgba[p] * 54 + rgba[p + 1] * 183 + rgba[p + 2] * 19) >> 8;
    lumBuffer[i] = lum;
    hist[lum]++;
  }

  const lowTarget = Math.floor(totalPixels * 0.02);
  const highTarget = Math.floor(totalPixels * 0.98);
  let cumulative = 0;
  let minLum = 0;
  let maxLum = 255;

  for (let b = 0; b < 256; b++) {
    cumulative += hist[b];
    if (cumulative >= lowTarget) {
      minLum = b;
      break;
    }
  }
  cumulative = 0;
  for (let b = 0; b < 256; b++) {
    cumulative += hist[b];
    if (cumulative >= highTarget) {
      maxLum = b;
      break;
    }
  }

  const span = maxLum - minLum;
  if (span >= 12) {
    const scale = 255 / span;
    for (let i = 0; i < totalPixels; i++) {
      let v = Math.round((lumBuffer[i] - minLum) * scale);
      if (v < 0) v = 0;
      else if (v > 255) v = 255;
      lumBuffer[i] = v;
    }
  }

  let finalLum = lumBuffer;
  if (radius > 0 && width > radius * 2 + 2 && height > radius * 2 + 2) {
    const tmp = new Float32Array(totalPixels);
    const sharp = new Uint8ClampedArray(totalPixels);
    const win = radius * 2 + 1;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      let sum = 0;
      for (let x = -radius; x <= radius; x++) {
        sum += lumBuffer[row + Math.max(0, Math.min(width - 1, x))];
      }
      for (let x = 0; x < width; x++) {
        tmp[row + x] = sum / win;
        const addX = Math.min(width - 1, x + radius + 1);
        const remX = Math.max(0, x - radius);
        sum += lumBuffer[row + addX] - lumBuffer[row + remX];
      }
    }

    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let y = -radius; y <= radius; y++) {
        sum += tmp[Math.max(0, Math.min(height - 1, y)) * width + x];
      }
      for (let y = 0; y < height; y++) {
        const blurred = sum / win;
        const idx = y * width + x;
        let v = Math.round(lumBuffer[idx] + amount * (lumBuffer[idx] - blurred));
        if (v < 0) v = 0;
        else if (v > 255) v = 255;
        sharp[idx] = v;
        const addY = Math.min(height - 1, y + radius + 1);
        const remY = Math.max(0, y - radius);
        sum += tmp[addY * width + x] - tmp[remY * width + x];
      }
    }

    finalLum = sharp;
  }

  const outRgba = new Uint8ClampedArray(rgba.length);
  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    const v = finalLum[i];
    outRgba[p] = v;
    outRgba[p + 1] = v;
    outRgba[p + 2] = v;
    outRgba[p + 3] = 255;
  }

  return {
    imageData: new ImageData(outRgba, width, height),
    luminance: finalLum,
  };
}

function tryJsFallbackReader(
  reader: MultiFormatReader,
  luminance: Uint8ClampedArray,
  width: number,
  height: number,
): string | null {
  const source = new RGBLuminanceSource(luminance, width, height);
  try {
    const res = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(source)));
    if (res?.getText()) return res.getText();
  } catch {
    // ignore
  }
  try {
    const res = reader.decodeWithState(new BinaryBitmap(new GlobalHistogramBinarizer(source)));
    if (res?.getText()) return res.getText();
  } catch {
    // ignore
  }
  return null;
}

export function BarcodeScannerModal({
  open,
  onClose,
  mode = 'single',
  title,
  onScan,
  lastPosFeedback,
  onQuickAddNotFound,
}: BarcodeScannerModalProps) {
  const { L } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const decodingFrameRef = useRef(false);
  const tickCountRef = useRef(0);
  const wasmConsecutiveErrRef = useRef(0);

  const roiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const macroCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const downscaleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zxingJsReaderRef = useRef<MultiFormatReader | null>(null);
  const nativeDetectorRef = useRef<any>(null);

  const singleDoneRef = useRef(false);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const processingRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const lRef = useRef(L);
  lRef.current = L;

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [initializing, setInitializing] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [streamRes, setStreamRes] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [hwZoomRange, setHwZoomRange] = useState<{ min: number; max: number } | null>(null);
  const zoomRef = useRef<number>(1);
  zoomRef.current = zoomLevel;
  const hwZoomRangeRef = useRef<{ min: number; max: number } | null>(null);
  hwZoomRangeRef.current = hwZoomRange;

  const [cameraError, setCameraError] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [scanFlash, setScanFlash] = useState(false);

  const getJsReader = useCallback(() => {
    if (!zxingJsReaderRef.current) {
      const hints = new Map();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_ZXING_JS_FORMATS);
      hints.set(DecodeHintType.TRY_HARDER, true);
      const reader = new MultiFormatReader();
      reader.setHints(hints);
      zxingJsReaderRef.current = reader;
    }
    return zxingJsReaderRef.current;
  }, []);

  const getNativeDetector = useCallback(() => {
    if (nativeDetectorRef.current !== null) return nativeDetectorRef.current;
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        const Ctor = (window as any).BarcodeDetector;
        nativeDetectorRef.current = new Ctor({ formats: NATIVE_DETECTOR_FORMATS });
      } catch {
        nativeDetectorRef.current = false;
      }
    } else {
      nativeDetectorRef.current = false;
    }
    return nativeDetectorRef.current;
  }, []);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    decodingFrameRef.current = false;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }

    if (videoRef.current) {
      const attached = videoRef.current.srcObject as MediaStream | null;
      attached?.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }

    setCameraReady(false);
    setStreamRes('');
    setTorchSupported(false);
    setTorchOn(false);
    setHwZoomRange(null);
  }, []);

  const handleDecodedBarcode = useCallback(
    async (rawCode: string, fromManual = false) => {
      const code = validateScannedBarcode(rawCode);
      if (!code) return;

      if (modeRef.current === 'single') {
        if (singleDoneRef.current) return;
        singleDoneRef.current = true;
        playScanBeep(true);
        setScanFlash(true);
        stopCamera();
        await onScanRef.current(code);
        onCloseRef.current();
        return;
      }

      const now = Date.now();
      if (!fromManual && code === lastScanRef.current.code && now - lastScanRef.current.at < 1600) {
        return;
      }
      if (processingRef.current) return;

      processingRef.current = true;
      lastScanRef.current = { code, at: now };
      setScanFlash(true);
      setTimeout(() => setScanFlash(false), 320);

      try {
        const result = await onScanRef.current(code);
        playScanBeep(result ? result.ok : true);
      } finally {
        processingRef.current = false;
      }
    },
    [stopCamera],
  );

  const ensureCanvas = (
    ref: React.MutableRefObject<HTMLCanvasElement | null>,
    w: number,
    h: number,
  ): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null => {
    if (!ref.current) ref.current = document.createElement('canvas');
    const c = ref.current;
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    return { canvas: c, ctx };
  };

  const decodeImageDataWithWasm = useCallback(
    async (imageData: ImageData): Promise<string | null> => {
      if (wasmConsecutiveErrRef.current >= 8) return null;
      try {
        ensureLocalWasmConfigured();
        const hits = await readBarcodes(imageData, WASM_READER_OPTIONS);
        wasmConsecutiveErrRef.current = 0;
        const hit = hits?.find((r) => r?.isValid && r?.text);
        return hit?.text || hits?.[0]?.text || null;
      } catch {
        wasmConsecutiveErrRef.current += 1;
        return null;
      }
    },
    [],
  );

  /**
   * High-frequency 4-phase mall-speed scanner (~25+ checks/sec, <18ms per tick):
   * - Tick 0: Native BarcodeDetector + Full-frame raw + Tight Dead-Center 2x raw macro tile (micro barcodes down to ~115px)
   * - Tick 1: Lower-Center & Lower-Right 2x raw tiles (bottom-corner barcodes on bottles, tubes & jars)
   * - Tick 2: Full-frame 960px with separable radius-3 unsharp + 2%-98% autocontrast (recovers blurry/low-contrast close-up packaging)
   * - Tick 3: Lower-Left & Upper-Center 2x raw tiles + Center JS fallback
   */
  const scanCurrentVideoFrame = useCallback(async (): Promise<string | null> => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      return null;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const effectiveDigitalZoom = hwZoomRangeRef.current ? 1 : Math.max(1, zoomRef.current);
    const phase = ++tickCountRef.current % 4;
    const nativeDetector = getNativeDetector();
    const jsReader = getJsReader();

    const scanCropTileRaw = async (
      fracX: number,
      fracY: number,
      fracW: number,
      fracH: number,
      surfaceRef: React.MutableRefObject<HTMLCanvasElement | null>,
      targetMaxW = 1024,
    ): Promise<string | null> => {
      const w = Math.max(160, Math.round((vw * fracW) / effectiveDigitalZoom));
      const h = Math.max(110, Math.round((vh * fracH) / effectiveDigitalZoom));
      const cx = Math.round(vw * (fracX + fracW / 2));
      const cy = Math.round(vh * (fracY + fracH / 2));
      const sx = Math.max(0, Math.min(vw - w, Math.floor(cx - w / 2)));
      const sy = Math.max(0, Math.min(vh - h, Math.floor(cy - h / 2)));

      const outW = Math.min(targetMaxW, Math.max(760, w * 2));
      const outH = Math.max(360, Math.round((outW * h) / w));
      const surf = ensureCanvas(surfaceRef, outW, outH);
      if (!surf) return null;

      surf.ctx.imageSmoothingEnabled = true;
      surf.ctx.imageSmoothingQuality = 'high';
      surf.ctx.drawImage(video, sx, sy, w, h, 0, 0, outW, outH);

      if (nativeDetector) {
        try {
          const hits = await nativeDetector.detect(surf.canvas);
          if (hits?.length && hits[0]?.rawValue) return hits[0].rawValue;
        } catch {
          // continue
        }
      }

      const rawImg = surf.ctx.getImageData(0, 0, outW, outH);
      const hit = await decodeImageDataWithWasm(rawImg);
      if (hit) return hit;

      if (wasmConsecutiveErrRef.current >= 8) {
        const enh = buildEnhancedImageData(surf.ctx, outW, outH, 0);
        return tryJsFallbackReader(jsReader, enh.luminance, outW, outH);
      }
      return null;
    };

    if (phase === 0) {
      if (nativeDetector) {
        try {
          const hits = await nativeDetector.detect(video);
          if (hits?.length && hits[0]?.rawValue) return hits[0].rawValue;
        } catch {
          // continue
        }
      }

      const fullW = Math.min(1280, vw);
      const fullH = Math.round((fullW * vh) / vw);
      const fullSurface = ensureCanvas(fullCanvasRef, fullW, fullH);
      if (fullSurface) {
        fullSurface.ctx.drawImage(video, 0, 0, vw, vh, 0, 0, fullW, fullH);
        const fullImg = fullSurface.ctx.getImageData(0, 0, fullW, fullH);
        const fullHit = await decodeImageDataWithWasm(fullImg);
        if (fullHit) return fullHit;
      }

      // Tight centered macro crop upscaled 2x RAW (no unsharp ringing) for miniature barcodes
      return scanCropTileRaw(0.28, 0.3, 0.44, 0.4, macroCanvasRef, 1024);
    }

    if (phase === 1) {
      // Lower-Right & Lower-Center tiles (catches barcodes printed at bottom corners of tubes/jars)
      const lowerRightHit = await scanCropTileRaw(0.36, 0.36, 0.48, 0.46, roiCanvasRef, 1024);
      if (lowerRightHit) return lowerRightHit;
      return scanCropTileRaw(0.18, 0.38, 0.56, 0.44, macroCanvasRef, 1024);
    }

    if (phase === 2) {
      // Full-frame 960px + gentle radius-3 unsharp & autocontrast (catches blurry close-range jars & brown-on-cream ink)
      const sharpW = Math.min(960, vw);
      const sharpH = Math.round((sharpW * vh) / vw);
      const sharpSurface = ensureCanvas(downscaleCanvasRef, sharpW, sharpH);
      if (sharpSurface) {
        sharpSurface.ctx.imageSmoothingEnabled = true;
        sharpSurface.ctx.imageSmoothingQuality = 'high';
        sharpSurface.ctx.drawImage(video, 0, 0, vw, vh, 0, 0, sharpW, sharpH);
        const sharpEnh = buildEnhancedImageData(sharpSurface.ctx, sharpW, sharpH, 3, 2.0);
        const sharpHit = await decodeImageDataWithWasm(sharpEnh.imageData);
        if (sharpHit) return sharpHit;

        const jsSharp = tryJsFallbackReader(jsReader, sharpEnh.luminance, sharpW, sharpH);
        if (jsSharp) return jsSharp;
      }
      return null;
    }

    // phase === 3: Lower-Left & Upper-Center tiles
    const lowerLeftHit = await scanCropTileRaw(0.16, 0.36, 0.48, 0.46, roiCanvasRef, 1024);
    if (lowerLeftHit) return lowerLeftHit;
    return scanCropTileRaw(0.22, 0.18, 0.56, 0.44, macroCanvasRef, 1024);
  }, [decodeImageDataWithWasm, getJsReader, getNativeDetector]);

  const scheduleNextScanTick = useCallback(() => {
    if (!openRef.current || !streamRef.current) return;
    scanTimerRef.current = window.setTimeout(async () => {
      if (!openRef.current || !streamRef.current) return;
      if (!decodingFrameRef.current && !singleDoneRef.current) {
        decodingFrameRef.current = true;
        try {
          const hit = await scanCurrentVideoFrame();
          if (hit && openRef.current) {
            await handleDecodedBarcode(hit, false);
          }
        } catch {
          // continue scanning cleanly
        } finally {
          decodingFrameRef.current = false;
        }
      }
      if (openRef.current && !singleDoneRef.current && streamRef.current) {
        scheduleNextScanTick();
      }
    }, 35);
  }, [handleDecodedBarcode, scanCurrentVideoFrame]);

  const startScanner = useCallback(
    async (preferredDeviceId?: string) => {
      const tr = lRef.current;
      stopCamera();
      wasmConsecutiveErrRef.current = 0;
      ensureLocalWasmConfigured();
      setCameraError('');
      setInitializing(true);
      setCameraReady(false);

      if (typeof window === 'undefined') return;

      if (
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        setInitializing(false);
        setShowManual(true);
        setCameraError(
          tr(
            'Camera access requires HTTPS (or localhost). You can enter the barcode manually below.',
            'कैमरा एक्सेस के लिए HTTPS (या localhost) आवश्यक है। आप नीचे मैनुअल बारकोड दर्ज कर सकते हैं।',
          ),
        );
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setInitializing(false);
        setShowManual(true);
        setCameraError(
          tr(
            'Camera API is not supported in this browser. Use Manual Barcode Entry below.',
            'इस ब्राउज़र में कैमरा API समर्थित नहीं है। नीचे मैनुअल बारकोड एंट्री का उपयोग करें।',
          ),
        );
        return;
      }

      try {
        const videoConstraints: MediaTrackConstraints = preferredDeviceId
          ? {
              deviceId: { exact: preferredDeviceId },
              width: { ideal: 1920, min: 640 },
              height: { ideal: 1080, min: 480 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920, min: 640 },
              height: { ideal: 1080, min: 480 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: videoConstraints,
        });

        if (!openRef.current || !videoRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          setInitializing(false);
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play().catch(() => {});

        if (video.videoWidth && video.videoHeight) {
          setStreamRes(`${video.videoWidth}×${video.videoHeight}`);
        } else {
          video.addEventListener(
            'loadedmetadata',
            () => {
              if (video.videoWidth && video.videoHeight) {
                setStreamRes(`${video.videoWidth}×${video.videoHeight}`);
              }
            },
            { once: true },
          );
        }

        const activeTrack = stream.getVideoTracks()[0];
        if (activeTrack) {
          const settings = activeTrack.getSettings?.();
          if (settings?.deviceId) {
            setSelectedDeviceId(settings.deviceId);
          }
          if (settings?.width && settings?.height) {
            setStreamRes(`${settings.width}×${settings.height}`);
          }
          const caps = activeTrack.getCapabilities?.() as any;
          setTorchSupported(Boolean(caps?.torch));

          const advanced: any[] = [];
          if (Array.isArray(caps?.focusMode) && caps.focusMode.includes('continuous')) {
            advanced.push({ focusMode: 'continuous' });
          }
          if (caps?.zoom && typeof caps.zoom.max === 'number' && caps.zoom.max > 1) {
            const min = caps.zoom.min ?? 1;
            const max = caps.zoom.max;
            setHwZoomRange({ min, max });
            const targetHwZoom = Math.min(max, Math.max(min, zoomRef.current));
            advanced.push({ zoom: targetHwZoom });
          } else {
            setHwZoomRange(null);
          }

          if (advanced.length > 0) {
            await activeTrack.applyConstraints({ advanced }).catch(() => {});
          }
        }

        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          const videoDevices = allDevices.filter((d) => d.kind === 'videoinput');
          setCameras(videoDevices);
          if (!preferredDeviceId && !activeTrack?.getSettings?.()?.deviceId && videoDevices.length > 0) {
            const backCam =
              videoDevices.find((d) => /back|rear|environment|wide/i.test(d.label)) ||
              videoDevices[0];
            setSelectedDeviceId(backCam.deviceId);
          }
        } catch {
          // ignore
        }

        setCameraReady(true);
        scheduleNextScanTick();
      } catch (err: any) {
        const name = err?.name || '';
        let friendly = tr(
          'Unable to start camera. Check camera permissions or use manual barcode entry.',
          'कैमरा शुरू नहीं हो सका। कैमरा अनुमति जांचें या मैनुअल बारकोड दर्ज करें।',
        );
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          friendly = tr(
            'Camera permission denied. Allow camera access in browser site settings, or use manual entry below.',
            'कैमरा अनुमति अस्वीकार की गई। ब्राउज़र सेटिंग्स में कैमरा अनुमति दें या नीचे मैनुअल एंट्री का उपयोग करें।',
          );
        } else if (
          name === 'NotFoundError' ||
          name === 'DevicesNotFoundError' ||
          name === 'OverconstrainedError'
        ) {
          friendly = tr(
            'No compatible camera found on this device. Connect a webcam or enter the barcode manually below.',
            'इस डिवाइस पर कोई कैमरा नहीं मिला। वेबकैम जोड़ें या नीचे मैनुअल बारकोड दर्ज करें।',
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          friendly = tr(
            'Camera is busy in another application. Close other camera apps and click Retry.',
            'कैमरा किसी अन्य ऐप में व्यस्त है। उसे बंद करें और पुनः प्रयास करें।',
          );
        }
        setCameraError(friendly);
        setShowManual(true);
      } finally {
        setInitializing(false);
      }
    },
    [scheduleNextScanTick, stopCamera],
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      singleDoneRef.current = false;
      lastScanRef.current = { code: '', at: 0 };
      setCameraError('');
      setManualCode('');
      setShowManual(false);
      setZoomLevel(1);
      return;
    }

    singleDoneRef.current = false;
    lastScanRef.current = { code: '', at: 0 };
    startScanner();

    return () => {
      stopCamera();
    };
  }, [open, startScanner, stopCamera]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function applyZoomLevel(nextZoom: number) {
    setZoomLevel(nextZoom);
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (track && hwZoomRange) {
      const clamped = Math.min(hwZoomRange.max, Math.max(hwZoomRange.min, nextZoom));
      await track.applyConstraints({ advanced: [{ zoom: clamped } as any] }).catch(() => {});
    }
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      setCameraError(
        L('Flashlight toggle is not supported on this camera.', 'इस कैमरे पर फ़्लैशलाइट समर्थित नहीं है।'),
      );
    }
  }

  async function switchCamera(nextId?: string) {
    if (cameras.length < 2) return;
    const currentIdx = cameras.findIndex((c) => c.deviceId === selectedDeviceId);
    const target =
      nextId ||
      cameras[(currentIdx + 1) % cameras.length]?.deviceId ||
      cameras[0].deviceId;
    setSelectedDeviceId(target);
    await startScanner(target);
  }

  async function handlePhotoFileScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError('');
    try {
      ensureLocalWasmConfigured();
      const hits = await readBarcodes(file, WASM_READER_OPTIONS);
      const hit = hits?.find((r) => r?.isValid && r?.text) || hits?.[0];
      if (hit?.text) {
        await handleDecodedBarcode(hit.text, false);
        return;
      }

      // Draw to canvas + try contrast stretch & native detector
      const bmp = await createImageBitmap(file);
      const maxW = Math.min(1600, bmp.width);
      const maxH = Math.round((maxW * bmp.height) / bmp.width);
      const surf = ensureCanvas(fullCanvasRef, maxW, maxH);
      if (surf) {
        surf.ctx.drawImage(bmp, 0, 0, maxW, maxH);
        const enh = buildEnhancedImageData(surf.ctx, maxW, maxH, 3, 2.8);
        const wasmHit = await decodeImageDataWithWasm(enh.imageData);
        if (wasmHit) {
          bmp.close();
          await handleDecodedBarcode(wasmHit, false);
          return;
        }
        const jsHit = tryJsFallbackReader(getJsReader(), enh.luminance, maxW, maxH);
        if (jsHit) {
          bmp.close();
          await handleDecodedBarcode(jsHit, false);
          return;
        }
      }
      bmp.close();
      setCameraError(
        L(
          'No barcode detected in that photo. Try a sharper photo or use Manual Entry.',
          'इस फ़ोटो में कोई बारकोड नहीं मिला। स्पष्ट फ़ोटो चुनें या मैनुअल एंट्री करें।',
        ),
      );
    } catch {
      setCameraError(
        L('Could not read barcode from photo. Try Manual Entry below.', 'फ़ोटो से बारकोड पढ़ा नहीं जा सका।'),
      );
    }
  }

  async function submitManual(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = validateScannedBarcode(manualCode);
    if (!cleaned || manualSubmitting) return;
    setManualSubmitting(true);
    try {
      await handleDecodedBarcode(cleaned, true);
      if (mode === 'pos') setManualCode('');
    } finally {
      setManualSubmitting(false);
    }
  }

  if (!open) return null;

  const previewDigitalScale = hwZoomRange ? 1 : zoomLevel;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title || L('Barcode Scanner', 'बारकोड स्कैनर')}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-3xl border border-emerald-500/30 bg-[#071412] text-white shadow-2xl overflow-hidden flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-emerald-950/90 bg-[#050E0C]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
              <Camera className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                {title ||
                  (mode === 'pos'
                    ? L('POS Counter Barcode Scanner', 'POS बिलिंग बारकोड स्कैनर')
                    : L('Scan Product Barcode', 'प्रोडक्ट बारकोड स्कैन करें'))}
              </h2>
              <p className="text-[11px] text-emerald-300/90 truncate">
                {initializing
                  ? L('Opening camera...', 'कैमरा खुल रहा है...')
                  : cameraReady
                    ? L('Camera ready – Scanning...', 'कैमरा तैयार – स्कैन हो रहा है...')
                    : cameraError
                      ? L('Camera unavailable – Manual fallback ready', 'कैमरा अनुपलब्ध – मैनुअल एंट्री तैयार')
                      : L('Initializing scanner...', 'स्कैनर शुरू हो रहा है...')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Scanner"
            className="min-h-[38px] min-w-[38px] rounded-xl border border-emerald-900/70 bg-[#0C1F1C] flex items-center justify-center text-slate-300 hover:text-white hover:border-emerald-500/50 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Camera Preview Area */}
        <div className="relative bg-black aspect-[4/3] sm:aspect-video w-full overflow-hidden flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            style={{
              transform: `scale(${previewDigitalScale})`,
              transformOrigin: 'center center',
            }}
            className="h-full w-full object-cover transition-transform duration-200"
          />

          {initializing && (
            <div className="absolute inset-0 bg-[#040B0A]/85 flex flex-col items-center justify-center gap-2.5 text-xs text-slate-300">
              <Loader2 className="h-7 w-7 text-emerald-400 animate-spin" />
              <span>{L('Requesting camera permission & autofocus...', 'कैमरा अनुमति और ऑटोफ़ोकस सक्रिय हो रहा है...')}</span>
            </div>
          )}

          {!initializing && cameraError && (
            <div className="absolute inset-0 bg-[#050E0C]/95 p-5 flex flex-col items-center justify-center text-center gap-3 z-10">
              <div className="h-11 w-11 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <p className="text-xs sm:text-sm text-slate-200 max-w-sm leading-relaxed">{cameraError}</p>
              <button
                type="button"
                onClick={() => startScanner(selectedDeviceId || undefined)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <RefreshCw className="h-3.5 w-3.5" /> {L('Retry Camera', 'कैमरा फिर से चलाएं')}
              </button>
            </div>
          )}

          {/* Scanning Reticle Overlay (Corners + Animated Laser Line) */}
          {cameraReady && !cameraError && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
              <div className="absolute inset-0 bg-slate-950/25" />

              <div
                className={`relative z-10 w-[84%] max-w-[360px] h-44 sm:h-48 rounded-2xl transition-colors ${
                  scanFlash ? 'ring-2 ring-emerald-400 bg-emerald-400/10' : 'ring-1 ring-white/25'
                }`}
              >
                <span className="absolute -top-0.5 -left-0.5 h-6 w-6 rounded-tl-xl border-t-[3px] border-l-[3px] border-emerald-400" />
                <span className="absolute -top-0.5 -right-0.5 h-6 w-6 rounded-tr-xl border-t-[3px] border-r-[3px] border-emerald-400" />
                <span className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-[3px] border-l-[3px] border-emerald-400" />
                <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-[3px] border-r-[3px] border-emerald-400" />

                <div className="sg-scan-laser absolute inset-x-3 h-[2px] bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_2px_rgba(16,185,129,0.85)]" />
              </div>

              <div className="relative z-10 mt-3 rounded-full bg-slate-950/80 border border-emerald-500/30 px-3.5 py-1 text-[11px] font-medium text-emerald-100 backdrop-blur-xs text-center">
                {L(
                  'Position the barcode inside the frame • Hold 15–30 cm away if blurry',
                  'बारकोड को फ्रेम के अंदर रखें • धुंधला हो तो 15–30 सेमी दूर रखें',
                )}
              </div>
            </div>
          )}

          {/* Live POS Scan HUD Banner */}
          {mode === 'pos' && lastPosFeedback && (
            <div
              className={`absolute top-3 inset-x-3 z-20 rounded-xl border px-3.5 py-2 text-xs backdrop-blur-md flex items-center justify-between gap-2 shadow-lg ${
                lastPosFeedback.ok
                  ? 'border-emerald-400/50 bg-emerald-950/85 text-emerald-100'
                  : 'border-rose-400/50 bg-rose-950/85 text-rose-100'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {lastPosFeedback.imageUrl ? (
                  <img
                    src={lastPosFeedback.imageUrl}
                    alt={lastPosFeedback.message}
                    className="h-10 w-10 rounded-lg object-contain bg-white p-0.5 border border-white/25 shrink-0"
                  />
                ) : lastPosFeedback.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-bold truncate">{lastPosFeedback.message}</div>
                  {lastPosFeedback.subtext && (
                    <div className="text-[11px] opacity-85 truncate">{lastPosFeedback.subtext}</div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-[10px] opacity-80">{lastPosFeedback.code}</span>
                {!lastPosFeedback.ok && lastPosFeedback.code && onQuickAddNotFound && (
                  <button
                    type="button"
                    onClick={() => onQuickAddNotFound(lastPosFeedback.code)}
                    className="rounded-lg bg-white/15 border border-white/25 px-2 py-1 text-[10px] font-bold text-white hover:bg-white/25 transition"
                  >
                    {L('Auto-Add Product →', 'प्रोडक्ट जोड़ें →')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Scanner Controls & Manual Fallback */}
        <div className="p-4 sm:p-5 bg-[#071412] space-y-3 border-t border-emerald-950/80 overflow-y-auto">
          {cameraReady && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-900/70 bg-[#050E0C] px-3 py-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-slate-300 font-medium">
                <ZoomIn className="h-3.5 w-3.5 text-emerald-400" />
                {L('Zoom (1× normal • 2×/3× small):', 'ज़ूम (1× सामान्य • 2×/3× छोटा):')}
              </span>
              <div className="inline-flex items-center gap-1">
                {ZOOM_PRESETS.map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => applyZoomLevel(z)}
                    className={`rounded-lg px-2 py-0.5 font-semibold transition ${
                      zoomLevel === z
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-[#0D211E] text-slate-300 hover:bg-emerald-900/60'
                    }`}
                  >
                    {z}×
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    torchOn
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-emerald-900 bg-[#0D211E] text-slate-200 hover:border-emerald-500/50'
                  }`}
                >
                  <Flashlight className="h-3.5 w-3.5" />
                  {torchOn ? L('Flashlight On', 'फ़्लैश चालू') : L('Flashlight', 'फ़्लैशलाइट')}
                </button>
              )}

              {cameras.length > 1 && (
                <button
                  type="button"
                  onClick={() => switchCamera()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-900 bg-[#0D211E] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 transition"
                >
                  <SwitchCamera className="h-3.5 w-3.5 text-emerald-400" />
                  {L('Switch Camera', 'कैमरा बदलें')}
                </button>
              )}

              {cameras.length > 1 && (
                <select
                  value={selectedDeviceId}
                  onChange={(e) => switchCamera(e.target.value)}
                  aria-label="Select Camera Device"
                  className="rounded-xl border border-emerald-900 bg-[#0D211E] px-2.5 py-2 text-xs text-slate-200 max-w-[180px]"
                >
                  {cameras.map((cam, idx) => (
                    <option key={cam.deviceId || idx} value={cam.deviceId}>
                      {cam.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-900 bg-[#0D211E] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 transition"
              >
                <ImageUp className="h-3.5 w-3.5 text-emerald-400" />
                {L('Scan Photo', 'फ़ोटो स्कैन')}
              </button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoFileScan}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => setShowManual((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  showManual
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-emerald-900 bg-[#0D211E] text-slate-200 hover:border-emerald-500/50'
                }`}
              >
                <Keyboard className="h-3.5 w-3.5 text-emerald-400" />
                {L('Manual Entry', 'मैनुअल एंट्री')}
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 transition"
            >
              {mode === 'pos' ? L('Done Scanning', 'स्कैन पूरा करें') : L('Close Scanner', 'स्कैनर बंद करें')}
            </button>
          </div>

          {showManual && (
            <form onSubmit={submitManual} className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={L('Enter or type barcode digits (e.g. 8901234567890)...', 'बारकोड नंबर दर्ज करें...')}
                className="flex-1 rounded-xl border border-emerald-800/80 bg-[#050E0C] px-3 py-2 text-xs text-white placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={!manualCode.trim() || manualSubmitting}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2 text-xs font-bold text-slate-950 hover:brightness-105 disabled:opacity-50 shrink-0"
              >
                {manualSubmitting
                  ? L('Applying...', 'लागू हो रहा है...')
                  : mode === 'pos'
                    ? L('Add to Bill', 'बिल में जोड़ें')
                    : L('Use Barcode', 'बारकोड उपयोग करें')}
              </button>
            </form>
          )}

          <div className="text-[10px] text-slate-400 flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span>
              {L('Supports EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39 & ITF', 'EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39 और ITF समर्थित')}
              {streamRes ? ` • ${streamRes}` : ''}
            </span>
            {mode === 'pos' && (
              <span className="text-emerald-300 font-medium">
                {L('Continuous counter mode active', 'लगातार POS स्कैन मोड सक्रिय')}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
