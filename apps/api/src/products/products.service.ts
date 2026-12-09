import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MovementType, Prisma, TenantRole } from '@prisma/client';
import { parse } from 'csv-parse/sync';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import { fromPaise, toPaise } from '../common/money.util';
import { escapeCsvCell } from '../common/csv.util';

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    return user.organizationId;
  }

  private normalizeBarcode(raw?: string | null): string | null {
    if (raw === undefined || raw === null) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    if (trimmed.length > 80) {
      throw new BadRequestException('Barcode must be 80 characters or fewer');
    }
    if (!/^[a-zA-Z0-9._\-\/\s]+$/.test(trimmed)) {
      throw new BadRequestException('Barcode contains invalid characters');
    }
    return trimmed;
  }

  private async findDuplicateBarcodeProduct(
    organizationId: string,
    businessId: string,
    barcode: string,
    storeId?: string | null,
    excludeProductId?: string,
  ) {
    const where: any = {
      organizationId,
      businessId,
      barcode,
      deletedAt: null,
    };
    if (excludeProductId) {
      where.id = { not: excludeProductId };
    }
    if (storeId) {
      where.OR = [{ storeId }, { storeId: null }];
    }
    return this.prisma.product.findFirst({
      where,
      include: {
        category: { select: { id: true, name: true } },
        store: { select: { id: true, name: true, city: true } },
        storePrices: storeId ? { where: { storeId } } : true,
      },
    });
  }

  async lookupByBarcode(
    user: RequestUser,
    query: {
      barcode: string;
      businessId?: string;
      storeId?: string;
      excludeProductId?: string;
    },
  ) {
    const orgId = this.ensureOrg(user);
    const barcode = this.normalizeBarcode(query.barcode);
    if (!barcode) {
      throw new BadRequestException('Barcode query parameter is required');
    }

    let businessId = query.businessId?.trim() || undefined;
    const storeId = query.storeId?.trim() || user.assignedStoreId || undefined;

    if (storeId) {
      const store = await this.prisma.store.findFirst({
        where: { id: storeId, organizationId: orgId, deletedAt: null },
        select: { id: true, businessId: true },
      });
      if (!store) throw new NotFoundException('Store not found');
      if (businessId && store.businessId !== businessId) {
        throw new BadRequestException('Selected store does not belong to selected business');
      }
      businessId = store.businessId;
    }

    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.assignedBusinessId &&
      businessId &&
      businessId !== user.assignedBusinessId
    ) {
      throw new ForbiddenException('Access denied outside your assigned business');
    }

    if (!businessId && user.assignedBusinessId && user.tenantRole !== TenantRole.BUSINESS_OWNER) {
      businessId = user.assignedBusinessId;
    }

    const where: any = {
      organizationId: orgId,
      barcode,
      deletedAt: null,
    };
    if (businessId) where.businessId = businessId;
    if (query.excludeProductId?.trim()) {
      where.id = { not: query.excludeProductId.trim() };
    }

    // Prefer a store-matched product first if multiple store-scoped SKUs share a business
    const candidates = await this.prisma.product.findMany({
      where,
      include: {
        category: { select: { id: true, name: true } },
        supplier: { select: { id: true, name: true } },
        store: { select: { id: true, name: true, city: true } },
        storePrices: storeId ? { where: { storeId } } : true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const product = storeId
      ? candidates.find((p) => p.storeId === storeId) ||
        candidates.find((p) => p.storeId === null) ||
        candidates[0] ||
        null
      : candidates[0] || null;

    if (!product) {
      return { found: false, barcode, product: null };
    }

    const storePrice = storeId
      ? (product.storePrices || []).find((sp: any) => sp.storeId === storeId)
      : null;

    return {
      found: true,
      barcode,
      effectiveSellingPrice: Number(storePrice?.sellingPrice ?? product.sellingPrice),
      effectiveStock: storePrice ? storePrice.availableQty : product.availableQty,
      product: this.sanitizeProductForRole(product, user.tenantRole),
    };
  }

  private sanitizeImageUrl(raw?: string | null): string | null {
    if (raw === undefined || raw === null) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    if (/^https?:\/\/[^\s]+$/i.test(trimmed) && trimmed.length <= 1000) {
      return trimmed;
    }
    if (
      /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed) &&
      trimmed.length <= 140_000
    ) {
      return trimmed;
    }
    return null;
  }

  private decodeHtmlEntities(raw: string): string {
    return raw
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      .trim();
  }

  private inferGstFromCategory(categoryName?: string | null): number {
    const c = (categoryName || '').toLowerCase();
    if (!c) return 0;
    if (/milk|dairy|bread|egg|rice|wheat|flour|dal|pulses|salt|fruit|vegetable|water/.test(c)) {
      return 0;
    }
    if (/tea|coffee|oil|spice|sugar|biscuit|snack|noodle|food|beverage|grocery/.test(c)) {
      return 5;
    }
    if (/sunscreen|cream|lotion|serum|face|wash|shampoo|soap|cosmetic|beauty|skin|hair|electronic|mobile/.test(c)) {
      return 18;
    }
    return 12;
  }

  private async fetchGoUpcCatalog(barcode: string): Promise<{
    name?: string;
    categoryName?: string;
    taxRate?: number;
    imageUrl?: string | null;
    source: string;
  } | null> {
    const res = await fetch(`https://go-upc.com/search?q=${encodeURIComponent(barcode)}`, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': 'Mozilla/5.0 (compatible; ShopGenAI-POS/1.0)',
      },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const titleMatch = html.match(/<h1[^>]*class=["'][^"']*product-name[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i);
    if (!titleMatch?.[1]) return null;

    let name = this.decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    if (!name || /invalid value|not found/i.test(name)) return null;

    const brandMatch = html.match(
      /<td[^>]*class=["'][^"']*metadata-label[^"']*["'][^>]*>\s*Brand\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i,
    );
    const brand = brandMatch?.[1]
      ? this.decodeHtmlEntities(brandMatch[1].replace(/<[^>]+>/g, '').trim())
      : '';
    // Remove generic aggregator prefixes like "Genie India " if followed by fuller product brand name
    if (/^genie india\s+/i.test(name)) {
      name = name.replace(/^genie india\s+/i, '').trim();
    } else if (brand && !name.toLowerCase().includes(brand.toLowerCase())) {
      name = `${brand} ${name}`.trim();
    }

    const catMatch = html.match(
      /<td[^>]*class=["'][^"']*metadata-label[^"']*["'][^>]*>\s*Category\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i,
    );
    const categoryName = catMatch?.[1]
      ? this.decodeHtmlEntities(catMatch[1].replace(/<[^>]+>/g, '').trim()).slice(0, 48)
      : 'General Retail';

    const figMatch = html.match(
      /<figure[^>]*class=["'][^"']*product-image[^"']*["'][^>]*>[\s\S]*?<img[^>]+src=["']([^"']+)["']/i,
    );
    const rawImg = figMatch?.[1]?.trim();
    const imageUrl =
      rawImg && !/placeholder|no-image|not-found|svg/i.test(rawImg)
        ? this.sanitizeImageUrl(rawImg)
        : null;

    return {
      name: name.slice(0, 120).trim(),
      categoryName: categoryName || 'General Retail',
      taxRate: this.inferGstFromCategory(categoryName || name),
      imageUrl,
      source: 'goupc',
    };
  }

  private async fetchOpenBarcodeCatalog(barcode: string): Promise<{
    name?: string;
    categoryName?: string;
    taxRate?: number;
    imageUrl?: string | null;
    source: string;
  } | null> {
    if (!/^\d{8,14}$/.test(barcode)) return null;
    const offSources = [
      {
        name: 'openbeautyfacts',
        url: `https://world.openbeautyfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_en,brands,categories,quantity,image_front_small_url,image_url`,
        defaultCat: 'Personal Care',
        defaultGst: 18,
      },
      {
        name: 'openfoodfacts',
        url: `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_en,brands,categories,quantity,image_front_small_url,image_url`,
        defaultCat: 'Grocery & Food',
        defaultGst: 5,
      },
      {
        name: 'openproductsfacts',
        url: `https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_en,brands,categories,quantity,image_front_small_url,image_url`,
        defaultCat: 'General Retail',
        defaultGst: 12,
      },
    ];

    const settled = await Promise.allSettled([
      this.fetchGoUpcCatalog(barcode),
      ...offSources.map(async (src) => {
        const res = await fetch(src.url, {
          headers: { Accept: 'application/json', 'User-Agent': 'ShopGenAI-POS/1.0' },
          signal: AbortSignal.timeout(2800),
        });
        if (!res.ok) return null;
        const json: any = await res.json();
        if (json?.status !== 1 || !json?.product) return null;

        const p = json.product;
        const rawTitle = String(p.product_name_en || p.product_name || '').trim();
        const brand = String(p.brands || '').split(',')[0]?.trim() || '';
        const qty = String(p.quantity || '').trim();
        if (!rawTitle && !brand) return null;

        let fullName = rawTitle || brand;
        if (brand && rawTitle && !rawTitle.toLowerCase().includes(brand.toLowerCase())) {
          fullName = `${brand} ${rawTitle}`;
        }
        if (qty && !fullName.toLowerCase().includes(qty.toLowerCase())) {
          fullName = `${fullName} ${qty}`;
        }

        const rawCat = String(p.categories || '').split(',')[0]?.trim() || src.defaultCat;
        const cleanCat = rawCat.replace(/^[a-z]{2}:/, '').slice(0, 48).trim() || src.defaultCat;
        const imageUrl = this.sanitizeImageUrl(p.image_front_small_url || p.image_url);

        return {
          name: fullName.slice(0, 120).trim(),
          categoryName: cleanCat,
          taxRate: src.defaultGst,
          imageUrl,
          source: src.name,
        };
      }),
    ]);

    const hits = settled
      .filter(
        (item): item is PromiseFulfilledResult<NonNullable<Awaited<ReturnType<ProductsService['fetchGoUpcCatalog']>>>> =>
          item.status === 'fulfilled' && Boolean(item.value?.name),
      )
      .map((item) => item.value);

    // Prefer a match that includes an official product image first
    return hits.find((h) => Boolean(h.imageUrl)) || hits[0] || null;
  }

  async enrichBarcode(
    user: RequestUser,
    dto: {
      barcode: string;
      businessId?: string;
      storeId?: string;
      autoCreate?: boolean;
      refreshIfPlaceholder?: boolean;
      defaultPurchasePrice?: number;
      defaultSellingPrice?: number;
      defaultAvailableQty?: number;
      defaultMinStockLevel?: number;
    },
  ) {
    const orgId = this.ensureOrg(user);
    const barcode = this.normalizeBarcode(dto?.barcode);
    if (!barcode) {
      throw new BadRequestException('Barcode is required');
    }

    const existing = await this.lookupByBarcode(user, {
      barcode,
      businessId: dto.businessId,
      storeId: dto.storeId,
    });
    if (existing.found && existing.product) {
      const hasOldHandSelfieOrPlaceholder =
        dto.refreshIfPlaceholder &&
        (String(existing.product.imageUrl || '').startsWith('data:image/') ||
          String(existing.product.name || '').startsWith('Scanned Product '));

      if (hasOldHandSelfieOrPlaceholder) {
        const refreshedCatalog = await this.fetchOpenBarcodeCatalog(barcode).catch(() => null);
        if (refreshedCatalog?.name || refreshedCatalog?.imageUrl) {
          const updated = await this.updateProduct(user, existing.product.id, {
            name: refreshedCatalog.name || existing.product.name,
            categoryName: refreshedCatalog.categoryName || existing.product.category?.name,
            imageUrl: refreshedCatalog.imageUrl || '',
            taxRate: refreshedCatalog.taxRate ?? existing.product.taxRate,
          });
          return {
            alreadyExists: false,
            created: false,
            refreshed: true,
            externalCatalogFound: true,
            lookupSource: `external:${refreshedCatalog.source}` as const,
            product: updated,
          };
        }
      }

      return {
        alreadyExists: true,
        created: false,
        externalCatalogFound: false,
        lookupSource: 'store' as const,
        product: existing.product,
        effectiveSellingPrice: existing.effectiveSellingPrice,
        effectiveStock: existing.effectiveStock,
      };
    }

    // Resolve target businessId for SKU generation / optional autoCreate
    let businessId = dto.businessId?.trim() || undefined;
    if (dto.storeId?.trim()) {
      const store = await this.prisma.store.findFirst({
        where: { id: dto.storeId.trim(), organizationId: orgId, deletedAt: null },
        select: { id: true, businessId: true },
      });
      if (!store) throw new NotFoundException('Store not found');
      businessId = store.businessId;
    } else if (!businessId) {
      if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
        businessId = user.assignedBusinessId;
      } else {
        const firstBiz = await this.prisma.business.findFirst({
          where: { organizationId: orgId, deletedAt: null },
          select: { id: true },
        });
        businessId = firstBiz?.id;
      }
    }

    // Query Open Food/Beauty/Products catalogs concurrently (best-effort)
    const external = await this.fetchOpenBarcodeCatalog(barcode).catch(() => null);

    const baseSku = `SKU-${barcode.replace(/[^a-zA-Z0-9_-]/g, '')}`.toUpperCase();
    let candidateSku = baseSku || `SKU-${Date.now()}`;
    if (businessId) {
      for (let suffix = 1; suffix <= 5; suffix++) {
        const probe = suffix === 1 ? candidateSku : `${candidateSku}-${suffix}`;
        const clash = await this.prisma.product.findFirst({
          where: { businessId, sku: probe },
          select: { id: true },
        });
        if (!clash) {
          candidateSku = probe;
          break;
        }
      }
    }

    const isIndiaGs1 = barcode.startsWith('890');
    // Only use verified studio/catalog product photos (never a webcam hand selfie)
    const resolvedImageUrl = external?.imageUrl || undefined;
    const suggested = {
      name: external?.name || `Scanned Product ${barcode.slice(-6)}`,
      sku: candidateSku,
      barcode,
      imageUrl: resolvedImageUrl,
      categoryName:
        external?.categoryName || (isIndiaGs1 ? 'Retail (GS1 India)' : 'General Retail'),
      purchasePrice:
        dto.defaultPurchasePrice !== undefined && Number.isFinite(Number(dto.defaultPurchasePrice))
          ? Math.max(0, Number(dto.defaultPurchasePrice))
          : 0,
      sellingPrice:
        dto.defaultSellingPrice !== undefined && Number.isFinite(Number(dto.defaultSellingPrice))
          ? Math.max(0, Number(dto.defaultSellingPrice))
          : 0,
      taxRate: external?.taxRate ?? 0,
      availableQty:
        dto.defaultAvailableQty !== undefined && Number.isFinite(Number(dto.defaultAvailableQty))
          ? Math.max(0, Math.floor(Number(dto.defaultAvailableQty)))
          : 10,
      minStockLevel:
        dto.defaultMinStockLevel !== undefined && Number.isFinite(Number(dto.defaultMinStockLevel))
          ? Math.max(0, Math.floor(Number(dto.defaultMinStockLevel)))
          : 5,
    };

    if (dto.autoCreate) {
      const created = await this.createProduct(user, {
        businessId,
        storeId: dto.storeId?.trim() || undefined,
        ...suggested,
      });
      return {
        alreadyExists: false,
        created: true,
        externalCatalogFound: Boolean(external?.name),
        lookupSource: external ? (`external:${external.source}` as const) : ('gs1_fallback' as const),
        suggested,
        product: created,
      };
    }

    return {
      alreadyExists: false,
      created: false,
      externalCatalogFound: Boolean(external?.name),
      lookupSource: external ? (`external:${external.source}` as const) : ('gs1_fallback' as const),
      suggested,
      product: null,
    };
  }

  private sanitizeProductForRole(product: any, role: TenantRole | null) {
    if (role === TenantRole.STAFF) {
      const { purchasePrice, avgCost, ...rest } = product;
      return rest;
    }
    return product;
  }

  async listProducts(
    user: RequestUser,
    query: {
      businessId?: string;
      storeId?: string;
      categoryId?: string;
      search?: string;
      barcode?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const orgId = this.ensureOrg(user);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const skip = (page - 1) * limit;

    const where: any = { organizationId: orgId, deletedAt: null };
    if (
      query.businessId &&
      user.assignedBusinessId &&
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      query.businessId !== user.assignedBusinessId
    ) {
      throw new ForbiddenException('Access restricted to your assigned business');
    }
    if (query.businessId) where.businessId = query.businessId;
    if (user.assignedBusinessId && user.tenantRole !== TenantRole.BUSINESS_OWNER) {
      where.businessId = user.assignedBusinessId;
    }
    if (query.storeId) where.storeId = query.storeId;
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.barcode?.trim()) where.barcode = query.barcode.trim();
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { sku: { contains: q, mode: 'insensitive' } },
        { barcode: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          category: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
          store: { select: { id: true, name: true, city: true } },
          storePrices: true,
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      data: items.map((p) => this.sanitizeProductForRole(p, user.tenantRole)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async createProduct(
    user: RequestUser,
    dto: {
      businessId?: string;
      storeId?: string;
      categoryId?: string;
      categoryName?: string;
      supplierId?: string;
      name: string;
      sku: string;
      barcode?: string;
      description?: string;
      imageUrl?: string;
      purchasePrice: number;
      sellingPrice: number;
      taxRate?: number;
      availableQty?: number;
      minStockLevel?: number;
      safetyStock?: number;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.name?.trim() || !dto.sku?.trim()) {
      throw new BadRequestException('Product name and SKU are required');
    }
    if (!Number.isFinite(Number(dto.purchasePrice)) || Number(dto.purchasePrice) < 0) {
      throw new BadRequestException('Purchase price must be zero or positive');
    }
    if (!Number.isFinite(Number(dto.sellingPrice)) || Number(dto.sellingPrice) < 0) {
      throw new BadRequestException('Selling price must be zero or positive');
    }

    let businessId = dto.businessId;
    if (businessId) {
      const bizCheck = await this.prisma.business.findFirst({
        where: { id: businessId, organizationId: orgId, deletedAt: null },
      });
      if (!bizCheck) throw new NotFoundException('Business not found');
    } else {
      const firstBiz = await this.prisma.business.findFirst({
        where: { organizationId: orgId, deletedAt: null },
      });
      if (!firstBiz) throw new BadRequestException('Create a business first');
      businessId = firstBiz.id;
    }

    if (dto.storeId) {
      const storeCheck = await this.prisma.store.findFirst({
        where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
      });
      if (!storeCheck) throw new NotFoundException('Store not found');
    }

    if (dto.supplierId) {
      const supCheck = await this.prisma.supplier.findFirst({
        where: { id: dto.supplierId, organizationId: orgId, deletedAt: null },
      });
      if (!supCheck) throw new NotFoundException('Supplier not found');
    }

    let categoryId = dto.categoryId || null;
    if (categoryId) {
      const catCheck = await this.prisma.category.findFirst({
        where: { id: categoryId, organizationId: orgId },
      });
      if (!catCheck) throw new NotFoundException('Category not found');
    }
    if (!categoryId && dto.categoryName?.trim()) {
      const cat = await this.prisma.category.upsert({
        where: { businessId_name: { businessId, name: dto.categoryName.trim() } },
        update: {},
        create: {
          organizationId: orgId,
          businessId,
          name: dto.categoryName.trim(),
        },
      });
      categoryId = cat.id;
    }

    const normalizedSku = dto.sku.trim().toUpperCase();
    const existingSku = await this.prisma.product.findFirst({
      where: { businessId, sku: normalizedSku },
      select: { id: true, deletedAt: true },
    });
    if (existingSku) {
      throw new ConflictException(
        existingSku.deletedAt
          ? `An archived product already uses SKU "${normalizedSku}". Choose a different SKU.`
          : `A product with SKU "${normalizedSku}" already exists in this business.`,
      );
    }

    const normalizedBarcode = this.normalizeBarcode(dto.barcode);
    if (normalizedBarcode) {
      const dupBarcode = await this.findDuplicateBarcodeProduct(
        orgId,
        businessId,
        normalizedBarcode,
        dto.storeId || null,
      );
      if (dupBarcode) {
        throw new ConflictException({
          code: 'DUPLICATE_BARCODE',
          message: `Barcode "${normalizedBarcode}" already belongs to "${dupBarcode.name}" (SKU: ${dupBarcode.sku}).`,
          existingProduct: this.sanitizeProductForRole(dupBarcode, user.tenantRole),
        });
      }
    }

    const purchasePrice = fromPaise(toPaise(dto.purchasePrice));
    const sellingPrice = fromPaise(toPaise(dto.sellingPrice));
    const availableQty = Math.max(0, Math.floor(Number(dto.availableQty) || 0));

    let product: any;
    try {
      product = await this.prisma.$transaction(async (tx) => {
        const created = await tx.product.create({
          data: {
            organizationId: orgId,
            businessId,
            storeId: dto.storeId || null,
            categoryId,
            supplierId: dto.supplierId || null,
            name: dto.name.trim(),
            sku: normalizedSku,
            barcode: normalizedBarcode,
            description: dto.description?.trim() || null,
            imageUrl: this.sanitizeImageUrl(dto.imageUrl),
            purchasePrice,
            sellingPrice,
            avgCost: purchasePrice,
            taxRate: Number(dto.taxRate) || 0,
            availableQty,
            minStockLevel: dto.minStockLevel !== undefined ? Number(dto.minStockLevel) : 5,
            safetyStock: dto.safetyStock !== undefined ? Number(dto.safetyStock) : 5,
          },
          include: { category: true, supplier: true, store: true },
        });

        if (dto.storeId && availableQty > 0) {
          await tx.storeProductPrice.upsert({
            where: { storeId_productId: { storeId: dto.storeId, productId: created.id } },
            update: { availableQty, avgCost: purchasePrice, sellingPrice },
            create: {
              organizationId: orgId,
              storeId: dto.storeId,
              productId: created.id,
              sellingPrice,
              availableQty,
              avgCost: purchasePrice,
            },
          });
          await tx.inventoryBatch.create({
            data: {
              organizationId: orgId,
              storeId: dto.storeId,
              productId: created.id,
              batchCode: `INIT-${created.sku}`,
              qtyReceived: availableQty,
              qtyLeft: availableQty,
              unitCost: purchasePrice,
            },
          });
        }

        return created;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(
          `A product with SKU "${normalizedSku}" already exists in this business.`,
        );
      }
      throw err;
    }

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'PRODUCT_CREATED',
      entityType: 'Product',
      entityId: product.id,
      afterJson: { name: product.name, sku: product.sku, sellingPrice, purchasePrice },
    });

    return this.sanitizeProductForRole(product, user.tenantRole);
  }

  async updateProduct(user: RequestUser, id: string, dto: Record<string, any>) {
    const orgId = this.ensureOrg(user);
    const existing = await this.prisma.product.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Product not found');
    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.assignedBusinessId &&
      existing.businessId !== user.assignedBusinessId
    ) {
      throw new ForbiddenException('You can only update products in your assigned business');
    }
    if (
      (dto.purchasePrice !== undefined &&
        (!Number.isFinite(Number(dto.purchasePrice)) || Number(dto.purchasePrice) < 0)) ||
      (dto.sellingPrice !== undefined &&
        (!Number.isFinite(Number(dto.sellingPrice)) || Number(dto.sellingPrice) < 0))
    ) {
      throw new BadRequestException('Purchase and selling prices cannot be negative');
    }
    if (
      dto.availableQty !== undefined &&
      (!Number.isFinite(Number(dto.availableQty)) || Number(dto.availableQty) < 0)
    ) {
      throw new BadRequestException('Stock quantity cannot be negative');
    }

    let nextBarcode = existing.barcode;
    if (dto.barcode !== undefined) {
      nextBarcode = this.normalizeBarcode(dto.barcode);
      if (nextBarcode) {
        const dupBarcode = await this.findDuplicateBarcodeProduct(
          orgId,
          existing.businessId,
          nextBarcode,
          existing.storeId,
          existing.id,
        );
        if (dupBarcode) {
          throw new ConflictException({
            code: 'DUPLICATE_BARCODE',
            message: `Barcode "${nextBarcode}" already belongs to "${dupBarcode.name}" (SKU: ${dupBarcode.sku}).`,
            existingProduct: this.sanitizeProductForRole(dupBarcode, user.tenantRole),
          });
        }
      }
    }

    let nextCategoryId = existing.categoryId;
    if (dto.categoryName !== undefined) {
      const catTrim = String(dto.categoryName || '').trim();
      if (catTrim) {
        const cat = await this.prisma.category.upsert({
          where: { businessId_name: { businessId: existing.businessId, name: catTrim } },
          update: {},
          create: {
            organizationId: orgId,
            businessId: existing.businessId,
            name: catTrim,
          },
        });
        nextCategoryId = cat.id;
      } else {
        nextCategoryId = null;
      }
    }

    const nextPurchasePrice =
      dto.purchasePrice !== undefined
        ? fromPaise(toPaise(dto.purchasePrice))
        : existing.purchasePrice;
    const nextSellingPrice =
      dto.sellingPrice !== undefined
        ? fromPaise(toPaise(dto.sellingPrice))
        : existing.sellingPrice;
    const nextAvgCost =
      dto.purchasePrice !== undefined && Number(existing.avgCost) === 0
        ? nextPurchasePrice
        : existing.avgCost;
    const nextAvailableQty =
      dto.availableQty !== undefined
        ? Math.max(0, Math.floor(Number(dto.availableQty)))
        : existing.availableQty;
    const targetStoreId = dto.storeId ? String(dto.storeId).trim() : existing.storeId || undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.product.update({
        where: { id },
        data: {
          name: dto.name !== undefined ? String(dto.name).trim() : existing.name,
          barcode: nextBarcode,
          categoryId: nextCategoryId,
          description: dto.description !== undefined ? dto.description : existing.description,
          imageUrl:
            dto.imageUrl !== undefined ? this.sanitizeImageUrl(dto.imageUrl) : existing.imageUrl,
          purchasePrice: nextPurchasePrice,
          sellingPrice: nextSellingPrice,
          avgCost: nextAvgCost,
          availableQty: nextAvailableQty,
          taxRate: dto.taxRate !== undefined ? Number(dto.taxRate) : existing.taxRate,
          minStockLevel:
            dto.minStockLevel !== undefined ? Number(dto.minStockLevel) : existing.minStockLevel,
          safetyStock:
            dto.safetyStock !== undefined ? Number(dto.safetyStock) : existing.safetyStock,
          status: dto.status ?? existing.status,
        },
        include: { category: true, supplier: true, store: true },
      });

      if (targetStoreId) {
        const storeExists = await tx.store.findFirst({
          where: { id: targetStoreId, organizationId: orgId, deletedAt: null },
          select: { id: true },
        });
        if (storeExists) {
          const prevStorePrice = await tx.storeProductPrice.findUnique({
            where: { storeId_productId: { storeId: targetStoreId, productId: id } },
          });
          const prevQty = prevStorePrice ? prevStorePrice.availableQty : existing.availableQty;

          await tx.storeProductPrice.upsert({
            where: { storeId_productId: { storeId: targetStoreId, productId: id } },
            update: {
              sellingPrice: nextSellingPrice,
              avgCost: nextAvgCost,
              ...(dto.availableQty !== undefined ? { availableQty: nextAvailableQty } : {}),
            },
            create: {
              organizationId: orgId,
              storeId: targetStoreId,
              productId: id,
              sellingPrice: nextSellingPrice,
              avgCost: nextAvgCost,
              availableQty: nextAvailableQty,
            },
          });

          if (dto.availableQty !== undefined) {
            const qtyDelta = nextAvailableQty - prevQty;
            if (qtyDelta !== 0) {
              await tx.inventoryMovement.create({
                data: {
                  organizationId: orgId,
                  storeId: targetStoreId,
                  productId: id,
                  type: MovementType.ADJUSTMENT,
                  qtyDelta,
                  unitCost: nextAvgCost,
                  notes: 'Stock updated from Products Catalog editor',
                },
              });
            }
          }
        }
      }

      return saved;
    });

    if (
      dto.purchasePrice !== undefined ||
      dto.sellingPrice !== undefined ||
      dto.availableQty !== undefined
    ) {
      await this.auditService.log({
        organizationId: orgId,
        actorId: user.id,
        actorRole: user.tenantRole || user.globalRole,
        action:
          dto.availableQty !== undefined && dto.availableQty !== existing.availableQty
            ? 'PRODUCT_STOCK_AND_PRICE_UPDATED'
            : 'PRODUCT_PRICE_UPDATED',
        entityType: 'Product',
        entityId: id,
        beforeJson: {
          purchasePrice: existing.purchasePrice,
          sellingPrice: existing.sellingPrice,
          availableQty: existing.availableQty,
        },
        afterJson: {
          purchasePrice: updated.purchasePrice,
          sellingPrice: updated.sellingPrice,
          availableQty: updated.availableQty,
        },
      });
    }

    return this.sanitizeProductForRole(updated, user.tenantRole);
  }

  async setStorePrice(
    user: RequestUser,
    productId: string,
    storeId: string,
    sellingPrice: number,
  ) {
    const orgId = this.ensureOrg(user);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, organizationId: orgId, deletedAt: null },
    });
    if (!product) throw new NotFoundException('Product not found');

    const store = await this.prisma.store.findFirst({
      where: { id: storeId, organizationId: orgId, deletedAt: null },
    });
    if (!store) throw new NotFoundException('Store not found');

    if (
      user.tenantRole === TenantRole.STORE_MANAGER &&
      user.assignedStoreId &&
      user.assignedStoreId !== store.id
    ) {
      throw new ForbiddenException('Store managers can only update prices for their assigned store');
    }

    return this.prisma.storeProductPrice.upsert({
      where: { storeId_productId: { storeId, productId } },
      update: { sellingPrice: fromPaise(toPaise(sellingPrice)) },
      create: {
        organizationId: orgId,
        storeId,
        productId,
        sellingPrice: fromPaise(toPaise(sellingPrice)),
        availableQty: 0,
        avgCost: product.avgCost,
      },
    });
  }

  async deleteProduct(user: RequestUser, id: string) {
    const orgId = this.ensureOrg(user);
    const existing = await this.prisma.product.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Product not found');
    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.assignedBusinessId &&
      existing.businessId !== user.assignedBusinessId
    ) {
      throw new ForbiddenException('You can only archive products in your assigned business');
    }

    await this.prisma.product.update({
      where: { id },
      data: { status: 'ARCHIVED', deletedAt: new Date() },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'PRODUCT_ARCHIVED',
      entityType: 'Product',
      entityId: id,
    });

    return { message: 'Product archived successfully' };
  }

  private normalizeCsvHeader(header: string): string {
    return String(header || '')
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');
  }

  private getCsvCell(row: Record<string, string>, aliases: string[]): string {
    for (const [rawKey, val] of Object.entries(row)) {
      const canonical = this.normalizeCsvHeader(rawKey);
      if (aliases.includes(canonical)) {
        return String(val ?? '').trim();
      }
    }
    return '';
  }

  private parseCsvNumber(raw: string, fieldLabel: string): number {
    const cleaned = raw.replace(/[₹$,%\s]/g, '').replace(/,/g, '').trim();
    if (!cleaned) return NaN;
    const num = Number(cleaned);
    if (!Number.isFinite(num)) {
      throw new BadRequestException(`${fieldLabel} "${raw}" is not a valid number`);
    }
    return num;
  }

  async importCsv(user: RequestUser, csvContent: string, businessId?: string, storeId?: string) {
    const orgId = this.ensureOrg(user);
    const cleanedCsv = String(csvContent || '').replace(/^\uFEFF/, '').trim();
    if (!cleanedCsv) {
      throw new BadRequestException('CSV file is empty');
    }

    let targetBizId = businessId?.trim() || undefined;
    if (targetBizId) {
      const bizCheck = await this.prisma.business.findFirst({
        where: { id: targetBizId, organizationId: orgId, deletedAt: null },
      });
      if (!bizCheck) throw new NotFoundException('Business not found');
    } else {
      if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
        targetBizId = user.assignedBusinessId;
      } else {
        const biz = await this.prisma.business.findFirst({
          where: { organizationId: orgId, deletedAt: null },
          orderBy: { createdAt: 'asc' },
        });
        if (!biz) throw new BadRequestException('Create a business first');
        targetBizId = biz.id;
      }
    }

    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.assignedBusinessId &&
      targetBizId !== user.assignedBusinessId
    ) {
      throw new ForbiddenException('You can only import products into your assigned business');
    }

    let targetStoreId = storeId?.trim() || undefined;
    if (!targetStoreId && user.assignedStoreId) {
      targetStoreId = user.assignedStoreId;
    }
    if (targetStoreId) {
      const storeCheck = await this.prisma.store.findFirst({
        where: {
          id: targetStoreId,
          organizationId: orgId,
          businessId: targetBizId,
          deletedAt: null,
        },
      });
      if (!storeCheck) {
        throw new NotFoundException('Selected store was not found in this business');
      }
      if (
        user.tenantRole === TenantRole.STORE_MANAGER &&
        user.assignedStoreId &&
        user.assignedStoreId !== targetStoreId
      ) {
        throw new ForbiddenException('Store managers can only import products for their assigned store');
      }
    }

    let rows: Array<Record<string, string>>;
    try {
      rows = parse(cleanedCsv, {
        bom: true,
        columns: (headers: string[]) =>
          headers.map((h, idx) => String(h || '').replace(/^\uFEFF/, '').trim() || `__col_${idx}`),
        skip_empty_lines: true,
        skip_records_with_empty_values: true,
        trim: true,
        relax_column_count: true,
      }) as Array<Record<string, string>>;
    } catch (e: any) {
      throw new BadRequestException(`Invalid CSV format: ${e?.message || 'unable to parse CSV'}`);
    }

    if (!rows || rows.length === 0) {
      throw new BadRequestException('CSV file contains no product data rows');
    }

    const imported: any[] = [];
    const errors: Array<{ row: number; sku?: string; name?: string; reason: string }> = [];
    const seenSkus = new Set<string>();

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const rowNum = i + 2; // 1-indexed including CSV header row

      const name = this.getCsvCell(row, ['productname', 'name', 'title', 'itemname', 'product']);
      const rawSku = this.getCsvCell(row, ['sku', 'skucode', 'itemcode', 'code']);
      const barcode = this.getCsvCell(row, ['barcode', 'bar', 'ean', 'upc']);
      const categoryName = this.getCsvCell(row, ['category', 'categoryname', 'dept', 'department']);
      const rawPurchaseCost = this.getCsvCell(row, [
        'purchasecost',
        'purchaseprice',
        'cost',
        'costprice',
        'buyingprice',
        'avgcost',
      ]);
      const rawSellingPrice = this.getCsvCell(row, [
        'sellingprice',
        'saleprice',
        'price',
        'mrp',
        'rate',
      ]);
      const rawTaxRate = this.getCsvCell(row, [
        'taxpercent',
        'taxpercentage',
        'taxrate',
        'tax',
        'gst',
        'gstpercent',
        'gstpercentage',
      ]);
      const rawQty = this.getCsvCell(row, [
        'initialstock',
        'stock',
        'quantity',
        'qty',
        'availableqty',
        'openingstock',
      ]);
      const rawMinStock = this.getCsvCell(row, [
        'minstockalert',
        'minstock',
        'minstocklevel',
        'reorderlevel',
      ]);

      try {
        if (!name) {
          throw new BadRequestException('Product Name is required');
        }
        if (!rawSku) {
          throw new BadRequestException('SKU is required');
        }
        const normalizedSku = rawSku.toUpperCase();
        if (seenSkus.has(normalizedSku)) {
          throw new ConflictException(`Duplicate SKU "${normalizedSku}" within CSV file`);
        }
        if (!rawSellingPrice) {
          throw new BadRequestException('Selling Price is required');
        }

        const sellingPrice = this.parseCsvNumber(rawSellingPrice, 'Selling Price');
        if (sellingPrice < 0) {
          throw new BadRequestException('Selling Price cannot be negative');
        }

        const purchasePrice = rawPurchaseCost
          ? this.parseCsvNumber(rawPurchaseCost, 'Purchase Cost')
          : 0;
        if (purchasePrice < 0) {
          throw new BadRequestException('Purchase Cost cannot be negative');
        }

        const taxRate = rawTaxRate ? this.parseCsvNumber(rawTaxRate, 'Tax %') : 0;
        if (taxRate < 0 || taxRate > 100) {
          throw new BadRequestException('Tax % must be between 0 and 100');
        }

        const availableQty = rawQty ? this.parseCsvNumber(rawQty, 'Initial Stock') : 0;
        if (availableQty < 0) {
          throw new BadRequestException('Initial Stock cannot be negative');
        }

        const minStockLevel = rawMinStock
          ? this.parseCsvNumber(rawMinStock, 'Min Stock Alert')
          : 5;
        if (minStockLevel < 0) {
          throw new BadRequestException('Min Stock Alert cannot be negative');
        }

        const prod = await this.createProduct(user, {
          businessId: targetBizId,
          storeId: targetStoreId,
          name,
          sku: normalizedSku,
          barcode: barcode || undefined,
          categoryName: categoryName || undefined,
          purchasePrice,
          sellingPrice,
          taxRate,
          availableQty: Math.floor(availableQty),
          minStockLevel: Math.floor(minStockLevel),
        });
        seenSkus.add(normalizedSku);
        imported.push(prod);
      } catch (err: any) {
        errors.push({
          row: rowNum,
          sku: rawSku || undefined,
          name: name || undefined,
          reason: err?.message || 'Invalid product row',
        });
      }
    }

    return {
      importedCount: imported.length,
      failedCount: errors.length,
      totalRows: rows.length,
      products: imported,
      errors,
    };
  }

  async exportCsv(user: RequestUser, businessId?: string) {
    const orgId = this.ensureOrg(user);
    const where: any = { organizationId: orgId, deletedAt: null };
    if (businessId) where.businessId = businessId;

    const products = await this.prisma.product.findMany({
      where,
      include: { category: true },
      orderBy: { name: 'asc' },
    });

    const hideCost = user.tenantRole === TenantRole.STAFF;
    const header = hideCost
      ? 'name,sku,barcode,category,selling_price,tax_rate,available_qty'
      : 'name,sku,barcode,category,purchase_price,selling_price,tax_rate,available_qty';

    const lines = products.map((p) => {
      const cols = hideCost
        ? [
            escapeCsvCell(p.name),
            escapeCsvCell(p.sku),
            escapeCsvCell(p.barcode || ''),
            escapeCsvCell(p.category?.name || ''),
            p.sellingPrice.toString(),
            p.taxRate.toString(),
            p.availableQty.toString(),
          ]
        : [
            escapeCsvCell(p.name),
            escapeCsvCell(p.sku),
            escapeCsvCell(p.barcode || ''),
            escapeCsvCell(p.category?.name || ''),
            p.purchasePrice.toString(),
            p.sellingPrice.toString(),
            p.taxRate.toString(),
            p.availableQty.toString(),
          ];
      return cols.join(',');
    });

    return [header, ...lines].join('\n');
  }

  async listCategories(user: RequestUser, businessId?: string) {
    const orgId = this.ensureOrg(user);
    const where: any = { organizationId: orgId };
    if (businessId) where.businessId = businessId;
    return this.prisma.category.findMany({ where, orderBy: { name: 'asc' } });
  }
}
