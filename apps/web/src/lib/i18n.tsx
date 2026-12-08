'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type Lang = 'en' | 'hi';

const translations: Record<Lang, Record<string, string>> = {
  en: {
    brandName: 'ShopGen AI',
    tagline: 'Shop. Smile. Repeat.',
    heroBadge: 'AI Business Operating System for India • English & हिंदी',
    heroHeadline: 'Run Your Entire Business. Smarter with AI.',
    heroSubheading:
      'Manage stores, track profits, recover payments, and grow your business with one intelligent platform.',
    startTrial: 'Start 10-Day Free Trial',
    exploreFeatures: 'Explore Features',
    heroFootnote: '10-day free trial • ₹299/month All Access • No credit card required to start',
    tryWorkspace: 'Try Live Workspace',
    problemsHeading: 'Built to solve the daily leaks in Indian businesses',
    problemsSub: 'Stop juggling separate billing apps, spreadsheets, and WhatsApp chats.',
    problemLabel: 'The Problem',
    solutionLabel: 'ShopGen AI Solution',
    featuresHeading: 'One AI Business Operating System. Every operational module.',
    featuresSub: 'Designed for multi-branch retail, wholesalers, distributors, and agencies.',
    howItWorksHeading: 'How ShopGen AI works',
    howItWorksSub: 'From signup to live multi-store profit tracking in minutes.',
    pricingBadge: 'ShopGen AI All Access',
    pricingHeadline: 'Everything your business needs, in one simple plan.',
    pricingSecondary: 'No complicated plans. One subscription. All features.',
    pricingTrialNote: 'Includes 10-day free trial • Cancel anytime',
    perMonth: '/ month',
    razorpayNote: 'Payments powered by Razorpay (INR)',
    faqHeading: 'Frequently Asked Questions',
    login: 'Sign In',
    register: 'Start Free Trial',

    // Footer & Public Nav
    navFeatures: 'Features',
    navHowItWorks: 'How It Works',
    navPricing: 'Pricing',
    navAbout: 'About Us',
    navContact: 'Contact',
    footerDesc:
      'The AI Business Operating System built for Indian retail chains, wholesalers, distributors, and marketing agencies.',
    footerQuickLinks: 'Quick Links',
    footerHome: 'Home',
    footerAccountLegal: 'Account & Legal',
    footerCustomerLogin: 'Customer Login',
    footerFreeTrial: '10-Day Free Trial',
    footerPrivacy: 'Privacy Policy (DPDP)',
    footerTerms: 'Terms & Conditions',
    footerConnect: 'Connect With Us',
    footerSupportNote: 'Primary Currency: INR (₹) • English & हिंदी Support',

    // Auth Pages
    welcomeBack: 'Welcome back',
    signInSub: 'Sign in to your ShopGen AI business workspace',
    emailLabel: 'Email',
    passwordLabel: 'Password',
    forgotPassword: 'Forgot password?',
    newToShopGen: 'New to ShopGen AI?',
    createAccountTitle: 'Start your 10-Day Free Trial',
    createAccountSub: 'Full access to all features • ₹299/month after trial',
    fullNameLabel: 'Full Name',
    businessNameLabel: 'Business Name',
    phoneLabel: 'Phone',
    optionalLabel: 'optional',
    alreadyHaveAccount: 'Already have an account?',
    signInLink: 'Sign in',

    // Dashboard Shell & Sidebar
    groupCommandCenter: 'Command Center',
    groupInventorySupply: 'Inventory & Supply',
    groupSalesFinance: 'Sales & Finance',
    groupAiGrowth: 'AI & Growth',
    groupOrganization: 'Organization',
    navOverview: 'Overview',
    navBusinesses: 'Businesses',
    navStores: 'Stores',
    navProducts: 'Products',
    navInventory: 'Inventory',
    navPurchases: 'Purchases',
    navSuppliers: 'Suppliers',
    navSalesBilling: 'Sales & Billing',
    navProfitTracker: 'Profit Tracker',
    navExpenses: 'Expenses',
    navReports: 'Reports & Analytics',
    navPaymentRecovery: 'Payment Recovery',
    navCustomers: 'Customers',
    navAdvertising: 'AI Advertising',
    navAdvisor: 'AI Business Advisor',
    navTeam: 'Team & Permissions',
    navSubscription: 'Subscription',
    navSettings: 'Settings',
    allStores: 'All Stores',
    searchPlaceholder: 'Search products, invoices...',
    dateToday: 'Today',
    date7d: 'Last 7 days',
    date30d: 'Last 30 days',
    date90d: 'Last 90 days',
    aiAdvisorShort: 'AI Advisor',
    notificationsTitle: 'Notifications',
    unreadLabel: 'unread',
    noNotifications: 'No notifications yet',
    freeTrialDaysLeft: 'days left in Free Trial',
    upgradePlanCta: 'Upgrade to All Access (₹299/mo) →',
    allAccessActive: 'All Access Active',
    signOut: 'Sign Out',
    moreLabel: 'More',

    // Dashboard Overview
    businessOverview: 'Business Overview',
    overviewSubtitle: 'Real-time financial and operational figures computed from database records',
    updatingLabel: 'Updating',
    newPosSale: '+ New POS Sale',
    recordPurchase: '+ Record Purchase',
    aiDailySummary: 'AI Daily Business Summary',
    kpiTotalRevenue: 'Total Revenue',
    kpiGrossProfit: 'Gross Profit',
    kpiNetProfit: 'Net Profit',
    kpiTotalExpenses: 'Total Expenses',
    kpiPendingPayments: 'Pending Payments',
    kpiTotalOrders: 'Total Orders',
    kpiInventoryValue: 'Inventory Value',
    kpiLowStock: 'Low Stock Products',
    restrictedLabel: 'Restricted',
    revenueVsProfit: 'Revenue vs Profit (Last 14 Days)',
    storePerformance: 'Store-wise Performance',
    topSellingProducts: 'Top-Selling Products',
    lowStockAlerts: 'Low-Stock Alerts',
    recentTransactions: 'Recent Transactions',
    allStockHealthy: 'All stock levels healthy.',
    soldLabel: 'sold',
    leftLabel: 'left',
    noSalesYet: 'No product sales yet',
    noSalesDesc: 'Record your first POS sale to unlock real-time product rankings.',
    noTxYet: 'No transactions yet',
    noTxDesc: 'Create your first sale or invoice to see live transaction history here.',

    // AI Advisor Page
    advisorHeading: 'AI Business Advisor',
    advisorSubtitle:
      'Read-only, tenant-scoped Q&A in English or हिंदी. All numerical figures come directly from verified database queries.',
    advisorPlaceholder: 'Ask about profit, sales, pending payments, or low stock...',
    askAiBtn: 'Ask AI',
    thinkingBtn: 'Thinking...',

    // 8-Module Unified Navigation, Workspaces, Search & Favorites
    modDashboard: 'Home / Dashboard',
    modProducts: 'Products & Stock',
    modSales: 'Sales & Orders',
    modPurchases: 'Purchases & Suppliers',
    modFinance: 'Finance & Payments',
    modCustomers: 'Customers & Marketing',
    modReports: 'Reports & AI',
    modSettings: 'Settings & Team',
    favoritesSection: 'Favorites',
    recentSection: 'Recently Used',
    pinPage: 'Pin to Favorites',
    unpinPage: 'Pinned',
    quickActionsTitle: 'Smart Quick Actions',
    searchShortcutHint: 'Search features, products, sales... (Ctrl+K)',
    workspaceOverviewBtn: 'Workspace Hub',
    exploreModulesTitle: 'Business Workspaces',
  },
  hi: {
    brandName: 'ShopGen AI',
    tagline: 'Shop. Smile. Repeat.',
    heroBadge: 'भारत का AI बिज़नेस ऑपरेटिंग सिस्टम • English & हिंदी',
    heroHeadline: 'अपना पूरा बिज़नेस चलाएं। AI के साथ और भी स्मार्ट।',
    heroSubheading:
      'एक ही इंटेलिजेंट प्लेटफॉर्म से अपने सभी स्टोर्स, रोज़ का प्रॉफिट, बकाया पेमेंट रिकवरी और विज्ञापन संभालें।',
    startTrial: '10-दिन का फ्री ट्रायल शुरू करें',
    exploreFeatures: 'फीचर्स देखें',
    heroFootnote: '10-दिन फ्री ट्रायल • ₹299/माह ऑल एक्सेस • शुरू करने के लिए कार्ड की ज़रूरत नहीं',
    tryWorkspace: 'लाइव वर्कस्पेस आज़माएं',
    problemsHeading: 'भारतीय बिज़नेस की रोज़मर्रा की समस्याओं का पूरा समाधान',
    problemsSub: 'अलग-अलग बिलिंग ऐप्स, एक्सेल शीट्स और व्हाट्सएप चैट के झंझट से छुटकारा पाएं।',
    problemLabel: 'समस्या',
    solutionLabel: 'ShopGen AI समाधान',
    featuresHeading: 'एक AI बिज़नेस ऑपरेटिंग सिस्टम। हर ज़रूरी मॉड्यूल के साथ।',
    featuresSub: 'मल्टी-ब्रांच रिटेल, होलसेलर्स, डिस्ट्रीब्यूटर्स और एजेंसियों के लिए डिज़ाइन किया गया।',
    howItWorksHeading: 'ShopGen AI कैसे काम करता है',
    howItWorksSub: 'साइन-अप से लेकर मल्टी-स्टोर प्रॉफिट ट्रैकिंग तक कुछ ही मिनटों में।',
    pricingBadge: 'ShopGen AI ऑल एक्सेस',
    pricingHeadline: 'आपके बिज़नेस की हर ज़रूरत, सिर्फ एक सरल प्लान में।',
    pricingSecondary: 'कोई उलझे हुए प्लान नहीं। एक सब्सक्रिप्शन। सारे फीचर्स।',
    pricingTrialNote: '10-दिन फ्री ट्रायल शामिल • कभी भी रद्द करें',
    perMonth: '/ माह',
    razorpayNote: 'Razorpay (INR) द्वारा सुरक्षित पेमेंट',
    faqHeading: 'अक्सर पूछे जाने वाले सवाल (FAQ)',
    login: 'लॉगिन करें',
    register: 'फ्री ट्रायल शुरू करें',

    // Footer & Public Nav
    navFeatures: 'फीचर्स',
    navHowItWorks: 'कैसे काम करता है',
    navPricing: 'प्राइसिंग',
    navAbout: 'हमारे बारे में',
    navContact: 'संपर्क करें',
    footerDesc:
      'भारतीय रिटेल चेन, होलसेलर्स, डिस्ट्रीब्यूटर्स और मार्केटिंग एजेंसियों के लिए बनाया गया AI बिज़नेस ऑपरेटिंग सिस्टम।',
    footerQuickLinks: 'क्विक लिंक्स',
    footerHome: 'होम',
    footerAccountLegal: 'अकाउंट और नियम',
    footerCustomerLogin: 'ग्राहक लॉगिन',
    footerFreeTrial: '10-दिन फ्री ट्रायल',
    footerPrivacy: 'प्राइवेसी पॉलिसी (DPDP)',
    footerTerms: 'नियम एवं शर्तें',
    footerConnect: 'हमसे जुड़ें',
    footerSupportNote: 'मुख्य मुद्रा: INR (₹) • English और हिंदी सपोर्ट',

    // Auth Pages
    welcomeBack: 'वापसी पर स्वागत है',
    signInSub: 'अपने ShopGen AI बिज़नेस वर्कस्पेस में साइन इन करें',
    emailLabel: 'ईमेल',
    passwordLabel: 'पासवर्ड',
    forgotPassword: 'पासवर्ड भूल गए?',
    newToShopGen: 'ShopGen AI पर नए हैं?',
    createAccountTitle: 'अपना 10-दिन का फ्री ट्रायल शुरू करें',
    createAccountSub: 'सभी फीचर्स का पूरा एक्सेस • ट्रायल के बाद ₹299/माह',
    fullNameLabel: 'पूरा नाम',
    businessNameLabel: 'बिज़नेस का नाम',
    phoneLabel: 'फ़ोन नंबर',
    optionalLabel: 'वैकल्पिक',
    alreadyHaveAccount: 'क्या आपका पहले से अकाउंट है?',
    signInLink: 'साइन इन करें',

    // Dashboard Shell & Sidebar
    groupCommandCenter: 'कमांड सेंटर',
    groupInventorySupply: 'इन्वेंटरी और सप्लाई',
    groupSalesFinance: 'बिक्री और फाइनेंस',
    groupAiGrowth: 'AI और ग्रोथ',
    groupOrganization: 'संगठन और सेटिंग्स',
    navOverview: 'डैशबोर्ड ओवरव्यू',
    navBusinesses: 'बिज़नेस',
    navStores: 'स्टोर्स (ब्रांच)',
    navProducts: 'प्रोडक्ट्स',
    navInventory: 'इन्वेंटरी (स्टॉक)',
    navPurchases: 'खरीद (Purchases)',
    navSuppliers: 'सप्लायर्स',
    navSalesBilling: 'बिक्री और बिलिंग (POS)',
    navProfitTracker: 'प्रॉफिट ट्रैकर',
    navExpenses: 'खर्चे (Expenses)',
    navReports: 'रिपोर्ट्स और एनालिटिक्स',
    navPaymentRecovery: 'पेमेंट रिकवरी',
    navCustomers: 'ग्राहक (Customers)',
    navAdvertising: 'AI विज्ञापन',
    navAdvisor: 'AI बिज़नेस एडवाइज़र',
    navTeam: 'टीम और अधिकार',
    navSubscription: 'सब्सक्रिप्शन',
    navSettings: 'सेटिंग्स',
    allStores: 'सभी स्टोर्स',
    searchPlaceholder: 'प्रोडक्ट या इनवॉइस खोजें...',
    dateToday: 'आज',
    date7d: 'पिछले 7 दिन',
    date30d: 'पिछले 30 दिन',
    date90d: 'पिछले 90 दिन',
    aiAdvisorShort: 'AI एडवाइज़र',
    notificationsTitle: 'सूचनाएं',
    unreadLabel: 'अपठित',
    noNotifications: 'अभी कोई सूचना नहीं है',
    freeTrialDaysLeft: 'दिन फ्री ट्रायल में शेष',
    upgradePlanCta: 'ऑल एक्सेस (₹299/माह) लें →',
    allAccessActive: 'ऑल एक्सेस सक्रिय',
    signOut: 'लॉग आउट',
    moreLabel: 'और देखें',

    // Dashboard Overview
    businessOverview: 'बिज़नेस ओवरव्यू',
    overviewSubtitle: 'डेटाबेस रिकॉर्ड्स से निकाले गए रियल-टाइम वित्तीय और व्यावसायिक आंकड़े',
    updatingLabel: 'अपडेट हो रहा है',
    newPosSale: '+ नया POS बिल',
    recordPurchase: '+ नई खरीद दर्ज करें',
    aiDailySummary: 'AI दैनिक बिज़नेस सारांश',
    kpiTotalRevenue: 'कुल बिक्री (Revenue)',
    kpiGrossProfit: 'सकल लाभ (Gross Profit)',
    kpiNetProfit: 'शुद्ध मुनाफ़ा (Net Profit)',
    kpiTotalExpenses: 'कुल खर्चे (Expenses)',
    kpiPendingPayments: 'बकाया पेमेंट (Pending)',
    kpiTotalOrders: 'कुल ऑर्डर्स',
    kpiInventoryValue: 'स्टॉक मूल्य (Inventory)',
    kpiLowStock: 'कम स्टॉक वाले प्रोडक्ट',
    restrictedLabel: 'प्रतिबंधित',
    revenueVsProfit: 'बिक्री बनाम मुनाफ़ा (पिछले 14 दिन)',
    storePerformance: 'स्टोर-वार प्रदर्शन',
    topSellingProducts: 'सबसे ज़्यादा बिकने वाले प्रोडक्ट्स',
    lowStockAlerts: 'कम स्टॉक अलर्ट',
    recentTransactions: 'हाल के लेन-देन (Transactions)',
    allStockHealthy: 'सभी प्रोडक्ट्स का स्टॉक पर्याप्त है।',
    soldLabel: 'बिके',
    leftLabel: 'बचे',
    noSalesYet: 'अभी कोई बिक्री दर्ज नहीं हुई',
    noSalesDesc: 'रियल-टाइम प्रोडक्ट रैंकिंग देखने के लिए पहला POS बिल बनाएं।',
    noTxYet: 'अभी कोई लेन-देन नहीं',
    noTxDesc: 'लाइव लेन-देन देखने के लिए पहला बिल या इनवॉइस बनाएं।',

    // AI Advisor Page
    advisorHeading: 'AI बिज़नेस एडवाइज़र',
    advisorSubtitle:
      'English या हिंदी में सुरक्षित बिज़नेस सवाल पूछें। सभी आंकड़े सीधे डेटाबेस से सत्यापित होकर आते हैं।',
    advisorPlaceholder: 'मुनाफ़ा, बिक्री, बकाया पेमेंट या कम स्टॉक के बारे में पूछें...',
    askAiBtn: 'AI से पूछें',
    thinkingBtn: 'सोच रहा है...',

    // 8-Module Unified Navigation, Workspaces, Search & Favorites
    modDashboard: 'होम / डैशबोर्ड',
    modProducts: 'प्रोडक्ट्स और स्टॉक',
    modSales: 'सेल्स और ऑर्डर्स',
    modPurchases: 'खरीद और सप्लायर्स',
    modFinance: 'फाइनेंस और पेमेंट्स',
    modCustomers: 'ग्राहक और मार्केटिंग',
    modReports: 'रिपोर्ट्स और AI',
    modSettings: 'सेटिंग्स और टीम',
    favoritesSection: 'पसंदीदा (Favorites)',
    recentSection: 'हाल ही में खोले गए',
    pinPage: 'पसंदीदा में पिन करें',
    unpinPage: 'पिन किया गया',
    quickActionsTitle: 'स्मार्ट क्विक एक्शंस',
    searchShortcutHint: 'फीचर, प्रोडक्ट, बिल खोजें... (Ctrl+K)',
    workspaceOverviewBtn: 'वर्कस्पेस हब',
    exploreModulesTitle: 'बिज़नेस वर्कस्पेस',
  },
};

interface I18nContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string) => string;
  L: (en: string, hi: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  setLang: () => {},
  t: (k) => k,
  L: (en) => en,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');

  useEffect(() => {
    const saved = localStorage.getItem('shopgen_lang');
    if (saved === 'hi' || saved === 'en') {
      setLangState(saved);
      document.documentElement.lang = saved;
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'shopgen_lang' && (e.newValue === 'hi' || e.newValue === 'en')) {
        setLangState(e.newValue);
        document.documentElement.lang = e.newValue;
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('shopgen_lang', next);
      document.documentElement.lang = next;
    }
  }, []);

  const t = useCallback(
    (key: string) => translations[lang][key] || translations.en[key] || key,
    [lang],
  );
  const L = useCallback((en: string, hiText: string) => (lang === 'hi' ? hiText : en), [lang]);

  const value = useMemo(() => ({ lang, setLang, t, L }), [lang, setLang, t, L]);

  return (
    <I18nContext.Provider value={value}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
