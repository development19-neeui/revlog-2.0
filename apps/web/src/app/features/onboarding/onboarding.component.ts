import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import type { ApprovedBrandOption } from '@revlog/shared-types';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { OnboardingApiService } from '../../core/services/onboarding-api.service';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';

export type OnboardingPathChoice = 'BRAND' | 'BUSINESS_USER';

export interface BrandOnboardingFormModel {
  brandName: FormControl<string>;
  ownerFullName: FormControl<string>;
  ownerPhone: FormControl<string>;
  location: FormControl<string>;
  warehouseAddress: FormControl<string>;
  gstTaxId: FormControl<string>;
  supportEmail: FormControl<string>;
  supportPhone: FormControl<string>;
}

export interface BusinessUserOnboardingFormModel {
  brandId: FormControl<string>;
  fullName: FormControl<string>;
  phone: FormControl<string>;
  code: FormControl<string>;
  regionId: FormControl<string>;
  department: FormControl<string>;
  function: FormControl<string>;
  designation: FormControl<string>;
}

export function createBrandOnboardingForm(
  defaultOwnerName = '',
  defaultSupportEmail = '',
): FormGroup<BrandOnboardingFormModel> {
  return new FormGroup<BrandOnboardingFormModel>({
    brandName: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(2),
        Validators.maxLength(120),
      ],
    }),
    ownerFullName: new FormControl(defaultOwnerName, {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(2),
        Validators.maxLength(120),
      ],
    }),
    ownerPhone: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(30)],
    }),
    location: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(2),
        Validators.maxLength(160),
      ],
    }),
    warehouseAddress: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(5),
        Validators.maxLength(500),
      ],
    }),
    gstTaxId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(64)],
    }),
    supportEmail: new FormControl(defaultSupportEmail, {
      nonNullable: true,
      validators: [Validators.email, Validators.maxLength(160)],
    }),
    supportPhone: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(32)],
    }),
  });
}

export function createBusinessUserOnboardingForm(
  defaultFullName = '',
): FormGroup<BusinessUserOnboardingFormModel> {
  return new FormGroup<BusinessUserOnboardingFormModel>({
    brandId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    fullName: new FormControl(defaultFullName, {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(2),
        Validators.maxLength(120),
      ],
    }),
    phone: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(6),
        Validators.maxLength(30),
        Validators.pattern(/^[0-9+\-\s()]{6,30}$/),
      ],
    }),
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(64)],
    }),
    regionId: new FormControl('', { nonNullable: true }),
    department: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
    function: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
    designation: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
  });
}

