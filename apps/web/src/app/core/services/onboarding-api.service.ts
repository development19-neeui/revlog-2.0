import { inject, Injectable } from '@angular/core';
import type {
  ApprovedBrandOption,
  BrandCompanyDetails,
  BrandLogoSignedUploadResponse,
  OnboardingBrandRegionsResponse,
  OnboardingResultResponse,
} from '@revlog/shared-types';
import imageCompression from 'browser-image-compression';
import { firstValueFrom, Observable } from 'rxjs';
import { ApiService } from './api.service';
import { SupabaseClientService } from './supabase-client.service';

export interface RegisterBrandPayload {
  brandName: string;
  ownerFullName: string;
  ownerPhone?: string;
  location: string;
  warehouseAddress: string;
  companyDetails?: BrandCompanyDetails;
  logoUrl?: string;
}

export interface RegisterBusinessUserPayload {
  brandId: string;
  fullName: string;
  phone: string;
  code?: string;
  regionId?: string;
  department?: string;
  function?: string;
  designation?: string;
}

const ALLOWED_LOGO_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);
const MAX_LOGO_BYTES = 2_097_152; // 2 MB

@Injectable({
  providedIn: 'root',
})
export class OnboardingApiService {
  private readonly api = inject(ApiService);
  private readonly supabaseClient = inject(SupabaseClientService);

  listApprovedBrands(): Observable<ApprovedBrandOption[]> {
    return this.api.get<ApprovedBrandOption[]>('/onboarding/brands');
  }

  listBrandRegions(brandId: string): Observable<OnboardingBrandRegionsResponse> {
    return this.api.get<OnboardingBrandRegionsResponse>(
      `/onboarding/brands/${brandId}/regions`,
    );
  }

  registerBrand(payload: RegisterBrandPayload): Observable<OnboardingResultResponse> {
    return this.api.post<OnboardingResultResponse, RegisterBrandPayload>(
      '/onboarding/brand',
      payload,
    );
  }

  registerBusinessUser(
    payload: RegisterBusinessUserPayload,
  ): Observable<OnboardingResultResponse> {
    return this.api.post<OnboardingResultResponse, RegisterBusinessUserPayload>(
      '/onboarding/business-user',
      payload,
    );
  }

  async compressAndUploadBrandLogo(file: File): Promise<string> {
    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      throw new Error('Logo must be a PNG, JPEG, WebP, or SVG image.');
    }

    let uploadBlob: File | Blob = file;
    if (file.type !== 'image/svg+xml') {
      uploadBlob = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 512,
        useWebWorker: true,
      });
    }

    if (uploadBlob.size > MAX_LOGO_BYTES) {
      throw new Error('Compressed brand logo exceeds the 2 MB limit.');
    }

    const signed = await firstValueFrom(
      this.api.post<
        BrandLogoSignedUploadResponse,
        { fileName: string; contentType: string; fileSizeBytes: number }
      >('/onboarding/brand-logo/signed-url', {
        fileName: file.name,
        contentType: file.type,
        fileSizeBytes: uploadBlob.size,
      }),
    );

    await this.supabaseClient.uploadToSignedStorageUrl(
      'brand-logos',
      signed.path,
      signed.token,
      uploadBlob,
      file.type,
    );

    return signed.publicUrl;
  }
}
