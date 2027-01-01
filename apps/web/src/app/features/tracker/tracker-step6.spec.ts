import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import type {
  PaginatedResult,
  TrackerDashboardFilterOptionsDto,
  TrackerDashboardSummaryDto,
  TrackerReturnDetailDto,
  TrackerReturnListItemDto,
} from '@revlog/shared-types';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { ReturnsApiService } from '../../core/services/returns-api.service';
import {
  resolveTatBadge,
  TrackerDashboardComponent,
} from './dashboard/tracker-dashboard.component';
import { ReturnDetailComponent } from './return-detail/return-detail.component';

const MOCK_SUMMARY: TrackerDashboardSummaryDto = {
  OPEN_TODAY: 3,
  ASSIGNED_TO_ME: 2,
  APPROVAL: 4,
  TRANSPORT_ASSIGN: 1,
  PICKUP_PENDING: 1,
  IN_TRANSIT: 2,
  WAREHOUSE_RECEIPT: 0,
  INSPECTION: 1,
  CLOSURE_PENDING: 2,
  CLOSED: 10,
  REJECTED: 1,
  GT_24H: 3,
  GT_48H: 1,
  STAGE_BREACHED: 2,
};

const MOCK_FILTER_OPTIONS: TrackerDashboardFilterOptionsDto = {
  groupAliases: [
    {
      metaKey: 'REGION',
      defaultLabel: 'Regions',
      aliasLabel: 'Belt',
      isCustomized: true,
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
  regions: [{ id: 'reg-1', label: 'North Belt' }],
  returnTypes: [{ id: 'rt-1', label: 'Warranty Return' }],
  assignableUsers: [
    {
      userId: 'u-1',
      fullName: 'Arjun Approver',
      email: 'apr@sptools.com',
      code: 'USR-0003',
    },
  ],
};

const MOCK_LIST_ITEM: TrackerReturnListItemDto = {
  id: 'ticket-1',
  return_code: 'SPT-WR-20270101-001',
  dealer_name: 'Apex Hardware Mart',
  dealer_code: 'DLR-0001',
  region_name: 'North Belt',
  return_type_name: 'Warranty Return',
  current_stage: 'APPROVAL',
  initial_value: 28000,
  calculated_value: 25000,
  assigned_user_id: 'u-1',
  assigned_user_name: 'Arjun Approver',
  assigned_user_phone: '+91 90000 22222',
  is_direct_to_warehouse: false,
  elapsed_total_hours: 30,
  elapsed_stage_hours: 15,
  stage_threshold_hours: 12,
  is_stage_overdue: true,
  created_at: '2026-12-31T06:00:00.000Z',
};

const MOCK_DETAIL: TrackerReturnDetailDto = {
  id: 'ticket-1',
  brand_id: 'b-1',
  return_code: 'SPT-WR-20270101-001',
  current_stage: 'APPROVAL',
  is_direct_to_warehouse: false,
  is_incomplete_return: false,
  calculated_value: 25000,
  initial_value: 28000,
  final_closed_value: null,
  value_variance: null,
  is_value_overridden: true,
  description: 'Dealer motor issue',
  region_id: 'reg-1',
  region_name: 'North Belt',
  return_type_id: 'rt-1',
  return_type_name: 'Warranty Return',
  return_reason_id: 'rr-1',
  return_reason_name: 'Motor Failure',
  return_sub_reason_id: null,
  return_sub_reason_name: null,
  purchase_duration_id: null,
  purchase_duration_name: null,
  return_value_slab_id: 'slab-1',
  return_value_slab_name: 'Up to 50K',
  group_aliases: MOCK_FILTER_OPTIONS.groupAliases,
  dealer: {
    id: 'd-1',
    code: 'DLR-0001',
    name: 'Apex Hardware Mart',
    company_name: 'Apex Industrial Pvt Ltd',
    phone: '+91 98220 11111',
    email: 'apex@dealer.in',
    address: '42 MIDC Pune',
  },
  assigned_user: {
    id: 'u-1',
    full_name: 'Arjun Approver',
    email: 'apr@sptools.com',
    phone: '+91 90000 22222',
    code: 'USR-0003',
  },
  created_by_user: {
    id: 'u-2',
    full_name: 'Isha Initiator',
    email: 'init@sptools.com',
    phone: null,
    code: 'USR-0002',
  },
  elapsed_total_hours: 30,
  elapsed_stage_hours: 15,
  stage_threshold_hours: 12,
  is_stage_overdue: true,
  last_activity_at: '2027-01-01T10:00:00.000Z',
  created_at: '2026-12-31T06:00:00.000Z',
  updated_at: '2027-01-01T10:00:00.000Z',
  closed_at: null,
  line_items: [
    {
      id: 'li-1',
      ticketId: 'ticket-1',
      productId: 'p-1',
      productCode: 'SPT-DRL-10',
      productName: 'Impact Drill 10mm',
      unitPriceSnapshot: 2500,
      invoiceNumber: 'INV-2026-10',
      invoiceDate: '2026-12-10',
      isExcessItem: false,
      initTotalQty: 10,
      initOkQty: 8,
      initScrapQty: 1,
      initDamagedQty: 1,
      inspTotalQty: 10,
      inspOkQty: 8,
      inspScrapQty: 1,
      inspDamagedQty: 1,
    },
  ],
  invoice_groups: [
    {
      invoice_number: 'INV-2026-10',
      invoice_date: '2026-12-10',
      items_count: 1,
      total_init_qty: 10,
      total_insp_qty: 10,
      subtotal_value: 25000,
      items: [
        {
          id: 'li-1',
          ticketId: 'ticket-1',
          productId: 'p-1',
          productCode: 'SPT-DRL-10',
          productName: 'Impact Drill 10mm',
          unitPriceSnapshot: 2500,
          invoiceNumber: 'INV-2026-10',
          invoiceDate: '2026-12-10',
          isExcessItem: false,
          initTotalQty: 10,
          initOkQty: 8,
          initScrapQty: 1,
          initDamagedQty: 1,
          inspTotalQty: 10,
          inspOkQty: 8,
          inspScrapQty: 1,
          inspDamagedQty: 1,
        },
      ],
    },
  ],
  attachments: [
    {
      id: 'att-1',
      stage: 'INITIATION',
      file_name: 'damage.webp',
      file_type: 'image/webp',
      file_size_bytes: 250_000,
      storage_path: 'b-1/ticket-1/INITIATION/damage.webp',
      signed_url: 'https://signed.supabase.co/damage.webp?exp=900',
      uploaded_by: 'u-2',
      uploaded_by_name: 'Isha Initiator',
      created_at: '2026-12-31T06:05:00.000Z',
    },
  ],
  attachment_groups: [
    {
      stage: 'INITIATION',
      stage_label: 'Initiation',
      attachments: [
        {
          id: 'att-1',
          stage: 'INITIATION',
          file_name: 'damage.webp',
          file_type: 'image/webp',
          file_size_bytes: 250_000,
          storage_path: 'b-1/ticket-1/INITIATION/damage.webp',
          signed_url: 'https://signed.supabase.co/damage.webp?exp=900',
          uploaded_by: 'u-2',
          uploaded_by_name: 'Isha Initiator',
          created_at: '2026-12-31T06:05:00.000Z',
        },
      ],
    },
  ],
  stage_history: [
    {
      id: 'h-1',
      stage: 'APPROVAL',
      stage_label: 'Approval',
      assigned_to_user_id: 'u-1',
      assigned_to_user_name: 'Arjun Approver',
      acted_by_user_id: 'u-2',
      acted_by_user_name: 'Isha Initiator',
      action: 'CREATED',
      remarks: null,
      entered_at: '2026-12-31T06:00:00.000Z',
      completed_at: null,
      elapsed_hours: 15,
    },
  ],
  activity_logs: [
    {
      id: 'log-1',
      actor_user_id: 'u-2',
      actor_name: 'Isha Initiator',
      actor_code: 'USR-0002',
      event_type: 'CREATED',
      message: 'Return ticket created',
      meta: {},
      created_at: '2026-12-31T06:00:00.000Z',
    },
  ],
};

describe('Step 6 — Tracker Operational Dashboard, TAT Badges & Ticket Detail Audit Timeline', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('resolves semantic TAT badge colors for In SLA, >24h warning, and Overdue/>48h danger states', () => {
    expect(
      resolveTatBadge({
        current_stage: 'APPROVAL',
        elapsed_total_hours: 5,
        elapsed_stage_hours: 5,
        stage_threshold_hours: 12,
        is_stage_overdue: false,
      }).badgeClass,
    ).toBe('rl-badge-ok');

    expect(
      resolveTatBadge({
        current_stage: 'APPROVAL',
        elapsed_total_hours: 30,
        elapsed_stage_hours: 8,
        stage_threshold_hours: 12,
        is_stage_overdue: false,
      }).badgeClass,
    ).toBe('rl-badge-warn');

    expect(
      resolveTatBadge({
        current_stage: 'APPROVAL',
        elapsed_total_hours: 14,
        elapsed_stage_hours: 14,
        stage_threshold_hours: 12,
        is_stage_overdue: true,
      }).badgeClass,
    ).toBe('rl-badge-danger');
  });

  it('toggles KPI stage filter on tap and applies/clears <app-filter-drawer> criteria', async () => {
    const canInit = signal(true);
    const listReturnsMock = vi.fn().mockReturnValue(
      of({
        items: [MOCK_LIST_ITEM],
        total: 1,
        page: 1,
        limit: 20,
      } satisfies PaginatedResult<TrackerReturnListItemDto>),
    );

    TestBed.configureTestingModule({
      imports: [TrackerDashboardComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            canInitiateReturns: computed(() => canInit()),
            isReadOnlyBrandView: computed(() => false),
          },
        },
        {
          provide: ReturnsApiService,
          useValue: {
            getDashboardSummary: vi.fn().mockReturnValue(of(MOCK_SUMMARY)),
            getDashboardFilterOptions: vi
              .fn()
              .mockReturnValue(of(MOCK_FILTER_OPTIONS)),
            listReturns: listReturnsMock,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(TrackerDashboardComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    // Tapping APPROVAL KPI tile sets stage='APPROVAL'; tapping again clears it
    component.onTapKpiTile('APPROVAL');
    expect(component.activeKpiTile()).toBe('APPROVAL');
    expect(component.appliedFilters().stage).toBe('APPROVAL');

    component.onTapKpiTile('APPROVAL');
    expect(component.activeKpiTile()).toBeNull();
    expect(component.appliedFilters().stage).toBe('');

    // Open Filter Drawer, draft filters without applying yet, then Apply & Clear
    component.openFilterDrawer();
    expect(component.filterDrawerOpen()).toBe(true);
    component.patchDraftFilter('regionId', 'reg-1');
    component.patchDraftFilter('tatFilter', 'STAGE_OVERDUE');
    expect(component.activeFilterCount()).toBe(0);

    component.applyDrawerFilters();
    expect(component.filterDrawerOpen()).toBe(false);
    expect(component.activeFilterCount()).toBe(2);

    component.clearDrawerFilters();
    expect(component.activeFilterCount()).toBe(0);
  });

  it('renders Ticket Detail value-override badge, invoice groups, lightbox, and hides comment box for GENERAL-only users and CLOSED tickets', async () => {
    const canCommentSig = signal(false);
    const detailSig = signal<TrackerReturnDetailDto>(MOCK_DETAIL);

    TestBed.configureTestingModule({
      imports: [ReturnDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: new Map([['id', 'ticket-1']]) },
          },
        },
        {
          provide: AuthService,
          useValue: {
            canPostTicketComments: computed(() => canCommentSig()),
            isReadOnlyBrandView: computed(() => false),
          },
        },
        {
          provide: ReturnsApiService,
          useValue: {
            getReturnDetail: vi
              .fn()
              .mockImplementation(() => of(detailSig())),
            addTicketComment: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(ReturnDetailComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    // Manually Adjusted badge & Invoice Group rendered
    const overrideBadge = fixture.nativeElement.querySelector(
      '[data-testid="detail-value-overridden-badge"]',
    ) as HTMLElement | null;
    expect(overrideBadge?.textContent).toContain('Manually Adjusted');

    const invoiceGroups = fixture.nativeElement.querySelectorAll(
      '[data-testid="detail-invoice-group"]',
    );
    expect(invoiceGroups.length).toBe(1);

    // GENERAL-only user sees read-only notice & NO comment form
    expect(
      fixture.nativeElement.querySelector('[data-testid="ticket-readonly-comments-banner"]'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="ticket-comment-form"]'),
    ).toBeNull();

    // Lightbox opens & closes on image attachment click
    component.openLightbox(MOCK_DETAIL.attachments[0]);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="attachment-lightbox"]'),
    ).not.toBeNull();
    component.closeLightbox();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="attachment-lightbox"]'),
    ).toBeNull();

    // Closed ticket shows locked banner even when user has operational comment privileges
    canCommentSig.set(true);
    component.ticket.set({ ...MOCK_DETAIL, current_stage: 'CLOSED' });
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="ticket-closed-comments-banner"]'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="ticket-comment-form"]'),
    ).toBeNull();
  });
});
