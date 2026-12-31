import { TAT_STAGES, type TatStage } from '@revlog/shared-types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class CreateDoaRuleRequestDto {
  @IsUUID()
  regionId!: string;

  @IsUUID()
  returnTypeId!: string;

  @IsUUID()
  returnReasonId!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  returnSubReasonId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  purchaseDurationId?: string | null;

  @IsUUID()
  returnValueSlabId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsUUID(undefined, { each: true })
  approverSequence!: string[];
}

export class UpdateDoaRuleRequestDto {
  @IsOptional()
  @IsUUID()
  regionId?: string;

  @IsOptional()
  @IsUUID()
  returnTypeId?: string;

  @IsOptional()
  @IsUUID()
  returnReasonId?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  returnSubReasonId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  purchaseDurationId?: string | null;

  @IsOptional()
  @IsUUID()
  returnValueSlabId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsUUID(undefined, { each: true })
  approverSequence?: string[];
}

export class SimulateDoaRequestDto {
  @IsUUID()
  regionId!: string;

  @IsUUID()
  returnTypeId!: string;

  @IsUUID()
  returnReasonId!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  returnSubReasonId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID()
  purchaseDurationId?: string | null;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  initialValue!: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID(undefined, { each: true })
  completedApproverIds?: string[];
}

export class StageTatItemDto {
  @IsIn(TAT_STAGES)
  stage!: TatStage;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8760)
  thresholdHours!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8760)
  escalationIntervalHours!: number;

  @IsBoolean()
  escalateAfterEtaOnly!: boolean;
}

export class BulkUpdateStageTatRequestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(TAT_STAGES.length)
  @ValidateNested({ each: true })
  @Type(() => StageTatItemDto)
  settings!: StageTatItemDto[];
}

export class UpdateSingleStageTatRequestDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8760)
  threshold_hours!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8760)
  escalation_interval_hours!: number;

  @IsOptional()
  @IsBoolean()
  escalate_after_eta_only?: boolean;
}
