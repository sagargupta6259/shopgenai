'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { AlertTriangle, Camera, CheckCircle2, Eye, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { ScanCaptureMeta } from './BarcodeScannerModal';

const BarcodeScannerModal = dynamic(
  () => import('./BarcodeScannerModal').then((m) => m.BarcodeScannerModal),
  { ssr: false },
);

interface BarcodeFieldInputProps {
  value: string;
  onChange: (nextBarcode: string) => void;
  businessId?: string;
  storeId?: string;
  excludeProductId?: string;
  label?: string;
  placeholder?: string;
  onViewDuplicateProduct?: (product: any) => void;
  onScanSuccessNotice?: (barcode: string, meta?: ScanCaptureMeta) => void;
  /** Disables clearing the field or auto-focus if handled externally */
  busyLabel?: string;
}

export function BarcodeFieldInput({
  value,
  onChange,
  businessId,
  storeId,
  excludeProductId,
  label,
  placeholder = '8901234567890',
  onViewDuplicateProduct,
  onScanSuccessNotice,
  busyLabel,
}: BarcodeFieldInputProps) {
  const { L } = useI18n();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [duplicateProduct, setDuplicateProduct] = useState<any | null>(null);
  const [scanSuccess, setScanSuccess] = useState(false);

  useEffect(() => {
    const trimmed = value.trim();
    if (!trimmed) {
      setDuplicateProduct(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setChecking(true);
      try {
        const qs = new URLSearchParams({ barcode: trimmed });
        if (businessId) qs.set('businessId', businessId);
        if (storeId) qs.set('storeId', storeId);
        if (excludeProductId) qs.set('excludeProductId', excludeProductId);

        const res = await apiFetch(`/products/barcode-lookup?${qs.toString()}`);
        if (!cancelled) {
          setDuplicateProduct(res?.found && res.product ? res.product : null);
        }
      } catch {
        if (!cancelled) setDuplicateProduct(null);
      } finally {
        if (!cancelled) setChecking(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, businessId, storeId, excludeProductId]);

  async function handleScanned(code: string, meta?: ScanCaptureMeta) {
    // Keep barcode as string cleanly to preserve leading zeros
    onChange(code);
    setScanSuccess(true);
    onScanSuccessNotice?.(code, meta);
    setTimeout(() => setScanSuccess(false), 4000);
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-medium text-slate-600">
          {label || L('Barcode', 'बारकोड')}
        </label>
        {(busyLabel || checking) && (
          <span className="text-[10px] font-medium text-emerald-700 animate-pulse">
            {busyLabel || L('Checking...', 'जांच जारी...')}
          </span>
        )}
      </div>

      <div className="flex items-stretch gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            value={value}
            onChange={(e) => {
              setScanSuccess(false);
              onChange(e.target.value);
            }}
            placeholder={placeholder}
            aria-label={label || 'Barcode'}
            className="w-full rounded-xl border border-slate-300 bg-white pl-3 pr-7 py-2 text-xs text-slate-900 font-mono"
          />
          {value && (
            <button
              type="button"
              onClick={() => {
                setScanSuccess(false);
                setDuplicateProduct(null);
                onChange('');
              }}
              aria-label="Clear barcode"
              title={L('Clear barcode', 'बारकोड साफ़ करें')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          title={L('Scan Barcode with Camera', 'कैमरे से बारकोड स्कैन करें')}
          className="sg-btn inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 shrink-0"
        >
          <Camera className="h-3.5 w-3.5 text-emerald-700" />
          <span className="hidden sm:inline">{L('Scan Barcode', 'स्कैन')}</span>
        </button>
      </div>

      {scanSuccess && !duplicateProduct && (
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{L('Barcode scanned successfully', 'बारकोड सफलतापूर्वक स्कैन हो गया')}</span>
        </div>
      )}

      {duplicateProduct && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950 flex items-center justify-between gap-2">
          <div className="flex items-start gap-1.5 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
            <span className="leading-snug">
              {L('Duplicate barcode: already assigned to', 'डुप्लीकेट बारकोड: यह पहले से जुड़ा है')}{' '}
              <strong>{duplicateProduct.name}</strong> ({duplicateProduct.sku})
            </span>
          </div>
          {onViewDuplicateProduct && (
            <button
              type="button"
              onClick={() => onViewDuplicateProduct(duplicateProduct)}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-2 py-1 text-[10px] font-semibold text-white shrink-0 hover:bg-amber-950"
            >
              <Eye className="h-3 w-3" /> {L('View Product', 'प्रोडक्ट देखें')}
            </button>
          )}
        </div>
      )}

      {scannerOpen && (
        <BarcodeScannerModal
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          mode="single"
          title={L('Scan Product Barcode', 'प्रोडक्ट बारकोड स्कैन करें')}
          onScan={handleScanned}
        />
      )}
    </div>
  );
}
