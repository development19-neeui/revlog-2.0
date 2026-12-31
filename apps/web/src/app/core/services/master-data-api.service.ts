import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  ApiSuccessEnvelope,
  BulkImportErrorDto,
  BulkImportResultDto,
  CustomMetadataRecord,
  DealerRecord,
  MasterStatusFilter,
  MetadataGroupSettingDto,
  MetadataKey,
  PaginatedResult,
  ProductFilterQueryDto,
  ProductRecord,
  TransporterRecord,
} from '@revlog/shared-types';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { ApiService } from './api.service';

export type BulkMasterModule = 'products' | 'dealers' | 'transporters';

export interface CreateMetadataPayload {
  metaKey: MetadataKey;
  metaValue: string;
  description?: string;
  parentId?: string;
  meta?: Record<string, unknown>;
  isActive?: boolean;
}

export interface UpdateMetadataPayload {
  metaValue?: string;
  description?: string | null;
  parentId?: string | null;
  meta?: Record<string, unknown>;
  isActive?: boolean;
}

export interface ProductMutationPayload {
  code: string;
  name: string;
  description?: string | null;
  price?: number;
  status?: boolean;
  productTypeId?: string | null;
  productGroupId?: string | null;
  productCategoryId?: string | null;
}

export interface DealerMutationPayload {
  code?: string;
  name: string;
  companyName?: string;
  businessType?: string;
  customerType?: string;
  email?: string | null;
  phone?: string | null;
  address: string;
  regionId: string;
  status?: boolean;
}

export interface TransporterMutationPayload {
  code?: string;
  name: string;
  regionIds: string[];
  email: string;
  phone?: string | null;
  requirements?: Record<string, unknown>;
  status?: boolean;
}

export function extractBulkImportErrors(err: unknown): BulkImportErrorDto[] {
  if (typeof err !== 'object' || err === null || !('error' in err)) {
    return [];
  }
  const body = (err as { error?: unknown }).error;
  if (typeof body !== 'object' || body === null) {
    return [];
  }
  const topErrors = (body as { errors?: unknown }).errors;
  if (Array.isArray(topErrors)) {
    return topErrors as BulkImportErrorDto[];
  }
  const nestedError = (body as { error?: { errors?: unknown } }).error;
  if (nestedError && Array.isArray(nestedError.errors)) {
    return nestedError.errors as BulkImportErrorDto[];
  }
  return [];
}

