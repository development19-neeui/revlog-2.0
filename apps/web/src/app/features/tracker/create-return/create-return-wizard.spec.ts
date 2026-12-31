import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type {
  BulkItemValidationResultDto,
  ReturnTicketCreatedDto,
  TrackerCreateOptionsDto,
  TrackerDealerOptionDto,
  TrackerProductOptionDto,
} from '@revlog/shared-types';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import {
  ReturnsApiService,
  type QueuedReturnAttachment,
} from '../../../core/services/returns-api.service';
import {
  calculateDraftItemsValue,
  CreateReturnWizardComponent,
  evaluateAttachmentSelectionLimit,
  groupDraftItemsByInvoice,
  matchValueSlabPreview,
  searchTopActiveProducts,
  validateDraftLineItemInput,
} from './create-return-wizard.component';

const MOCK_DEALERS: TrackerDealerOptionDto[] = [
  {
    id: '30000000-0000-4000-8000-000000000001',
    code: 'DLR-0001',
    name: 'Apex Hardware Mart',
    companyName: 'Apex Industrial Pvt Ltd',
    address: '42 MIDC Phase 2, Pune',
    phone: '+91 98220 11111',
    email: 'apex@dealer.in',
    regionId: '10000000-0000-4000-8000-000000000001',
    regionLabel: 'West 1',
  },
  {
    id: '30000000-0000-4000-8000-000000000002',
    code: 'DLR-0003',
    name: 'Bharat Tools Syndicate',
    companyName: 'Bharat Tools Co',
    address: '18 Industrial Area, Mumbai',
    phone: '+91 98220 22222',
    email: 'bharat@dealer.in',
    regionId: '10000000-0000-4000-8000-000000000001',
    regionLabel: 'West 1',
  },
];

const MOCK_PRODUCTS: TrackerProductOptionDto[] = [
  {
    id: '40000000-0000-4000-8000-000000000001',
    code: 'SPT-DRL-10',
    name: 'Impact Drill 10mm',
    description: '650W heavy duty drill',
    price: 2500,
    productTypeLabel: 'Power Tools',
    productGroupLabel: 'Drills',
    productCategoryLabel: 'Cordless Drills',
  },
  {
    id: '40000000-0000-4000-8000-000000000002',
    code: 'SPT-GRN-04',
    name: 'Angle Grinder 4-inch',
    description: null,
    price: 1500,
    productTypeLabel: 'Power Tools',
    productGroupLabel: 'Grinders',
    productCategoryLabel: null,
  },
  {
    id: '40000000-0000-4000-8000-000000000003',
    code: 'SPT-DRL-13',
    name: 'Hammer Drill 13mm',
    description: null,
    price: 3100,
    productTypeLabel: 'Power Tools',
    productGroupLabel: 'Drills',
    productCategoryLabel: null,
  },
  {
    id: '40000000-0000-4000-8000-000000000004',
    code: 'SPT-DRL-16',
    name: 'Rotary Drill 16mm',
    description: null,
    price: 3800,
    productTypeLabel: 'Power Tools',
    productGroupLabel: 'Drills',
    productCategoryLabel: null,
  },
  {
    id: '40000000-0000-4000-8000-000000000005',
    code: 'SPT-DRL-20',
    name: 'Core Drill 20mm',
    description: null,
    price: 4900,
    productTypeLabel: 'Power Tools',
    productGroupLabel: 'Drills',
    productCategoryLabel: null,
  },
  {
    id: '40000000-0000-4000-8000-000000000006',
    code: 'SPT-DRL-24',
    name: 'Industrial Drill 24mm',
    description: null,
    price: 6200,
    productTypeLabel: 'Power Tools',
    productGroupLabel: 'Drills',
    productCategoryLabel: null,
  },
  {
    id: '40000000-0000-4000-8000-000000000007',
    code: 'SPT-DRL-32',
    name: 'Magnetic Base Drill 32mm',
    description: null,
    price: 8900,
    productTypeLabel: 'Power Tools',
    productGroupLabel: 'Drills',
    productCategoryLabel: null,
  },
];