@Component({
  selector: 'app-onboarding',
  standalone: true,
  imports: [ReactiveFormsModule, ThemeToggleComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col bg-app text-primary">
      <header class="sticky top-0 z-20 border-b border-border bg-surface/95 px-4 py-3 backdrop-blur sm:px-6">
        <div class="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-contrast"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                package_2
              </span>
            </div>
            <div>
              <p class="font-display text-title-md font-bold text-primary">
                RevLog 2.0 Onboarding
              </p>
              <p class="font-mono text-mono-sm text-muted">{{ authService.me()?.email }}</p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <app-theme-toggle />
            <button
              type="button"
              (click)="onSignOut()"
              class="rl-btn-secondary px-4 text-label-sm font-semibold"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                logout
              </span>
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main class="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <section class="rl-card sm:p-8">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span class="rl-badge-neutral">Workspace Provisioning</span>
              <h1 class="mt-3 font-display text-headline-lg text-primary">
                Welcome to RevLog 2.0
              </h1>
              <p class="mt-1.5 text-body-md text-secondary">
                Choose your account path below. Each Brand Admin or Business User belongs
                exclusively to a single brand workspace.
              </p>
            </div>
          </div>

          <div class="mt-6 grid gap-4 sm:grid-cols-2">
            <button
              type="button"
              (click)="selectMode('BRAND')"
              [attr.aria-pressed]="selectedMode() === 'BRAND'"
              [class]="
                selectedMode() === 'BRAND'
                  ? 'flex min-h-touch flex-col items-start rounded-xl border-2 border-accent bg-elevated p-5 text-left transition duration-state'
                  : 'flex min-h-touch flex-col items-start rounded-xl border border-border bg-surface p-5 text-left transition duration-state hover:border-border-strong hover:bg-elevated'
              "
            >
              <div class="flex w-full items-center justify-between">
                <span
                  class="flex h-10 w-10 items-center justify-center rounded-full bg-accent/15 text-accent"
                >
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                    domain_add
                  </span>
                </span>
                @if (selectedMode() === 'BRAND') {
                  <span class="rl-badge-ok">Selected</span>
                }
              </div>
              <span class="mt-3.5 font-display text-headline-sm text-primary">
                Register as a Brand
              </span>
              <span class="mt-1 text-body-sm text-secondary">
                Create a new Brand / Business Unit workspace as Brand Admin (subject to
                Super Admin governance approval).
              </span>
            </button>

            <button
              type="button"
              (click)="selectMode('BUSINESS_USER')"
              [attr.aria-pressed]="selectedMode() === 'BUSINESS_USER'"
              [class]="
                selectedMode() === 'BUSINESS_USER'
                  ? 'flex min-h-touch flex-col items-start rounded-xl border-2 border-accent bg-elevated p-5 text-left transition duration-state'
                  : 'flex min-h-touch flex-col items-start rounded-xl border border-border bg-surface p-5 text-left transition duration-state hover:border-border-strong hover:bg-elevated'
              "
            >
              <div class="flex w-full items-center justify-between">
                <span
                  class="flex h-10 w-10 items-center justify-center rounded-full bg-accent/15 text-accent"
                >
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                    badge
                  </span>
                </span>
                @if (selectedMode() === 'BUSINESS_USER') {
                  <span class="rl-badge-ok">Selected</span>
                }
              </div>
              <span class="mt-3.5 font-display text-headline-sm text-primary">
                Join as a Business User
              </span>
              <span class="mt-1 text-body-sm text-secondary">
                Request membership in an approved Brand for Initiator, Approver,
                Warehouse, Inspection, Closure, or Co-Brand Admin operations.
              </span>
            </button>
          </div>

          @if (errorMessage()) {
            <div
              role="alert"
              class="mt-6 flex items-start gap-2.5 rounded-lg border border-status-danger bg-status-danger-bg p-3.5 text-body-md text-status-danger-fg"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                error
              </span>
              <span>{{ errorMessage() }}</span>
            </div>
          }

          @if (selectedMode() === 'BRAND') {
            <form
              [formGroup]="brandForm"
              (ngSubmit)="onSubmitBrand()"
              class="mt-6 space-y-5 border-t border-border pt-6"
            >
              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="brandName" class="rl-label">Brand Name *</label>
                  <input
                    id="brandName"
                    type="text"
                    formControlName="brandName"
                    placeholder="e.g., Bansa Power Tools"
                    class="rl-input mt-1.5"
                  />
                  @if (
                    brandForm.controls.brandName.touched &&
                    brandForm.controls.brandName.invalid
                  ) {
                    <p class="mt-1 text-body-sm text-status-danger">
                      Brand Name is required (minimum 2 characters).
                    </p>
                  }
                </div>

                <div>
                  <label for="location" class="rl-label">Headquarters / Location *</label>
                  <input
                    id="location"
                    type="text"
                    formControlName="location"
                    placeholder="e.g., Bengaluru, India"
                    class="rl-input mt-1.5"
                  />
                  @if (
                    brandForm.controls.location.touched &&
                    brandForm.controls.location.invalid
                  ) {
                    <p class="mt-1 text-body-sm text-status-danger">
                      Location is required.
                    </p>
                  }
                </div>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="ownerFullName" class="rl-label">
                    Brand Admin Full Name *
                  </label>
                  <input
                    id="ownerFullName"
                    type="text"
                    formControlName="ownerFullName"
                    placeholder="Your full name"
                    class="rl-input mt-1.5"
                  />
                </div>

                <div>
                  <label for="ownerPhone" class="rl-label">Brand Admin Phone</label>
                  <input
                    id="ownerPhone"
                    type="tel"
                    formControlName="ownerPhone"
                    placeholder="+91 98765 43210"
                    class="rl-input mt-1.5 font-mono"
                  />
                </div>
              </div>

              <div>
                <label for="warehouseAddress" class="rl-label">
                  Primary Return Warehouse Address *
                </label>
                <textarea
                  id="warehouseAddress"
                  rows="3"
                  formControlName="warehouseAddress"
                  placeholder="Full plant / central return warehouse destination address shown to Transporters"
                  class="rl-input mt-1.5"
                ></textarea>
                @if (
                  brandForm.controls.warehouseAddress.touched &&
                  brandForm.controls.warehouseAddress.invalid
                ) {
                  <p class="mt-1 text-body-sm text-status-danger">
                    Warehouse address is required (minimum 5 characters).
                  </p>
                }
              </div>

              <fieldset class="rl-subpanel">
                <legend class="px-2 text-label-sm font-semibold uppercase tracking-wider text-muted">
                  Company Details (Optional — Used on Branded Dealer Emails)
                </legend>
                <div class="mt-2 grid gap-4 sm:grid-cols-3">
                  <div>
                    <label for="gstTaxId" class="block text-label-sm text-secondary">
                      GST / Tax ID
                    </label>
                    <input
                      id="gstTaxId"
                      type="text"
                      formControlName="gstTaxId"
                      placeholder="29AAACB1234F1Z5"
                      class="rl-input mt-1 bg-surface font-mono"
                    />
                  </div>
                  <div>
                    <label for="supportEmail" class="block text-label-sm text-secondary">
                      Support Email
                    </label>
                    <input
                      id="supportEmail"
                      type="email"
                      formControlName="supportEmail"
                      placeholder="returns@brand.com"
                      class="rl-input mt-1 bg-surface font-mono"
                    />
                  </div>
                  <div>
                    <label for="supportPhone" class="block text-label-sm text-secondary">
                      Support Phone
                    </label>
                    <input
                      id="supportPhone"
                      type="tel"
                      formControlName="supportPhone"
                      placeholder="+91 80 4000 1000"
                      class="rl-input mt-1 bg-surface font-mono"
                    />
                  </div>
                </div>
              </fieldset>

              <div class="rl-subpanel flex flex-wrap items-center justify-between gap-4">
                <div>
                  <label for="brandLogo" class="rl-label">
                    Brand Logo (Optional — PNG, JPG, WebP, or SVG)
                  </label>
                  <p class="mt-0.5 text-body-sm text-muted">
                    Auto-compressed on device before uploading to Supabase Storage.
                  </p>
                  <input
                    id="brandLogo"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    (change)="onLogoSelected($event)"
                    class="mt-2.5 text-body-sm text-secondary file:mr-3 file:rounded-full file:border-0 file:bg-brand file:px-4 file:py-2 file:text-label-sm file:font-semibold file:text-brand-contrast hover:file:bg-brand-hover"
                  />
                </div>

                <div class="flex items-center gap-3">
                  @if (uploadingLogo()) {
                    <span class="rl-badge-info">Compressing & uploading...</span>
                  }
                  @if (uploadedLogoUrl()) {
                    <div class="flex items-center gap-2.5 rounded-full border border-border bg-surface px-3.5 py-1.5">
                      <img
                        [src]="uploadedLogoUrl()"
                        alt="Uploaded brand logo preview"
                        class="h-8 w-8 rounded-full object-contain"
                      />
                      <span class="text-label-sm font-semibold text-status-ok">
                        Logo Ready
                      </span>
                    </div>
                  }
                </div>
              </div>

              <div class="flex justify-end pt-2">
                <button
                  type="submit"
                  [disabled]="submitting() || uploadingLogo()"
                  class="rl-btn-primary px-6"
                >
                  <span>
                    {{ submitting() ? 'Submitting Brand...' : 'Submit Brand for Approval' }}
                  </span>
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_forward
                  </span>
                </button>
              </div>
            </form>
          } @else {
            <form
              [formGroup]="businessUserForm"
              (ngSubmit)="onSubmitBusinessUser()"
              class="mt-6 space-y-5 border-t border-border pt-6"
            >
              <div>
                <label for="brandId" class="rl-label">Select Approved Brand *</label>
                @if (loadingBrands()) {
                  <div class="mt-1.5">
                    <app-skeleton variant="select" />
                  </div>
                } @else {
                  <select
                    id="brandId"
                    formControlName="brandId"
                    (change)="onSelectedBrandChanged()"
                    class="rl-input mt-1.5"
                  >
                    <option value="">-- Select your Brand organization --</option>
                    @for (brand of approvedBrands(); track brand.id) {
                      <option [value]="brand.id">
                        {{ brand.name }}{{ brand.location ? ' — ' + brand.location : '' }}
                      </option>
                    }
                  </select>
                }
                @if (approvedBrands().length === 0 && !loadingBrands()) {
                  <p class="mt-2 text-body-sm text-status-warn">
                    No approved brands are available yet. Ask your Brand Admin to register
                    and receive Super Admin approval first.
                  </p>
                }
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="fullName" class="rl-label">Full Name *</label>
                  <input
                    id="fullName"
                    type="text"
                    formControlName="fullName"
                    placeholder="Your full name"
                    class="rl-input mt-1.5"
                  />
                </div>

                <div>
                  <label for="phone" class="rl-label">Mobile / Contact Phone *</label>
                  <input
                    id="phone"
                    type="tel"
                    formControlName="phone"
                    placeholder="+91 98765 43210"
                    class="rl-input mt-1.5 font-mono"
                  />
                </div>
              </div>

              <!-- Step 3B Optional Employee & Region Metadata -->
              <fieldset class="rl-subpanel">
                <legend class="px-2 text-label-sm font-semibold uppercase tracking-wider text-muted">
                  Organization Profile (Optional — Editable by Brand Admin)
                </legend>
                <div class="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label for="empCode" class="block text-label-sm text-secondary">
                      Employee Code
                    </label>
                    <input
                      id="empCode"
                      type="text"
                      formControlName="code"
                      placeholder="Auto USR-XXXX if blank"
                      class="rl-input mt-1 bg-surface font-mono"
                    />
                  </div>

                  <div>
                    <label for="empRegion" class="block text-label-sm text-secondary">
                      {{ selectedBrandRegionAlias() }}
                    </label>
                    @if (loadingRegions()) {
                      <div class="mt-1">
                        <app-skeleton variant="select" />
                      </div>
                    } @else {
                      <select
                        id="empRegion"
                        formControlName="regionId"
                        class="rl-input mt-1 bg-surface"
                      >
                        <option value="">-- Optional --</option>
                        @for (r of selectedBrandRegions(); track r.id) {
                          <option [value]="r.id">{{ r.label }}</option>
                        }
                      </select>
                    }
                  </div>

                  <div>
                    <label for="empDept" class="block text-label-sm text-secondary">
                      Department
                    </label>
                    <input
                      id="empDept"
                      type="text"
                      formControlName="department"
                      placeholder="e.g., Supply Chain"
                      class="rl-input mt-1 bg-surface"
                    />
                  </div>

                  <div>
                    <label for="empFunc" class="block text-label-sm text-secondary">
                      Function
                    </label>
                    <input
                      id="empFunc"
                      type="text"
                      formControlName="function"
                      placeholder="e.g., Reverse Logistics"
                      class="rl-input mt-1 bg-surface"
                    />
                  </div>

                  <div class="sm:col-span-2">
                    <label for="empDesig" class="block text-label-sm text-secondary">
                      Designation
                    </label>
                    <input
                      id="empDesig"
                      type="text"
                      formControlName="designation"
                      placeholder="e.g., Area Sales Manager"
                      class="rl-input mt-1 bg-surface"
                    />
                  </div>
                </div>
              </fieldset>

              <div class="flex justify-end pt-2">
                <button
                  type="submit"
                  [disabled]="submitting() || approvedBrands().length === 0"
                  class="rl-btn-primary px-6"
                >
                  <span>
                    {{ submitting() ? 'Submitting Request...' : 'Request Brand Access' }}
                  </span>
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_forward
                  </span>
                </button>
              </div>
            </form>
          }
        </section>
      </main>
    </div>
  `,
})
export class OnboardingComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly onboardingApi = inject(OnboardingApiService);
  private readonly router = inject(Router);

  readonly selectedMode = signal<OnboardingPathChoice>('BRAND');
  readonly approvedBrands = signal<ApprovedBrandOption[]>([]);
  readonly selectedBrandRegionAlias = signal<string>('Regions');
  readonly selectedBrandRegions = signal<Array<{ id: string; label: string }>>([]);
  readonly loadingBrands = signal<boolean>(false);
  readonly loadingRegions = signal<boolean>(false);
  readonly uploadingLogo = signal<boolean>(false);
  readonly uploadedLogoUrl = signal<string | null>(null);
  readonly submitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly brandForm: FormGroup<BrandOnboardingFormModel>;
  readonly businessUserForm: FormGroup<BusinessUserOnboardingFormModel>;

  constructor() {
    const googleMeta = this.authService.session()?.user?.user_metadata ?? {};
    const defaultName =
      typeof googleMeta['full_name'] === 'string'
        ? googleMeta['full_name']
        : typeof googleMeta['name'] === 'string'
          ? googleMeta['name']
          : '';
    const defaultEmail = this.authService.me()?.email ?? '';

    this.brandForm = createBrandOnboardingForm(defaultName, defaultEmail);
    this.businessUserForm = createBusinessUserOnboardingForm(defaultName);
  }

  ngOnInit(): void {
    void this.fetchApprovedBrands();
  }

  selectMode(mode: OnboardingPathChoice): void {
    this.selectedMode.set(mode);
    this.errorMessage.set(null);
  }

  async onSelectedBrandChanged(): Promise<void> {
    const brandId = this.businessUserForm.controls.brandId.value.trim();
    this.businessUserForm.controls.regionId.setValue('');
    if (!brandId) {
      this.selectedBrandRegionAlias.set('Regions');
      this.selectedBrandRegions.set([]);
      return;
    }

    this.loadingRegions.set(true);
    try {
      const res = await firstValueFrom(this.onboardingApi.listBrandRegions(brandId));
      this.selectedBrandRegionAlias.set(res.regionAlias || 'Regions');
      this.selectedBrandRegions.set(res.regions ?? []);
    } catch {
      this.selectedBrandRegionAlias.set('Regions');
      this.selectedBrandRegions.set([]);
    } finally {
      this.loadingRegions.set(false);
    }
  }

  async onLogoSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    this.uploadingLogo.set(true);
    this.errorMessage.set(null);

    try {
      const publicUrl = await this.onboardingApi.compressAndUploadBrandLogo(file);
      this.uploadedLogoUrl.set(publicUrl);
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Brand logo upload failed',
      );
    } finally {
      this.uploadingLogo.set(false);
    }
  }

  async onSubmitBrand(): Promise<void> {
    this.brandForm.markAllAsTouched();
    if (this.brandForm.invalid) {
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);

    const raw = this.brandForm.getRawValue();
    try {
      await firstValueFrom(
        this.onboardingApi.registerBrand({
          brandName: raw.brandName,
          ownerFullName: raw.ownerFullName,
          ownerPhone: raw.ownerPhone || undefined,
          location: raw.location,
          warehouseAddress: raw.warehouseAddress,
          companyDetails: {
            gstTaxId: raw.gstTaxId || undefined,
            supportEmail: raw.supportEmail || undefined,
            supportPhone: raw.supportPhone || undefined,
          },
          logoUrl: this.uploadedLogoUrl() ?? undefined,
        }),
      );

      await this.authService.refreshProfile();
      await this.router.navigateByUrl('/account-status');
    } catch (err) {
      this.errorMessage.set(
        this.extractErrorMessage(err, 'Unable to complete Brand registration'),
      );
    } finally {
      this.submitting.set(false);
    }
  }

  async onSubmitBusinessUser(): Promise<void> {
    this.businessUserForm.markAllAsTouched();
    if (this.businessUserForm.invalid) {
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);

    const raw = this.businessUserForm.getRawValue();
    try {
      await firstValueFrom(
        this.onboardingApi.registerBusinessUser({
          brandId: raw.brandId,
          fullName: raw.fullName,
          phone: raw.phone,
          code: raw.code.trim() || undefined,
          regionId: raw.regionId.trim() || undefined,
          department: raw.department.trim() || undefined,
          function: raw.function.trim() || undefined,
          designation: raw.designation.trim() || undefined,
        }),
      );

      await this.authService.refreshProfile();
      await this.router.navigateByUrl('/account-status');
    } catch (err) {
      this.errorMessage.set(
        this.extractErrorMessage(err, 'Unable to submit Business User request'),
      );
    } finally {
      this.submitting.set(false);
    }
  }

  onSignOut(): void {
    void this.authService.signOut();
  }

  private async fetchApprovedBrands(): Promise<void> {
    this.loadingBrands.set(true);
    try {
      const brands = await firstValueFrom(this.onboardingApi.listApprovedBrands());
      this.approvedBrands.set(brands);
    } catch {
      this.approvedBrands.set([]);
    } finally {
      this.loadingBrands.set(false);
    }
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (typeof err === 'object' && err !== null && 'error' in err) {
      const httpErr = err as {
        error?: { error?: { message?: string | string[] } };
      };
      const apiMsg = httpErr.error?.error?.message;
      if (Array.isArray(apiMsg)) {
        return apiMsg.join(', ');
      }
      if (typeof apiMsg === 'string') {
        return apiMsg;
      }
    }
    if (err instanceof Error) {
      return err.message;
    }
    return fallback;
  }
}
