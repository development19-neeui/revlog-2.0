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
  });
}

@Component({
  selector: 'app-onboarding',
  standalone: true,
  imports: [ReactiveFormsModule, ThemeToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex min-h-screen flex-col bg-app text-primary">
      <header class="border-b border-border bg-surface px-4 py-3 sm:px-6">
        <div class="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-md bg-brand font-bold text-brand-contrast"
            >
              RL
            </div>
            <div>
              <p class="text-base font-bold text-primary">RevLog 2.0 Onboarding</p>
              <p class="text-xs text-muted">{{ authService.me()?.email }}</p>
            </div>
          </div>

          <div class="flex items-center gap-2.5">
            <app-theme-toggle />
            <button
              type="button"
              (click)="onSignOut()"
              class="inline-flex min-h-touch items-center rounded-md border border-border bg-surface px-3.5 py-2 text-sm font-medium text-secondary transition hover:bg-elevated hover:text-primary"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main class="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
        <section class="rounded-lg border border-border bg-surface p-6 sm:p-8">
          <h1 class="text-2xl font-bold text-primary">Welcome to RevLog 2.0</h1>
          <p class="mt-1.5 text-sm text-secondary">
            Choose how you want to set up your Google account. Internal users belong to a
            single brand workspace.
          </p>

          <div class="mt-6 grid gap-4 sm:grid-cols-2">
            <button
              type="button"
              (click)="selectMode('BRAND')"
              [class]="
                selectedMode() === 'BRAND'
                  ? 'flex min-h-touch flex-col items-start rounded-lg border-2 border-brand bg-elevated p-4 text-left transition'
                  : 'flex min-h-touch flex-col items-start rounded-lg border border-border bg-surface p-4 text-left transition hover:bg-elevated'
              "
            >
              <span class="text-base font-bold text-primary">Register as a Brand</span>
              <span class="mt-1 text-xs text-secondary">
                Create a new Brand / Business Unit workspace as Brand Admin (requires
                Super Admin approval).
              </span>
            </button>

            <button
              type="button"
              (click)="selectMode('BUSINESS_USER')"
              [class]="
                selectedMode() === 'BUSINESS_USER'
                  ? 'flex min-h-touch flex-col items-start rounded-lg border-2 border-brand bg-elevated p-4 text-left transition'
                  : 'flex min-h-touch flex-col items-start rounded-lg border border-border bg-surface p-4 text-left transition hover:bg-elevated'
              "
            >
              <span class="text-base font-bold text-primary">
                Join as a Business User
              </span>
              <span class="mt-1 text-xs text-secondary">
                Join an existing approved Brand for Initiator, Approver, Warehouse,
                Inspection, or Closure operations.
              </span>
            </button>
          </div>

          @if (errorMessage()) {
            <div
              role="alert"
              class="mt-6 rounded-md border border-status-danger bg-status-danger-bg p-3.5 text-sm text-status-danger"
            >
              {{ errorMessage() }}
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
                  <label
                    for="brandName"
                    class="block text-sm font-medium text-primary"
                  >
                    Brand Name *
                  </label>
                  <input
                    id="brandName"
                    type="text"
                    formControlName="brandName"
                    placeholder="e.g., Bansa Power Tools"
                    class="mt-1.5 w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
                  />
                  @if (
                    brandForm.controls.brandName.touched &&
                    brandForm.controls.brandName.invalid
                  ) {
                    <p class="mt-1 text-xs text-status-danger">
                      Brand Name is required (minimum 2 characters).
                    </p>
                  }
                </div>

                <div>
                  <label
                    for="location"
                    class="block text-sm font-medium text-primary"
                  >
                    Headquarters / Location *
                  </label>
                  <input
                    id="location"
                    type="text"
                    formControlName="location"
                    placeholder="e.g., Bengaluru, India"
                    class="mt-1.5 w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
                  />
                  @if (
                    brandForm.controls.location.touched &&
                    brandForm.controls.location.invalid
                  ) {
                    <p class="mt-1 text-xs text-status-danger">
                      Location is required.
                    </p>
                  }
                </div>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    for="ownerFullName"
                    class="block text-sm font-medium text-primary"
                  >
                    Brand Admin Full Name *
                  </label>
                  <input
                    id="ownerFullName"
                    type="text"
                    formControlName="ownerFullName"
                    placeholder="Your full name"
                    class="mt-1.5 w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    for="ownerPhone"
                    class="block text-sm font-medium text-primary"
                  >
                    Brand Admin Phone
                  </label>
                  <input
                    id="ownerPhone"
                    type="tel"
                    formControlName="ownerPhone"
                    placeholder="+91 98765 43210"
                    class="mt-1.5 w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  for="warehouseAddress"
                  class="block text-sm font-medium text-primary"
                >
                  Primary Return Warehouse Address *
                </label>
                <textarea
                  id="warehouseAddress"
                  rows="3"
                  formControlName="warehouseAddress"
                  placeholder="Full plant / central return warehouse shipping address shown to Transporters"
                  class="mt-1.5 w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
                ></textarea>
                @if (
                  brandForm.controls.warehouseAddress.touched &&
                  brandForm.controls.warehouseAddress.invalid
                ) {
                  <p class="mt-1 text-xs text-status-danger">
                    Warehouse address is required (minimum 5 characters).
                  </p>
                }
              </div>

              <fieldset class="rounded-md border border-border bg-elevated p-4">
                <legend class="px-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  Company Details (Optional — Used on Dealer Notifications)
                </legend>
                <div class="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label
                      for="gstTaxId"
                      class="block text-xs font-medium text-secondary"
                    >
                      GST / Tax ID
                    </label>
                    <input
                      id="gstTaxId"
                      type="text"
                      formControlName="gstTaxId"
                      placeholder="29AAACB1234F1Z5"
                      class="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-primary focus:border-brand focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      for="supportEmail"
                      class="block text-xs font-medium text-secondary"
                    >
                      Support Email
                    </label>
                    <input
                      id="supportEmail"
                      type="email"
                      formControlName="supportEmail"
                      placeholder="returns@brand.com"
                      class="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-primary focus:border-brand focus:outline-none"
                    />
                    @if (
                      brandForm.controls.supportEmail.touched &&
                      brandForm.controls.supportEmail.invalid
                    ) {
                      <p class="mt-1 text-xs text-status-danger">
                        Enter a valid support email address.
                      </p>
                    }
                  </div>
                  <div>
                    <label
                      for="supportPhone"
                      class="block text-xs font-medium text-secondary"
                    >
                      Support Phone
                    </label>
                    <input
                      id="supportPhone"
                      type="tel"
                      formControlName="supportPhone"
                      placeholder="+91 80 4000 1000"
                      class="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-primary focus:border-brand focus:outline-none"
                    />
                  </div>
                </div>
              </fieldset>

              <div>
                <label for="brandLogo" class="block text-sm font-medium text-primary">
                  Brand Logo (Optional — PNG, JPG, WebP, or SVG, auto-compressed)
                </label>
                <div class="mt-2 flex flex-wrap items-center gap-4">
                  <input
                    id="brandLogo"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    (change)="onLogoSelected($event)"
                    class="text-sm text-secondary"
                  />
                  @if (uploadingLogo()) {
                    <span class="text-xs font-medium text-status-info">
                      Compressing & uploading logo...
                    </span>
                  }
                  @if (uploadedLogoUrl()) {
                    <div class="flex items-center gap-2 rounded-md border border-border bg-elevated px-3 py-1.5">
                      <img
                        [src]="uploadedLogoUrl()"
                        alt="Uploaded brand logo preview"
                        class="h-8 w-8 rounded object-contain"
                      />
                      <span class="text-xs font-medium text-status-ok">Logo uploaded</span>
                    </div>
                  }
                </div>
              </div>

              <div class="flex justify-end pt-2">
                <button
                  type="submit"
                  [disabled]="submitting() || uploadingLogo()"
                  class="inline-flex min-h-touch items-center justify-center rounded-md bg-brand px-6 py-2.5 text-sm font-semibold text-brand-contrast transition hover:bg-brand-hover disabled:opacity-60"
                >
                  {{ submitting() ? 'Submitting Brand...' : 'Submit Brand for Approval' }}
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
                <label for="brandId" class="block text-sm font-medium text-primary">
                  Select Approved Brand *
                </label>
                <select
                  id="brandId"
                  formControlName="brandId"
                  class="mt-1.5 w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
                >
                  <option value="">-- Select your Brand organization --</option>
                  @for (brand of approvedBrands(); track brand.id) {
                    <option [value]="brand.id">
                      {{ brand.name }}{{ brand.location ? ' — ' + brand.location : '' }}
                    </option>
                  }
                </select>
                @if (approvedBrands().length === 0 && !loadingBrands()) {
                  <p class="mt-1.5 text-xs text-status-warn">
                    No approved brands are available yet. Ask your Brand Admin to register
                    and get Super Admin approval first.
                  </p>
                }
                @if (
                  businessUserForm.controls.brandId.touched &&
                  businessUserForm.controls.brandId.invalid
                ) {
                  <p class="mt-1 text-xs text-status-danger">
                    Please select an approved Brand.
                  </p>
                }
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="fullName" class="block text-sm font-medium text-primary">
                    Full Name *
                  </label>
                  <input
                    id="fullName"
                    type="text"
                    formControlName="fullName"
                    placeholder="Your full name"
                    class="mt-1.5 w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
                  />
                  @if (
                    businessUserForm.controls.fullName.touched &&
                    businessUserForm.controls.fullName.invalid
                  ) {
                    <p class="mt-1 text-xs text-status-danger">
                      Full Name is required (minimum 2 characters).
                    </p>
                  }
                </div>

                <div>
                  <label for="phone" class="block text-sm font-medium text-primary">
                    Mobile / Contact Phone *
                  </label>
                  <input
                    id="phone"
                    type="tel"
                    formControlName="phone"
                    placeholder="+91 98765 43210"
                    class="mt-1.5 w-full rounded-md border border-border bg-app px-3.5 py-2.5 text-sm text-primary focus:border-brand focus:outline-none"
                  />
                  @if (
                    businessUserForm.controls.phone.touched &&
                    businessUserForm.controls.phone.invalid
                  ) {
                    <p class="mt-1 text-xs text-status-danger">
                      Enter a valid phone number (minimum 6 digits).
                    </p>
                  }
                </div>
              </div>

              <div class="flex justify-end pt-2">
                <button
                  type="submit"
                  [disabled]="submitting() || approvedBrands().length === 0"
                  class="inline-flex min-h-touch items-center justify-center rounded-md bg-brand px-6 py-2.5 text-sm font-semibold text-brand-contrast transition hover:bg-brand-hover disabled:opacity-60"
                >
                  {{
                    submitting()
                      ? 'Submitting Request...'
                      : 'Request Brand Access'
                  }}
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
  readonly loadingBrands = signal<boolean>(false);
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