@Injectable({
  providedIn: 'root',
})
export class MasterDataApiService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/$/, '');

  // Metadata Group Aliases
  listGroupSettings(): Observable<MetadataGroupSettingDto[]> {
    return this.api.get<MetadataGroupSettingDto[]>('/admin/metadata/groups');
  }

  updateGroupAlias(
    metaKey: MetadataKey,
    aliasLabel: string,
  ): Observable<MetadataGroupSettingDto> {
    return this.api.put<MetadataGroupSettingDto, { aliasLabel: string }>(
      `/admin/metadata/groups/${metaKey}`,
      { aliasLabel },
    );
  }

  // Metadata Items
  listMetadata(
    metaKey?: MetadataKey,
    includeInactive = true,
  ): Observable<CustomMetadataRecord[]> {
    return this.api.get<CustomMetadataRecord[]>('/admin/metadata', {
      metaKey,
      includeInactive,
    });
  }

  createMetadata(payload: CreateMetadataPayload): Observable<CustomMetadataRecord> {
    return this.api.post<CustomMetadataRecord, CreateMetadataPayload>(
      '/admin/metadata',
      payload,
    );
  }

  updateMetadata(
    id: string,
    payload: UpdateMetadataPayload,
  ): Observable<CustomMetadataRecord> {
    return this.api.patch<CustomMetadataRecord, UpdateMetadataPayload>(
      `/admin/metadata/${id}`,
      payload,
    );
  }

  toggleMetadataActive(id: string): Observable<CustomMetadataRecord> {
    return this.api.patch<CustomMetadataRecord, Record<string, never>>(
      `/admin/metadata/${id}/toggle-active`,
      {},
    );
  }

  deleteMetadata(id: string): Observable<{ deleted: true; id: string }> {
    return this.api.delete<{ deleted: true; id: string }>(`/admin/metadata/${id}`);
  }

  // Shared Atomic Bulk Template / Dump / Upload Helpers
  downloadTemplate(module: BulkMasterModule): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/admin/${module}/template`, {
      responseType: 'blob',
    });
  }

  downloadDump(module: BulkMasterModule): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/admin/${module}/export-dump`, {
      responseType: 'blob',
    });
  }

  bulkImport(
    module: BulkMasterModule,
    file: File,
  ): Observable<BulkImportResultDto> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http
      .post<ApiSuccessEnvelope<BulkImportResultDto>>(
        `${this.baseUrl}/admin/${module}/bulk`,
        formData,
      )
      .pipe(map((envelope) => envelope.data));
  }

  // Products
  listProducts(
    search?: string,
    page = 1,
    limit = 25,
    onlyActive?: boolean,
    filters?: ProductFilterQueryDto,
  ): Observable<PaginatedResult<ProductRecord>> {
    return this.api.get<PaginatedResult<ProductRecord>>('/admin/products', {
      search: search?.trim() || undefined,
      page,
      limit,
      onlyActive,
      productTypeId: filters?.productTypeId?.trim() || undefined,
      productGroupId: filters?.productGroupId?.trim() || undefined,
      productCategoryId: filters?.productCategoryId?.trim() || undefined,
      minPrice:
        filters?.minPrice !== undefined && Number.isFinite(filters.minPrice)
          ? filters.minPrice
          : undefined,
      maxPrice:
        filters?.maxPrice !== undefined && Number.isFinite(filters.maxPrice)
          ? filters.maxPrice
          : undefined,
      status:
        filters?.status && filters.status !== 'ALL' ? filters.status : undefined,
    });
  }

  createProduct(payload: ProductMutationPayload): Observable<ProductRecord> {
    return this.api.post<ProductRecord, ProductMutationPayload>(
      '/admin/products',
      payload,
    );
  }

  updateProduct(
    id: string,
    payload: Partial<ProductMutationPayload>,
  ): Observable<ProductRecord> {
    return this.api.patch<ProductRecord, Partial<ProductMutationPayload>>(
      `/admin/products/${id}`,
      payload,
    );
  }

  deleteProduct(id: string): Observable<{ deleted: true; id: string }> {
    return this.api.delete<{ deleted: true; id: string }>(`/admin/products/${id}`);
  }

  // Dealers
  listDealers(
    search?: string,
    regionId?: string,
    status?: MasterStatusFilter,
  ): Observable<DealerRecord[]> {
    return this.api.get<DealerRecord[]>('/admin/dealers', {
      search: search?.trim() || undefined,
      regionId: regionId?.trim() || undefined,
      status: status && status !== 'ALL' ? status : undefined,
    });
  }

  createDealer(payload: DealerMutationPayload): Observable<DealerRecord> {
    return this.api.post<DealerRecord, DealerMutationPayload>(
      '/admin/dealers',
      payload,
    );
  }

  updateDealer(
    id: string,
    payload: Partial<DealerMutationPayload>,
  ): Observable<DealerRecord> {
    return this.api.patch<DealerRecord, Partial<DealerMutationPayload>>(
      `/admin/dealers/${id}`,
      payload,
    );
  }

  deleteDealer(id: string): Observable<{ deleted: true; id: string }> {
    return this.api.delete<{ deleted: true; id: string }>(`/admin/dealers/${id}`);
  }

  // Transporters
  listTransporters(
    search?: string,
    regionId?: string,
    status?: MasterStatusFilter,
  ): Observable<TransporterRecord[]> {
    return this.api.get<TransporterRecord[]>('/admin/transporters', {
      search: search?.trim() || undefined,
      regionId: regionId?.trim() || undefined,
      status: status && status !== 'ALL' ? status : undefined,
    });
  }

  createTransporter(
    payload: TransporterMutationPayload,
  ): Observable<TransporterRecord> {
    return this.api.post<TransporterRecord, TransporterMutationPayload>(
      '/admin/transporters',
      payload,
    );
  }

  updateTransporter(
    id: string,
    payload: Partial<TransporterMutationPayload>,
  ): Observable<TransporterRecord> {
    return this.api.patch<TransporterRecord, Partial<TransporterMutationPayload>>(
      `/admin/transporters/${id}`,
      payload,
    );
  }

  deleteTransporter(id: string): Observable<{ deleted: true; id: string }> {
    return this.api.delete<{ deleted: true; id: string }>(
      `/admin/transporters/${id}`,
    );
  }
}
