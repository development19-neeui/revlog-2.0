import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  ApiSuccessEnvelope,
  BulkProductUpsertResponse,
  CustomMetadataRecord,
  DealerRecord,
  MetadataGroupSettingDto,
  MetadataKey,
  PaginatedResult,
  ProductRecord,
  TransporterRecord,
} from '@revlog/shared-types';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { ApiService } from './api.service';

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
  sku: string;
  name: string;
  productTypeId?: string | null;
  productGroupId?: string | null;
  productCategoryId?: string | null;
}

export interface DealerMutationPayload {
  name: string;
  companyName?: string;
  businessType?: string;
  customerType?: string;
  email?: string;
  phone?: string;
  address: string;
  regionId: string;
}

export interface TransporterMutationPayload {
  name: string;
  regionIds: string[];
  email: string;
  phone?: string;
  requirements?: Record<string, unknown>;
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

  // Products (No pricing — LP-08; Metadata UUIDs — Step 3A)
  listProducts(
    search?: string,
    page = 1,
    limit = 25,
  ): Observable<PaginatedResult<ProductRecord>> {
    return this.api.get<PaginatedResult<ProductRecord>>('/admin/products', {
      search: search?.trim() || undefined,
      page,
      limit,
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

  downloadProductTemplate(): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/admin/products/template`, {
      responseType: 'blob',
    });
  }

  bulkUploadProducts(
    file: File,
    dryRun = false,
  ): Observable<BulkProductUpsertResponse> {
    const formData = new FormData();
    formData.append('file', file);
    const params = new HttpParams().set('dryRun', String(dryRun));
    return this.http
      .post<ApiSuccessEnvelope<BulkProductUpsertResponse>>(
        `${this.baseUrl}/admin/products/bulk`,
        formData,
        { params },
      )
      .pipe(map((envelope) => envelope.data));
  }

  // Dealers
  listDealers(search?: string, regionId?: string): Observable<DealerRecord[]> {
    return this.api.get<DealerRecord[]>('/admin/dealers', {
      search: search?.trim() || undefined,
      regionId: regionId?.trim() || undefined,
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
  ): Observable<TransporterRecord[]> {
    return this.api.get<TransporterRecord[]>('/admin/transporters', {
      search: search?.trim() || undefined,
      regionId: regionId?.trim() || undefined,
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
