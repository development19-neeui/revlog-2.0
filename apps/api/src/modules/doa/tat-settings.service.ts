import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  DEFAULT_STAGE_TAT_SETTINGS,
  TAT_STAGE_LABELS,
  TAT_STAGES,
  type BulkUpdateStageTatDto,
  type StageTatSettingDto,
  type TatStage,
  type UpdateSingleStageTatDto,
} from '@revlog/shared-types';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';

interface StageTatRow {
  id: string;
  brand_id: string;
  stage: TatStage;
  threshold_hours: number;
  escalation_interval_hours: number;
  escalate_after_eta_only: boolean;
  updated_at: string;
}

@Injectable()
export class TatSettingsService {
  constructor(private readonly requestSupabase: RequestSupabaseService) {}

  async listSettings(brandId: string): Promise<StageTatSettingDto[]> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('stage_tat_settings')
      .select('*')
      .eq('brand_id', brandId)
      .returns<StageTatRow[]>();

    if (error) {
      throw new BadRequestException(
        `Failed to fetch Stage TAT settings: ${error.message}`,
      );
    }

    const byStage = new Map<TatStage, StageTatRow>();
    for (const row of data ?? []) {
      byStage.set(row.stage, row);
    }

    return TAT_STAGES.map((stage) => {
      const saved = byStage.get(stage);
      const defaults = DEFAULT_STAGE_TAT_SETTINGS[stage];
      return {
        id: saved?.id ?? null,
        brandId,
        stage,
        stageLabel: TAT_STAGE_LABELS[stage],
        thresholdHours: saved?.threshold_hours ?? defaults.thresholdHours,
        escalationIntervalHours:
          saved?.escalation_interval_hours ?? defaults.escalationIntervalHours,
        escalateAfterEtaOnly:
          saved?.escalate_after_eta_only ?? defaults.escalateAfterEtaOnly,
        isDefault: !saved,
        updatedAt: saved?.updated_at ?? null,
      };
    });
  }

  async bulkUpsertSettings(
    brandId: string,
    dto: BulkUpdateStageTatDto,
  ): Promise<StageTatSettingDto[]> {
    if (!Array.isArray(dto.settings) || dto.settings.length === 0) {
      throw new BadRequestException(
        'Provide at least one Stage TAT setting to save',
      );
    }

    const validStageSet = new Set<string>(TAT_STAGES);
    const seenStages = new Set<TatStage>();
    const nowIso = new Date().toISOString();

    const rowsToUpsert = dto.settings.map((item) => {
      if (!validStageSet.has(item.stage)) {
        throw new BadRequestException(`Invalid stage "${item.stage}"`);
      }
      if (seenStages.has(item.stage)) {
        throw new BadRequestException(
          `Duplicate stage "${item.stage}" in Stage TAT payload`,
        );
      }
      seenStages.add(item.stage);

      if (
        !Number.isInteger(item.thresholdHours) ||
        item.thresholdHours <= 0
      ) {
        throw new BadRequestException(
          `thresholdHours for ${item.stage} must be a positive integer (> 0)`,
        );
      }
      if (
        !Number.isInteger(item.escalationIntervalHours) ||
        item.escalationIntervalHours <= 0
      ) {
        throw new BadRequestException(
          `escalationIntervalHours for ${item.stage} must be a positive integer (> 0)`,
        );
      }

      return {
        brand_id: brandId,
        stage: item.stage,
        threshold_hours: item.thresholdHours,
        escalation_interval_hours: item.escalationIntervalHours,
        escalate_after_eta_only: Boolean(item.escalateAfterEtaOnly),
        updated_at: nowIso,
      };
    });

    const supabase = this.requestSupabase.getClient();
    const { data: upsertedRows, error } = await supabase
      .from('stage_tat_settings')
      .upsert(rowsToUpsert, { onConflict: 'brand_id,stage' })
      .select('*')
      .returns<StageTatRow[]>();

    if (error) {
      if (error.code === '42501') {
        throw new ForbiddenException(error.message);
      }
      throw new BadRequestException(
        `Failed to save Stage TAT settings: ${error.message}`,
      );
    }

    if (!upsertedRows || upsertedRows.length === 0) {
      throw new ForbiddenException(
        'Updating stage_tat_settings affected 0 rows (blocked by RLS policy or insufficient Brand Admin permissions)',
      );
    }

    return this.listSettings(brandId);
  }

  async upsertSingleStage(
    brandId: string,
    stageParam: string,
    dto: UpdateSingleStageTatDto,
  ): Promise<StageTatSettingDto> {
    const validStageSet = new Set<string>(TAT_STAGES);
    if (!validStageSet.has(stageParam)) {
      throw new BadRequestException(`Invalid stage "${stageParam}"`);
    }
    const stage = stageParam as TatStage;

    if (
      !Number.isInteger(dto.threshold_hours) ||
      dto.threshold_hours <= 0
    ) {
      throw new BadRequestException(
        `threshold_hours for ${stage} must be a positive integer (> 0)`,
      );
    }
    if (
      !Number.isInteger(dto.escalation_interval_hours) ||
      dto.escalation_interval_hours <= 0
    ) {
      throw new BadRequestException(
        `escalation_interval_hours for ${stage} must be a positive integer (> 0)`,
      );
    }

    const escalateAfterEtaOnly =
      dto.escalate_after_eta_only !== undefined
        ? Boolean(dto.escalate_after_eta_only)
        : DEFAULT_STAGE_TAT_SETTINGS[stage].escalateAfterEtaOnly;

    const supabase = this.requestSupabase.getClient();
    const { data: upsertedRow, error } = await supabase
      .from('stage_tat_settings')
      .upsert(
        {
          brand_id: brandId,
          stage,
          threshold_hours: dto.threshold_hours,
          escalation_interval_hours: dto.escalation_interval_hours,
          escalate_after_eta_only: escalateAfterEtaOnly,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'brand_id,stage' },
      )
      .select('*')
      .single<StageTatRow>();

    if (error) {
      if (error.code === '42501' || error.code === 'PGRST116') {
        throw new ForbiddenException(
          'Updating stage_tat_settings affected 0 rows (blocked by RLS policy or insufficient Brand Admin permissions)',
        );
      }
      throw new BadRequestException(
        `Failed to save Stage TAT setting for ${stage}: ${error.message}`,
      );
    }

    if (!upsertedRow) {
      throw new ForbiddenException(
        'Updating stage_tat_settings affected 0 rows (blocked by RLS policy)',
      );
    }

    return {
      id: upsertedRow.id,
      brandId: upsertedRow.brand_id,
      stage: upsertedRow.stage,
      stageLabel: TAT_STAGE_LABELS[upsertedRow.stage],
      thresholdHours: upsertedRow.threshold_hours,
      escalationIntervalHours: upsertedRow.escalation_interval_hours,
      escalateAfterEtaOnly: upsertedRow.escalate_after_eta_only,
      isDefault: false,
      updatedAt: upsertedRow.updated_at,
    };
  }
}