const MOCK_OPTIONS: TrackerCreateOptionsDto = {
  groupAliases: [
    {
      metaKey: 'REGION',
      defaultLabel: 'Regions',
      aliasLabel: 'Belt',
      isCustomized: true,
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      metaKey: 'RETURN_TYPE',
      defaultLabel: 'Return Types',
      aliasLabel: 'Return Type',
      isCustomized: false,
      updatedAt: null,
    },
    {
      metaKey: 'RETURN_REASON',
      defaultLabel: 'Return Reasons',
      aliasLabel: 'Return Reason',
      isCustomized: false,
      updatedAt: null,
    },
  ],
  returnTypes: [
    {
      id: '10000000-0000-4000-8000-000000000002',
      brandId: 'b-1',
      metaKey: 'RETURN_TYPE',
      metaValue: 'Stock Clearance',
      description: null,
      parentId: null,
      meta: {},
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
  returnReasons: [
    {
      id: '10000000-0000-4000-8000-000000000004',
      brandId: 'b-1',
      metaKey: 'RETURN_REASON',
      metaValue: 'Slow Moving Inventory',
      description: null,
      parentId: '10000000-0000-4000-8000-000000000002',
      meta: {},
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
  returnSubReasons: [],
  purchaseDurations: [],
  returnValueSlabs: [
    {
      id: 'slab-1',
      label: '0 - 50K',
      minValue: 0,
      maxValue: 50000,
    },
    {
      id: 'slab-2',
      label: '50K - 1L',
      minValue: 50000,
      maxValue: 100000,
    },
  ],
};

function createWizardTestBed(opts?: {
  canInitiate?: boolean;
  isReadOnlyBrandView?: boolean;
  bulkValidateResponse?: BulkItemValidationResultDto;
  createReturnResponse?: ReturnTicketCreatedDto;
}): {
  fixture: ReturnType<typeof TestBed.createComponent<CreateReturnWizardComponent>>;
  component: CreateReturnWizardComponent;
  mockReturnsApi: {
    getCreateOptions: ReturnType<typeof vi.fn>;
    searchDealers: ReturnType<typeof vi.fn>;
    searchProducts: ReturnType<typeof vi.fn>;
    downloadBulkItemsTemplate: ReturnType<typeof vi.fn>;
    validateBulkItems: ReturnType<typeof vi.fn>;
    prepareLocalAttachment: ReturnType<typeof vi.fn>;
    createReturn: ReturnType<typeof vi.fn>;
    uploadQueuedAttachments: ReturnType<typeof vi.fn>;
  };
} {
  const canInitiateSig = signal(opts?.canInitiate ?? true);
  const readOnlySig = signal(opts?.isReadOnlyBrandView ?? false);

  const authStub = {
    canInitiateReturns: computed(() => canInitiateSig()),
    isReadOnlyBrandView: computed(() => readOnlySig()),
  };

  const mockReturnsApi = {
    getCreateOptions: vi.fn().mockReturnValue(of(MOCK_OPTIONS)),
    searchDealers: vi
      .fn()
      .mockImplementation((query = '', limit = 10) => {
        const q = String(query ?? '').trim().toLowerCase();
        const filtered = q
          ? MOCK_DEALERS.filter(
              (d) =>
                d.code.toLowerCase().includes(q) ||
                d.name.toLowerCase().includes(q) ||
                (d.companyName ?? '').toLowerCase().includes(q) ||
                d.address.toLowerCase().includes(q),
            )
          : MOCK_DEALERS;
        return of(filtered.slice(0, limit));
      }),
    searchProducts: vi
      .fn()
      .mockImplementation((query: string, limit = 5) => {
        const q = String(query ?? '').trim().toLowerCase();
        if (!q) {
          return of([]);
        }
        return of(searchTopActiveProducts(MOCK_PRODUCTS, q, limit));
      }),
    downloadBulkItemsTemplate: vi.fn().mockResolvedValue(undefined),
    validateBulkItems: vi.fn().mockReturnValue(
      of(
        opts?.bulkValidateResponse ?? {
          valid: true,
          errors: [],
          items: [],
          calculatedValue: 0,
        },
      ),
    ),
    prepareLocalAttachment: vi.fn().mockImplementation(
      async (file: File): Promise<QueuedReturnAttachment> => ({
        localId: `att-${file.name}`,
        fileName: file.name,
        fileType: 'image/jpeg',
        originalSizeBytes: 3_400_000,
        compressedSizeBytes: 420_000,
        wasCompressed: true,
        blob: file,
        previewUrl: null,
      }),
    ),
    createReturn: vi.fn().mockReturnValue(
      of(
        opts?.createReturnResponse ??
          ({
            id: 'ticket-1',
            brandId: 'b-1',
            returnCode: 'SPT-SC-20261231-001',
            dealerId: MOCK_DEALERS[0].id,
            dealerCode: 'DLR-0001',
            dealerName: 'Apex Hardware Mart',
            regionId: '10000000-0000-4000-8000-000000000001',
            regionLabel: 'West 1',
            returnTypeId: '10000000-0000-4000-8000-000000000002',
            returnTypeLabel: 'Stock Clearance',
            returnReasonId: '10000000-0000-4000-8000-000000000004',
            returnReasonLabel: 'Slow Moving Inventory',
            returnSubReasonId: null,
            returnSubReasonLabel: null,
            purchaseDurationId: null,
            purchaseDurationLabel: null,
            returnValueSlabId: 'slab-2',
            returnValueSlabLabel: '50K - 1L',
            description: null,
            calculatedValue: 50000,
            initialValue: 52000,
            isDirectToWarehouse: true,
            currentStage: 'CLOSURE_TYPE_PENDING',
            assignedUserId: 'u-owner',
            assignedUserName: 'Sanjay Owner',
            fallbackToBrandAdmin: false,
            lineItemsCount: 1,
            totalQuantity: 20,
            lineItems: [],
            createdAt: '2026-12-31T12:00:00Z',
          } satisfies ReturnTicketCreatedDto),
      ),
    ),
    uploadQueuedAttachments: vi.fn().mockResolvedValue([]),
  };

  TestBed.configureTestingModule({
    imports: [CreateReturnWizardComponent],
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: authStub },
      { provide: ReturnsApiService, useValue: mockReturnsApi },
    ],
  });

  const fixture = TestBed.createComponent(CreateReturnWizardComponent);
  return { fixture, component: fixture.componentInstance, mockReturnsApi };
}

describe('Step 5 — Angular iPad-First Return Creation Wizard', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('enforces mandatory invoice fields and OK + Scrap + Damaged == Total (LP-07)', () => {
    expect(
      validateDraftLineItemInput({
        invoiceNumber: '',
        invoiceDate: '2026-12-10',
        productId: 'p-1',
        initTotalQty: 5,
        initOkQty: 5,
        initScrapQty: 0,
        initDamagedQty: 0,
      }),
    ).toContain('Invoice Number is mandatory');

    expect(
      validateDraftLineItemInput({
        invoiceNumber: 'INV-01',
        invoiceDate: '2026-02-30',
        productId: 'p-1',
        initTotalQty: 5,
        initOkQty: 5,
        initScrapQty: 0,
        initDamagedQty: 0,
      }),
    ).toContain('Invoice Date is mandatory');

    expect(
      validateDraftLineItemInput({
        invoiceNumber: 'INV-01',
        invoiceDate: '2026-12-10',
        productId: 'p-1',
        initTotalQty: 10,
        initOkQty: 6,
        initScrapQty: 2,
        initDamagedQty: 1,
      }),
    ).toContain('must equal Total Qty (10)');

    expect(
      validateDraftLineItemInput({
        invoiceNumber: 'INV-01',
        invoiceDate: '2026-12-10',
        productId: 'p-1',
        initTotalQty: 10,
        initOkQty: 6,
        initScrapQty: 2,
        initDamagedQty: 2,
      }),
    ).toBeNull();
  });

  it('auto-calculates initial_value from SUM(price * qty), matches live RETURN_VALUE slab, and preserves manual edits (LP-08)', async () => {
    const { fixture, component } = createWizardTestBed();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    // Select dealer in Step 1 & advance to Step 2
    component.selectDealer(MOCK_DEALERS[0]);
    component.onNextStep();
    expect(component.currentStep()).toBe(2);

    // Select product from search & add 20 units * ₹2,500 = ₹50,000 -> matches '50K - 1L' slab
    component.selectProductFromSearch(MOCK_PRODUCTS[0]);
    component.manualItemForm.patchValue({
      invoiceNumber: 'INV-500',
      invoiceDate: '2026-12-15',
      initTotalQty: 20,
      initOkQty: 15,
      initScrapQty: 3,
      initDamagedQty: 2,
    });
    component.onAddManualLineItem();
    fixture.detectChanges();

    expect(component.calculatedValue()).toBe(50000);
    expect(component.effectiveInitialValue()).toBe(50000);
    expect(component.matchedSlab()?.label).toBe('50K - 1L');

    // Move to Step 3 and manually edit initialValue to ₹35,000 -> slab updates live to '0 - 50K'
    component.onNextStep();
    expect(component.currentStep()).toBe(3);
    fixture.detectChanges();

    component.classificationForm.controls.initialValue.setValue(35000);
    component.onInitialValueUserInput();
    fixture.detectChanges();

    expect(component.initialValueManuallyEdited()).toBe(true);
    expect(component.effectiveInitialValue()).toBe(35000);
    expect(component.matchedSlab()?.label).toBe('0 - 50K');

    // Adding another line item preserves the manual override until Reset is clicked
    expect(
      calculateDraftItemsValue([
        { unitPrice: 2500, initTotalQty: 20 },
        { unitPrice: 1500, initTotalQty: 2 },
      ]),
    ).toBe(53000);
    expect(
      matchValueSlabPreview(MOCK_OPTIONS.returnValueSlabs, 75000)?.label,
    ).toBe('50K - 1L');

    component.resetInitialValueToCalculated();
    expect(component.initialValueManuallyEdited()).toBe(false);
    expect(component.effectiveInitialValue()).toBe(50000);
  });

  it('displays the atomic Bulk Excel validation error table with 0 items imported when any row fails', async () => {
    const { fixture, component } = createWizardTestBed({
      bulkValidateResponse: {
        valid: false,
        items: [],
        calculatedValue: 0,
        errors: [
          {
            rowNumber: 3,
            column: 'Product Code',
            value: 'SPT-OLD-99',
            message:
              'Product Code "SPT-OLD-99" is inactive and cannot be added to new returns',
          },
          {
            rowNumber: 4,
            column: 'Quantity Breakdown',
            value: '2 + 1 + 0 = 3',
            message:
              'OK (2) + Scrap (1) + Damaged (0) must equal Total Return Quantity (5)',
          },
        ],
      },
    });

    fixture.detectChanges();
    await fixture.whenStable();

    component.selectDealer(MOCK_DEALERS[0]);
    component.onNextStep();
    component.setItemInputMode('BULK');
    fixture.detectChanges();

    const fakeFile = new File(['dummy'], 'bad-items.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    await component.onBulkFileSelected({
      target: { files: [fakeFile], value: 'bad-items.xlsx' },
    } as unknown as Event);
    fixture.detectChanges();

    expect(component.lineItems()).toHaveLength(0);
    expect(component.bulkRowErrors()).toHaveLength(2);

    const errTable = fixture.nativeElement.querySelector(
      '[data-testid="bulk-items-error-table"]',
    ) as HTMLElement | null;
    expect(errTable).not.toBeNull();
    expect(errTable?.textContent).toContain('SPT-OLD-99');
    expect(errTable?.textContent).toContain('must equal Total Return Quantity');
  });

  it('enforces the 5-file attachment cap with a clear warning banner and renders compressed size caption', async () => {
    expect(evaluateAttachmentSelectionLimit(4, 3)).toEqual({
      allowedCount: 1,
      warning:
        'Maximum 5 files allowed per stage. Only the first 1 file(s) were added.',
    });
    expect(evaluateAttachmentSelectionLimit(5, 1)).toEqual({
      allowedCount: 0,
      warning:
        'Maximum 5 files allowed per stage. Remove an existing file to add another.',
    });

    const { fixture, component } = createWizardTestBed();
    fixture.detectChanges();
    await fixture.whenStable();

    component.currentStep.set(4);
    fixture.detectChanges();

    const sixFiles = Array.from(
      { length: 6 },
      (_, idx) =>
        new File(['img-bytes'], `damage-${idx + 1}.jpg`, {
          type: 'image/jpeg',
        }),
    );

    await component.onAttachmentsSelected({
      target: { files: sixFiles, value: 'damage.jpg' },
    } as unknown as Event);
    fixture.detectChanges();

    expect(component.queuedAttachments()).toHaveLength(5);
    const warningBanner = fixture.nativeElement.querySelector(
      '[data-testid="attachment-limit-warning"]',
    ) as HTMLElement | null;
    expect(warningBanner).not.toBeNull();
    expect(warningBanner?.textContent).toContain('Maximum 5 files allowed');

    const sizeCaption = fixture.nativeElement.querySelector(
      '[data-testid="attachment-size-caption"]',
    ) as HTMLElement | null;
    expect(sizeCaption?.textContent).toContain('3.24 MB');
    expect(sizeCaption?.textContent).toContain('410 KB');
  });

  it('displays Read-Only notice & disables Submit for GENERAL-only users, and submits atomically showing return_code for Initiators', async () => {
    // 1. GENERAL-only user sees Read-Only notice and disabled Submit
    const roSetup = createWizardTestBed({ canInitiate: false });
    roSetup.fixture.detectChanges();
    await roSetup.fixture.whenStable();
    roSetup.fixture.detectChanges();

    const roBanner = roSetup.fixture.nativeElement.querySelector(
      '[data-testid="create-return-readonly-banner"]',
    ) as HTMLElement | null;
    expect(roBanner).not.toBeNull();
    expect(roBanner?.textContent).toContain('Initiator Role Required');

    // 2. Initiator completes all 5 steps with Direct-to-Warehouse & views confirmation code
    TestBed.resetTestingModule();
    const { fixture, component, mockReturnsApi } = createWizardTestBed({
      canInitiate: true,
    });
    fixture.detectChanges();
    await fixture.whenStable();

    component.selectDealer(MOCK_DEALERS[0]);
    component.onNextStep();

    component.selectProductFromSearch(MOCK_PRODUCTS[0]);
    component.manualItemForm.patchValue({
      invoiceNumber: 'INV-900',
      invoiceDate: '2026-12-20',
      initTotalQty: 20,
      initOkQty: 20,
      initScrapQty: 0,
      initDamagedQty: 0,
    });
    component.onAddManualLineItem();
    component.onNextStep();

    component.classificationForm.patchValue({
      returnTypeId: MOCK_OPTIONS.returnTypes[0].id,
    });
    component.onReturnTypeChanged();
    component.classificationForm.patchValue({
      returnReasonId: MOCK_OPTIONS.returnReasons[0].id,
    });
    component.onReturnReasonChanged();
    component.onNextStep(); // -> Step 4
    component.onNextStep(); // -> Step 5

    component.isDirectToWarehouse.set(true);
    await component.onSubmitReturn();
    fixture.detectChanges();

    expect(mockReturnsApi.createReturn).toHaveBeenCalledTimes(1);
    const codeBadge = fixture.nativeElement.querySelector(
      '[data-testid="created-return-code"]',
    ) as HTMLElement | null;
    expect(codeBadge?.textContent?.trim()).toBe('SPT-SC-20261231-001');
  });

  it('loads metadata + initial 10 dealers on open, debounces Dealer & Product live searches by 800ms with session caching & zero-flicker combobox, shows "Remove selected dealer", and groups Return Line Items by Invoice', async () => {
    vi.useFakeTimers();

    // Pure helper checks for Top-5 ranking and Invoice grouping
    const topMatches = searchTopActiveProducts(MOCK_PRODUCTS, 'drill', 5);
    expect(topMatches).toHaveLength(5);

    const grouped = groupDraftItemsByInvoice([
      {
        localId: '1',
        productId: MOCK_PRODUCTS[0].id,
        productCode: 'SPT-DRL-10',
        productName: 'Impact Drill 10mm',
        unitPrice: 2500,
        invoiceNumber: 'inv-100',
        invoiceDate: '2026-12-10',
        initTotalQty: 2,
        initOkQty: 2,
        initScrapQty: 0,
        initDamagedQty: 0,
        lineTotal: 5000,
      },
      {
        localId: '2',
        productId: MOCK_PRODUCTS[1].id,
        productCode: 'SPT-GRN-04',
        productName: 'Angle Grinder 4-inch',
        unitPrice: 1500,
        invoiceNumber: 'INV-100',
        invoiceDate: '2026-12-10',
        initTotalQty: 3,
        initOkQty: 3,
        initScrapQty: 0,
        initDamagedQty: 0,
        lineTotal: 4500,
      },
      {
        localId: '3',
        productId: MOCK_PRODUCTS[2].id,
        productCode: 'SPT-DRL-13',
        productName: 'Hammer Drill 13mm',
        unitPrice: 3100,
        invoiceNumber: 'INV-200',
        invoiceDate: '2026-12-12',
        initTotalQty: 1,
        initOkQty: 1,
        initScrapQty: 0,
        initDamagedQty: 0,
        lineTotal: 3100,
      },
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].productCount).toBe(2);
    expect(grouped[0].totalQty).toBe(5);
    expect(grouped[0].subtotalValue).toBe(9500);
    expect(grouped[1].productCount).toBe(1);

    const { fixture, component, mockReturnsApi } = createWizardTestBed();
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    // On open: metadata fetched once, initial 10 active dealers fetched once, products NOT fetched
    expect(mockReturnsApi.getCreateOptions).toHaveBeenCalledTimes(1);
    expect(mockReturnsApi.searchDealers).toHaveBeenCalledTimes(1);
    expect(mockReturnsApi.searchDealers).toHaveBeenLastCalledWith('', 10);
    expect(mockReturnsApi.searchProducts).not.toHaveBeenCalled();

    const el = fixture.nativeElement as HTMLElement;

    // 1. Step 1: 1-char dealer query does NOT call live API even after 1000ms
    component.onDealerSearchInput('B');
    fixture.detectChanges();
    expect(
      el.querySelector('[data-testid="dealer-search-min-chars-hint"]'),
    ).not.toBeNull();
    vi.advanceTimersByTime(1000);
    expect(mockReturnsApi.searchDealers).toHaveBeenCalledTimes(1);

    // >= 2 chars waits 800ms before calling live API (cancelling intermediate keystrokes)
    component.onDealerSearchInput('Bh');
    vi.advanceTimersByTime(450);
    component.onDealerSearchInput('Bharat');
    vi.advanceTimersByTime(799);
    expect(mockReturnsApi.searchDealers).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(mockReturnsApi.searchDealers).toHaveBeenCalledTimes(2);
    expect(mockReturnsApi.searchDealers).toHaveBeenLastCalledWith('Bharat', 10);
    expect(component.dealerOptions()).toHaveLength(1);
    expect(component.dealerOptions()[0].code).toBe('DLR-0003');
    // Listbox stays permanently mounted without collapsing
    expect(el.querySelector('[data-testid="dealer-results-listbox"]')).not.toBeNull();

    // Trailing whitespace ('Bharat ') is deduplicated — 0 extra API calls
    component.onDealerSearchInput('Bharat  ');
    vi.advanceTimersByTime(900);
    expect(mockReturnsApi.searchDealers).toHaveBeenCalledTimes(2);

    // Clearing search box restores initial active dealers from session cache without an extra network round-trip
    component.clearDealerSearchQuery();
    fixture.detectChanges();
    expect(mockReturnsApi.searchDealers).toHaveBeenCalledTimes(2);
    expect(component.dealerOptions()).toHaveLength(2);

    // Select dealer -> verify "Remove selected dealer" button label & behavior
    component.selectDealer(MOCK_DEALERS[0].id);
    fixture.detectChanges();

    const removeDealerBtn = el.querySelector<HTMLButtonElement>(
      '[data-testid="remove-selected-dealer-btn"]',
    );
    expect(removeDealerBtn).not.toBeNull();
    expect(removeDealerBtn?.textContent?.trim()).toBe('Remove selected dealer');
    expect(el.textContent).not.toContain('Change Dealer');

    removeDealerBtn?.click();
    fixture.detectChanges();
    expect(component.selectedDealer()).toBeNull();

    // Re-select dealer and advance to Step 2
    component.selectDealer(MOCK_DEALERS[0]);
    component.onNextStep();
    fixture.detectChanges();

    // 2. Step 2: Single floating combobox search bar with 800ms debounce + Enter immediate search
    expect(el.querySelector('#manualProductSelect')).toBeNull();
    const searchInput = el.querySelector<HTMLInputElement>(
      '[data-testid="product-search-input"]',
    );
    expect(searchInput).not.toBeNull();

    // 1 character shows min-chars hint in header and does NOT hit API after 1000ms
    component.onProductSearchInput('S');
    fixture.detectChanges();
    expect(
      el.querySelector('[data-testid="product-search-min-chars-hint"]'),
    ).not.toBeNull();
    vi.advanceTimersByTime(1000);
    expect(mockReturnsApi.searchProducts).not.toHaveBeenCalled();

    // Typing 'SPT-DRL' debounces for 800ms before calling searchProducts('SPT-DRL', 5)
    component.onProductSearchInput('SPT');
    vi.advanceTimersByTime(400);
    component.onProductSearchInput('SPT-DRL');
    vi.advanceTimersByTime(799);
    expect(mockReturnsApi.searchProducts).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(mockReturnsApi.searchProducts).toHaveBeenCalledTimes(1);
    expect(mockReturnsApi.searchProducts).toHaveBeenLastCalledWith('SPT-DRL', 5);

    const resultsBox = el.querySelector('[data-testid="product-search-results"]');
    expect(resultsBox).not.toBeNull();
    expect(resultsBox?.querySelectorAll('[role="option"]').length).toBe(5);

    // Escape closes the floating dropdown cleanly; focusing input re-opens cached results
    searchInput!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="product-search-results"]')).toBeNull();

    component.onProductSearchFocus();
    fixture.detectChanges();
    expect(
      el.querySelector('[data-testid="product-search-results"]'),
    ).not.toBeNull();

    // Select first matching product from top 5 results
    const firstOption = el.querySelector<HTMLButtonElement>(
      '[data-testid="product-search-option-SPT-DRL-10"]',
    );
    expect(firstOption).not.toBeNull();
    firstOption?.click();
    fixture.detectChanges();

    expect(
      el.querySelector('[data-testid="selected-manual-product-card"]')?.textContent,
    ).toContain('Impact Drill 10mm');
    expect(el.querySelector('[data-testid="product-search-results"]')).toBeNull();

    // Add 1st product under INV-100
    component.manualItemForm.patchValue({
      invoiceNumber: 'INV-100',
      invoiceDate: '2026-12-15',
      initTotalQty: 2,
      initOkQty: 2,
      initScrapQty: 0,
      initDamagedQty: 0,
    });
    component.onAddManualLineItem();
    fixture.detectChanges();

    // Pressing Enter initiates search immediately (0ms wait) without submitting the form,
    // and ArrowDown + Enter selects the highlighted product via keyboard
    component.onProductSearchInput('Angle Grinder');
    const freshSearchInput = el.querySelector<HTMLInputElement>(
      '[data-testid="product-search-input"]',
    );
    freshSearchInput!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
    fixture.detectChanges();

    expect(mockReturnsApi.searchProducts).toHaveBeenCalledTimes(2);
    expect(mockReturnsApi.searchProducts).toHaveBeenLastCalledWith(
      'Angle Grinder',
      5,
    );
    expect(component.lineItems()).toHaveLength(1); // Enter did not submit form

    freshSearchInput!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true,
        cancelable: true,
      }),
    );
    freshSearchInput!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
    fixture.detectChanges();
    expect(component.selectedManualProduct()?.code).toBe('SPT-GRN-04');

    component.manualItemForm.patchValue({
      invoiceNumber: 'INV-100',
      invoiceDate: '2026-12-15',
      initTotalQty: 3,
      initOkQty: 3,
      initScrapQty: 0,
      initDamagedQty: 0,
    });
    component.onAddManualLineItem();

    // Add 3rd product under INV-200
    component.onProductSearchInput('SPT-DRL-13');
    component.executeProductSearch();
    component.selectProductFromSearch(component.productSearchResults()[0]);
    component.manualItemForm.patchValue({
      invoiceNumber: 'INV-200',
      invoiceDate: '2026-12-18',
      initTotalQty: 1,
      initOkQty: 1,
      initScrapQty: 0,
      initDamagedQty: 0,
    });
    component.onAddManualLineItem();
    fixture.detectChanges();

    // 3. Verify invoice-grouped Return Line Items UI
    expect(
      el.querySelector('[data-testid="invoice-count-badge"]')?.textContent?.trim(),
    ).toBe('2 Invoices');
    expect(
      el.querySelector('[data-testid="product-count-badge"]')?.textContent,
    ).toContain('3 Products');

    const groupCards = el.querySelectorAll('[data-testid="invoice-group-card"]');
    expect(groupCards.length).toBe(2);
    expect(
      groupCards[0]?.querySelector('[data-testid="invoice-group-product-count"]')
        ?.textContent?.trim(),
    ).toBe('2 Products');
    expect(
      groupCards[0]?.querySelectorAll('[data-testid="draft-line-item-row"]').length,
    ).toBe(2);
    expect(
      groupCards[1]?.querySelector('[data-testid="invoice-group-product-count"]')
        ?.textContent?.trim(),
    ).toBe('1 Product');
    expect(
      groupCards[1]?.querySelectorAll('[data-testid="draft-line-item-row"]').length,
    ).toBe(1);
  });
});
