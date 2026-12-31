import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DEFAULT_STAGE_TAT_SETTINGS,
  TAT_STAGE_LABELS,
  TAT_STAGES,
  type CustomMetadataRecord,
  type DoaRuleDto,
  type EligibleApproverDto,
  type SimulateDoaResultDto,
  type StageTatSettingDto,
} from '@revlog/shared-types';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { DoaApiService } from '../../core/services/doa-api.service';
import { MasterDataApiService } from '../../core/services/master-data-api.service';
import {
  addApproverToSequence,
  AdminDoaComponent,
  createDoaRuleForm,
  filterEligibleApprovers,
  filterSubReasonsByReason,
  formatApproverCount,
  hasClonedTupleChanged,
  moveApproverInSequence,
  removeApproverFromSequence,
} from './doa/admin-doa.component';
import {
  AdminTatSettingsComponent,
  createStageTatRowForm,
  isStageTatRowDirty,
} from './tat-settings/admin-tat-settings.component';

describe('Step 4 & Step 4A — DOA Matrix Builder, Clone Validation, Approver Combobox, Filter Drawer & Inline Stage TAT', () => {
  const regionNorthId = '10000000-0000-4000-8000-000000000001';
  const regionSouthId = '10000000-0000-4000-8000-000000000011';
  const typeWarrantyId = '10000000-0000-4000-8000-000000000002';
  const reasonMotorId = '10000000-0000-4000-8000-000000000003';
  const subCoilId = '10000000-0000-4000-8000-000000000004';
  const slab50kId = '10000000-0000-4000-8000-000000000005';

  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('validates DOA cascading form controls and filters active Sub-Reasons by parent Return Reason', () => {
    const form = createDoaRuleForm();
    expect(form.valid).toBe(false);

    form.patchValue({
      regionId: regionNorthId,
      returnTypeId: typeWarrantyId,
      returnReasonId: reasonMotorId,
      returnSubReasonId: '',
      purchaseDurationId: '',
      returnValueSlabId: slab50kId,
    });
    expect(form.valid).toBe(true);

    const metadata: CustomMetadataRecord[] = [
      {
        id: subCoilId,
        brandId: 'b-1',
        metaKey: 'RETURN_SUB_REASON',
        metaValue: 'Burnt Coil',
        description: null,
        parentId: reasonMotorId,
        meta: {},
        isActive: true,
        createdAt: '2026-01-04T00:00:00Z',
        updatedAt: '2026-01-04T00:00:00Z',
      },
      {
        id: 'sub-inactive',
        brandId: 'b-1',
        metaKey: 'RETURN_SUB_REASON',
        metaValue: 'Retired Sub',
        description: null,
        parentId: reasonMotorId,
        meta: {},
        isActive: false,
        createdAt: '2026-01-04T00:00:00Z',
        updatedAt: '2026-01-04T00:00:00Z',
      },
      {
        id: 'sub-other-reason',
        brandId: 'b-1',
        metaKey: 'RETURN_SUB_REASON',
        metaValue: 'Broken Switch',
        description: null,
        parentId: 'other-reason-id',
        meta: {},
        isActive: true,
        createdAt: '2026-01-04T00:00:00Z',
        updatedAt: '2026-01-04T00:00:00Z',
      },
    ];

    expect(filterSubReasonsByReason(metadata, '')).toEqual([]);
    expect(
      filterSubReasonsByReason(metadata, reasonMotorId).map((s) => s.metaValue),
    ).toEqual(['Burnt Coil']);
  });

  it('adds, deduplicates, reorders, removes approvers, formats "n approvers", and filters combobox by code/name/email', () => {
    expect(formatApproverCount(0)).toBe('0 approvers');
    expect(formatApproverCount(1)).toBe('1 approver');
    expect(formatApproverCount(3)).toBe('3 approvers');

    let seq = addApproverToSequence([], 'u-1');
    seq = addApproverToSequence(seq, 'u-2');
    seq = addApproverToSequence(seq, 'u-3');
    seq = addApproverToSequence(seq, 'u-2');
    expect(seq).toEqual(['u-1', 'u-2', 'u-3']);

    seq = moveApproverInSequence(seq, 2, 0);
    expect(seq).toEqual(['u-3', 'u-1', 'u-2']);
    expect(moveApproverInSequence(seq, 0, -1)).toEqual(['u-3', 'u-1', 'u-2']);

    seq = removeApproverFromSequence(seq, 'u-1');
    expect(seq).toEqual(['u-3', 'u-2']);

    const pool: EligibleApproverDto[] = [
      {
        userId: 'u-1',
        fullName: 'Dileep Bansa',
        email: 'owner@bansa.com',
        code: 'USR-0001',
        designation: 'Founder',
        department: 'Executive',
        isBrandAdmin: true,
        isBrandOwner: true,
        roles: ['GENERAL'],
      },
      {
        userId: 'u-2',
        fullName: 'Anita Sharma',
        email: 'anita.qa@bansa.com',
        code: 'USR-0002',
        designation: 'QA Lead',
        department: 'Quality',
        isBrandAdmin: false,
        isBrandOwner: false,
        roles: ['GENERAL', 'APPROVER'],
      },
    ];

    // Match by code (case-insensitive)
    expect(filterEligibleApprovers(pool, [], 'usr-0002').map((u) => u.userId)).toEqual([
      'u-2',
    ]);
    // Match by email
    expect(filterEligibleApprovers(pool, [], 'owner@bansa').map((u) => u.userId)).toEqual([
      'u-1',
    ]);
    // Excludes already-selected approvers
    expect(filterEligibleApprovers(pool, ['u-2'], '').map((u) => u.userId)).toEqual([
      'u-1',
    ]);
  });

  it('enforces Clone DOA Rule save lock, renders "n approvers", Filter Drawer open/apply/clear, and Simulator results', async () => {
    const mockApprovers: EligibleApproverDto[] = [
      {
        userId: 'u-owner',
        fullName: 'Dileep Bansa',
        email: 'owner@bansa.com',
        code: 'USR-0001',
        designation: 'Founder',
        department: 'Executive',
        isBrandAdmin: true,
        isBrandOwner: true,
        roles: ['GENERAL'],
      },
      {
        userId: 'u-apr',
        fullName: 'Anita Sharma',
        email: 'anita@bansa.com',
        code: 'USR-0002',
        designation: 'QA Lead',
        department: 'Quality',
        isBrandAdmin: false,
        isBrandOwner: false,
        roles: ['GENERAL', 'APPROVER'],
      },
    ];

    const existingRules: DoaRuleDto[] = [
      {
        id: 'rule-north',
        brandId: 'b-1',
        regionId: regionNorthId,
        regionLabel: 'North',
        returnTypeId: typeWarrantyId,
        returnTypeLabel: 'Warranty',
        returnReasonId: reasonMotorId,
        returnReasonLabel: 'Motor Failure',
        returnSubReasonId: null,
        returnSubReasonLabel: null,
        purchaseDurationId: null,
        purchaseDurationLabel: null,
        returnValueSlabId: slab50kId,
        returnValueSlabLabel: 'Up to 50K',
        slabMinValue: 0,
        slabMaxValue: 50000,
        approverSequence: ['u-owner'],
        approvers: [
          {
            stepOrder: 1,
            userId: 'u-owner',
            fullName: 'Dileep Bansa',
            email: 'owner@bansa.com',
            code: 'USR-0001',
            isBrandAdmin: true,
          },
        ],
        createdAt: '2026-01-04T00:00:00Z',
        updatedAt: '2026-01-04T00:00:00Z',
      },
      {
        id: 'rule-south',
        brandId: 'b-1',
        regionId: regionSouthId,
        regionLabel: 'South',
        returnTypeId: typeWarrantyId,
        returnTypeLabel: 'Warranty',
        returnReasonId: reasonMotorId,
        returnReasonLabel: 'Motor Failure',
        returnSubReasonId: null,
        returnSubReasonLabel: null,
        purchaseDurationId: null,
        purchaseDurationLabel: null,
        returnValueSlabId: slab50kId,
        returnValueSlabLabel: 'Up to 50K',
        slabMinValue: 0,
        slabMaxValue: 50000,
        approverSequence: ['u-apr'],
        approvers: [
          {
            stepOrder: 1,
            userId: 'u-apr',
            fullName: 'Anita Sharma',
            email: 'anita@bansa.com',
            code: 'USR-0002',
            isBrandAdmin: false,
          },
        ],
        createdAt: '2026-01-04T00:00:00Z',
        updatedAt: '2026-01-04T00:00:00Z',
      },
    ];

    const fallbackSimResult: SimulateDoaResultDto = {
      matchedSlab: {
        id: slab50kId,
        label: 'Up to 50K',
        minValue: 0,
        maxValue: 50000,
      },
      matchedRuleId: null,
      fallbackToBrandAdmin: true,
      fallbackReason:
        'No live DOA rule matched these ticket parameters; routed to Brand Owner fallback',
      specificityScore: null,
      specificityTier: 'FALLBACK_BRAND_OWNER',
      completed: false,
      nextApprover: {
        stepOrder: 1,
        userId: 'u-owner',
        fullName: 'Dileep Bansa',
        email: 'owner@bansa.com',
        code: 'USR-0001',
        isBrandAdmin: true,
      },
      approvers: [
        {
          stepOrder: 1,
          userId: 'u-owner',
          fullName: 'Dileep Bansa',
          email: 'owner@bansa.com',
          code: 'USR-0001',
          isBrandAdmin: true,
          alreadyApproved: false,
          isNext: true,
        },
      ],
    };

    const simulateSpy = vi.fn().mockReturnValue(of(fallbackSimResult));

    TestBed.configureTestingModule({
      imports: [AdminDoaComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            isSuperAdmin: signal(false),
            selectedBrandOverrideId: signal(null),
            isReadOnlyBrandView: signal(false),
          },
        },
        {
          provide: MasterDataApiService,
          useValue: {
            listGroupSettings: () =>
              of([
                {
                  metaKey: 'REGION',
                  defaultLabel: 'Regions',
                  aliasLabel: 'Belts',
                  isCustomized: true,
                  updatedAt: '2026-01-04T00:00:00Z',
                },
              ]),
            listMetadata: () => of([]),
          },
        },
        {
          provide: DoaApiService,
          useValue: {
            listEligibleApprovers: () => of(mockApprovers),
            listRules: () => of(existingRules),
            simulate: simulateSpy,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminDoaComponent);
    await fixture.componentInstance.loadAll();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Belts');

    // 1. Right-side Filter Drawer: draft changes do NOT filter until Apply Filters is clicked
    fixture.componentInstance.openFilterDrawer();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="filter-drawer"]')).not.toBeNull();

    fixture.componentInstance.patchDraftFilter('regionId', regionNorthId);
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredRules().length).toBe(2);

    fixture.componentInstance.applyFilters();
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredRules().length).toBe(1);
    expect(
      el.querySelector('[data-testid="doa-filter-badge"]')?.textContent?.trim(),
    ).toBe('1');

    fixture.componentInstance.clearFilters();
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredRules().length).toBe(2);

    // 2. Clone DOA Rule: Save disabled until at least 1 matching parameter changes
    expect(
      hasClonedTupleChanged(existingRules[0], {
        regionId: regionNorthId,
        returnTypeId: typeWarrantyId,
        returnReasonId: reasonMotorId,
        returnSubReasonId: '',
        purchaseDurationId: '',
        returnValueSlabId: slab50kId,
      }),
    ).toBe(false);

    fixture.componentInstance.openCloneModal(existingRules[0]);
    fixture.detectChanges();

    expect(
      el.querySelector('[data-testid="doa-modal-title"]')?.textContent?.trim(),
    ).toBe('Clone DOA Rule');
    expect(
      el
        .querySelector('[data-testid="approver-count-badge"]')
        ?.textContent?.trim(),
    ).toBe('1 approver');

    const saveBtn = el.querySelector<HTMLButtonElement>(
      '[data-testid="save-doa-rule-btn"]',
    )!;
    expect(saveBtn.disabled).toBe(true);
    expect(el.querySelector('[data-testid="clone-change-hint"]')).not.toBeNull();

    // Changing regionId unlocks Save DOA Rule
    fixture.componentInstance.ruleForm.patchValue({ regionId: regionSouthId });
    fixture.componentInstance.syncRuleFormSnapshot();
    fixture.detectChanges();

    expect(saveBtn.disabled).toBe(false);
    expect(el.querySelector('[data-testid="clone-change-hint"]')).toBeNull();

    // Selecting a second approver updates badge to "2 approvers"
    fixture.componentInstance.onSelectApproverFromCombobox('u-apr');
    fixture.detectChanges();
    expect(
      el
        .querySelector('[data-testid="approver-count-badge"]')
        ?.textContent?.trim(),
    ).toBe('2 approvers');

    fixture.componentInstance.closeRuleModal();

    // 3. Simulator Drawer
    fixture.componentInstance.openSimulatorDrawer();
    fixture.componentInstance.simulateForm.patchValue({
      regionId: regionNorthId,
      returnTypeId: typeWarrantyId,
      returnReasonId: reasonMotorId,
      initialValue: 18500,
    });
    await fixture.componentInstance.onRunSimulation();
    fixture.detectChanges();

    expect(
      el.querySelector('[data-testid="sim-fallback-badge"]')?.textContent,
    ).toContain('Brand Owner Fallback');
  });

  it('enables only the dirty row inline Save button in Stage TAT Settings and sends single-stage PATCH', async () => {
    const rowForm = createStageTatRowForm({
      stage: 'APPROVAL',
      stageLabel: 'Approval',
      thresholdHours: 12,
      escalationIntervalHours: 12,
      escalateAfterEtaOnly: false,
    });
    expect(rowForm.valid).toBe(true);
    rowForm.patchValue({ thresholdHours: 0 });
    expect(rowForm.controls.thresholdHours.invalid).toBe(true);

    expect(
      isStageTatRowDirty(
        { thresholdHours: 12, escalationIntervalHours: 12, escalateAfterEtaOnly: false },
        { thresholdHours: 12, escalationIntervalHours: 12, escalateAfterEtaOnly: false },
      ),
    ).toBe(false);
    expect(
      isStageTatRowDirty(
        { thresholdHours: 6, escalationIntervalHours: 12, escalateAfterEtaOnly: false },
        { thresholdHours: 12, escalationIntervalHours: 12, escalateAfterEtaOnly: false },
      ),
    ).toBe(true);

    const mockTatSettings: StageTatSettingDto[] = TAT_STAGES.map((stage) => ({
      id: null,
      brandId: 'b-1',
      stage,
      stageLabel: TAT_STAGE_LABELS[stage],
      ...DEFAULT_STAGE_TAT_SETTINGS[stage],
      isDefault: true,
      updatedAt: null,
    }));

    const patchSingleSpy = vi.fn().mockReturnValue(
      of({
        id: 'tat-insp-1',
        brandId: 'b-1',
        stage: 'INSPECTION',
        stageLabel: 'Inspection',
        thresholdHours: 6,
        escalationIntervalHours: 3,
        escalateAfterEtaOnly: false,
        isDefault: false,
        updatedAt: '2026-01-04T10:00:00Z',
      }),
    );

    TestBed.configureTestingModule({
      imports: [AdminTatSettingsComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            isSuperAdmin: signal(false),
            selectedBrandOverrideId: signal(null),
            isReadOnlyBrandView: signal(false),
          },
        },
        {
          provide: DoaApiService,
          useValue: {
            listTatSettings: () => of(mockTatSettings),
            updateSingleTatSetting: patchSingleSpy,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminTatSettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    // Clean stage names without "Stage 2" / "Stage 3a" prefixes
    expect(el.textContent).toContain('Approval');
    expect(el.textContent).toContain('Transporter Assignment');
    expect(el.textContent).not.toContain('Stage 2');
    expect(el.textContent).not.toContain('Stage 3a');

    // IN_TRANSIT helper note preserved
    const inTransitNote = el.querySelector(
      '[data-testid="in-transit-eta-helper"]',
    );
    expect(inTransitNote?.textContent).toContain(
      "Escalates only after Transporter's Estimated Delivery Date passes.",
    );

    const approvalBtn = el.querySelector<HTMLButtonElement>(
      '[data-testid="save-tat-row-APPROVAL"]',
    )!;
    const inspectionBtn = el.querySelector<HTMLButtonElement>(
      '[data-testid="save-tat-row-INSPECTION"]',
    )!;

    // Initially all Save buttons are disabled (no dirty rows)
    expect(approvalBtn.disabled).toBe(true);
    expect(inspectionBtn.disabled).toBe(true);

    // Edit ONLY INSPECTION row -> only INSPECTION Save button enables
    const inspIdx = TAT_STAGES.indexOf('INSPECTION');
    fixture.componentInstance.rowsArray.at(inspIdx).patchValue({
      thresholdHours: 6,
      escalationIntervalHours: 3,
    });
    fixture.componentInstance.onRowInput();
    fixture.detectChanges();

    expect(approvalBtn.disabled).toBe(true);
    expect(inspectionBtn.disabled).toBe(false);

    // Saving INSPECTION calls PATCH only for INSPECTION and disables button again
    await fixture.componentInstance.onSaveSingleRow(inspIdx);
    fixture.detectChanges();

    expect(patchSingleSpy).toHaveBeenCalledTimes(1);
    expect(patchSingleSpy).toHaveBeenCalledWith('INSPECTION', {
      threshold_hours: 6,
      escalation_interval_hours: 3,
      escalate_after_eta_only: false,
    });
    expect(inspectionBtn.disabled).toBe(true);
  });
});
