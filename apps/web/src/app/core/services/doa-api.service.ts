import { inject, Injectable } from '@angular/core';
import type {
  BulkUpdateStageTatDto,
  CreateDoaRuleDto,
  DoaRuleDto,
  EligibleApproverDto,
  SimulateDoaDto,
  SimulateDoaResultDto,
  StageTatSettingDto,
  TatStage,
  UpdateDoaRuleDto,
  UpdateSingleStageTatDto,
} from '@revlog/shared-types';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class DoaApiService {
  private readonly api = inject(ApiService);

  listEligibleApprovers(): Observable<EligibleApproverDto[]> {
    return this.api.get<EligibleApproverDto[]>('/admin/doa/approvers');
  }

  listRules(): Observable<DoaRuleDto[]> {
    return this.api.get<DoaRuleDto[]>('/admin/doa');
  }

  createRule(payload: CreateDoaRuleDto): Observable<DoaRuleDto> {
    return this.api.post<DoaRuleDto, CreateDoaRuleDto>('/admin/doa', payload);
  }

  updateRule(id: string, payload: UpdateDoaRuleDto): Observable<DoaRuleDto> {
    return this.api.put<DoaRuleDto, UpdateDoaRuleDto>(
      `/admin/doa/${id}`,
      payload,
    );
  }

  deleteRule(id: string): Observable<{ deleted: true; id: string }> {
    return this.api.delete<{ deleted: true; id: string }>(`/admin/doa/${id}`);
  }

  simulate(payload: SimulateDoaDto): Observable<SimulateDoaResultDto> {
    return this.api.post<SimulateDoaResultDto, SimulateDoaDto>(
      '/admin/doa/simulate',
      payload,
    );
  }

  listTatSettings(): Observable<StageTatSettingDto[]> {
    return this.api.get<StageTatSettingDto[]>('/admin/tat-settings');
  }

  saveTatSettings(
    payload: BulkUpdateStageTatDto,
  ): Observable<StageTatSettingDto[]> {
    return this.api.put<StageTatSettingDto[], BulkUpdateStageTatDto>(
      '/admin/tat-settings',
      payload,
    );
  }

  updateSingleTatSetting(
    stage: TatStage,
    payload: UpdateSingleStageTatDto,
  ): Observable<StageTatSettingDto> {
    return this.api.patch<StageTatSettingDto, UpdateSingleStageTatDto>(
      `/admin/tat-settings/${stage}`,
      payload,
    );
  }
}
