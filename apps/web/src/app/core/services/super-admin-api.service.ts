import { inject, Injectable } from '@angular/core';
import type {
  BrandGovernanceRecord,
  BrandStatus,
  SuperAdminAllowlistEntry,
} from '@revlog/shared-types';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export interface UpdateBrandStatusPayload {
  status: 'APPROVED' | 'ON_HOLD' | 'REJECTED';
  remarks?: string;
}

@Injectable({
  providedIn: 'root',
})
export class SuperAdminApiService {
  private readonly api = inject(ApiService);

  listBrands(status?: BrandStatus): Observable<BrandGovernanceRecord[]> {
    return this.api.get<BrandGovernanceRecord[]>('/admin/super/brands', {
      status,
    });
  }

  updateBrandStatus(
    brandId: string,
    payload: UpdateBrandStatusPayload,
  ): Observable<BrandGovernanceRecord> {
    return this.api.patch<BrandGovernanceRecord, UpdateBrandStatusPayload>(
      `/admin/super/brands/${brandId}/status`,
      payload,
    );
  }

  listAllowlist(): Observable<SuperAdminAllowlistEntry[]> {
    return this.api.get<SuperAdminAllowlistEntry[]>('/admin/super/allowlist');
  }

  addAllowlistEmail(email: string): Observable<SuperAdminAllowlistEntry> {
    return this.api.post<SuperAdminAllowlistEntry, { email: string }>(
      '/admin/super/allowlist',
      { email },
    );
  }

  removeAllowlistEmail(id: string): Observable<{ deletedId: string }> {
    return this.api.delete<{ deletedId: string }>(`/admin/super/allowlist/${id}`);
  }
}
