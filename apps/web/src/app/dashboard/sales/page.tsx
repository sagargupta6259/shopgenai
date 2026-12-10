'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileDown,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useDashboard } from '@/components/DashboardContext';
import { PageHeader } from '@/components/PageHeader';
import type { PosScanHudResult } from '@/components/BarcodeScannerModal';

const BarcodeScannerModal = dynamic(
  () => import('@/components/BarcodeScannerModal').then((m) => m.BarcodeScannerModal),
  { ssr: false },
);
import {
  AnimatedNumber,
  EmptyStatePanel,
  MilestoneCelebration,
  PREMIUM_EASE,
  SuccessToastBanner,
  TableRowsSkeleton,
} from '@/components/MotionPrimitives';
import {
  apiFetch,
  downloadAuthenticatedFile,
  fetchAuthenticatedBlob,
  formatInr,
} from '@/lib/api';
import { useI18n } from '@/lib/i18n';

function extractTenDigits(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.slice(-10);
}

function isValidIndianMobile10(digits: string): boolean {
  return /^[6-9]\d{9}$/.test(digits);
}

interface ShareDialogState {
  sale: any;
  customerName: string;
  phoneDigits: string;
  sending: boolean;
  result: any | null;
  error: string;
  infoNotice: string;
}

export default function SalesPosPage() {
  const router = useRouter();
  const { selectedStoreId, businesses, searchQuery } = useDashboard();
  const { L } = useI18n();

  const [products, setProducts] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Array<{ product: any; qty: number; price: number }>>([]);
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhoneDigits, setCustomerPhoneDigits] = useState('');
  const [discount, setDiscount] = useState('0');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [milestoneKey, setMilestoneKey] = useState(0);
  const [lastCompletedSale, setLastCompletedSale] = useState<any | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // PDF preview modal
  const [pdfPreview, setPdfPreview] = useState<{
    sale: any;
    url: string;
    filename: string;
  } | null>(null);

  // WhatsApp share modal
  const [shareModal, setShareModal] = useState<ShareDialogState | null>(null);

  // Camera POS barcode scanner modal + live HUD state
  const [posScannerOpen, setPosScannerOpen] = useState(false);
  const [posScanHud, setPosScanHud] = useState<PosScanHudResult | null>(null);
  const cartRef = useRef(cart);
  cartRef.current = cart;

  const allStores = businesses.flatMap((b) => b.stores || []);
  const activeStoreId = selectedStoreId || allStores[0]?.id || '';
  const effectiveSearch = search.trim() || searchQuery.trim();

  async function load() {
    setLoading(true);
    try {
      const [pr, cu, sa] = await Promise.all([
        apiFetch(`/products?limit=100${effectiveSearch ? `&search=${encodeURIComponent(effectiveSearch)}` : ''}`),
        apiFetch('/customers'),
        apiFetch(`/sales${activeStoreId ? `?storeId=${activeStoreId}` : ''}`),
      ]);
      setProducts(pr.data || []);
      setCustomers(cu || []);
      setSales(sa || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const q = sp.get('search');
      const cid = sp.get('customerId');
      if (q) setSearch(q);
      if (cid) setCustomerId(cid);
    }
  }, []);

  useEffect(() => {
    load().catch((e: any) => setErr(e?.message || 'Failed to load POS data'));
  }, [activeStoreId, effectiveSearch]);

  // Pre-fill name & +91 mobile when ?customerId= query param selects a customer
  useEffect(() => {
    if (!customerId || customers.length === 0) return;
    const match = customers.find((c) => c.id === customerId);
    if (match) {
      setCustomerName(match.name || '');
      setCustomerPhoneDigits(extractTenDigits(match.phone));
    }
  }, [customerId, customers]);

  // Auto-add preselected ?productId= into POS cart cleanly once catalog finishes loading
  useEffect(() => {
    if (typeof window === 'undefined' || products.length === 0) return;
    const pid = new URLSearchParams(window.location.search).get('productId');
    if (!pid) return;
    const match = products.find((p) => p.id === pid);
    if (match && match.availableQty > 0 && !cart.some((c) => c.product.id === match.id)) {
      setCart((prev) =>
        prev.some((c) => c.product.id === match.id)
          ? prev
          : [...prev, { product: match, qty: 1, price: Number(match.sellingPrice) }],
      );
    }
  }, [products]);

  useEffect(() => {
    return () => {
      if (pdfPreview?.url) URL.revokeObjectURL(pdfPreview.url);
    };
  }, [pdfPreview]);

  function handleCustomerSelect(selectedId: string) {
    setCustomerId(selectedId);
    if (!selectedId) {
      setCustomerName('');
      setCustomerPhoneDigits('');
      return;
    }
    const cust = customers.find((c) => c.id === selectedId);
    if (cust) {
      setCustomerName(cust.name || '');
      setCustomerPhoneDigits(extractTenDigits(cust.phone));
    }
  }

  function handlePhoneInputChange(raw: string) {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 10);
    setCustomerPhoneDigits(digitsOnly);
  }

  function addToCart(product: any) {
    setErr('');
    const existing = cartRef.current.find((i) => i.product.id === product.id);
    if (existing && existing.qty >= Number(product.availableQty || 0)) {
      setErr(
        L(
          `Only ${product.availableQty} unit(s) available in stock for ${product.name}.`,
          `${product.name} के केवल ${product.availableQty} यूनिट स्टॉक में उपलब्ध हैं।`,
        ),
      );
      return false;
    }
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], qty: copy[idx].qty + 1 };
        return copy;
      }
      return [...prev, { product, qty: 1, price: Number(product.sellingPrice) }];
    });
    return true;
  }

  async function handlePosBarcodeScan(rawBarcode: string): Promise<PosScanHudResult> {
    const code = rawBarcode.trim();
    if (!code) {
      const res: PosScanHudResult = {
        ok: false,
        code,
        message: L('Empty barcode', 'खाली बारकोड'),
      };
      setPosScanHud(res);
      return res;
    }

    try {
      const qs = new URLSearchParams({ barcode: code });
      if (activeStoreId) qs.set('storeId', activeStoreId);
      const lookup = await apiFetch(`/products/barcode-lookup?${qs.toString()}`);

      if (!lookup?.found || !lookup.product) {
        const notFoundMsg = L(
          `Product not found for barcode ${code}`,
          `बारकोड ${code} के लिए प्रोडक्ट नहीं मिला`,
        );
        setErr(notFoundMsg);
        const res: PosScanHudResult = {
          ok: false,
          code,
          message: L('Product not found', 'प्रोडक्ट नहीं मिला'),
          subtext: code,
        };
        setPosScanHud(res);
        return res;
      }

      const product = lookup.product;
      const effectiveStock = Number(lookup.effectiveStock ?? product.availableQty ?? 0);
      const effectivePrice = Number(lookup.effectiveSellingPrice ?? product.sellingPrice ?? 0);
      const existing = cartRef.current.find((i) => i.product.id === product.id);
      const currentQty = existing?.qty || 0;

      if (effectiveStock <= 0) {
        const oosMsg = L(
          `${product.name} is out of stock.`,
          `${product.name} स्टॉक में उपलब्ध नहीं है।`,
        );
        setErr(oosMsg);
        const res: PosScanHudResult = {
          ok: false,
          code,
          message: L('Out of stock', 'स्टॉक समाप्त'),
          subtext: product.name,
        };
        setPosScanHud(res);
        return res;
      }

      if (currentQty >= effectiveStock) {
        const maxMsg = L(
          `Only ${effectiveStock} unit(s) available in stock for ${product.name}.`,
          `${product.name} के केवल ${effectiveStock} यूनिट स्टॉक में उपलब्ध हैं।`,
        );
        setErr(maxMsg);
        const res: PosScanHudResult = {
          ok: false,
          code,
          message: L(`Only ${effectiveStock} in stock`, `केवल ${effectiveStock} उपलब्ध`),
          subtext: product.name,
        };
        setPosScanHud(res);
        return res;
      }

      addToCart({
        ...product,
        availableQty: effectiveStock,
        sellingPrice: effectivePrice,
      });

      const nextQty = currentQty + 1;
      setMsg(
        L(
          `Added ${product.name} (Qty: ${nextQty})`,
          `${product.name} जोड़ा गया (मात्रा: ${nextQty})`,
        ),
      );
      const okRes: PosScanHudResult = {
        ok: true,
        code,
        imageUrl: product.imageUrl || undefined,
        message: product.name,
        subtext: L(
          `Added to bill • Qty ${nextQty} • ₹${effectivePrice}`,
          `बिल में जोड़ा गया • मात्रा ${nextQty} • ₹${effectivePrice}`,
        ),
      };
      setPosScanHud(okRes);
      return okRes;
    } catch (e: any) {
      const errTxt = e?.message || L('Barcode lookup failed', 'बारकोड जाँच विफल');
      setErr(errTxt);
      const res: PosScanHudResult = {
        ok: false,
        code,
        message: L('Lookup error', 'त्रुटि हुई'),
        subtext: errTxt,
      };
      setPosScanHud(res);
      return res;
    }
  }

  async function completeSale() {
    if (!activeStoreId || cart.length === 0 || submitting) return;
    setMsg('');
    setErr('');

    if (customerPhoneDigits.length > 0 && !isValidIndianMobile10(customerPhoneDigits)) {
      setErr(
        L(
          'Please enter a valid 10-digit Indian mobile number starting with 6–9 (or clear it for walk-in sale).',
          'कृपया 6–9 से शुरू होने वाला सही 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें (या वॉक-इन बिक्री के लिए खाली छोड़ दें)।',
        ),
      );
      return;
    }

    setSubmitting(true);
    const idempotencyKey =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `sale-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const wasFirstSale = sales.length === 0;
    try {
      const res = await apiFetch('/sales', {
        method: 'POST',
        body: JSON.stringify({
          storeId: activeStoreId,
          customerId: customerId || undefined,
          customerName: customerName.trim() || undefined,
          customerPhone: customerPhoneDigits ? `+91${customerPhoneDigits}` : undefined,
          discount: Number(discount) || 0,
          paymentMode,
          idempotencyKey,
          items: cart.map((c) => ({ productId: c.product.id, qty: c.qty, price: c.price })),
        }),
      });
      setCart([]);
      setDiscount('0');
      setCustomerId('');
      setCustomerName('');
      setCustomerPhoneDigits('');
      setLastCompletedSale(res);
      if (wasFirstSale) {
        setMilestoneKey((k) => k + 1);
      }
      setMsg(
        wasFirstSale
          ? L(
              `First sale ${res.invoiceNumber} completed & PDF invoice generated! Total: ${formatInr(res.totalAmount)}`,
              `पहली बिक्री ${res.invoiceNumber} पूरी हुई और PDF इनवॉइस बन गया! कुल: ${formatInr(res.totalAmount)}`,
            )
          : L(
              `Sale ${res.invoiceNumber} completed & PDF invoice generated! Total: ${formatInr(res.totalAmount)}`,
              `बिक्री ${res.invoiceNumber} पूरी हुई और PDF इनवॉइस बन गया! कुल: ${formatInr(res.totalAmount)}`,
            ),
      );
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Could not complete sale');
    } finally {
      setSubmitting(false);
    }
  }

  async function openPdfViewer(sale: any) {
    setErr('');
    try {
      const blob = await fetchAuthenticatedBlob(`/sales/${sale.id}/receipt.pdf?inline=1`);
      const url = URL.createObjectURL(blob);
      setPdfPreview((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          sale,
          url,
          filename: `invoice-${sale.invoiceNumber}.pdf`,
        };
      });
    } catch (e: any) {
      setErr(e?.message || 'Could not preview invoice PDF');
    }
  }

  function openShareModal(sale: any) {
    const existingPhone = extractTenDigits(sale.customerPhone || sale.customer?.phone);
    setShareModal({
      sale,
      customerName: sale.customerName || sale.customer?.name || '',
      phoneDigits: existingPhone,
      sending: false,
      result: null,
      error: '',
      infoNotice: '',
    });
  }

  async function triggerBackendWhatsappShare(forceResend = false) {
    if (!shareModal) return;
    if (!isValidIndianMobile10(shareModal.phoneDigits)) {
      setShareModal((prev) =>
        prev
          ? {
              ...prev,
              error: L(
                'Enter a valid 10-digit Indian WhatsApp mobile number starting with 6–9.',
                'WhatsApp शेयर करने के लिए 6–9 से शुरू होने वाला सही 10-अंकीय मोबाइल नंबर दर्ज करें।',
              ),
            }
          : null,
      );
      return;
    }
    setShareModal((prev) => (prev ? { ...prev, sending: true, error: '', infoNotice: '' } : null));
    try {
      const res = await apiFetch(`/sales/${shareModal.sale.id}/share-whatsapp`, {
        method: 'POST',
        body: JSON.stringify({
          phone: `+91${shareModal.phoneDigits}`,
          customerName: shareModal.customerName.trim() || undefined,
          forceResend,
        }),
      });
      setShareModal((prev) =>
        prev
          ? {
              ...prev,
              sending: false,
              result: res,
              error: res.mode === 'live-error' ? res.deliveryError || 'Delivery failed' : '',
            }
          : null,
      );
      if (res.sent) {
        setMsg(
          L(
            `Invoice ${res.invoiceNumber} PDF delivered via WhatsApp Cloud API to ${res.formattedPhone}.`,
            `इनवॉइस ${res.invoiceNumber} PDF WhatsApp Cloud API द्वारा ${res.formattedPhone} पर सफलतापूर्वक भेजा गया।`,
          ),
        );
      }
      await load();
    } catch (e: any) {
      setShareModal((prev) =>
        prev
          ? {
              ...prev,
              sending: false,
              error: e?.message || 'Failed to prepare WhatsApp invoice share',
            }
          : null,
      );
    }
  }

  async function handleManualDownloadAndOpenWhatsApp() {
    if (!shareModal?.result?.whatsappDirectLink) return;
    const sale = shareModal.sale;
    const filename = `invoice-${sale.invoiceNumber}.pdf`;
    try {
      await downloadAuthenticatedFile(`/sales/${sale.id}/receipt.pdf`, filename);
      window.open(shareModal.result.whatsappDirectLink, '_blank', 'noopener,noreferrer');
      setShareModal((prev) =>
        prev
          ? {
              ...prev,
              infoNotice: L(
                `Downloaded ${filename} and opened WhatsApp chat. Attach the PDF file inside the chat to complete sending.`,
                `${filename} डाउनलोड हो गया और WhatsApp चैट खुल गई है। भेजने के लिए चैट में PDF फ़ाइल अटैच करें।`,
              ),
            }
          : null,
      );
    } catch (e: any) {
      setShareModal((prev) =>
        prev ? { ...prev, error: e?.message || 'Could not download invoice PDF' } : null,
      );
    }
  }

  async function handleNativeFileShare() {
    if (!shareModal) return;
    const sale = shareModal.sale;
    const filename = `invoice-${sale.invoiceNumber}.pdf`;
    try {
      const blob = await fetchAuthenticatedBlob(`/sales/${sale.id}/receipt.pdf`);
      const file = new File([blob], filename, { type: 'application/pdf' });
      const nav = navigator as any;
      if (nav?.share && nav?.canShare?.({ files: [file] })) {
        await nav.share({
          title: `Invoice #${sale.invoiceNumber}`,
          text: shareModal.result?.shareText || `Invoice #${sale.invoiceNumber}`,
          files: [file],
        });
        setMsg(
          L(
            `Shared ${filename} using your device share sheet.`,
            `${filename} सफलतापूर्वक शेयर किया गया।`,
          ),
        );
        setShareModal(null);
      } else {
        setShareModal((prev) =>
          prev
            ? {
                ...prev,
                infoNotice: L(
                  'Direct PDF file share sheet is not supported by this browser. Use "Download PDF & Open WhatsApp Chat" below.',
                  'यह ब्राउज़र सीधे फ़ाइल शेयर शीट सपोर्ट नहीं करता। नीचे "PDF डाउनलोड करें और WhatsApp खोलें" का उपयोग करें।',
                ),
              }
            : null,
        );
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        setShareModal((prev) =>
          prev ? { ...prev, error: e?.message || 'Native file share failed' } : null,
        );
      }
    }
  }

  async function handleReturnFirstItem(sale: any) {
    const firstItem = sale.items?.[0];
    if (!firstItem) return;
    const qtyStr = prompt(
      L(
        `Enter return quantity for ${firstItem.product?.name || 'item'} (sold: ${firstItem.qty}):`,
        `${firstItem.product?.name || 'आइटम'} की वापसी मात्रा दर्ज करें (बेचा गया: ${firstItem.qty}):`,
      ),
      '1',
    );
    const qty = Number(qtyStr);
    if (!qtyStr || !Number.isInteger(qty) || qty <= 0) return;
    setMsg('');
    setErr('');
    try {
      await apiFetch(`/sales/${sale.id}/return`, {
        method: 'POST',
        body: JSON.stringify({
          saleItemId: firstItem.id,
          qty,
          restockFlag: true,
          reason: 'Returned from POS billing screen',
        }),
      });
      setMsg(
        L(
          `Return processed for ${qty} unit(s) on ${sale.invoiceNumber}. Stock & Profit updated.`,
          `${sale.invoiceNumber} पर ${qty} यूनिट की वापसी पूरी हुई। स्टॉक और मुनाफ़ा अपडेट हो गया।`,
        ),
      );
      await load();
    } catch (e: any) {
      setErr(e?.message || 'Return failed');
    }
  }

  // Exact paise-level cart calculation matching backend SalesService
  const subtotalPaise = cart.reduce((s, c) => s + Math.round(c.price * 100) * c.qty, 0);
  const taxPaise = cart.reduce((s, c) => {
    const lineSubPaise = Math.round(c.price * 100) * c.qty;
    const rate = Number(c.product.taxRate || 0);
    return s + Math.round((lineSubPaise * rate) / 100);
  }, 0);
  const discountPaise = Math.min(
    subtotalPaise + taxPaise,
    Math.max(0, Math.round((Number(discount) || 0) * 100)),
  );
  const subtotal = subtotalPaise / 100;
  const taxTotal = taxPaise / 100;
  const totalPayable = Math.max(0, (subtotalPaise + taxPaise - discountPaise) / 100);

  const phoneEntered = customerPhoneDigits.length > 0;
  const phoneValid = !phoneEntered || isValidIndianMobile10(customerPhoneDigits);

  return (
    <div className="space-y-6">
      <MilestoneCelebration triggerKey={milestoneKey} />
      <PageHeader
        title={L('POS Sales & Billing', 'POS बिक्री और बिलिंग')}
        subtitle={L(
          'Multi-product POS checkout with atomic stock deduction, GST calculation, PDF invoices & WhatsApp sharing',
          'मल्टी-प्रोडक्ट POS चेकआउट, स्वचालित स्टॉक कटौती, GST गणना, PDF इनवॉइस और WhatsApp शेयरिंग के साथ',
        )}
        actions={
          <>
            <Link
              href="/dashboard/profit"
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50"
            >
              {L('View P&L →', 'प्रॉफिट देखें →')}
            </Link>
            <Link
              href="/dashboard/payment-recovery"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              {L('Invoices & Recovery →', 'उधार इनवॉइस →')}
            </Link>
          </>
        }
      />

      <SuccessToastBanner message={msg} onDismiss={() => setMsg('')} />
      {err && (
        <div className="flex items-center justify-between rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">
          <span>{err}</span>
          <button type="button" onClick={() => load().catch(() => {})} className="font-semibold underline">
            {L('Retry', 'पुनः प्रयास')}
          </button>
        </div>
      )}

      {/* Immediate Post-Sale Generated Invoice Banner with View PDF, Download PDF & Share on WhatsApp */}
      {lastCompletedSale && (
        <div className="sg-card rounded-2xl border border-emerald-300 bg-gradient-to-r from-emerald-50 via-teal-50/70 to-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div className="space-y-0.5 text-xs">
              <div className="text-sm font-bold text-slate-950">
                {L('Invoice Ready:', 'इनवॉइस तैयार है:')} {lastCompletedSale.invoiceNumber}
              </div>
              <div className="text-slate-600">
                {L('Customer:', 'ग्राहक:')}{' '}
                <strong className="text-slate-900">
                  {lastCompletedSale.customerName || lastCompletedSale.customer?.name || L('Walk-in Customer', 'वॉक-इन ग्राहक')}
                </strong>
                {(lastCompletedSale.customerPhone || lastCompletedSale.customer?.phone) && (
                  <span> • {lastCompletedSale.customerPhone || lastCompletedSale.customer?.phone}</span>
                )}{' '}
                • {lastCompletedSale.items?.length || 1} {L('product(s)', 'प्रोडक्ट')} •{' '}
                <strong className="text-emerald-700">{formatInr(lastCompletedSale.totalAmount)}</strong>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openPdfViewer(lastCompletedSale)}
              className="sg-btn min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-50"
            >
              <Eye className="h-3.5 w-3.5 text-emerald-700" />
              {L('View PDF', 'PDF देखें')}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile(
                  `/sales/${lastCompletedSale.id}/receipt.pdf`,
                  `invoice-${lastCompletedSale.invoiceNumber}.pdf`,
                ).catch((e: any) => setErr(e?.message || 'PDF download failed'))
              }
              className="sg-btn min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <FileDown className="h-3.5 w-3.5" />
              {L('Download PDF', 'PDF डाउनलोड')}
            </button>
            <button
              type="button"
              onClick={() => openShareModal(lastCompletedSale)}
              className="sg-btn min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2 text-xs font-bold text-white shadow-sm shadow-emerald-600/25 hover:brightness-105"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                <path d="M12.03 2C6.5 2 2 6.5 2 12.03c0 1.77.46 3.5 1.34 5.02L2 22l5.09-1.33A9.96 9.96 0 0 0 12.03 22C17.56 22 22 17.5 22 11.97 22 6.5 17.56 2 12.03 2Zm5.8 14.18c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.8-4.18-4.95-4.38-.14-.2-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.78-.36h.56c.18 0 .42-.07.66.5.24.58.82 2 .9 2.15.07.14.12.31.02.5-.1.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.42.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.2-.29.39-.24.66-.14.27.1 1.7.8 1.99.95.29.14.48.22.55.34.07.12.07.69-.17 1.37Z" />
              </svg>
              {L('Share Invoice on WhatsApp', 'WhatsApp पर इनवॉइस शेयर करें')}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Product Picker */}
        <div className="sg-card lg:col-span-7 rounded-2xl border border-stone-200 bg-white p-4 space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    e.preventDefault();
                    handlePosBarcodeScan(search.trim());
                  }
                }}
                placeholder={L('Search product by name, SKU, or scan barcode...', 'नाम, SKU या बारकोड से प्रोडक्ट खोजें...')}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs focus:bg-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setPosScanHud(null);
                setPosScannerOpen(true);
              }}
              className="sg-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-emerald-600/20 hover:brightness-105 shrink-0"
            >
              <Camera className="h-4 w-4" />
              <span>{L('Scan Barcode', 'बारकोड स्कैन')}</span>
            </button>
          </div>

          {products.length === 0 && !loading ? (
            <EmptyStatePanel
              icon={<Package className="h-5 w-5" />}
              title={L('No products matched', 'कोई प्रोडक्ट नहीं मिला')}
              description={L('Try another search keyword or add products in your catalog.', 'दूसरा शब्द खोजें या कैटलॉग में प्रोडक्ट जोड़ें।')}
            />
          ) : (
            <div className="grid grid-cols-1 min-[376px]:grid-cols-2 sm:grid-cols-3 2xl:grid-cols-4 gap-3 max-h-[30rem] overflow-y-auto p-0.5">
              {products.map((p) => {
                const inCart = cart.find((c) => c.product.id === p.id);
                return (
                  <motion.button
                    key={p.id}
                    type="button"
                    whileTap={p.availableQty > 0 ? { scale: 0.975 } : undefined}
                    onClick={() => addToCart(p)}
                    disabled={p.availableQty <= 0}
                    className={`sg-card relative text-left rounded-xl border p-3 disabled:opacity-40 ${
                      inCart
                        ? 'border-emerald-500 bg-emerald-50/50 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/25'
                    }`}
                  >
                    {inCart && (
                      <motion.span
                        initial={{ scale: 0.6 }}
                        animate={{ scale: 1 }}
                        className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white shadow-xs"
                      >
                        {inCart.qty}
                      </motion.span>
                    )}
                    <div className="flex items-start gap-2.5">
                      {p.imageUrl && (
                        <img
                          src={p.imageUrl}
                          alt={p.name}
                          className="h-10 w-10 rounded-lg object-contain bg-white p-0.5 border border-slate-200 shrink-0 mt-0.5"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-xs text-slate-900 truncate pr-3">{p.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {p.sku} {Number(p.taxRate || 0) > 0 ? `• GST ${Number(p.taxRate)}%` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="font-bold text-xs text-emerald-700">{formatInr(p.sellingPrice)}</span>
                      <span className="text-[10px] text-slate-500">
                        {L('Qty:', 'मात्रा:')} {p.availableQty}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          )}
        </div>

        {/* POS Cart + Customer Mobile (+91) */}
        <div className="sg-card lg:col-span-5 rounded-2xl border border-stone-200 bg-white p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="h-4 w-4 text-emerald-600" /> {L('Current Bill', 'वर्तमान बिल')}
              </h2>
              {cart.length > 0 && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  {cart.reduce((s, c) => s + c.qty, 0)} {L('item(s)', 'आइटम')} ({cart.length} {L('SKU', 'प्रोडक्ट')})
                </span>
              )}
            </div>

            {cart.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                {L('Tap products on the left to add multiple items to bill', 'बिल में एक या अधिक प्रोडक्ट जोड़ने के लिए बाईं ओर टैप करें')}
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                <AnimatePresence initial={false}>
                  {cart.map((item, idx) => {
                    const lineSub = item.price * item.qty;
                    const rate = Number(item.product.taxRate || 0);
                    const lineTax = (lineSub * rate) / 100;
                    const lineTotal = lineSub + lineTax;
                    return (
                      <motion.div
                        key={item.product.id}
                        layout
                        initial={{ opacity: 0, y: 6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, x: 16, scale: 0.96 }}
                        transition={{ duration: 0.18, ease: PREMIUM_EASE }}
                        className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-[#F5F8F6] p-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {item.product.imageUrl && (
                            <img
                              src={item.product.imageUrl}
                              alt={item.product.name}
                              className="h-10 w-10 rounded-lg object-contain bg-white p-0.5 border border-stone-200 shrink-0"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 truncate">{item.product.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {formatInr(item.price)} {L('each', 'प्रति नग')}
                              {rate > 0 ? ` • +${rate}% GST` : ''}
                            </div>
                            <div className="text-[11px] font-bold text-emerald-700 mt-0.5">
                              {L('Total:', 'कुल:')} {formatInr(lineTotal)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Decrease quantity for ${item.product.name}`}
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, qty: Math.max(1, c.qty - 1) } : c,
                                ),
                              )
                            }
                            className="sg-btn h-8 w-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={item.product.availableQty}
                            value={item.qty}
                            onChange={(e) => {
                              const maxAvail = Number(item.product.availableQty || 1);
                              const val = Math.min(maxAvail, Math.max(1, Number(e.target.value) || 1));
                              setCart((prev) => prev.map((c, i) => (i === idx ? { ...c, qty: val } : c)));
                            }}
                            className="w-12 rounded-lg border border-slate-300 bg-white px-1 py-1 text-center font-semibold"
                          />
                          <button
                            type="button"
                            aria-label={`Increase quantity for ${item.product.name}`}
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c, i) =>
                                  i === idx
                                    ? { ...c, qty: Math.min(item.product.availableQty, c.qty + 1) }
                                    : c,
                                ),
                              )
                            }
                            className="sg-btn h-8 w-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${item.product.name}`}
                          onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                          className="sg-btn text-slate-400 hover:text-rose-600 p-2 rounded-lg"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}

            {/* Customer Details & Indian +91 Mobile (Optional for Walk-In Sales) */}
            <div className="space-y-2.5 pt-2.5 border-t border-slate-100">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <span>{L('Customer Details (Optional for Walk-In)', 'ग्राहक विवरण (वॉक-इन के लिए वैकल्पिक)')}</span>
                {customerId && (
                  <button
                    type="button"
                    onClick={() => handleCustomerSelect('')}
                    className="text-emerald-700 hover:underline font-semibold normal-case"
                  >
                    {L('Switch to Walk-in', 'वॉक-इन चुनें')}
                  </button>
                )}
              </div>

              <select
                value={customerId}
                onChange={(e) => handleCustomerSelect(e.target.value)}
                aria-label="Select existing customer"
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
              >
                <option value="">{L('Walk-in / New Customer', 'वॉक-इन / नया ग्राहक')}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="relative">
                  <User className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={L('Customer Name', 'ग्राहक का नाम')}
                    className="w-full rounded-xl border border-slate-300 bg-white pl-8 pr-2.5 py-2 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <div className="flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden focus-within:border-emerald-600">
                    <span className="bg-slate-100 border-r border-slate-300 px-2.5 py-2 text-xs font-bold text-slate-700 shrink-0 select-none">
                      +91
                    </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={customerPhoneDigits}
                      onChange={(e) => handlePhoneInputChange(e.target.value)}
                      placeholder={L('10-digit WhatsApp mobile', '10-अंकीय WhatsApp नंबर')}
                      aria-label="Customer 10-digit Indian mobile number"
                      className="w-full px-2.5 py-2 text-xs text-slate-900 focus:outline-none border-0 shadow-none"
                    />
                  </div>
                  {phoneEntered && !phoneValid && (
                    <p className="text-[10px] text-rose-600 mt-1 font-medium">
                      {L('Must be 10 digits starting with 6–9', '6–9 से शुरू होने वाले 10 अंक दर्ज करें')}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="Payment Mode">
                {[
                  { id: 'UPI', label: 'UPI' },
                  { id: 'CASH', label: L('Cash', 'नकद') },
                  { id: 'CARD', label: L('Card', 'कार्ड') },
                  { id: 'BANK_TRANSFER', label: L('Bank', 'बैंक') },
                  { id: 'CREDIT', label: L('Credit', 'उधार') },
                ].map((m) => {
                  const selected = paymentMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setPaymentMode(m.id)}
                      className={`relative rounded-lg min-h-[38px] py-1.5 text-[11px] font-semibold transition-colors ${
                        selected ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="pos-payment-pill"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className="absolute inset-0 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>{L('Subtotal', 'उप-योग')}</span>
                <span className="font-semibold tabular-nums">{formatInr(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>{L('Applicable GST', 'लागू GST')}</span>
                <span className="font-semibold tabular-nums">{formatInr(taxTotal)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>{L('Discount (₹)', 'छूट (₹)')}</span>
                <input
                  type="number"
                  min={0}
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right font-semibold"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 space-y-3">
            <div className="flex items-center justify-between text-base font-bold text-slate-950">
              <span>{L('Grand Total', 'कुल देय राशि')}</span>
              <span className="tabular-nums text-emerald-950">
                <AnimatedNumber value={totalPayable} formatter={(v) => formatInr(v)} durationMs={260} />
              </span>
            </div>
            <button
              type="button"
              disabled={cart.length === 0 || submitting || !phoneValid}
              onClick={completeSale}
              className="sg-btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 hover:opacity-95 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {submitting
                ? L('Processing Sale & Generating PDF...', 'बिक्री और PDF इनवॉइस बन रहा है...')
                : L('Complete Sale & Generate Invoice', 'बिक्री पूरी करें और इनवॉइस बनाएं')}
            </button>
          </div>
        </div>
      </div>

      {/* Sales History — View PDF, Download PDF & Share on WhatsApp */}
      <div className="sg-card rounded-2xl border border-stone-200 bg-white overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="text-sm font-bold text-slate-900">
            {L('Sales History & Invoices', 'बिक्री इतिहास और इनवॉइस')}
          </div>
          <span className="text-[11px] text-slate-500">
            {sales.length} {L('invoice(s)', 'इनवॉइस')}
          </span>
        </div>

        <div className="md:hidden divide-y divide-slate-100">
          {sales.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-400">
              {L('No sales invoices recorded yet.', 'अभी तक कोई बिक्री इनवॉइस दर्ज नहीं हुआ है।')}
            </div>
          ) : (
            sales.map((s) => {
              const displayCust = s.customerName || s.customer?.name || L('Walk-in', 'वॉक-इन');
              const displayPhone = s.customerPhone || s.customer?.phone;
              return (
                <div key={s.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                        <span>{s.invoiceNumber}</span>
                        {s.whatsappStatus === 'SENT' && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            WhatsApp Sent
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {displayCust}
                        {displayPhone ? ` (${displayPhone})` : ''}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {s.items?.length || 1} {L('items', 'आइटम')} • {s.paymentMode} •{' '}
                        {new Date(s.saleDate).toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="font-bold text-sm text-slate-950 shrink-0">{formatInr(s.totalAmount)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openPdfViewer(s)}
                      className="sg-btn inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-slate-700 font-semibold"
                    >
                      <Eye className="h-3.5 w-3.5" /> {L('View', 'देखें')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedFile(
                          `/sales/${s.id}/receipt.pdf`,
                          `invoice-${s.invoiceNumber}.pdf`,
                        ).catch((e: any) => setErr(e?.message || 'PDF download failed'))
                      }
                      className="sg-btn inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-emerald-800 font-semibold"
                    >
                      <FileDown className="h-3.5 w-3.5" /> PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => openShareModal(s)}
                      className="sg-btn inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-white font-semibold"
                    >
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                <path d="M12.03 2C6.5 2 2 6.5 2 12.03c0 1.77.46 3.5 1.34 5.02L2 22l5.09-1.33A9.96 9.96 0 0 0 12.03 22C17.56 22 22 17.5 22 11.97 22 6.5 17.56 2 12.03 2Zm5.8 14.18c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.8-4.18-4.95-4.38-.14-.2-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.78-.36h.56c.18 0 .42-.07.66.5.24.58.82 2 .9 2.15.07.14.12.31.02.5-.1.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.42.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.2-.29.39-.24.66-.14.27.1 1.7.8 1.99.95.29.14.48.22.55.34.07.12.07.69-.17 1.37Z" />
              </svg> WhatsApp
                    </button>
                    {s.items?.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleReturnFirstItem(s)}
                        className="sg-btn inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-800 font-semibold"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> {L('Return', 'वापसी')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">{L('Invoice #', 'इनवॉइस #')}</th>
                <th className="px-4 py-3">{L('Date & Time', 'दिनांक और समय')}</th>
                <th className="px-4 py-3">{L('Customer & Mobile', 'ग्राहक और मोबाइल')}</th>
                <th className="px-4 py-3">{L('Items / Mode', 'आइटम / भुगतान')}</th>
                <th className="px-4 py-3">{L('Total', 'कुल राशि')}</th>
                <th className="px-4 py-3 text-right">{L('Actions', 'कार्रवाई')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <TableRowsSkeleton cols={6} rows={3} />
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    {L('No sales invoices recorded yet. Create your first bill above.', 'अभी तक कोई बिक्री दर्ज नहीं है। ऊपर अपना पहला बिल बनाएं।')}
                  </td>
                </tr>
              ) : (
                sales.map((s) => {
                  const displayCust = s.customerName || s.customer?.name || L('Walk-in', 'वॉक-इन');
                  const displayPhone = s.customerPhone || s.customer?.phone;
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        <div>{s.invoiceNumber}</div>
                        {s.whatsappStatus === 'SENT' && (
                          <span className="inline-block mt-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            WhatsApp Sent
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {new Date(s.saleDate).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{displayCust}</div>
                        {displayPhone && <div className="text-[11px] text-slate-500">{displayPhone}</div>}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {s.items?.length || 1} {L('item(s)', 'आइटम')} • {s.paymentMode}
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-950">{formatInr(s.totalAmount)}</td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openPdfViewer(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-stone-50"
                        >
                          <Eye className="h-3.5 w-3.5" /> {L('View', 'देखें')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/sales/${s.id}/receipt.pdf`,
                              `invoice-${s.invoiceNumber}.pdf`,
                            ).catch((e: any) => setErr(e?.message || 'PDF download failed'))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <FileDown className="h-3.5 w-3.5" /> PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => openShareModal(s)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                        >
                          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                <path d="M12.03 2C6.5 2 2 6.5 2 12.03c0 1.77.46 3.5 1.34 5.02L2 22l5.09-1.33A9.96 9.96 0 0 0 12.03 22C17.56 22 22 17.5 22 11.97 22 6.5 17.56 2 12.03 2Zm5.8 14.18c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.8-4.18-4.95-4.38-.14-.2-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.78-.36h.56c.18 0 .42-.07.66.5.24.58.82 2 .9 2.15.07.14.12.31.02.5-.1.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.42.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.2-.29.39-.24.66-.14.27.1 1.7.8 1.99.95.29.14.48.22.55.34.07.12.07.69-.17 1.37Z" />
              </svg> WhatsApp
                        </button>
                        {s.items?.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleReturnFirstItem(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> {L('Return', 'वापसी')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Authenticated PDF Preview Modal */}
      {pdfPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-6"
          onClick={() => setPdfPreview(null)}
        >
          <div
            className="w-full max-w-4xl h-[85vh] rounded-2xl border border-stone-200 bg-white shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200 bg-[#F5F8F6]">
              <div className="text-sm font-bold text-slate-900">
                {L('Invoice Preview:', 'इनवॉइस पूर्वावलोकन:')} {pdfPreview.sale.invoiceNumber}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const targetSale = pdfPreview.sale;
                    setPdfPreview(null);
                    openShareModal(targetSale);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                <path d="M12.03 2C6.5 2 2 6.5 2 12.03c0 1.77.46 3.5 1.34 5.02L2 22l5.09-1.33A9.96 9.96 0 0 0 12.03 22C17.56 22 22 17.5 22 11.97 22 6.5 17.56 2 12.03 2Zm5.8 14.18c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.8-4.18-4.95-4.38-.14-.2-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.78-.36h.56c.18 0 .42-.07.66.5.24.58.82 2 .9 2.15.07.14.12.31.02.5-.1.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.42.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.2-.29.39-.24.66-.14.27.1 1.7.8 1.99.95.29.14.48.22.55.34.07.12.07.69-.17 1.37Z" />
              </svg> {L('Share on WhatsApp', 'WhatsApp पर शेयर करें')}
                </button>
                <a
                  href={pdfPreview.url}
                  download={pdfPreview.filename}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-stone-50"
                >
                  <FileDown className="h-3.5 w-3.5" /> {L('Download', 'डाउनलोड')}
                </a>
                <button
                  type="button"
                  onClick={() => setPdfPreview(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-stone-200"
                  aria-label="Close preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <iframe
              src={pdfPreview.url}
              title={`Invoice ${pdfPreview.sale.invoiceNumber}`}
              className="flex-1 w-full border-0"
            />
          </div>
        </div>
      )}

      {/* WhatsApp Invoice Share Modal */}
      {shareModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-6"
          onClick={() => !shareModal.sending && setShareModal(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white shadow-2xl p-5 sm:p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <MessageCircle className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-950">
                    {L('Share Invoice on WhatsApp', 'WhatsApp पर इनवॉइस शेयर करें')}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {shareModal.sale.invoiceNumber} • {formatInr(shareModal.sale.totalAmount)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={shareModal.sending}
                onClick={() => setShareModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {L('Customer Name', 'ग्राहक का नाम')}
                </label>
                <input
                  type="text"
                  value={shareModal.customerName}
                  onChange={(e) =>
                    setShareModal((prev) =>
                      prev ? { ...prev, customerName: e.target.value, error: '' } : null,
                    )
                  }
                  placeholder={L('Customer Name', 'ग्राहक का नाम')}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {L('Customer WhatsApp Number (+91)', 'ग्राहक का WhatsApp नंबर (+91)')}
                </label>
                <div className="flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden focus-within:border-emerald-600">
                  <span className="bg-slate-100 border-r border-slate-300 px-3 py-2 font-bold text-slate-700 shrink-0 flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5 text-emerald-700" /> +91
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={shareModal.phoneDigits}
                    onChange={(e) => {
                      const d = e.target.value.replace(/\D/g, '').slice(0, 10);
                      setShareModal((prev) =>
                        prev ? { ...prev, phoneDigits: d, result: null, error: '', infoNotice: '' } : null,
                      );
                    }}
                    placeholder={L('Enter 10-digit mobile number', '10-अंकीय मोबाइल नंबर दर्ज करें')}
                    className="w-full px-3 py-2 text-xs text-slate-900 focus:outline-none border-0 shadow-none"
                  />
                </div>
              </div>
            </div>

            {shareModal.error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">{L('Automatic Delivery Unavailable', 'स्वचालित डिलीवरी उपलब्ध नहीं')}</div>
                  <div className="mt-0.5">{shareModal.error}</div>
                </div>
              </div>
            )}

            {shareModal.infoNotice && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900">
                {shareModal.infoNotice}
              </div>
            )}

            {shareModal.result && !shareModal.result.sent && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                <div className="font-bold text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  {shareModal.result.configurationPending
                    ? L(
                        'WhatsApp Cloud API Not Configured — Manual Share Ready',
                        'WhatsApp Cloud API कॉन्फ़िगर नहीं है — मैनुअल शेयर तैयार है',
                      )
                    : L('Share Manually with PDF Attachment', 'PDF अटैचमेंट के साथ मैनुअल शेयर करें')}
                </div>
                <p className="text-[11px] text-amber-900 leading-relaxed">
                  {shareModal.result.deliveryError}
                </p>
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleManualDownloadAndOpenWhatsApp}
                    className="sg-btn flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-3.5 py-2.5 font-bold text-white hover:brightness-105"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {L('Download PDF & Open WhatsApp', 'PDF डाउनलोड करें और WhatsApp खोलें')}
                  </button>
                  <button
                    type="button"
                    onClick={handleNativeFileShare}
                    className="sg-btn inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 font-semibold text-slate-800 hover:bg-stone-50"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    {L('Device Share', 'डिवाइस शेयर')}
                  </button>
                </div>
              </div>
            )}

            {shareModal.result?.sent && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 space-y-1 text-emerald-900">
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  {L('PDF Invoice Sent via WhatsApp Cloud API!', 'PDF इनवॉइस WhatsApp Cloud API से भेजा गया!')}
                </div>
                <div className="text-[11px]">
                  {L('Recipient:', 'प्राप्तकर्ता:')} {shareModal.result.formattedPhone} • ID:{' '}
                  <span className="font-mono">{shareModal.result.externalMessageId}</span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/sales/${shareModal.sale.id}/receipt.pdf`,
                    `invoice-${shareModal.sale.invoiceNumber}.pdf`,
                  ).catch((e: any) =>
                    setShareModal((prev) =>
                      prev ? { ...prev, error: e?.message || 'Download failed' } : null,
                    ),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-stone-50"
              >
                <FileDown className="h-3.5 w-3.5" />
                {L('Download PDF Only', 'केवल PDF डाउनलोड')}
              </button>

              <button
                type="button"
                disabled={shareModal.sending}
                onClick={() => triggerBackendWhatsappShare(Boolean(shareModal.result?.sent))}
                className="sg-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 font-bold text-white hover:brightness-105 disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                <path d="M12.03 2C6.5 2 2 6.5 2 12.03c0 1.77.46 3.5 1.34 5.02L2 22l5.09-1.33A9.96 9.96 0 0 0 12.03 22C17.56 22 22 17.5 22 11.97 22 6.5 17.56 2 12.03 2Zm5.8 14.18c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.8-4.18-4.95-4.38-.14-.2-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.78-.36h.56c.18 0 .42-.07.66.5.24.58.82 2 .9 2.15.07.14.12.31.02.5-.1.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.42.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.2-.29.39-.24.66-.14.27.1 1.7.8 1.99.95.29.14.48.22.55.34.07.12.07.69-.17 1.37Z" />
              </svg>
                {shareModal.sending
                  ? L('Checking & Sending...', 'जांचा और भेजा जा रहा है...')
                  : shareModal.result?.sent
                    ? L('Resend via Cloud API', 'पुनः भेजें')
                    : L('Send Invoice on WhatsApp', 'WhatsApp पर इनवॉइस भेजें')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Continuous POS Camera Barcode Scanner */}
      {posScannerOpen && (
        <BarcodeScannerModal
          open={posScannerOpen}
          onClose={() => setPosScannerOpen(false)}
          mode="pos"
          onScan={handlePosBarcodeScan}
          lastPosFeedback={posScanHud}
          onQuickAddNotFound={(code) => {
            setPosScannerOpen(false);
            router.push(`/dashboard/products?barcode=${encodeURIComponent(code)}`);
          }}
        />
      )}
    </div>
  );
}
