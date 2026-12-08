import { BadRequestException, ConflictException } from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import { ProductsService } from './products.service';

describe('ProductsService CSV Import Unit Tests', () => {
  const ownerUser: any = {
    id: 'user-1',
    organizationId: 'org-1',
    tenantRole: TenantRole.BUSINESS_OWNER,
    globalRole: 'USER',
  };

  function buildService() {
    const createdProducts: any[] = [];
    const seenSkus = new Set<string>();
    const mockPrisma: any = {
      business: {
        findFirst: jest.fn().mockResolvedValue({ id: 'biz-1', organizationId: 'org-1' }),
      },
      store: {
        findFirst: jest.fn().mockResolvedValue({ id: 'store-1', organizationId: 'org-1', businessId: 'biz-1' }),
      },
      category: {
        upsert: jest.fn().mockImplementation(async ({ create }: any) => ({
          id: `cat-${create.name}`,
          name: create.name,
        })),
      },
      product: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) =>
          seenSkus.has(where.sku) ? { id: 'existing', deletedAt: null } : null,
        ),
        create: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation(async (fn: any) => {
        const tx = {
          product: {
            create: jest.fn().mockImplementation(async ({ data }: any) => {
              seenSkus.add(data.sku);
              const row = { id: `prod-${createdProducts.length + 1}`, ...data };
              createdProducts.push(row);
              return row;
            }),
          },
          storeProductPrice: { upsert: jest.fn().mockResolvedValue({}) },
          inventoryBatch: { create: jest.fn().mockResolvedValue({}) },
        };
        return fn(tx);
      }),
    };
    const mockAudit: any = { log: jest.fn().mockResolvedValue(undefined) };
    return { service: new ProductsService(mockPrisma, mockAudit), createdProducts };
  }

  it('imports CSV with UTF-8 BOM, human-readable headers, quoted commas, currency symbols, and empty optionals', async () => {
    const { service, createdProducts } = buildService();
    const csv =
      '\uFEFFProduct Name,SKU,Barcode,Category,Purchase Cost,Selling Price,Tax %,Initial Stock,Min Stock Alert\r\n' +
      '"Basmati Rice, 5kg Pack",csv-501,890111,Grocery,₹380,₹490,5%,25,5\r\n' +
      'Mustard Oil 1L,CSV-502,,,140,185,5,40,\r\n' +
      'Sugar 1kg,CSV-503,890333,Grocery,38,46,0,60,10\r\n' +
      'Atta 10kg,CSV-504,,Grains,310,390,5,15,4\r\n' +
      '"Masala Chai, Premium",CSV-505,890555,Beverages,190,260,12,30,6\r\n';

    const res = await service.importCsv(ownerUser, csv, 'biz-1', 'store-1');
    expect(res.importedCount).toBe(5);
    expect(res.failedCount).toBe(0);
    expect(res.errors).toEqual([]);
    expect(createdProducts).toHaveLength(5);
    expect(createdProducts[0]).toMatchObject({
      name: 'Basmati Rice, 5kg Pack',
      sku: 'CSV-501',
      purchasePrice: 380,
      sellingPrice: 490,
      taxRate: 5,
      availableQty: 25,
      minStockLevel: 5,
      businessId: 'biz-1',
      storeId: 'store-1',
    });
    expect(createdProducts[1]).toMatchObject({
      name: 'Mustard Oil 1L',
      sku: 'CSV-502',
      barcode: null,
      categoryId: null,
      sellingPrice: 185,
      availableQty: 40,
      minStockLevel: 5,
    });
  });

  it('maps snake_case aliases (purchase_cost, selling_price, tax_percent, quantity, min_stock_alert) and reports duplicate/invalid rows cleanly', async () => {
    const { service } = buildService();
    const csv = [
      'name,sku,purchase_cost,selling_price,tax_percent,quantity,min_stock_alert',
      'Good Item,DUP-1,100,150,18,12,3',
      'Duplicate Inside CSV,dup-1,100,150,18,5,2',
      ',MISSING-NAME,50,80,5,10,2',
      'Bad Price,BAD-PRICE,50,not-a-number,5,10,2',
    ].join('\n');

    const res = await service.importCsv(ownerUser, csv, 'biz-1', 'store-1');
    expect(res.importedCount).toBe(1);
    expect(res.failedCount).toBe(3);
    expect(res.errors).toHaveLength(3);
    expect(res.errors[0].reason).toContain('Duplicate SKU');
    expect(res.errors[1].reason).toContain('Product Name is required');
    expect(res.errors[2].reason).toContain('not a valid number');
  });

  it('rejects empty CSV files cleanly', async () => {
    const { service } = buildService();
    await expect(service.importCsv(ownerUser, '   \n  ', 'biz-1')).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('ProductsService Barcode Lookup & Duplicate Protection', () => {
  const ownerUser: any = {
    id: 'user-1',
    organizationId: 'org-1',
    tenantRole: TenantRole.BUSINESS_OWNER,
    globalRole: 'USER',
  };

  function buildBarcodeService() {
    const rows = [
      {
        id: 'prod-a',
        organizationId: 'org-1',
        businessId: 'biz-1',
        storeId: 'store-1',
        name: 'Zero Barcode Tea',
        sku: 'TEA-01',
        barcode: '0089012345',
        sellingPrice: 150,
        availableQty: 12,
        deletedAt: null,
        category: { id: 'cat-1', name: 'Beverages' },
        storePrices: [
          {
            storeId: 'store-1',
            sellingPrice: 165,
            availableQty: 9,
          },
        ],
      },
    ];

    const mockPrisma: any = {
      business: {
        findFirst: jest.fn().mockResolvedValue({ id: 'biz-1', organizationId: 'org-1' }),
      },
      store: {
        findFirst: jest.fn().mockResolvedValue({ id: 'store-1', organizationId: 'org-1', businessId: 'biz-1' }),
      },
      product: {
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          return rows.filter((r) => {
            if (where.id && r.id !== where.id) return false;
            if (where.barcode && r.barcode !== where.barcode) return false;
            if (where.sku && r.sku !== where.sku) return false;
            if (where.NOT?.id && r.id === where.NOT.id) return false;
            if (where.deletedAt === null && r.deletedAt !== null) return false;
            return true;
          });
        }),
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          return (
            rows.find((r) => {
              if (where.id && r.id !== where.id) return false;
              if (where.barcode && r.barcode !== where.barcode) return false;
              if (where.sku && r.sku !== where.sku) return false;
              if (where.NOT?.id && r.id === where.NOT.id) return false;
              if (where.deletedAt === null && r.deletedAt !== null) return false;
              return true;
            }) || null
          );
        }),
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => rows.find((r) => r.id === where.id) || null),
      },
    };
    const mockAudit: any = { log: jest.fn().mockResolvedValue(undefined) };
    return { service: new ProductsService(mockPrisma, mockAudit) };
  }

  it('lookupByBarcode preserves leading zeros and resolves store-specific stock and selling price', async () => {
    const { service } = buildBarcodeService();
    const res = await service.lookupByBarcode(ownerUser, {
      barcode: ' 0089012345 ',
      businessId: 'biz-1',
      storeId: 'store-1',
    });
    expect(res.found).toBe(true);
    expect(res.barcode).toBe('0089012345');
    expect(res.effectiveSellingPrice).toBe(165);
    expect(res.effectiveStock).toBe(9);
    expect(res.product?.id).toBe('prod-a');
  });

  it('lookupByBarcode returns found=false for unknown barcodes', async () => {
    const { service } = buildBarcodeService();
    const res = await service.lookupByBarcode(ownerUser, {
      barcode: '999999999',
      businessId: 'biz-1',
      storeId: 'store-1',
    });
    expect(res).toEqual({
      found: false,
      barcode: '999999999',
      product: null,
    });
  });

  it('throws ConflictException when creating a product with a duplicate barcode in the same business', async () => {
    const { service } = buildBarcodeService();
    await expect(
      service.createProduct(ownerUser, {
        businessId: 'biz-1',
        storeId: 'store-1',
        name: 'Duplicate Tea',
        sku: 'TEA-02',
        barcode: '0089012345',
        purchasePrice: 90,
        sellingPrice: 140,
      }),
    ).rejects.toThrow(ConflictException);
  });
});
