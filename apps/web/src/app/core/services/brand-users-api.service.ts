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
  ): Observable<BrandBusinessUserRecord> {
    return this.api.put<BrandBusinessUserRecord, { roles: RoleKey[] }>(
      `/admin/users/${userId}/roles`,
      { roles },
    );
  }
}
