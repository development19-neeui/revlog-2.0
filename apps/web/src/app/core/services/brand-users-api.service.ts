import { inject, Injectable } from '@angular/core';
import type {
  BrandBusinessUserRecord,
  MembershipStatus,
  RoleKey,
} from '@revlog/shared-types';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export interface DecideBusinessUserPayload {
  status: 'APPROVED' | 'REJECTED';
  roles?: RoleKey[];
  is_brand_admin?: boolean;
  code?: string;
  regionId?: string | null;
  department?: string;
  function?: string;
  designation?: string;
}

export interface UpdateBrandUserPayload {
  roles?: RoleKey[];
  is_brand_admin?: boolean;
  code?: string;
  regionId?: string | null;
  department?: string;
  function?: string;
  designation?: string;
  fullName?: string;
  phone?: string;
}

@Injectable({
  providedIn: 'root',
})
export class BrandUsersApiService {
  private readonly api = inject(ApiService);

  listUsers(status?: MembershipStatus): Observable<BrandBusinessUserRecord[]> {
    return this.api.get<BrandBusinessUserRecord[]>('/admin/users', { status });
  }

  decideUser(
    userId: string,
    payload: DecideBusinessUserPayload,
  ): Observable<BrandBusinessUserRecord> {
    return this.api.patch<BrandBusinessUserRecord, DecideBusinessUserPayload>(
      `/admin/users/${userId}/decision`,
      payload,
    );
  }

  updateRoles(
    userId: string,
    roles: RoleKey[],
    is_brand_admin?: boolean,
  ): Observable<BrandBusinessUserRecord> {
    return this.api.put<
      BrandBusinessUserRecord,
      { roles: RoleKey[]; is_brand_admin?: boolean }
    >(`/admin/users/${userId}/roles`, { roles, is_brand_admin });
  }

  updateUser(
    userId: string,
    payload: UpdateBrandUserPayload,
  ): Observable<BrandBusinessUserRecord> {
    return this.api.patch<BrandBusinessUserRecord, UpdateBrandUserPayload>(
      `/admin/users/${userId}`,
      payload,
    );
  }
}
