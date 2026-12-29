import { describe, expect, it } from 'vitest';
import {
  createBrandOnboardingForm,
  createBusinessUserOnboardingForm,
} from './onboarding.component';

describe('Step 2 — Onboarding Reactive Forms Validation', () => {
  it('should enforce required Brand Name, Owner Full Name, Location, and Warehouse Address on Brand registration', () => {
    const form = createBrandOnboardingForm();
    expect(form.valid).toBe(false);

    form.patchValue({
      brandName: 'B',
      ownerFullName: 'Dileep',
      location: 'Bengaluru',
      warehouseAddress: '123',
      supportEmail: 'invalid-email',
    });

    expect(form.controls.brandName.hasError('minlength')).toBe(true);
    expect(form.controls.warehouseAddress.hasError('minlength')).toBe(true);
    expect(form.controls.supportEmail.hasError('email')).toBe(true);
    expect(form.valid).toBe(false);

    form.patchValue({
      brandName: 'Bansa Power Tools',
      warehouseAddress: 'Plot 42, Peenya Industrial Area, Bengaluru 560058',
      gstTaxId: '29AAACB1234F1Z5',
      supportEmail: 'returns@bansa.example.com',
      supportPhone: '+91 80 4000 1000',
    });

    expect(form.valid).toBe(true);
  });

  it('should enforce Brand selection, Full Name, and valid Phone on Business User registration', () => {
    const form = createBusinessUserOnboardingForm();
    expect(form.valid).toBe(false);

    form.patchValue({
      brandId: '',
      fullName: 'A',
      phone: 'abc',
    });

    expect(form.controls.brandId.hasError('required')).toBe(true);
    expect(form.controls.fullName.hasError('minlength')).toBe(true);
    expect(form.controls.phone.invalid).toBe(true);

    form.patchValue({
      brandId: '11111111-1111-4111-8111-111111111111',
      fullName: 'Ravi Kumar',
      phone: '+91 98765 43210',
    });

    expect(form.valid).toBe(true);
  });
});
