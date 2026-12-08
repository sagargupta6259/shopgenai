import {
  BarChart3,
  Bot,
  Briefcase,
  CreditCard,
  FileBarChart2,
  LayoutDashboard,
  Megaphone,
  Package,
  PlusCircle,
  Receipt,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export type ModuleSlug =
  | 'dashboard'
  | 'products'
  | 'sales'
  | 'purchases'
  | 'finance'
  | 'customers'
  | 'reports'
  | 'settings';

export type TenantRole =
  | 'BUSINESS_OWNER'
  | 'BUSINESS_ADMIN'
  | 'STORE_MANAGER'
  | 'ACCOUNTANT'
  | 'MARKETING_MANAGER'
  | 'STAFF'
  | 'AGENCY_MANAGER'
  | 'AGENCY_STAFF';

export interface NavSubItem {
  href: string;
  titleEn: string;
  titleHi: string;
  descriptionEn: string;
  descriptionHi: string;
  icon: LucideIcon;
  keywords: string[];
  roles?: TenantRole[];
}

export interface ModuleToolItem {
  id: string;
  titleEn: string;
  titleHi: string;
  descriptionEn: string;
  descriptionHi: string;
  href: string;
  keywords: string[];
  roles?: TenantRole[];
  badge?: string;
}

export interface QuickActionDef {
  id: string;
  titleEn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleHi: string;
  href: string;
  moduleId: ModuleSlug;
  icon: LucideIcon;
  accent: string;
  roles?: TenantRole[];
}

export interface ModuleDefinition {
  id: ModuleSlug;
  titleKey: string;
  titleEn: string;
  titleHi: string;
  summaryEn: string;
  summaryHi: string;
  hubHref: string;
  icon: LucideIcon;
  roles?: TenantRole[];
  /** Primary sub-pages rendered inside the collapsible sidebar & workspace */
  items: NavSubItem[];
  /** Complete directory of features & sub-workflows inside this module workspace */
  tools: ModuleToolItem[];
}

export const ALL_TENANT_ROLES: TenantRole[] = [
  'BUSINESS_OWNER',
  'BUSINESS_ADMIN',
  'STORE_MANAGER',
  'ACCOUNTANT',
  'MARKETING_MANAGER',
  'STAFF',
  'AGENCY_MANAGER',
  'AGENCY_STAFF',
];

export const FINANCE_ROLES: TenantRole[] = [
  'BUSINESS_OWNER',
  'BUSINESS_ADMIN',
  'STORE_MANAGER',
  'ACCOUNTANT',
];

export const PURCHASE_ROLES: TenantRole[] = [
  'BUSINESS_OWNER',
  'BUSINESS_ADMIN',
  'STORE_MANAGER',
  'ACCOUNTANT',
];

export const MARKETING_ROLES: TenantRole[] = [
  'BUSINESS_OWNER',
  'BUSINESS_ADMIN',
  'MARKETING_MANAGER',
  'AGENCY_MANAGER',
  'AGENCY_STAFF',
];

export const ADMIN_ROLES: TenantRole[] = ['BUSINESS_OWNER', 'BUSINESS_ADMIN'];

export function canRoleAccess(role: string | undefined, allowedRoles?: TenantRole[]): boolean {
  if (!allowedRoles || allowedRoles.length === 0) return true;
  if (!role) return true;
  return allowedRoles.includes(role as TenantRole);
}

export const MODULES: ModuleDefinition[] = [
  {
    id: 'dashboard',
    titleKey: 'modDashboard',
    titleEn: 'Home / Dashboard',
    titleHi: 'होम / डैशबोर्ड',
    summaryEn: 'Live KPIs, smart quick actions, daily AI briefing, and store snapshots.',
    summaryHi: 'लाइव बिज़नेस KPI, स्मार्ट क्विक एक्शंस और दैनिक AI रिपोर्ट।',
    hubHref: '/dashboard',
    icon: LayoutDashboard,
    items: [],
    tools: [
      {
        id: 'home-overview',
        titleEn: 'Business Overview',
        titleHi: 'बिज़नेस ओवरव्यू',
        descriptionEn: 'Real-time revenue, profit, pending dues & alerts.',
        descriptionHi: 'रियल-टाइम बिक्री, मुनाफ़ा और अलर्ट।',
        href: '/dashboard',
        keywords: ['home', 'overview', 'dashboard', 'kpi', 'metrics'],
      },
    ],
  },
  {
    id: 'products',
    titleKey: 'modProducts',
    titleEn: 'Products & Stock',
    titleHi: 'प्रोडक्ट्स और स्टॉक',
    summaryEn: 'Product catalog, categories, SKU/barcode pricing, stock adjustments & branch transfers.',
    summaryHi: 'प्रोडक्ट कैटलॉग, बारकोड/कीमतें, स्टॉक एडजस्टमेंट और ट्रांसफर।',
    hubHref: '/dashboard/workspace/products',
    icon: ShoppingBag,
    items: [
      {
        href: '/dashboard/products',
        titleEn: 'All Products & Catalog',
        titleHi: 'सभी प्रोडक्ट्स और कैटलॉग',
        descriptionEn: 'Add items, categories, barcodes, GST & CSV import/export.',
        descriptionHi: 'प्रोडक्ट जोड़ें, कैटेगरी, बारकोड, GST और CSV।',
        icon: ShoppingBag,
        keywords: ['product', 'catalog', 'sku', 'barcode', 'category', 'price', 'tax', 'gst', 'csv'],
      },
      {
        href: '/dashboard/inventory',
        titleEn: 'Stock, Adjustments & Transfers',
        titleHi: 'स्टॉक, एडजस्टमेंट और ट्रांसफर',
        descriptionEn: 'Batch valuation, manual adjustments, inter-store transfers & low-stock alerts.',
        descriptionHi: 'स्टॉक वैल्यू, एडजस्टमेंट, ट्रांसफर और कम स्टॉक अलर्ट।',
        icon: Package,
        keywords: ['stock', 'inventory', 'wac', 'batch', 'transfer', 'adjust', 'low stock', 'alert'],
      },
    ],
    tools: [
      {
        id: 'all-products',
        titleEn: 'All Products',
        titleHi: 'सभी प्रोडक्ट्स',
        descriptionEn: 'Browse, filter & update your catalog with store availability.',
        descriptionHi: 'कैटलॉग देखें, खोजें और अपडेट करें।',
        href: '/dashboard/products',
        keywords: ['all products', 'catalog', 'items'],
      },
      {
        id: 'add-product',
        titleEn: 'Add New Product',
        titleHi: 'नया प्रोडक्ट जोड़ें',
        descriptionEn: 'Create SKU with purchase cost, selling price, tax rate & opening stock.',
        descriptionHi: 'खरीद मूल्य, बिक्री मूल्य और शुरुआती स्टॉक जोड़ें।',
        href: '/dashboard/products?action=add',
        keywords: ['add product', 'new sku', 'create item'],
      },
      {
        id: 'categories-pricing',
        titleEn: 'Categories, Pricing & GST',
        titleHi: 'कैटेगरी, प्राइसिंग और GST',
        descriptionEn: 'Organize product categories, tax slabs & store-level pricing.',
        descriptionHi: 'कैटेगरी, टैक्स और स्टोर कीमतें मैनेज करें।',
        href: '/dashboard/products?focus=pricing',
        keywords: ['category', 'categories', 'pricing', 'gst', 'tax rate', 'variants'],
      },
      {
        id: 'barcodes-csv',
        titleEn: 'Barcode & CSV Bulk Import',
        titleHi: 'बारकोड और CSV इम्पोर्ट',
        descriptionEn: 'Manage barcodes and import/export catalogs safely.',
        descriptionHi: 'बारकोड मैनेज करें और CSV इम्पोर्ट/एक्सपोर्ट करें।',
        href: '/dashboard/products?focus=barcode',
        keywords: ['barcode', 'csv', 'import', 'export'],
      },
      {
        id: 'stock-management',
        titleEn: 'Stock Intelligence & History',
        titleHi: 'स्टॉक इंटेलिजेंस और हिस्ट्री',
        descriptionEn: 'View stock valuation (WAC), expiry batches & stock movements.',
        descriptionHi: 'स्टॉक वैल्यू, बैच और मूवमेंट हिस्ट्री देखें।',
        href: '/dashboard/inventory',
        keywords: ['stock management', 'stock history', 'movements', 'valuation'],
      },
      {
        id: 'stock-adjust',
        titleEn: 'Stock Adjustments',
        titleHi: 'स्टॉक एडजस्टमेंट',
        descriptionEn: 'Record damage, shrinkage, audit corrections & physical stock counts.',
        descriptionHi: 'स्टॉक बढ़ोतरी या नुकसान/सुधार दर्ज करें।',
        href: '/dashboard/inventory?tab=adjust',
        keywords: ['adjust stock', 'damage', 'audit'],
        roles: PURCHASE_ROLES,
      },
      {
        id: 'stock-transfer',
        titleEn: 'Branch Stock Transfers',
        titleHi: 'स्टोर-से-स्टोर ट्रांसफर',
        descriptionEn: 'Move inventory securely between your stores with movement trails.',
        descriptionHi: 'एक ब्रांच से दूसरी ब्रांच में स्टॉक भेजें।',
        href: '/dashboard/inventory?tab=transfer',
        keywords: ['transfer stock', 'branch transfer', 'store move'],
        roles: PURCHASE_ROLES,
      },
      {
        id: 'low-stock-alerts',
        titleEn: 'Low Stock Alerts',
        titleHi: 'कम स्टॉक अलर्ट',
        descriptionEn: 'Reorder recommendations and safety-stock warnings.',
        descriptionHi: 'रीऑर्डर अलर्ट और कम स्टॉक चेतावनी।',
        href: '/dashboard/inventory?tab=alerts',
        keywords: ['low stock', 'reorder', 'alerts', 'safety stock'],
      },
    ],
  },
  {
    id: 'sales',
    titleKey: 'modSales',
    titleEn: 'Sales & Orders',
    titleHi: 'सेल्स और ऑर्डर्स',
    summaryEn: 'Fast POS billing, customer selection, discounts, invoices, PDF receipts & returns.',
    summaryHi: 'तेज़ POS बिलिंग, डिस्काउंट, PDF इनवॉइस और सेल्स रिटर्न।',
    hubHref: '/dashboard/workspace/sales',
    icon: Receipt,
    items: [
      {
        href: '/dashboard/sales',
        titleEn: 'POS Billing & Sales Orders',
        titleHi: 'POS बिलिंग और सेल्स ऑर्डर्स',
        descriptionEn: 'Create bills, print PDF invoices, apply discounts & process returns.',
        descriptionHi: 'बिल बनाएं, PDF रसीद डाउनलोड करें और रिटर्न दर्ज करें।',
        icon: Receipt,
        keywords: ['pos', 'sale', 'billing', 'order', 'receipt', 'pdf', 'return', 'discount'],
      },
    ],
    tools: [
      {
        id: 'new-pos-sale',
        titleEn: 'New Sale / POS Billing',
        titleHi: 'नई बिक्री / POS बिलिंग',
        descriptionEn: 'Scan/search products, select customer, pick UPI/Cash/Card/Credit & generate PDF bill.',
        descriptionHi: 'प्रोडक्ट चुनें, ग्राहक जोड़ें और तुरंत बिल बनाएं।',
        href: '/dashboard/sales?tab=pos',
        keywords: ['new sale', 'pos', 'checkout', 'bill', 'cart'],
      },
      {
        id: 'all-sales-history',
        titleEn: 'All Sales & Order History',
        titleHi: 'सभी बिक्री और ऑर्डर हिस्ट्री',
        descriptionEn: 'Search completed bills, download GST/Tax PDF receipts & review margins.',
        descriptionHi: 'सभी बिल देखें और PDF इनवॉइस डाउनलोड करें।',
        href: '/dashboard/sales?tab=history',
        keywords: ['all sales', 'sales history', 'sales orders', 'receipt'],
      },
      {
        id: 'sales-returns',
        titleEn: 'Sales Returns & Restocking',
        titleHi: 'सेल्स रिटर्न और रीस्टॉक',
        descriptionEn: 'Process partial or full item returns with automatic discount proration & restock.',
        descriptionHi: 'आइटम वापसी दर्ज करें और स्टॉक रीस्टॉक करें।',
        href: '/dashboard/sales?tab=history#returns',
        keywords: ['return', 'refund', 'restock', 'exchange'],
        roles: PURCHASE_ROLES,
      },
      {
        id: 'discounts-credit',
        titleEn: 'Discounts & Credit Billing',
        titleHi: 'डिस्काउंट और उधार बिलिंग',
        descriptionEn: 'Apply order-level discounts or bill customers on credit (auto-creates Invoice).',
        descriptionHi: 'बिल पर छूट दें या ग्राहक के उधार खाते में जोड़ें।',
        href: '/dashboard/sales?tab=pos&focus=discount',
        keywords: ['discount', 'credit', 'udhaar', 'payment history'],
      },
      {
        id: 'linked-invoices',
        titleEn: 'Credit Invoices & Collections',
        titleHi: 'उधार इनवॉइस और वसूली',
        descriptionEn: 'Follow up on credit bills & overdue invoices inside Finance & Payments.',
        descriptionHi: 'बकाया इनवॉइस और पेमेंट वसूली देखें।',
        href: '/dashboard/payment-recovery',
        keywords: ['invoice', 'invoices', 'overdue', 'credit recovery'],
        roles: FINANCE_ROLES,
        badge: 'Finance Link',
      },
    ],
  },
  {
    id: 'purchases',
    titleKey: 'modPurchases',
    titleEn: 'Purchases & Suppliers',
    titleHi: 'खरीद और सप्लायर्स',
    summaryEn: 'Supplier directory, stock-in purchases, WAC cost updates & supplier payables.',
    summaryHi: 'सप्लायर लिस्ट, खरीद एंट्री, स्टॉक-इन और बकाया हिसाब।',
    hubHref: '/dashboard/workspace/purchases',
    icon: Truck,
    roles: PURCHASE_ROLES,
    items: [
      {
        href: '/dashboard/purchases',
        titleEn: 'Purchases & Receive Stock',
        titleHi: 'खरीद और स्टॉक-इन',
        descriptionEn: 'Record supplier bills, update WAC costs & add inventory batches.',
        descriptionHi: 'खरीद बिल दर्ज करें और स्टॉक बढ़ाएं।',
        icon: Truck,
        keywords: ['purchase', 'receive stock', 'stock in', 'purchase order', 'wac'],
        roles: PURCHASE_ROLES,
      },
      {
        href: '/dashboard/suppliers',
        titleEn: 'Suppliers & Payables',
        titleHi: 'सप्लायर्स और बकाया',
        descriptionEn: 'Manage distributors, GSTIN, lead times & outstanding supplier balances.',
        descriptionHi: 'सप्लायर जोड़ें, GSTIN और बकाया देखें।',
        icon: Truck,
        keywords: ['supplier', 'vendor', 'distributor', 'payable', 'credit balance'],
        roles: PURCHASE_ROLES,
      },
    ],
    tools: [
      {
        id: 'create-purchase',
        titleEn: 'Create Purchase / Receive Stock',
        titleHi: 'नई खरीद दर्ज करें / स्टॉक जोड़ें',
        descriptionEn: 'Pick supplier, add items & quantities — automatically updates inventory & WAC.',
        descriptionHi: 'सप्लायर और आइटम चुनकर स्टॉक अपडेट करें।',
        href: '/dashboard/purchases?action=new',
        keywords: ['create purchase', 'new purchase', 'receive stock', 'purchase order'],
        roles: PURCHASE_ROLES,
      },
      {
        id: 'purchase-history',
        titleEn: 'Purchase History & Bills',
        titleHi: 'खरीद हिस्ट्री और बिल',
        descriptionEn: 'Review all supplier invoices, paid vs pending amounts & batch arrivals.',
        descriptionHi: 'पिछले खरीद बिल और पेमेंट स्टेटस देखें।',
        href: '/dashboard/purchases',
        keywords: ['purchase history', 'supplier bills'],
        roles: PURCHASE_ROLES,
      },
      {
        id: 'all-suppliers',
        titleEn: 'All Suppliers & Payment Balances',
        titleHi: 'सभी सप्लायर्स और बकाया',
        descriptionEn: 'View distributor contacts, lead days & pending balances.',
        descriptionHi: 'सप्लायर संपर्क और बकाया बैलेंस देखें।',
        href: '/dashboard/suppliers',
        keywords: ['all suppliers', 'distributors', 'supplier payments'],
        roles: PURCHASE_ROLES,
      },
      {
        id: 'add-supplier',
        titleEn: 'Add New Supplier',
        titleHi: 'नया सप्लायर जोड़ें',
        descriptionEn: 'Register vendor contact details, GSTIN & expected delivery lead days.',
        descriptionHi: 'नया सप्लायर और GSTIN दर्ज करें।',
        href: '/dashboard/suppliers?action=add',
        keywords: ['add supplier', 'new vendor'],
        roles: PURCHASE_ROLES,
      },
    ],
  },
  {
    id: 'finance',
    titleKey: 'modFinance',
    titleEn: 'Finance & Payments',
    titleHi: 'फाइनेंस और पेमेंट्स',
    summaryEn: 'Smart Profit Tracker, P&L ledger, operating expenses & AI invoice payment recovery.',
    summaryHi: 'प्रॉफिट ट्रैकर, P&L, खर्चे और पेमेंट रिकवरी।',
    hubHref: '/dashboard/workspace/finance',
    icon: Wallet,
    roles: FINANCE_ROLES,
    items: [
      {
        href: '/dashboard/profit',
        titleEn: 'Profit Tracker & P&L',
        titleHi: 'प्रॉफिट ट्रैकर और P&L',
        descriptionEn: 'Revenue, COGS, gross/net profit breakdowns & CSV export.',
        descriptionHi: 'कमाई, लागत, ग्रॉस और नेट प्रॉफिट देखें।',
        icon: TrendingUp,
        keywords: ['profit', 'pnl', 'margin', 'income', 'financial summary', 'cogs'],
        roles: FINANCE_ROLES,
      },
      {
        href: '/dashboard/expenses',
        titleEn: 'Operating Expenses',
        titleHi: 'बिज़नेस खर्चे (Expenses)',
        descriptionEn: 'Log rent, electricity, salaries, logistics & packaging costs.',
        descriptionHi: 'किराया, बिजली, स्टाफ सैलरी और अन्य खर्चे जोड़ें।',
        icon: Wallet,
        keywords: ['expense', 'rent', 'salary', 'electricity', 'cashflow'],
        roles: FINANCE_ROLES,
      },
      {
        href: '/dashboard/payment-recovery',
        titleEn: 'Payment Recovery & Invoices',
        titleHi: 'पेमेंट रिकवरी और इनवॉइस',
        descriptionEn: 'Track pending/overdue invoices, OCR upload & WhatsApp reminders.',
        descriptionHi: 'बकाया इनवॉइस, OCR अपलोड और व्हाट्सएप रिमाइंडर।',
        icon: CreditCard,
        keywords: ['payment recovery', 'outstanding', 'overdue', 'invoice', 'whatsapp', 'ocr', 'transactions'],
        roles: FINANCE_ROLES,
      },
    ],
    tools: [
      {
        id: 'profit-tracker',
        titleEn: 'Profit Tracker & Financial Summary',
        titleHi: 'प्रॉफिट ट्रैकर और फाइनेंशियल सारांश',
        descriptionEn: 'Daily & monthly income, COGS, discounts, expenses & net profit.',
        descriptionHi: 'दैनिक/मासिक आय, खर्च और शुद्ध मुनाफ़ा।',
        href: '/dashboard/profit',
        keywords: ['profit tracker', 'financial summary', 'income', 'net profit'],
        roles: FINANCE_ROLES,
      },
      {
        id: 'record-expense',
        titleEn: 'Add Operating Expense',
        titleHi: 'नया खर्च जोड़ें',
        descriptionEn: 'Record rent, staff wages, transport or utilities directly into P&L.',
        descriptionHi: 'किराया, वेतन या परिवहन खर्च तुरंत दर्ज करें।',
        href: '/dashboard/expenses?action=add',
        keywords: ['add expense', 'expenses', 'record cost'],
        roles: FINANCE_ROLES,
      },
      {
        id: 'outstanding-invoices',
        titleEn: 'Outstanding & Overdue Payments',
        titleHi: 'बकाया और ओवरड्यू पेमेंट्स',
        descriptionEn: 'Collect partial or full invoice payments & auto-update customer balance.',
        descriptionHi: 'बकाया पेमेंट प्राप्त करें और बैलेंस अपडेट करें।',
        href: '/dashboard/payment-recovery',
        keywords: ['outstanding payments', 'record payment', 'transactions', 'overdue'],
        roles: FINANCE_ROLES,
      },
      {
        id: 'ocr-invoice-whatsapp',
        titleEn: 'Invoice OCR & WhatsApp Recovery',
        titleHi: 'इनवॉइस OCR और व्हाट्सएप रिकवरी',
        descriptionEn: 'Upload PDF/image bills to extract due dates and queue owner-approved reminders.',
        descriptionHi: 'PDF/इमेज से बिल स्कैन करें और रिमाइंडर भेजें।',
        href: '/dashboard/payment-recovery?action=upload',
        keywords: ['ocr', 'whatsapp reminder', 'upload invoice'],
        roles: FINANCE_ROLES,
      },
    ],
  },
  {
    id: 'customers',
    titleKey: 'modCustomers',
    titleEn: 'Customers & Marketing',
    titleHi: 'ग्राहक और मार्केटिंग',
    summaryEn: 'Customer profiles, purchase history, segments, credit balances & AI ad campaigns.',
    summaryHi: 'ग्राहक रिकॉर्ड, VIP/उधार ट्रैकिंग और AI विज्ञापन।',
    hubHref: '/dashboard/workspace/customers',
    icon: Users,
    items: [
      {
        href: '/dashboard/customers',
        titleEn: 'Customers & CRM',
        titleHi: 'ग्राहक और CRM',
        descriptionEn: 'Manage customer records, order counts, VIP segments & dues.',
        descriptionHi: 'ग्राहक जोड़ें, ऑर्डर हिस्ट्री और बकाया देखें।',
        icon: Users,
        keywords: ['customer', 'crm', 'loyalty', 'vip', 'outstanding', 'history', 'groups'],
      },
      {
        href: '/dashboard/advertising',
        titleEn: 'AI Marketing & Campaigns',
        titleHi: 'AI मार्केटिंग और विज्ञापन',
        descriptionEn: 'Generate bilingual Meta/Google ad creatives & approve drafts.',
        descriptionHi: 'हिंदी/English विज्ञापन बनाएं और मंज़ूर करें।',
        icon: Megaphone,
        keywords: ['marketing', 'advertising', 'campaign', 'ads', 'meta', 'instagram'],
        roles: MARKETING_ROLES,
      },
    ],
    tools: [
      {
        id: 'all-customers',
        titleEn: 'All Customers & History',
        titleHi: 'सभी ग्राहक और हिस्ट्री',
        descriptionEn: 'Inspect customer lifetime spend, order count & pending balances.',
        descriptionHi: 'ग्राहक की कुल खरीद, ऑर्डर और उधार देखें।',
        href: '/dashboard/customers',
        keywords: ['all customers', 'customer history', 'customer transactions'],
      },
      {
        id: 'add-customer',
        titleEn: 'Add Customer',
        titleHi: 'नया ग्राहक जोड़ें',
        descriptionEn: 'Save phone, GSTIN, WhatsApp opt-in & billing address for fast POS.',
        descriptionHi: 'POS बिलिंग और रिमाइंडर के लिए ग्राहक जोड़ें।',
        href: '/dashboard/customers?action=add',
        keywords: ['add customer', 'new customer'],
      },
      {
        id: 'segments-loyalty',
        titleEn: 'Customer Groups & Loyalty Segments',
        titleHi: 'ग्राहक ग्रुप्स और VIP सेगमेंट',
        descriptionEn: 'Filter Regular, Repeat Buyer & VIP customer cohorts automatically.',
        descriptionHi: 'VIP और रिपीट ग्राहकों की पहचान करें।',
        href: '/dashboard/customers?focus=segments',
        keywords: ['customer groups', 'loyalty', 'vip', 'repeat buyer'],
      },
      {
        id: 'ai-campaigns',
        titleEn: 'AI Advertising & Campaigns',
        titleHi: 'AI विज्ञापन और कैंपेन',
        descriptionEn: 'Draft product ad copy and review before any publishing.',
        descriptionHi: 'प्रोडक्ट के लिए AI विज्ञापन ड्राफ्ट तैयार करें।',
        href: '/dashboard/advertising',
        keywords: ['ai advertising', 'marketing campaigns', 'ad creative'],
        roles: MARKETING_ROLES,
      },
    ],
  },
  {
    id: 'reports',
    titleKey: 'modReports',
    titleEn: 'Reports & AI',
    titleHi: 'रिपोर्ट्स और AI',
    summaryEn: 'Branch analytics, top products, sales/purchase/profit reports & AI Business Advisor.',
    summaryHi: 'स्टोर तुलना, टॉप प्रोडक्ट्स, रिपोर्ट और AI बिज़नेस एडवाइज़र।',
    hubHref: '/dashboard/workspace/reports',
    icon: FileBarChart2,
    roles: ['BUSINESS_OWNER', 'BUSINESS_ADMIN', 'STORE_MANAGER', 'ACCOUNTANT', 'MARKETING_MANAGER', 'AGENCY_MANAGER'],
    items: [
      {
        href: '/dashboard/reports',
        titleEn: 'Reports & Store Analytics',
        titleHi: 'रिपोर्ट्स और स्टोर एनालिटिक्स',
        descriptionEn: 'Store comparisons, product rankings & downloadable CSV reports.',
        descriptionHi: 'स्टोर प्रदर्शन तुलना, टॉप प्रोडक्ट और रिपोर्ट।',
        icon: FileBarChart2,
        keywords: ['report', 'analytics', 'sales report', 'inventory report', 'export'],
        roles: FINANCE_ROLES,
      },
      {
        href: '/dashboard/advisor',
        titleEn: 'AI Business Advisor',
        titleHi: 'AI बिज़नेस एडवाइज़र',
        descriptionEn: 'Ask database-verified questions in English or हिंदी.',
        descriptionHi: 'English या हिंदी में बिज़नेस सवाल पूछें।',
        icon: Bot,
        keywords: ['ai', 'advisor', 'insights', 'recommendations', 'ask ai'],
        roles: ['BUSINESS_OWNER', 'BUSINESS_ADMIN', 'STORE_MANAGER', 'ACCOUNTANT', 'MARKETING_MANAGER', 'AGENCY_MANAGER'],
      },
    ],
    tools: [
      {
        id: 'sales-store-reports',
        titleEn: 'Sales & Branch Comparison Reports',
        titleHi: 'सेल्स और ब्रांच तुलना रिपोर्ट',
        descriptionEn: 'Compare revenue, profit & top-selling products across branches.',
        descriptionHi: 'ब्रांच के अनुसार बिक्री और मुनाफ़ा तुलना।',
        href: '/dashboard/reports',
        keywords: ['sales reports', 'business analytics', 'store comparison'],
        roles: FINANCE_ROLES,
      },
      {
        id: 'pnl-reports',
        titleEn: 'Profit & Loss Reports & Export',
        titleHi: 'प्रॉफिट एंड लॉस रिपोर्ट और CSV',
        descriptionEn: 'Review daily/monthly P&L tables and export sanitized CSV.',
        descriptionHi: 'दैनिक और मासिक P&L रिपोर्ट डाउनलोड करें।',
        href: '/dashboard/profit',
        keywords: ['profit loss', 'csv export', 'purchase reports'],
        roles: FINANCE_ROLES,
      },
      {
        id: 'inventory-reports',
        titleEn: 'Inventory & Expiry Valuation Report',
        titleHi: 'इन्वेंटरी और स्टॉक वैल्यू रिपोर्ट',
        descriptionEn: 'Inspect tied-up capital, dead stock & low-stock SKU risk.',
        descriptionHi: 'फंसा हुआ स्टॉक पूंजी और कम स्टॉक रिपोर्ट।',
        href: '/dashboard/inventory',
        keywords: ['inventory reports', 'stock valuation'],
      },
      {
        id: 'ai-insights',
        titleEn: 'AI Business Insights & Recommendations',
        titleHi: 'AI बिज़नेस सुझाव और इनसाइट्स',
        descriptionEn: 'Chat with ShopGen AI grounded directly in live sales, profit & stock data.',
        descriptionHi: 'डेटाबेस पर आधारित AI सलाह पाएं।',
        href: '/dashboard/advisor',
        keywords: ['ai insights', 'recommendations', 'ai advisor'],
        roles: ['BUSINESS_OWNER', 'BUSINESS_ADMIN', 'STORE_MANAGER', 'ACCOUNTANT', 'MARKETING_MANAGER', 'AGENCY_MANAGER'],
      },
    ],
  },
  {
    id: 'settings',
    titleKey: 'modSettings',
    titleEn: 'Settings & Team',
    titleHi: 'सेटिंग्स और टीम',
    summaryEn: 'Businesses, stores/branches, RBAC team roles, ₹299/mo billing & security.',
    summaryHi: 'बिज़नेस, स्टोर्स, टीम रोल, सब्सक्रिप्शन और सुरक्षा।',
    hubHref: '/dashboard/workspace/settings',
    icon: Settings,
    items: [
      {
        href: '/dashboard/businesses',
        titleEn: 'Businesses',
        titleHi: 'बिज़नेस प्रोफ़ाइल',
        descriptionEn: 'Create & manage legal business entities and GSTINs.',
        descriptionHi: 'बिज़नेस और GSTIN मैनेज करें।',
        icon: Briefcase,
        keywords: ['business', 'profile', 'gstin', 'company'],
        roles: ADMIN_ROLES,
      },
      {
        href: '/dashboard/stores',
        titleEn: 'Stores & Branches',
        titleHi: 'स्टोर्स और ब्रांच',
        descriptionEn: 'Add branches, archive stores & compare performance.',
        descriptionHi: 'नया स्टोर जोड़ें और ब्रांच मैनेज करें।',
        icon: Store,
        keywords: ['store', 'branch', 'shop', 'location'],
        roles: ['BUSINESS_OWNER', 'BUSINESS_ADMIN', 'STORE_MANAGER'],
      },
      {
        href: '/dashboard/team',
        titleEn: 'Team & Permissions',
        titleHi: 'टीम और रोल (RBAC)',
        descriptionEn: 'Invite staff, managers & accountants with scoped permissions.',
        descriptionHi: 'स्टाफ और मैनेजर जोड़ें व अधिकार तय करें।',
        icon: Shield,
        keywords: ['team', 'users', 'roles', 'permissions', 'rbac', 'staff'],
        roles: ADMIN_ROLES,
      },
      {
        href: '/dashboard/subscription',
        titleEn: 'Subscription & Billing',
        titleHi: 'सब्सक्रिप्शन और बिलिंग',
        descriptionEn: 'Manage 10-day free trial, ₹299/mo All Access plan & Razorpay UPI.',
        descriptionHi: '10-दिन फ्री ट्रायल और ₹299/माह प्लान मैनेज करें।',
        icon: BarChart3,
        keywords: ['subscription', 'billing', 'plan', '299', 'trial', 'razorpay', 'upi'],
        roles: ['BUSINESS_OWNER'],
      },
      {
        href: '/dashboard/settings',
        titleEn: 'Security, 2FA & Account',
        titleHi: 'सुरक्षा, 2FA और अकाउंट',
        descriptionEn: 'TOTP 2FA, DPDP data export, integration status & preferences.',
        descriptionHi: '2FA सुरक्षा, डेटा एक्सपोर्ट और इंटीग्रेशन स्टेटस।',
        icon: Settings,
        keywords: ['settings', '2fa', 'security', 'privacy', 'dpdp', 'integrations', 'notifications'],
      },
    ],
    tools: [
      {
        id: 'business-profile',
        titleEn: 'Business Profile & GSTIN',
        titleHi: 'बिज़नेस प्रोफ़ाइल और GSTIN',
        descriptionEn: 'Create or switch between your business entities.',
        descriptionHi: 'अपने बिज़नेस प्रोफ़ाइल बनाएं या बदलें।',
        href: '/dashboard/businesses',
        keywords: ['business profile', 'gstin'],
        roles: ADMIN_ROLES,
      },
      {
        id: 'store-branch',
        titleEn: 'Store & Branch Management',
        titleHi: 'स्टोर और ब्रांच प्रबंधन',
        descriptionEn: 'Configure retail branches and compare store output.',
        descriptionHi: 'स्टोर ब्रांच जोड़ें और तुलना करें।',
        href: '/dashboard/stores',
        keywords: ['store management', 'branch management'],
        roles: ['BUSINESS_OWNER', 'BUSINESS_ADMIN', 'STORE_MANAGER'],
      },
      {
        id: 'user-roles',
        titleEn: 'User Management & Roles (RBAC)',
        titleHi: 'यूज़र और रोल प्रबंधन',
        descriptionEn: 'Assign Store Manager, Accountant, Marketing Manager or Staff roles.',
        descriptionHi: 'स्टाफ और मैनेजर रोल असाइन करें।',
        href: '/dashboard/team',
        keywords: ['user management', 'roles', 'permissions'],
        roles: ADMIN_ROLES,
      },
      {
        id: 'billing-plan',
        titleEn: 'Subscription & Billing (₹299/mo)',
        titleHi: 'सब्सक्रिप्शन और बिलिंग (₹299/माह)',
        descriptionEn: 'Check trial days, pay via Razorpay UPI or review payment history.',
        descriptionHi: 'ट्रायल और ₹299/माह प्लान स्टेटस देखें।',
        href: '/dashboard/subscription',
        keywords: ['subscription', 'billing', 'upi'],
        roles: ['BUSINESS_OWNER'],
      },
      {
        id: 'general-security',
        titleEn: 'Security (2FA), Integrations & Account',
        titleHi: '2FA सुरक्षा और अकाउंट सेटिंग्स',
        descriptionEn: 'Enable TOTP 2FA, check integration readiness & export DPDP data.',
        descriptionHi: '2FA सक्षम करें और इंटीग्रेशन जांचें।',
        href: '/dashboard/settings',
        keywords: ['general settings', '2fa', 'security', 'notifications'],
      },
    ],
  },
];

export const QUICK_ACTIONS: QuickActionDef[] = [
  {
    id: 'qa-new-sale',
    titleEn: 'New Sale',
    titleHi: 'नई बिक्री (POS)',
    subtitleEn: 'Open POS billing cart',
    subtitleHi: 'POS बिलिंग खोलें',
    href: '/dashboard/sales?tab=pos',
    moduleId: 'sales',
    icon: Receipt,
    accent: 'from-emerald-600 to-teal-600 text-white shadow-emerald-600/20',
  },
  {
    id: 'qa-add-product',
    titleEn: 'Add Product',
    titleHi: 'प्रोडक्ट जोड़ें',
    subtitleEn: 'Add SKU & stock',
    subtitleHi: 'नया SKU जोड़ें',
    href: '/dashboard/products?action=add',
    moduleId: 'products',
    icon: PlusCircle,
    accent: 'bg-white text-slate-900 border border-stone-200 hover:border-emerald-300',
    roles: PURCHASE_ROLES,
  },
  {
    id: 'qa-add-customer',
    titleEn: 'Add Customer',
    titleHi: 'ग्राहक जोड़ें',
    subtitleEn: 'Save buyer contact',
    subtitleHi: 'ग्राहक प्रोफ़ाइल बनाएं',
    href: '/dashboard/customers?action=add',
    moduleId: 'customers',
    icon: Users,
    accent: 'bg-white text-slate-900 border border-stone-200 hover:border-emerald-300',
  },
  {
    id: 'qa-create-purchase',
    titleEn: 'Create Purchase',
    titleHi: 'खरीद दर्ज करें',
    subtitleEn: 'Receive stock from supplier',
    subtitleHi: 'सप्लायर से स्टॉक लें',
    href: '/dashboard/purchases?action=new',
    moduleId: 'purchases',
    icon: Truck,
    accent: 'bg-white text-slate-900 border border-stone-200 hover:border-emerald-300',
    roles: PURCHASE_ROLES,
  },
  {
    id: 'qa-add-expense',
    titleEn: 'Add Expense',
    titleHi: 'खर्च जोड़ें',
    subtitleEn: 'Record rent or bill',
    subtitleHi: 'खर्च दर्ज करें',
    href: '/dashboard/expenses?action=add',
    moduleId: 'finance',
    icon: Wallet,
    accent: 'bg-white text-slate-900 border border-stone-200 hover:border-emerald-300',
    roles: FINANCE_ROLES,
  },
  {
    id: 'qa-manage-stock',
    titleEn: 'Manage Stock',
    titleHi: 'स्टॉक संभालें',
    subtitleEn: 'Adjust or transfer stock',
    subtitleHi: 'स्टॉक एडजस्ट / ट्रांसफर',
    href: '/dashboard/inventory?tab=adjust',
    moduleId: 'products',
    icon: Package,
    accent: 'bg-white text-slate-900 border border-stone-200 hover:border-emerald-300',
    roles: PURCHASE_ROLES,
  },
];

export interface RouteMeta {
  href: string;
  module: ModuleDefinition;
  subItem?: NavSubItem;
  isHub: boolean;
}

/**
 * Resolves any dashboard pathname to its owning primary module and sub-page metadata
 * so sidebar active states, breadcrumbs, and favorites work consistently.
 */
export function resolveRouteMeta(pathname: string): RouteMeta {
  const clean = pathname.split('?')[0].split('#')[0] || '/dashboard';
  if (clean === '/dashboard') {
    return { href: '/dashboard', module: MODULES[0], isHub: true };
  }
  for (const mod of MODULES) {
    if (mod.hubHref === clean) {
      return { href: clean, module: mod, isHub: true };
    }
    const sub = mod.items.find((i) => i.href === clean);
    if (sub) {
      return { href: clean, module: mod, subItem: sub, isHub: false };
    }
  }
  return { href: clean, module: MODULES[0], isHub: false };
}

export function getModuleBySlug(slug: string): ModuleDefinition | undefined {
  return MODULES.find((m) => m.id === slug);
}

/** Flat index of every navigable page & tool for instant Universal Search matching */
export function getAllSearchablePages(role?: string) {
  const list: Array<{
    id: string;
    titleEn: string;
    titleHi: string;
    descriptionEn: string;
    descriptionHi: string;
    href: string;
    moduleId: ModuleSlug;
    moduleEn: string;
    moduleHi: string;
    keywords: string[];
  }> = [];

  for (const mod of MODULES) {
    if (!canRoleAccess(role, mod.roles)) continue;
    list.push({
      id: `mod-${mod.id}`,
      titleEn: `${mod.titleEn} (Workspace)`,
      titleHi: `${mod.titleHi} (वर्कस्पेस)`,
      descriptionEn: mod.summaryEn,
      descriptionHi: mod.summaryHi,
      href: mod.hubHref,
      moduleId: mod.id,
      moduleEn: mod.titleEn,
      moduleHi: mod.titleHi,
      keywords: [mod.titleEn, mod.titleHi, mod.id, 'workspace', 'hub'],
    });
    for (const tool of mod.tools) {
      if (!canRoleAccess(role, tool.roles)) continue;
      list.push({
        id: tool.id,
        titleEn: tool.titleEn,
        titleHi: tool.titleHi,
        descriptionEn: tool.descriptionEn,
        descriptionHi: tool.descriptionHi,
        href: tool.href,
        moduleId: mod.id,
        moduleEn: mod.titleEn,
        moduleHi: mod.titleHi,
        keywords: [...tool.keywords, mod.titleEn, mod.titleHi],
      });
    }
  }
  return list;
}
