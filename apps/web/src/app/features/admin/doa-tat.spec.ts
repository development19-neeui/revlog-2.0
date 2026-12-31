import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DEFAULT_STAGE_TAT_SETTINGS,
  TAT_STAGE_LABELS,
  TAT_STAGES,
  type CustomMetadataRecord,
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
  filterSubReasonsByReason,
  moveApproverInSequence,
  removeApproverFromSequence,
} from './doa/admin-doa.component';
import {
  AdminTatSettingsComponent,
  createStageTatRowForm,
} from './tat-settings/admin-tat-settings.component';

describe('Step 4 — DOA Matrix Cascading Builder, Sequence Reordering, Live Simulator & Stage TAT UI', () => {
  const regionNorthId = '10000000-0000-4000-8000-000000000001';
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
      returnSubReasonId: '', // Optional ("Any")
      purchaseDurationId: '', // Optional ("Any")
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

  it('adds, deduplicates, reorders, and removes approvers cleanly in approverSequence', () => {
    let seq = addApproverToSequence([], 'u-1');
    seq = addApproverToSequence(seq, 'u-2');
    seq = addApproverToSequence(seq, 'u-3');
    // Duplicate add is ignored
    seq = addApproverToSequence(seq, 'u-2');
    expect(seq).toEqual(['u-1', 'u-2', 'u-3']);

    // Move 'u-3' from index 2 up to index 0
    seq = moveApproverInSequence(seq, 2, 0);
    expect(seq).toEqual(['u-3', 'u-1', 'u-2']);

    // Out-of-bounds move is a safe no-op
    expect(moveApproverInSequence(seq, 0, -1)).toEqual(['u-3', 'u-1', 'u-2']);

    // Remove 'u-1'
    seq = removeApproverFromSequence(seq, 'u-1');
    expect(seq).toEqual(['u-3', 'u-2']);
  });

  it('renders custom Group Aliases and displays Live Simulator Brand Owner fallback & matched results', async () => {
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
            listRules: () => of([]),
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

    // Open Simulator Drawer & run simulation
    fixture.componentInstance.openSimulatorDrawer();
    fixture.componentInstance.simulateForm.patchValue({
      regionId: regionNorthId,
      returnTypeId: typeWarrantyId,
      returnReasonId: reasonMotorId,
      initialValue: 18500,
    });
    await fixture.componentInstance.onRunSimulation();
    fixture.detectChanges();

    expect(simulateSpy).toHaveBeenCalledWith({
      regionId: regionNorthId,
      returnTypeId: typeWarrantyId,
      returnReasonId: reasonMotorId,
      returnSubReasonId: null,
      purchaseDurationId: null,
      initialValue: 18500,
      completedApproverIds: [],
    });

    const simResultCard = el.querySelector(
      '[data-testid="doa-simulation-result"]',
    );
    expect(simResultCard).not.toBeNull();
    expect(
      el.querySelector('[data-testid="sim-fallback-badge"]')?.textContent,
    ).toContain('Brand Owner Fallback');
    expect(
      el.querySelector('[data-testid="sim-next-approver-badge"]')?.textContent,
    ).toContain('Next Approver');
    expect(simResultCard?.textContent).toContain('Dileep Bansa');
  });

  it('validates Stage TAT Settings (> 0 integer hours) and renders IN_TRANSIT ETA helper note', async () => {
    const rowForm = createStageTatRowForm({
      stage: 'APPROVAL',
      stageLabel: 'Stage 2 — Sequential DOA Approval',
      thresholdHours: 12,
      escalationIntervalHours: 12,
      escalateAfterEtaOnly: false,
    });
    expect(rowForm.valid).toBe(true);

    rowForm.patchValue({ thresholdHours: 0 });
    expect(rowForm.controls.thresholdHours.invalid).toBe(true);

    rowForm.patchValue({ thresholdHours: 8, escalationIntervalHours: -4 });
    expect(rowForm.controls.escalationIntervalHours.invalid).toBe(true);

    const mockTatSettings: StageTatSettingDto[] = TAT_STAGES.map((stage) => ({
      id: null,
      brandId: 'b-1',
      stage,
      stageLabel: TAT_STAGE_LABELS[stage],
      ...DEFAULT_STAGE_TAT_SETTINGS[stage],
      isDefault: true,
      updatedAt: null,
    }));

    const saveTatSpy = vi.fn().mockReturnValue(of(mockTatSettings));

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
            saveTatSettings: saveTatSpy,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminTatSettingsComponent);
    await fixture.componentInstance.loadSettings();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const inTransitNote = el.querySelector(
      '[data-testid="in-transit-eta-helper"]',
    );
    expect(inTransitNote).not.toBeNull();
    expect(inTransitNote?.textContent).toContain(
      "Escalates only after Transporter's Estimated Delivery Date passes.",
    );

    const inTransitGroup = fixture.componentInstance.rowsArray.controls.find(
      (g) => g.controls.stage.value === 'IN_TRANSIT',
    )!;
    expect(inTransitGroup.controls.escalateAfterEtaOnly.value).toBe(true);

    await fixture.componentInstance.onSave();
    expect(saveTatSpy).toHaveBeenCalledTimes(1);
  });
});
