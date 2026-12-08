'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Download, Package, Pencil, Plus, Search, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { BarcodeFieldInput } from '@/components/BarcodeFieldInput';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import {
  EmptyStatePanel,
  MilestoneCelebration,
  SuccessToastBanner,
  TableRowsSkeleton,
} from '@/components/MotionPrimitives';
import { apiFetch, downloadAuthenticatedFile, formatInr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function ProductsPage() {
  const { selectedBusinessId, selectedStoreId, businesses, user, searchQuery } = useDashboard();
  const { lang } = useI18n();
  const hi = lang === 'hi';
  const [products, setProducts] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [importingCsv, setImportingCsv] = useState(false);
  const [milestoneKey, setMilestoneKey] = useState(0);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [autoAddOnScan, setAutoAddOnScan] = useState(true);
  const [enrichingBarcode, setEnrichingBarcode] = useState(false);
  const [justAutoCreated, setJustAutoCreated] = useState<any | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const [importErrors, setImportErrors] = useState<
    Array<{ row: number; sku?: string; name?: string; reason: string }>
  >([]);
  const effectiveSearch = search.trim() || searchQuery.trim();
  const resolvedBusinessId = selectedBusinessId || businesses[0]?.id || '';
  const activeBusiness =
    businesses.find((b) => b.id === resolvedBusinessId) || businesses[0] || null;
  const resolvedStoreId = selectedStoreId || activeBusiness?.stores?.[0]?.id || '';

  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    imageUrl: '',
    categoryName: '',
    purchasePrice: '',
    sellingPrice: '',
    taxRate: '0',
    availableQty: '10',
    minStockLevel: '5',
  });
  const [editing, setEditing] = useState<any | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    barcode: '',
    imageUrl: '',
    categoryName: '',
    purchasePrice: '',
    sellingPrice: '',
    taxRate: '0',
    availableQty: '0',
    minStockLevel: '5',
  });

  function openEditModal(product: any) {
    setErrMsg('');
    setMsg('');
    setEditing(product);
    setEditForm({
      name: product.name || '',
      barcode: product.barcode || '',
      imageUrl: product.imageUrl || '',
      categoryName: product.category?.name || '',
      purchasePrice: String(product.avgCost ?? product.purchasePrice ?? '0'),
      sellingPrice: String(product.sellingPrice ?? '0'),
      taxRate: String(product.taxRate ?? '0'),
      availableQty: String(product.availableQty ?? '0'),
      minStockLevel: String(product.minStockLevel ?? '5'),
    });
  }

  async function handleEditSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || savingEdit) return;
    setSavingEdit(true);
    setErrMsg('');
    setMsg('');
    try {
      await apiFetch(`/products/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          storeId: resolvedStoreId || undefined,
          name: editForm.name.trim(),
          barcode: editForm.barcode.trim(),
          imageUrl: editForm.imageUrl.trim(),
          categoryName: editForm.categoryName.trim(),
          purchasePrice: Number(editForm.purchasePrice),
          sellingPrice: Number(editForm.sellingPrice),
          taxRate: Number(editForm.taxRate),
          availableQty: Math.max(0, Math.floor(Number(editForm.availableQty) || 0)),
          minStockLevel: Number(editForm.minStockLevel),
        }),
      });
      setEditing(null);
      setMsg(hi ? 'प्रोडक्ट अपडेट हो गया।' : 'Product updated successfully.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not update product');
    } finally {
      setSavingEdit(false);
    }
  }

  const isStaff = user?.memberships?.[0]?.role === 'STAFF';

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const q = sp.get('search');
      const bc = sp.get('barcode');
      if (q) setSearch(q);
      if (bc) {
        setForm((prev) => ({
          ...prev,
          barcode: bc,
          sku: prev.sku.trim() || `SKU-${bc.trim()}`,
        }));
        handleBarcodeEnrich(bc, false).catch(() => {});
      }
    }
  }, []);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '100' });
      if (selectedBusinessId) qs.set('businessId', selectedBusinessId);
      if (effectiveSearch) qs.set('search', effectiveSearch);
      const res = await apiFetch(`/products?${qs.toString()}`);
      setProducts(res.data || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch((e: any) => setErrMsg(e?.message || 'Could not load products'));
  }, [selectedBusinessId, effectiveSearch]);

  async function handleBarcodeEnrich(
    code: string,
    shouldAutoCreate: boolean,
  ) {
    const clean = code.trim();
    if (!clean) return;
    setEnrichingBarcode(true);
    setErrMsg('');
    setJustAutoCreated(null);
    try {
      const wasFirstProduct = products.length === 0;
      const res = await apiFetch('/products/barcode-enrich', {
        method: 'POST',
        body: JSON.stringify({
          barcode: clean,
          businessId: resolvedBusinessId || undefined,
          storeId: resolvedStoreId || undefined,
          autoCreate: shouldAutoCreate,
          refreshIfPlaceholder: true,
          defaultPurchasePrice: form.purchasePrice !== '' ? Number(form.purchasePrice) : 0,
          defaultSellingPrice: form.sellingPrice !== '' ? Number(form.sellingPrice) : 0,
          defaultAvailableQty: form.availableQty !== '' ? Number(form.availableQty) : 10,
          defaultMinStockLevel: form.minStockLevel !== '' ? Number(form.minStockLevel) : 5,
        }),
      });

      if (res?.refreshed && res.product) {
        setJustAutoCreated(res.product);
        setMsg(
          hi
            ? `"${res.product.name}" की असली जानकारी व प्रोडक्ट फोटो अपडेट हो गई!`
            : `Updated "${res.product.name}" with official product details & studio photo!`,
        );
        await load();
        return;
      }

      if (res?.alreadyExists && res.product) {
        setErrMsg(
          hi
            ? `बारकोड ${clean} पहले से "${res.product.name}" (SKU: ${res.product.sku}) के लिए सेव है।`
            : `Barcode ${clean} already exists on "${res.product.name}" (SKU: ${res.product.sku}).`,
        );
        return;
      }

      if (res?.created && res.product) {
        setForm({
          name: '',
          sku: '',
          barcode: '',
          imageUrl: '',
          categoryName: '',
          purchasePrice: '',
          sellingPrice: '',
          taxRate: '0',
          availableQty: '10',
          minStockLevel: '5',
        });
        if (wasFirstProduct) setMilestoneKey((k) => k + 1);
        setJustAutoCreated(res.product);
        setMsg(
          res.externalCatalogFound
            ? hi
              ? `प्रोडक्ट "${res.product.name}" (${clean}) असली प्रोडक्ट फोटो के साथ जुड़ गया!`
              : `Auto-added "${res.product.name}" (${clean}) with official product photo!`
            : hi
              ? `"${res.product.name}" (Barcode: ${clean}, SKU: ${res.product.sku}) जुड़ गया — कृपया नाम व ₹ कीमत Edit करें।`
              : `Auto-added "${res.product.name}" (Barcode: ${clean}, SKU: ${res.product.sku})! Click Edit to set Name or ₹ Prices.`,
        );
        await load();
        return;
      }

      if (res?.suggested) {
        const s = res.suggested;
        setForm((prev) => ({
          ...prev,
          barcode: s.barcode || clean,
          sku: prev.sku.trim() || s.sku || `SKU-${clean}`,
          name: prev.name.trim() || (res.externalCatalogFound ? s.name : ''),
          imageUrl: s.imageUrl || prev.imageUrl || '',
          categoryName: prev.categoryName.trim() || s.categoryName || '',
          taxRate:
            prev.taxRate && prev.taxRate !== '0'
              ? prev.taxRate
              : String(s.taxRate ?? 0),
        }));
        setMsg(
          res.externalCatalogFound
            ? hi
              ? `कैटलॉग से "${s.name}" की जानकारी और फोटो भर दी गई (${clean}) — कृपया ₹ खरीद/बिक्री मूल्य भरें।`
              : `Fetched "${s.name}" & product photo for barcode ${clean} — enter ₹ Cost & Selling Price, then click Add Product.`
            : hi
              ? `बारकोड ${clean} व SKU भर दिया गया — कृपया नाम व ₹ कीमत भरकर Add Product दबाएं।`
              : `Barcode ${clean} & SKU ready — enter Product Name, Purchase Cost (₹), and Selling Price (₹).`,
        );
        setTimeout(() => nameInputRef.current?.focus(), 60);
      }
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not process scanned barcode');
    } finally {
      setEnrichingBarcode(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    setImportErrors([]);

    const trimmedName = form.name.trim();
    const effectiveSku =
      form.sku.trim() || (form.barcode.trim() ? `SKU-${form.barcode.trim()}` : '');
    const missing: string[] = [];
    if (!trimmedName) missing.push(hi ? 'प्रोडक्ट नाम' : 'Product Name');
    if (!effectiveSku) missing.push('SKU');
    if (form.purchasePrice === '' || Number.isNaN(Number(form.purchasePrice))) {
      missing.push(hi ? 'खरीद मूल्य (₹)' : 'Purchase Cost (₹)');
    }
    if (form.sellingPrice === '' || Number.isNaN(Number(form.sellingPrice))) {
      missing.push(hi ? 'बिक्री मूल्य (₹)' : 'Selling Price (₹)');
    }
    if (missing.length > 0) {
      setErrMsg(
        hi
          ? `प्रोडक्ट सेव करने के लिए कृपया यह जानकारी भरें: ${missing.join(', ')}`
          : `Please fill ${missing.join(', ')} to add this product${form.barcode.trim() ? ` (Barcode ${form.barcode.trim()} is ready)` : ''}.`,
      );
      if (!trimmedName) nameInputRef.current?.focus();
      return;
    }

    const wasFirstProduct = products.length === 0;
    try {
      await apiFetch('/products', {
        method: 'POST',
        body: JSON.stringify({
          businessId: resolvedBusinessId || undefined,
          storeId: resolvedStoreId || undefined,
          name: trimmedName,
          sku: effectiveSku,
          barcode: form.barcode.trim() || undefined,
          imageUrl: form.imageUrl.trim() || undefined,
          categoryName: form.categoryName.trim() || undefined,
          purchasePrice: Number(form.purchasePrice),
          sellingPrice: Number(form.sellingPrice),
          taxRate: Number(form.taxRate),
          availableQty: Number(form.availableQty),
          minStockLevel: Number(form.minStockLevel),
        }),
      });
      setForm({
        name: '',
        sku: '',
        barcode: '',
        imageUrl: '',
        categoryName: '',
        purchasePrice: '',
        sellingPrice: '',
        taxRate: '0',
        availableQty: '10',
        minStockLevel: '5',
      });
      if (wasFirstProduct) setMilestoneKey((k) => k + 1);
      setMsg(wasFirstProduct ? 'First product added to your catalog!' : 'Product added successfully.');
      await load();
    } catch (err: any) {
      setErrMsg(err.message || 'Could not add product');
    }
  }

  async function handleCsvImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || importingCsv) return;
    setMsg('');
    setErrMsg('');
    setImportErrors([]);
    setImportingCsv(true);
    try {
      const fd = new FormData();
      if (resolvedBusinessId) fd.append('businessId', resolvedBusinessId);
      if (resolvedStoreId) fd.append('storeId', resolvedStoreId);
      fd.append('file', file);
      const res = await apiFetch('/products/import', { method: 'POST', body: fd });
      const importedCount = Number(res?.importedCount || 0);
      const failedCount = Number(res?.failedCount || 0);
      const rowErrors = Array.isArray(res?.errors) ? res.errors : [];
      setImportErrors(rowErrors);

      if (importedCount > 0) {
        if (search) setSearch('');
        await load();
        setMsg(
          failedCount > 0
            ? `Imported ${importedCount} ${importedCount === 1 ? 'product' : 'products'} from CSV (${failedCount} skipped).`
            : `Imported ${importedCount} ${importedCount === 1 ? 'product' : 'products'} from CSV.`,
        );
      } else {
        setErrMsg(
          rowErrors[0]?.reason
            ? `CSV import failed (0 imported): Row ${rowErrors[0].row} — ${rowErrors[0].reason}`
            : 'CSV import failed: 0 valid products found in file.',
        );
      }
    } catch (err: any) {
      setErrMsg(err?.message || 'CSV import failed');
    } finally {
      setImportingCsv(false);
      e.target.value = '';
    }
  }

  function downloadSampleCsv() {
    const sample = [
      'Product Name,SKU,Barcode,Category,Purchase Cost,Selling Price,Tax %,Initial Stock,Min Stock Alert',
      '"Basmati Rice, 5kg Pack",SKU-501,89012345001,Grocery,380,490,5,25,5',
      'Cold Pressed Mustard Oil 1L,SKU-502,89012345002,Grocery,145,195,5,40,8',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'shopgen-products-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleDelete(id: string) {
    if (!confirm('Archive this product?')) return;
    setMsg('');
    setErrMsg('');
    try {
      await apiFetch(`/products/${id}`, { method: 'DELETE' });
      setMsg('Product archived.');
      await load();
    } catch (err: any) {
      setErrMsg(err?.message || 'Could not archive product');
    }
  }

  return (
    <div className="space-y-6">
      <MilestoneCelebration triggerKey={milestoneKey} />
      <PageHeader
        title={hi ? 'प्रोडक्ट कैटलॉग' : 'Products Catalog'}
        subtitle={
          hi
            ? 'SKU, बारकोड, स्टोर-अनुसार कीमतें और CSV आयात/निर्यात'
            : 'SKUs, barcodes, store-wise pricing, and CSV import/export'
        }
        actions={
          <>
            <Link
              href="/dashboard/inventory"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              {hi ? 'स्टॉक व ट्रांसफर →' : 'Manage Stock →'}
            </Link>
            <button
              type="button"
              onClick={downloadSampleCsv}
              className="sg-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              {hi ? 'सैंपल CSV' : 'Sample CSV'}
            </button>
            <label
              className={`sg-btn cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${
                importingCsv ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              <Upload className="h-3.5 w-3.5" />{' '}
              {importingCsv ? (hi ? 'आयात जारी...' : 'Importing...') : hi ? 'CSV इम्पोर्ट' : 'Import CSV'}
              <input type="file" accept=".csv,text/csv" onChange={handleCsvImport} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile(
                  `/products/export${selectedBusinessId ? `?businessId=${selectedBusinessId}` : ''}`,
                  'shopgen-products.csv',
                ).catch((e: any) => setErrMsg(e?.message || 'Export failed'))
              }
              className="sg-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </>
        }
      />

      <SuccessToastBanner message={msg} onDismiss={() => setMsg('')} />
      {justAutoCreated && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {justAutoCreated.imageUrl && (
              <img
                src={justAutoCreated.imageUrl}
                alt={justAutoCreated.name}
                className="h-12 w-12 rounded-lg object-contain bg-white p-0.5 border border-emerald-200 shrink-0"
              />
            )}
            <span className="truncate">
              <strong>{justAutoCreated.name}</strong> ({justAutoCreated.barcode || justAutoCreated.sku}) •{' '}
              {hi ? 'बिक्री मूल्य:' : 'Price:'} {formatInr(justAutoCreated.sellingPrice)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openEditModal(justAutoCreated)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
            >
              <Pencil className="h-3 w-3" />
              {hi ? 'नाम व ₹ कीमत बदलें' : 'Edit Name & ₹ Price'}
            </button>
            <button
              type="button"
              onClick={() => setJustAutoCreated(null)}
              className="text-[11px] font-semibold text-emerald-800 underline"
            >
              {hi ? 'बंद करें' : 'Dismiss'}
            </button>
          </div>
        </div>
      )}
      {errMsg && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2 text-xs text-rose-800">{errMsg}</div>}
      {importErrors.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold">
              {hi
                ? `CSV में ${importErrors.length} पंक्तियाँ आयात नहीं हो सकीं:`
                : `${importErrors.length} CSV row(s) could not be imported:`}
            </span>
            <button
              type="button"
              onClick={() => setImportErrors([])}
              className="text-[11px] font-semibold underline text-amber-900"
            >
              {hi ? 'बंद करें' : 'Dismiss'}
            </button>
          </div>
          <ul className="space-y-1 max-h-40 overflow-y-auto list-disc pl-5">
            {importErrors.map((e, idx) => (
              <li key={`${e.row}-${idx}`}>
                <strong>Row {e.row}</strong>
                {e.sku ? ` (${e.sku})` : e.name ? ` (${e.name})` : ''}: {e.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!isStaff && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
              <span className="font-semibold text-slate-800">
                {hi ? 'बारकोड स्कैन करते ही प्रोडक्ट अपने आप सेव करें' : 'Auto-Add Product Details on Barcode Scan'}
              </span>
              <span className="hidden sm:inline text-[11px] text-slate-500">
                {hi
                  ? '(कैटलॉग से नाम/कैटेगरी और SKU स्वतः भरकर सेव करेगा)'
                  : '(auto-fetches catalog metadata, generates SKU & saves automatically)'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAutoAddOnScan((v) => !v)}
              aria-pressed={autoAddOnScan}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                autoAddOnScan
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
              }`}
            >
              {autoAddOnScan
                ? hi
                  ? 'ऑटो-सेव चालू (ON)'
                  : 'Auto-Add: ON'
                : hi
                  ? 'फॉर्म में भरें (OFF)'
                  : 'Auto-Add: OFF'}
            </button>
          </div>
          <form onSubmit={handleCreate} noValidate className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 items-end">
          <div className="sm:col-span-2 lg:col-span-1">
            <label className="block text-xs font-medium text-slate-600">
              {hi ? 'प्रोडक्ट का नाम *' : 'Product Name *'}
            </label>
            <input
              ref={nameInputRef}
              required
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              placeholder="Cotton Kurta"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              SKU <span className="text-[10px] font-normal text-slate-400">(auto if blank)</span>
            </label>
            <input
              value={form.sku}
              onChange={(e) => setForm((prev) => ({ ...prev, sku: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              placeholder="SKU-101"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-2 xl:col-span-2">
            <BarcodeFieldInput
              label={hi ? 'बारकोड (वैकल्पिक)' : 'Barcode'}
              value={form.barcode}
              onChange={(next) => setForm((prev) => ({ ...prev, barcode: next }))}
              businessId={resolvedBusinessId || undefined}
              storeId={resolvedStoreId || undefined}
              busyLabel={
                enrichingBarcode
                  ? hi
                    ? 'डिटेल्स जोड़ी जा रही हैं...'
                    : 'Auto-adding details...'
                  : undefined
              }
              onViewDuplicateProduct={(dup) => openEditModal(dup)}
              onScanSuccessNotice={(code) => {
                setForm((prev) => ({
                  ...prev,
                  barcode: code,
                  sku: prev.sku.trim() || `SKU-${code}`,
                }));
                handleBarcodeEnrich(code, autoAddOnScan);
              }}
            />
            {form.imageUrl && (
              <div className="mt-2 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 px-2.5 py-1.5 text-[11px]">
                <img
                  src={form.imageUrl}
                  alt={form.name || 'Scanned product'}
                  className="h-10 w-10 rounded-lg object-contain bg-white p-0.5 border border-emerald-200 shrink-0"
                />
                <span className="text-emerald-900 font-medium flex-1 truncate">
                  {hi ? 'प्रोडक्ट फोटो तैयार है' : 'Catalog product image attached'}
                </span>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, imageUrl: '' }))}
                  className="text-[10px] font-semibold text-rose-700 hover:underline"
                >
                  {hi ? 'हटाएं' : 'Remove'}
                </button>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Category</label>
            <input value={form.categoryName} onChange={(e) => setForm((prev) => ({ ...prev, categoryName: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" placeholder="Apparel" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              {hi ? 'खरीद मूल्य (₹) *' : 'Purchase Cost (₹) *'}
            </label>
            <input required type="number" step="0.01" min="0" value={form.purchasePrice} onChange={(e) => setForm((prev) => ({ ...prev, purchasePrice: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none" placeholder="400" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              {hi ? 'बिक्री मूल्य (₹) *' : 'Selling Price (₹) *'}
            </label>
            <input required type="number" step="0.01" min="0" value={form.sellingPrice} onChange={(e) => setForm((prev) => ({ ...prev, sellingPrice: e.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none" placeholder="650" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Tax %</label>
            <input type="number" step="0.01" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Initial Stock</label>
            <input type="number" value={form.availableQty} onChange={(e) => setForm({ ...form, availableQty: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Min Stock Alert</label>
            <input type="number" value={form.minStockLevel} onChange={(e) => setForm({ ...form, minStockLevel: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
          </div>
          <button type="submit" className="sg-btn sm:col-span-2 lg:col-span-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-semibold text-white">
            <Plus className="h-4 w-4" /> Add Product
          </button>
          </form>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center gap-3">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU, or barcode..."
            className="w-full text-xs focus:outline-none"
          />
        </div>
        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {loading ? (
            <div className="p-4 space-y-3">
              <div className="h-16 rounded-xl sg-skeleton" />
              <div className="h-16 rounded-xl sg-skeleton" />
            </div>
          ) : products.length === 0 ? (
            <div className="p-4">
              <EmptyStatePanel
                icon={<Package className="h-5 w-5" />}
                title="Your catalog is empty"
                description="Add your first SKU above or import a CSV."
                onRetry={() => load().catch(() => {})}
              />
            </div>
          ) : (
            products.map((p) => (
              <div key={p.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                <div className="flex items-start gap-3 min-w-0">
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      className="h-12 w-12 rounded-xl object-contain bg-white p-0.5 border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="h-12 w-12 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0">
                      <Package className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 space-y-1">
                    <div className="font-bold text-slate-900 truncate">{p.name}</div>
                    <div className="text-[11px] text-slate-500">
                      SKU: {p.sku} {p.barcode ? `• ${p.barcode}` : ''} {p.category?.name ? `• ${p.category.name}` : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="font-bold text-slate-900">{formatInr(p.sellingPrice)}</span>
                      {!isStaff && (
                        <span className="text-slate-500">WAC: {formatInr(p.avgCost)}</span>
                      )}
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${p.availableQty <= p.minStockLevel ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
                        Stock: {p.availableQty}
                      </span>
                    </div>
                  </div>
                </div>
                {!isStaff && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Edit ${p.name}`}
                      onClick={() => openEditModal(p)}
                      className="sg-btn min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Archive ${p.name}`}
                      onClick={() => handleDelete(p.id)}
                      className="sg-btn min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">SKU / Barcode</th>
                <th className="px-4 py-3">Category</th>
                {!isStaff && <th className="px-4 py-3">Avg Cost (WAC)</th>}
                <th className="px-4 py-3">Selling Price</th>
                <th className="px-4 py-3">Stock</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <TableRowsSkeleton cols={7} rows={4} />
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6">
                    <EmptyStatePanel
                      icon={<Package className="h-5 w-5" />}
                      title="Your catalog is empty"
                      description="Add your first SKU using the form above or import a CSV to unlock POS billing and profit tracking."
                      onRetry={() => load().catch(() => {})}
                    />
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <div className="flex items-center gap-2.5">
                        {p.imageUrl ? (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="h-10 w-10 rounded-lg object-contain bg-white p-0.5 border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="h-9 w-9 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0">
                            <Package className="h-4 w-4" />
                          </div>
                        )}
                        <span>{p.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{p.sku} {p.barcode ? `/ ${p.barcode}` : ''}</td>
                    <td className="px-4 py-3 text-slate-600">{p.category?.name || '—'}</td>
                    {!isStaff && <td className="px-4 py-3 text-slate-700">{formatInr(p.avgCost)}</td>}
                    <td className="px-4 py-3 font-semibold text-slate-900">{formatInr(p.sellingPrice)}</td>
                    <td className="px-4 py-3">
                      {isStaff ? (
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${p.availableQty <= p.minStockLevel ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
                          {p.availableQty}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          title={hi ? 'स्टॉक और कीमत बदलने के लिए क्लिक करें' : 'Click to edit stock & price'}
                          className={`rounded-full px-2.5 py-0.5 font-semibold cursor-pointer hover:ring-2 hover:ring-emerald-400/60 transition ${p.availableQty <= p.minStockLevel ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}
                        >
                          {p.availableQty}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2 justify-end">
                        {p.availableQty > 0 && (
                          <Link
                            href={`/dashboard/sales?productId=${p.id}`}
                            className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            {hi ? 'बेचें' : 'Sell POS'}
                          </Link>
                        )}
                        {!isStaff && (
                          <Link
                            href={`/dashboard/purchases?productId=${p.id}`}
                            className="rounded-lg bg-stone-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-stone-200"
                          >
                            {hi ? 'स्टॉक' : 'Restock'}
                          </Link>
                        )}
                        {!isStaff && (
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            aria-label={`Edit ${p.name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                          >
                            <Pencil className="h-3 w-3" />
                            {hi ? 'एडिट' : 'Edit'}
                          </button>
                        )}
                        {!isStaff && (
                          <button type="button" onClick={() => handleDelete(p.id)} aria-label={`Archive ${p.name}`} className="text-slate-400 hover:text-rose-600 p-1">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Product Modal (with Camera Barcode Scanner) */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Product"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50/70">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {hi ? 'प्रोडक्ट एडिट करें' : 'Edit Product'}
                </h2>
                <p className="text-[11px] text-slate-500 font-mono">SKU: {editing.sku}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close Edit Product"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleEditSave} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600">
                    {hi ? 'प्रोडक्ट का नाम' : 'Product Name'}
                  </label>
                  <input
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <BarcodeFieldInput
                    label={hi ? 'बारकोड' : 'Barcode'}
                    value={editForm.barcode}
                    onChange={(next) => setEditForm({ ...editForm, barcode: next })}
                    businessId={resolvedBusinessId || undefined}
                    storeId={resolvedStoreId || undefined}
                    excludeProductId={editing.id}
                    onViewDuplicateProduct={(dup) => openEditModal(dup)}
                    onScanSuccessNotice={(code) =>
                      setMsg(
                        hi
                          ? `बारकोड स्कैन सफल: ${code}`
                          : `Barcode scanned successfully (${code})`,
                      )
                    }
                  />
                  {editForm.imageUrl && (
                    <div className="mt-2 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs">
                      <img
                        src={editForm.imageUrl}
                        alt={editForm.name || 'Product preview'}
                        className="h-12 w-12 rounded-lg object-contain bg-white p-0.5 border border-slate-200 shrink-0"
                      />
                      <span className="flex-1 text-[11px] text-slate-600 truncate">
                        {hi ? 'प्रोडक्ट इमेज संलग्न है' : 'Product image attached'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditForm((prev) => ({ ...prev, imageUrl: '' }))}
                        className="text-[11px] font-semibold text-rose-600 hover:underline"
                      >
                        {hi ? 'हटाएं' : 'Remove'}
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    {hi ? 'कैटेगरी' : 'Category'}
                  </label>
                  <input
                    value={editForm.categoryName}
                    onChange={(e) => setEditForm({ ...editForm, categoryName: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                    placeholder="Apparel"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    {hi ? 'खरीद मूल्य / लागत (₹)' : 'Purchase Cost (₹)'}
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={editForm.purchasePrice}
                    onChange={(e) => setEditForm({ ...editForm, purchasePrice: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    {hi ? 'बिक्री मूल्य (₹)' : 'Selling Price (₹)'}
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={editForm.sellingPrice}
                    onChange={(e) => setEditForm({ ...editForm, sellingPrice: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    {hi ? 'टैक्स %' : 'Tax %'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editForm.taxRate}
                    onChange={(e) => setEditForm({ ...editForm, taxRate: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    {hi ? 'उपलब्ध स्टॉक (Stock Qty)' : 'Available Stock'}
                  </label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="1"
                    value={editForm.availableQty}
                    onChange={(e) => setEditForm({ ...editForm, availableQty: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    {hi ? 'न्यूनतम स्टॉक अलर्ट' : 'Min Stock Alert'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editForm.minStockLevel}
                    onChange={(e) => setEditForm({ ...editForm, minStockLevel: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {hi ? 'रद्द करें' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="sg-btn rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-2 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-50"
                >
                  {savingEdit ? (hi ? 'सेव हो रहा है...' : 'Saving...') : hi ? 'बदलाव सेव करें' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
