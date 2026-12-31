import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreateDoaRuleDto,
  DoaApproverStepDto,
  DoaRuleDto,
  DoaSpecificityTier,
  EligibleApproverDto,
  MetadataKey,
  RoleKey,
  SimulateDoaDto,
  SimulateDoaResultDto,
  SimulatedApproverStepDto,
  UpdateDoaRuleDto,
  UserType,
} from '@revlog/shared-types';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import {
  parseReturnValueSlab,
  type MetadataDependencyChecker,
} from '../master-data/metadata.service';

export interface DoaRuleRow {
  id: string;
  brand_id: string;
  region_id: string;
  return_type_id: string;
  return_reason_id: string;
  return_sub_reason_id: string | null;
  purchase_duration_id: string | null;
  return_value_slab_id: string;
  approver_sequence: string[];
  created_at: string;
  updated_at: string;
}

interface MetadataLookupRow {
  id: string;
  brand_id: string;
  meta_key: MetadataKey;
  meta_value: string;
  parent_id: string | null;
  meta: Record<string, unknown> | null;
  is_active: boolean;
}

interface MembershipApproverRow {
  user_id: string;
  status: string;
  roles?: RoleKey[] | null;
  is_brand_admin?: boolean | null;
  code?: string | null;
  department?: string | null;
  designation?: string | null;
  app_users:
    | {
        id: string;
        email: string;
        full_name: string;
        user_type: UserType;
      }
    | Array<{
        id: string;
        email: string;
        full_name: string;
        user_type: UserType;
      }>
    | null;
  brands?:
    | { owner_email: string }
    | Array<{ owner_email: string }>
    | null;
}

export interface SlabCandidate {
  id: string;
  label: string;
  minValue: number;
  maxValue: number | null;
}

export interface DoaTicketContext {
  brandId: string;
  regionId: string;
  returnTypeId: string;
  returnReasonId: string;
  returnSubReasonId?: string | null;
  purchaseDurationId?: string | null;
  initialValue: number;
}

export interface ResolvedNextApproverResult {
  matchedSlab: SlabCandidate | null;
  matchedRuleId: string | null;
  fallbackToBrandAdmin: boolean;
  fallbackReason: string | null;
  specificityScore: number | null;
  specificityTier: DoaSpecificityTier;
  approverSequence: string[];
  nextApproverId: string | null;
  completed: boolean;
}

/**
 * Step 3A / Step 4 Metadata Delete-Protection Checker for `doa_rules`.
 * Blocks deleting any metadata row referenced across any of the 6 UUID FK columns with 409 Conflict.
 */
export const DOA_METADATA_DEPENDENCY_CHECKER: MetadataDependencyChecker = {
  source: 'doaRules',
  countReferences: async (supabase, brandId, metadataId) => {
    const { count, error } = await supabase
      .from('doa_rules')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .or(
        `region_id.eq.${metadataId},return_type_id.eq.${metadataId},return_reason_id.eq.${metadataId},return_sub_reason_id.eq.${metadataId},purchase_duration_id.eq.${metadataId},return_value_slab_id.eq.${metadataId}`,
      );
    if (error) {
      throw new BadRequestException(
        `Failed to check DOA metadata references: ${error.message}`,
      );
    }
    return count ?? 0;
  },
};

/**
 * Step A (Slab Resolution):
 * Matches half-open interval `[minValue, maxValue)` where `maxValue === null` means unbounded.
 */
export function matchReturnValueSlab(
  slabs: readonly SlabCandidate[],
  initialValue: number,
): SlabCandidate | null {
  if (!Number.isFinite(initialValue) || initialValue < 0) {
    throw new BadRequestException(
      'Initial return value must be a finite number >= 0',
    );
  }

  for (const slab of slabs) {
    const minOk = initialValue >= slab.minValue;
    const maxOk = slab.maxValue === null || initialValue < slab.maxValue;
    if (minOk && maxOk) {
      return slab;
    }
  }

  return null;
}

/**
 * Step B (Specificity Precedence):
 * Evaluates candidate `doa_rules` that already match `(brand_id, region_id, return_type_id, return_reason_id, return_value_slab_id)`
 * and picks the highest specificity tier deterministically:
 *   3 -> Exact sub-reason + Exact purchase duration
 *   2 -> Exact sub-reason + NULL purchase duration
 *   1 -> NULL sub-reason + Exact purchase duration
 *   0 -> Both NULL
 */
export function selectBestMatchingDoaRule(
  candidates: readonly DoaRuleRow[],
  ticketSubReasonId?: string | null,
  ticketPurchaseDurationId?: string | null,
): {
  rule: DoaRuleRow;
  score: number;
  tier: Exclude<DoaSpecificityTier, 'FALLBACK_BRAND_OWNER'>;
} | null {
  const normalizedSub = ticketSubReasonId?.trim() || null;
  const normalizedDur = ticketPurchaseDurationId?.trim() || null;

  let best: {
    rule: DoaRuleRow;
    score: number;
    tier: Exclude<DoaSpecificityTier, 'FALLBACK_BRAND_OWNER'>;
  } | null = null;

  for (const rule of candidates) {
    const ruleSub = rule.return_sub_reason_id ?? null;
    const ruleDur = rule.purchase_duration_id ?? null;

    if (ruleSub !== null && ruleSub !== normalizedSub) {
      continue;
    }
    if (ruleDur !== null && ruleDur !== normalizedDur) {
      continue;
    }

    const exactSub = ruleSub !== null && ruleSub === normalizedSub;
    const exactDur = ruleDur !== null && ruleDur === normalizedDur;

    let score = 0;
    let tier: Exclude<DoaSpecificityTier, 'FALLBACK_BRAND_OWNER'> =
      'ANY_SUB_REASON_ANY_DURATION';

    if (exactSub && exactDur) {
      score = 3;
      tier = 'EXACT_SUB_REASON_AND_DURATION';
    } else if (exactSub && !exactDur) {
      score = 2;
      tier = 'EXACT_SUB_REASON_ANY_DURATION';
    } else if (!exactSub && exactDur) {
      score = 1;
      tier = 'ANY_SUB_REASON_EXACT_DURATION';
    }

    if (
      !best ||
      score > best.score ||
      (score === best.score &&
        (rule.created_at < best.rule.created_at ||
          (rule.created_at === best.rule.created_at && rule.id < best.rule.id)))
    ) {
      best = { rule, score, tier };
    }
  }

  return best;
}

/**
 * Step C (Mid-Flight Edit Safety — LP-06):
 * Walks the live `approver_sequence` in order, skipping any `user_id` already in `completedApproverIds`.
 */
export function resolveNextUnapprovedUser(
  liveApproverSequence: readonly string[],
  completedApproverIds: readonly string[] = [],
): { nextApproverId: string | null; completed: boolean } {
  const completedSet = new Set(
    completedApproverIds.map((id) => id.trim()).filter(Boolean),
  );

  for (const userId of liveApproverSequence) {
    if (!completedSet.has(userId)) {
      return { nextApproverId: userId, completed: false };
    }
  }

  return { nextApproverId: null, completed: true };
}

/**
 * Re-assignment Cycle & Self Guard (LP-05):
 * Blocks empty target, self-reassignment, and cyclic `A -> B -> A` loops.
 */
export function validateReassignmentSequence(
  currentHistoryUserIds: readonly string[],
  targetUserId: string,
): void {
  const cleanTarget = targetUserId?.trim();
  if (!cleanTarget) {
    throw new BadRequestException('Target assignee userId is required');
  }

  const normalizedHistory = currentHistoryUserIds
    .map((id) => id.trim())
    .filter(Boolean);

  const currentAssignee =
    normalizedHistory.length > 0
      ? normalizedHistory[normalizedHistory.length - 1]
      : null;

  if (currentAssignee && currentAssignee === cleanTarget) {
    throw new BadRequestException(
      'Cannot re-assign ticket to yourself (already the active approver)',
    );
  }

  if (normalizedHistory.includes(cleanTarget)) {
    throw new BadRequestException(
      'Cyclic re-assignment blocked: target user has already participated in this approval chain',
    );
  }
}

@Injectable()
export class DoaService {
  constructor(private readonly requestSupabase: RequestSupabaseService) {}

  async listEligibleApprovers(brandId: string): Promise<EligibleApproverDto[]> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('user_brand_memberships')
      .select(
        'user_id, status, roles, is_brand_admin, code, department, designation, app_users!inner(id, email, full_name, user_type), brands(owner_email)',
      )
      .eq('brand_id', brandId)
      .eq('status', 'APPROVED')
      .in('app_users.user_type', ['BRAND_ADMIN', 'BUSINESS_USER'])
      .returns<MembershipApproverRow[]>();

    if (error) {
      throw new BadRequestException(
        `Failed to fetch eligible approvers: ${error.message}`,
      );
    }

    const eligible: EligibleApproverDto[] = [];
    for (const row of data ?? []) {
      const userObj = Array.isArray(row.app_users)
        ? row.app_users[0]
        : row.app_users;
      if (
        !userObj ||
        (userObj.user_type !== 'BRAND_ADMIN' &&
          userObj.user_type !== 'BUSINESS_USER')
      ) {
        continue;
      }

      const brandObj = Array.isArray(row.brands) ? row.brands[0] : row.brands;
      const ownerEmail = brandObj?.owner_email?.trim().toLowerCase() ?? '';
      const isBrandOwner =
        Boolean(ownerEmail) &&
        ownerEmail === userObj.email.trim().toLowerCase();

      const roles = Array.isArray(row.roles) ? row.roles : [];
      const isBrandAdmin =
        isBrandOwner ||
        userObj.user_type === 'BRAND_ADMIN' ||
        Boolean(row.is_brand_admin);
      const hasApproverRole = roles.includes('APPROVER');

      if (!hasApproverRole && !isBrandAdmin) {
        continue;
      }

      eligible.push({
        userId: row.user_id,
        fullName: userObj.full_name,
        email: userObj.email,
        code: row.code ?? null,
        designation: row.designation ?? null,
        department: row.department ?? null,
        isBrandAdmin,
        isBrandOwner,
        roles,
      });
    }

    eligible.sort((a, b) => a.fullName.localeCompare(b.fullName));
    return eligible;
  }

  async listRules(brandId: string): Promise<DoaRuleDto[]> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('doa_rules')
      .select('*')
      .eq('brand_id', brandId)
      .order('created_at', { ascending: false })
      .returns<DoaRuleRow[]>();

    if (error) {
      throw new BadRequestException(
        `Failed to fetch DOA rules: ${error.message}`,
      );
    }

    return this.enrichRules(brandId, data ?? []);
  }

  async createRule(
    brandId: string,
    dto: CreateDoaRuleDto,
  ): Promise<DoaRuleDto> {
    const normalized = {
      regionId: dto.regionId.trim(),
      returnTypeId: dto.returnTypeId.trim(),
      returnReasonId: dto.returnReasonId.trim(),
      returnSubReasonId: dto.returnSubReasonId?.trim() || null,
      purchaseDurationId: dto.purchaseDurationId?.trim() || null,
      returnValueSlabId: dto.returnValueSlabId.trim(),
      approverSequence: dto.approverSequence.map((id) => id.trim()),
    };

    await this.validateRuleMetadataAndHierarchy(brandId, normalized);
    await this.validateApproverSequence(brandId, normalized.approverSequence);
    await this.assertNoDuplicateRuleTuple(brandId, normalized);

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('doa_rules')
      .insert({
        brand_id: brandId,
        region_id: normalized.regionId,
        return_type_id: normalized.returnTypeId,
        return_reason_id: normalized.returnReasonId,
        return_sub_reason_id: normalized.returnSubReasonId,
        purchase_duration_id: normalized.purchaseDurationId,
        return_value_slab_id: normalized.returnValueSlabId,
        approver_sequence: normalized.approverSequence,
      })
      .select('*')
      .single<DoaRuleRow>();

    if (error) {
      if (error.code === '42501' || error.code === 'PGRST116') {
        throw new ForbiddenException(
          'Creating DOA rule was blocked by RLS policy or insufficient Brand Admin permissions',
        );
      }
      if (error.code === '23505') {
        throw new BadRequestException(
          'A DOA rule already exists for this exact Region, Return Type, Reason, Sub-Reason, Purchase Duration, and Return Value Slab combination',
        );
      }
      throw new BadRequestException(
        `Failed to create DOA rule: ${error.message}`,
      );
    }

    const [enriched] = await this.enrichRules(brandId, [data]);
    return enriched;
  }

  async updateRule(
    brandId: string,
    id: string,
    dto: UpdateDoaRuleDto,
  ): Promise<DoaRuleDto> {
    const supabase = this.requestSupabase.getClient();
    const { data: existing, error: fetchErr } = await supabase
      .from('doa_rules')
      .select('*')
      .eq('brand_id', brandId)
      .eq('id', id)
      .maybeSingle<DoaRuleRow>();

    if (fetchErr) {
      throw new BadRequestException(
        `Failed to load DOA rule: ${fetchErr.message}`,
      );
    }
    if (!existing) {
      throw new NotFoundException(`DOA rule ${id} not found`);
    }

    const merged = {
      regionId:
        dto.regionId !== undefined ? dto.regionId.trim() : existing.region_id,
      returnTypeId:
        dto.returnTypeId !== undefined
          ? dto.returnTypeId.trim()
          : existing.return_type_id,
      returnReasonId:
        dto.returnReasonId !== undefined
          ? dto.returnReasonId.trim()
          : existing.return_reason_id,
      returnSubReasonId:
        dto.returnSubReasonId !== undefined
          ? dto.returnSubReasonId?.trim() || null
          : existing.return_sub_reason_id,
      purchaseDurationId:
        dto.purchaseDurationId !== undefined
          ? dto.purchaseDurationId?.trim() || null
          : existing.purchase_duration_id,
      returnValueSlabId:
        dto.returnValueSlabId !== undefined
          ? dto.returnValueSlabId.trim()
          : existing.return_value_slab_id,
      approverSequence:
        dto.approverSequence !== undefined
          ? dto.approverSequence.map((u) => u.trim())
          : existing.approver_sequence,
    };

    await this.validateRuleMetadataAndHierarchy(brandId, merged);
    await this.validateApproverSequence(brandId, merged.approverSequence);
    await this.assertNoDuplicateRuleTuple(brandId, merged, id);

    const { data: updated, error: updateErr } = await supabase
      .from('doa_rules')
      .update({
        region_id: merged.regionId,
        return_type_id: merged.returnTypeId,
        return_reason_id: merged.returnReasonId,
        return_sub_reason_id: merged.returnSubReasonId,
        purchase_duration_id: merged.purchaseDurationId,
        return_value_slab_id: merged.returnValueSlabId,
        approver_sequence: merged.approverSequence,
        updated_at: new Date().toISOString(),
      })
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('*')
      .single<DoaRuleRow>();

    if (updateErr) {
      if (updateErr.code === '42501' || updateErr.code === 'PGRST116') {
        throw new ForbiddenException(
          'Updating DOA rule affected 0 rows (blocked by RLS policy or insufficient Brand Admin permissions)',
        );
      }
      if (updateErr.code === '23505') {
        throw new BadRequestException(
          'Another DOA rule already exists for this exact Region, Return Type, Reason, Sub-Reason, Purchase Duration, and Return Value Slab combination',
        );
      }
      throw new BadRequestException(
        `Failed to update DOA rule: ${updateErr.message}`,
      );
    }

    const [enriched] = await this.enrichRules(brandId, [updated]);
    return enriched;
  }

  async removeRule(
    brandId: string,
    id: string,
  ): Promise<{ deleted: true; id: string }> {
    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('doa_rules')
      .delete()
      .eq('brand_id', brandId)
      .eq('id', id)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      if (error.code === '42501') {
        throw new ForbiddenException(error.message);
      }
      throw new BadRequestException(
        `Failed to delete DOA rule: ${error.message}`,
      );
    }
    if (!data) {
      throw new NotFoundException(`DOA rule ${id} not found`);
    }

    return { deleted: true, id: data.id };
  }

  /**
   * Live Sequential DOA Evaluator (`LP-05`, `LP-06`):
   *   Step A: Resolve active `RETURN_VALUE` slab containing `initialValue`.
   *   Step B: Match live `doa_rules` using 4-tier specificity precedence.
   *   Step C: Skip any `user_id` already in `completedApproverIds` (mid-flight edit safety).
   *   Step D: Fallback deterministically to original Brand Owner (`brands.owner_email`) if zero match.
   */
  async resolveNextApprover(
    ticketContext: DoaTicketContext,
    completedApproverIds: readonly string[] = [],
  ): Promise<ResolvedNextApproverResult> {
    const supabase = this.requestSupabase.getClient();

    // Step A — Active RETURN_VALUE Slab Resolution
    const { data: slabRows, error: slabErr } = await supabase
      .from('custom_metadata')
      .select('id, brand_id, meta_key, meta_value, parent_id, meta, is_active')
      .eq('brand_id', ticketContext.brandId)
      .eq('meta_key', 'RETURN_VALUE')
      .eq('is_active', true)
      .returns<MetadataLookupRow[]>();

    if (slabErr) {
      throw new BadRequestException(
        `Failed to load RETURN_VALUE slabs: ${slabErr.message}`,
      );
    }

    const parsedSlabs: SlabCandidate[] = [];
    for (const row of slabRows ?? []) {
      if (!row.meta) {
        continue;
      }
      const slab = parseReturnValueSlab(row.meta);
      parsedSlabs.push({
        id: row.id,
        label: row.meta_value,
        minValue: slab.min_value,
        maxValue: slab.max_value,
      });
    }
    parsedSlabs.sort((a, b) => a.minValue - b.minValue);

    const matchedSlab = matchReturnValueSlab(
      parsedSlabs,
      ticketContext.initialValue,
    );

    if (!matchedSlab) {
      return this.resolveBrandOwnerFallback(
        ticketContext.brandId,
        null,
        `No active Return Value Slab covers value ${ticketContext.initialValue}; routed to Brand Owner fallback`,
        completedApproverIds,
      );
    }

    // Step B — Query live DOA rules & pick highest specificity tier
    const { data: candidateRules, error: rulesErr } = await supabase
      .from('doa_rules')
      .select('*')
      .eq('brand_id', ticketContext.brandId)
      .eq('region_id', ticketContext.regionId)
      .eq('return_type_id', ticketContext.returnTypeId)
      .eq('return_reason_id', ticketContext.returnReasonId)
      .eq('return_value_slab_id', matchedSlab.id)
      .returns<DoaRuleRow[]>();

    if (rulesErr) {
      throw new BadRequestException(
        `Failed to evaluate live DOA rules: ${rulesErr.message}`,
      );
    }

    const bestMatch = selectBestMatchingDoaRule(
      candidateRules ?? [],
      ticketContext.returnSubReasonId,
      ticketContext.purchaseDurationId,
    );

    if (!bestMatch) {
      return this.resolveBrandOwnerFallback(
        ticketContext.brandId,
        matchedSlab,
        'No live DOA rule matched these ticket parameters; routed to Brand Owner fallback',
        completedApproverIds,
      );
    }

    // Step C — Mid-flight edit safety: skip already-approved user_ids
    const { nextApproverId, completed } = resolveNextUnapprovedUser(
      bestMatch.rule.approver_sequence,
      completedApproverIds,
    );

    return {
      matchedSlab,
      matchedRuleId: bestMatch.rule.id,
      fallbackToBrandAdmin: false,
      fallbackReason: null,
      specificityScore: bestMatch.score,
      specificityTier: bestMatch.tier,
      approverSequence: [...bestMatch.rule.approver_sequence],
      nextApproverId,
      completed,
    };
  }

  /**
   * Re-assignment Guard (`LP-05`):
   * Blocks self-reassignment, cyclic `A -> B -> A` loops, and cross-brand / unapproved / external users.
   */
  async validateReassignment(
    brandId: string,
    currentHistoryUserIds: readonly string[],
    targetUserId: string,
  ): Promise<{ valid: true; targetUserId: string }> {
    validateReassignmentSequence(currentHistoryUserIds, targetUserId);
    const cleanTarget = targetUserId.trim();

    const supabase = this.requestSupabase.getClient();
    const { data: membership, error } = await supabase
      .from('user_brand_memberships')
      .select(
        'user_id, status, app_users!inner(id, user_type)',
      )
      .eq('brand_id', brandId)
      .eq('user_id', cleanTarget)
      .eq('status', 'APPROVED')
      .maybeSingle<{
        user_id: string;
        status: string;
        app_users:
          | { id: string; user_type: UserType }
          | Array<{ id: string; user_type: UserType }>
          | null;
      }>();

    if (error) {
      throw new BadRequestException(
        `Failed to validate re-assignment target: ${error.message}`,
      );
    }

    const userObj = Array.isArray(membership?.app_users)
      ? membership?.app_users[0]
      : membership?.app_users;

    if (
      !membership ||
      !userObj ||
      (userObj.user_type !== 'BRAND_ADMIN' &&
        userObj.user_type !== 'BUSINESS_USER')
    ) {
      throw new BadRequestException(
        'Target user must be an approved internal user in the same brand',
      );
    }

    return { valid: true, targetUserId: cleanTarget };
  }

  async simulate(
    brandId: string,
    dto: SimulateDoaDto,
  ): Promise<SimulateDoaResultDto> {
    await this.validateSimulationInputs(brandId, dto);

    const completedIds = dto.completedApproverIds ?? [];
    const resolved = await this.resolveNextApprover(
      {
        brandId,
        regionId: dto.regionId,
        returnTypeId: dto.returnTypeId,
        returnReasonId: dto.returnReasonId,
        returnSubReasonId: dto.returnSubReasonId ?? null,
        purchaseDurationId: dto.purchaseDurationId ?? null,
        initialValue: dto.initialValue,
      },
      completedIds,
    );

    const userMap = await this.loadBrandUserLookup(
      brandId,
      resolved.approverSequence,
    );
    const completedSet = new Set(completedIds);

    const approvers: SimulatedApproverStepDto[] = resolved.approverSequence.map(
      (userId, idx) => {
        const profile = userMap.get(userId);
        return {
          stepOrder: idx + 1,
          userId,
          fullName: profile?.fullName ?? 'Unknown User',
          email: profile?.email ?? '',
          code: profile?.code ?? null,
          isBrandAdmin: profile?.isBrandAdmin ?? false,
          alreadyApproved: completedSet.has(userId),
          isNext: resolved.nextApproverId === userId,
        };
      },
    );

    const nextStep = approvers.find((a) => a.isNext) ?? null;
    const nextApprover: DoaApproverStepDto | null = nextStep
      ? {
          stepOrder: nextStep.stepOrder,
          userId: nextStep.userId,
          fullName: nextStep.fullName,
          email: nextStep.email,
          code: nextStep.code,
          isBrandAdmin: nextStep.isBrandAdmin,
        }
      : null;

    return {
      matchedSlab: resolved.matchedSlab,
      matchedRuleId: resolved.matchedRuleId,
      fallbackToBrandAdmin: resolved.fallbackToBrandAdmin,
      fallbackReason: resolved.fallbackReason,
      specificityScore: resolved.specificityScore,
      specificityTier: resolved.specificityTier,
      completed: resolved.completed,
      nextApprover,
      approvers,
    };
  }

  private async resolveBrandOwnerFallback(
    brandId: string,
    matchedSlab: SlabCandidate | null,
    fallbackReason: string,
    completedApproverIds: readonly string[],
  ): Promise<ResolvedNextApproverResult> {
    const supabase = this.requestSupabase.getClient();
    const { data: brandRow, error: brandErr } = await supabase
      .from('brands')
      .select('id, owner_email')
      .eq('id', brandId)
      .maybeSingle<{ id: string; owner_email: string }>();

    if (brandErr || !brandRow) {
      throw new BadRequestException(
        `Failed to resolve Brand Owner fallback: ${brandErr?.message ?? 'Brand not found'}`,
      );
    }

    const ownerEmail = brandRow.owner_email.trim().toLowerCase();
    const { data: ownerUser, error: ownerErr } = await supabase
      .from('app_users')
      .select('id, email')
      .ilike('email', ownerEmail)
      .maybeSingle<{ id: string; email: string }>();

    if (ownerErr || !ownerUser) {
      throw new BadRequestException(
        `Original Brand Owner (${brandRow.owner_email}) has no app_users record to receive fallback approval`,
      );
    }

    const fallbackSequence = [ownerUser.id];
    const { nextApproverId, completed } = resolveNextUnapprovedUser(
      fallbackSequence,
      completedApproverIds,
    );

    return {
      matchedSlab,
      matchedRuleId: null,
      fallbackToBrandAdmin: true,
      fallbackReason,
      specificityScore: null,
      specificityTier: 'FALLBACK_BRAND_OWNER',
      approverSequence: fallbackSequence,
      nextApproverId,
      completed,
    };
  }

  private async validateSimulationInputs(
    brandId: string,
    dto: SimulateDoaDto,
  ): Promise<void> {
    const idsToVerify = [
      dto.regionId,
      dto.returnTypeId,
      dto.returnReasonId,
      dto.returnSubReasonId,
      dto.purchaseDurationId,
    ].filter((id): id is string => Boolean(id));

    const metaMap = await this.fetchBrandMetadataMap(brandId, idsToVerify);

    this.assertMetadataKey(metaMap, dto.regionId, 'REGION', false);
    this.assertMetadataKey(metaMap, dto.returnTypeId, 'RETURN_TYPE', false);
    const reason = this.assertMetadataKey(
      metaMap,
      dto.returnReasonId,
      'RETURN_REASON',
      false,
    );

    if (reason.parent_id !== dto.returnTypeId) {
      throw new BadRequestException(
        'Selected Return Reason does not belong to the selected Return Type',
      );
    }

    if (dto.returnSubReasonId) {
      const subReason = this.assertMetadataKey(
        metaMap,
        dto.returnSubReasonId,
        'RETURN_SUB_REASON',
        false,
      );
      if (subReason.parent_id !== dto.returnReasonId) {
        throw new BadRequestException(
          'Selected Return Sub-Reason does not belong to the selected Return Reason',
        );
      }
    }

    if (dto.purchaseDurationId) {
      this.assertMetadataKey(
        metaMap,
        dto.purchaseDurationId,
        'PURCHASE_DURATION',
        false,
      );
    }
  }

  private async validateRuleMetadataAndHierarchy(
    brandId: string,
    params: {
      regionId: string;
      returnTypeId: string;
      returnReasonId: string;
      returnSubReasonId: string | null;
      purchaseDurationId: string | null;
      returnValueSlabId: string;
    },
  ): Promise<void> {
    const ids = [
      params.regionId,
      params.returnTypeId,
      params.returnReasonId,
      params.returnSubReasonId,
      params.purchaseDurationId,
      params.returnValueSlabId,
    ].filter((x): x is string => Boolean(x));

    const metaMap = await this.fetchBrandMetadataMap(brandId, ids);

    this.assertMetadataKey(metaMap, params.regionId, 'REGION', true);
    this.assertMetadataKey(metaMap, params.returnTypeId, 'RETURN_TYPE', true);
    const reason = this.assertMetadataKey(
      metaMap,
      params.returnReasonId,
      'RETURN_REASON',
      true,
    );

    if (reason.parent_id !== params.returnTypeId) {
      throw new BadRequestException(
        'Return Reason must belong to the selected parent Return Type',
      );
    }

    if (params.returnSubReasonId) {
      const sub = this.assertMetadataKey(
        metaMap,
        params.returnSubReasonId,
        'RETURN_SUB_REASON',
        true,
      );
      if (sub.parent_id !== params.returnReasonId) {
        throw new BadRequestException(
          'Return Sub-Reason must belong to the selected parent Return Reason',
        );
      }
    }

    if (params.purchaseDurationId) {
      this.assertMetadataKey(
        metaMap,
        params.purchaseDurationId,
        'PURCHASE_DURATION',
        true,
      );
    }

    const slabRow = this.assertMetadataKey(
      metaMap,
      params.returnValueSlabId,
      'RETURN_VALUE',
      true,
    );
    parseReturnValueSlab(slabRow.meta);
  }

  private assertMetadataKey(
    metaMap: Map<string, MetadataLookupRow>,
    id: string,
    expectedKey: MetadataKey,
    requireActive: boolean,
  ): MetadataLookupRow {
    const item = metaMap.get(id);
    if (!item || item.meta_key !== expectedKey) {
      throw new BadRequestException(
        `Metadata ID "${id}" is not a valid ${expectedKey} entry in this brand`,
      );
    }
    if (requireActive && !item.is_active) {
      throw new BadRequestException(
        `${expectedKey} metadata "${item.meta_value}" is inactive and cannot be assigned to a DOA rule`,
      );
    }
    return item;
  }

  private async validateApproverSequence(
    brandId: string,
    approverSequence: readonly string[],
  ): Promise<void> {
    if (!Array.isArray(approverSequence) || approverSequence.length === 0) {
      throw new BadRequestException(
        'DOA rule requires at least 1 approver in approverSequence',
      );
    }

    const seen = new Set<string>();
    for (const userId of approverSequence) {
      if (!userId) {
        throw new BadRequestException(
          'approverSequence cannot contain empty user IDs',
        );
      }
      if (seen.has(userId)) {
        throw new BadRequestException(
          `Duplicate approver user ID "${userId}" is not allowed within the same DOA sequence`,
        );
      }
      seen.add(userId);
    }

    const eligible = await this.listEligibleApprovers(brandId);
    const eligibleIds = new Set(eligible.map((e) => e.userId));

    const ineligible = approverSequence.filter((id) => !eligibleIds.has(id));
    if (ineligible.length > 0) {
      throw new BadRequestException(
        `User ID(s) [${ineligible.join(', ')}] are not eligible approvers (must hold APPROVER role or Brand Admin access in this brand)`,
      );
    }
  }

  private async assertNoDuplicateRuleTuple(
    brandId: string,
    tuple: {
      regionId: string;
      returnTypeId: string;
      returnReasonId: string;
      returnSubReasonId: string | null;
      purchaseDurationId: string | null;
      returnValueSlabId: string;
    },
    excludeRuleId?: string,
  ): Promise<void> {
    const supabase = this.requestSupabase.getClient();
    let query = supabase
      .from('doa_rules')
      .select('id, return_sub_reason_id, purchase_duration_id')
      .eq('brand_id', brandId)
      .eq('region_id', tuple.regionId)
      .eq('return_type_id', tuple.returnTypeId)
      .eq('return_reason_id', tuple.returnReasonId)
      .eq('return_value_slab_id', tuple.returnValueSlabId);

    if (tuple.returnSubReasonId) {
      query = query.eq('return_sub_reason_id', tuple.returnSubReasonId);
    } else {
      query = query.is('return_sub_reason_id', null);
    }

    if (tuple.purchaseDurationId) {
      query = query.eq('purchase_duration_id', tuple.purchaseDurationId);
    } else {
      query = query.is('purchase_duration_id', null);
    }

    const { data, error } = await query.returns<
      Array<{
        id: string;
        return_sub_reason_id: string | null;
        purchase_duration_id: string | null;
      }>
    >();

    if (error) {
      throw new BadRequestException(
        `Failed to check existing DOA rules: ${error.message}`,
      );
    }

    const conflict = (data ?? []).find((r) => r.id !== excludeRuleId);
    if (conflict) {
      throw new BadRequestException(
        `Duplicate DOA rule conflict: rule "${conflict.id}" already covers this exact Region, Return Type, Reason, Sub-Reason, Purchase Duration, and Return Value Slab`,
      );
    }
  }

  private async fetchBrandMetadataMap(
    brandId: string,
    ids: readonly string[],
  ): Promise<Map<string, MetadataLookupRow>> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    const map = new Map<string, MetadataLookupRow>();
    if (uniqueIds.length === 0) {
      return map;
    }

    const supabase = this.requestSupabase.getClient();
    const { data, error } = await supabase
      .from('custom_metadata')
      .select('id, brand_id, meta_key, meta_value, parent_id, meta, is_active')
      .eq('brand_id', brandId)
      .in('id', uniqueIds)
      .returns<MetadataLookupRow[]>();

    if (error) {
      throw new BadRequestException(
        `Failed to resolve metadata UUIDs: ${error.message}`,
      );
    }

    for (const row of data ?? []) {
      map.set(row.id, row);
    }
    return map;
  }

  private async loadBrandUserLookup(
    brandId: string,
    userIds: readonly string[],
  ): Promise<
    Map<
      string,
      {
        fullName: string;
        email: string;
        code: string | null;
        isBrandAdmin: boolean;
      }
    >
  > {
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    const out = new Map<
      string,
      {
        fullName: string;
        email: string;
        code: string | null;
        isBrandAdmin: boolean;
      }
    >();
    if (uniqueIds.length === 0) {
      return out;
    }

    const supabase = this.requestSupabase.getClient();
    const { data } = await supabase
      .from('user_brand_memberships')
      .select(
        'user_id, is_brand_admin, code, app_users!inner(id, email, full_name, user_type), brands(owner_email)',
      )
      .eq('brand_id', brandId)
      .in('user_id', uniqueIds)
      .returns<MembershipApproverRow[]>();

    for (const row of data ?? []) {
      const u = Array.isArray(row.app_users) ? row.app_users[0] : row.app_users;
      if (!u) {
        continue;
      }
      const b = Array.isArray(row.brands) ? row.brands[0] : row.brands;
      const ownerEmail = b?.owner_email?.trim().toLowerCase() ?? '';
      const isOwner = Boolean(ownerEmail) && ownerEmail === u.email.toLowerCase();
      out.set(row.user_id, {
        fullName: u.full_name,
        email: u.email,
        code: row.code ?? null,
        isBrandAdmin:
          isOwner || u.user_type === 'BRAND_ADMIN' || Boolean(row.is_brand_admin),
      });
    }

    return out;
  }

  private async enrichRules(
    brandId: string,
    rows: DoaRuleRow[],
  ): Promise<DoaRuleDto[]> {
    if (rows.length === 0) {
      return [];
    }

    const metaIds: string[] = [];
    const userIds: string[] = [];

    for (const row of rows) {
      metaIds.push(
        row.region_id,
        row.return_type_id,
        row.return_reason_id,
        row.return_value_slab_id,
      );
      if (row.return_sub_reason_id) metaIds.push(row.return_sub_reason_id);
      if (row.purchase_duration_id) metaIds.push(row.purchase_duration_id);
      for (const uid of row.approver_sequence ?? []) {
        userIds.push(uid);
      }
    }

    const [metaMap, userMap] = await Promise.all([
      this.fetchBrandMetadataMap(brandId, metaIds),
      this.loadBrandUserLookup(brandId, userIds),
    ]);

    return rows.map((row) => {
      const slabMeta = metaMap.get(row.return_value_slab_id);
      let slabMinValue: number | null = null;
      let slabMaxValue: number | null = null;
      if (slabMeta?.meta) {
        try {
          const parsed = parseReturnValueSlab(slabMeta.meta);
          slabMinValue = parsed.min_value;
          slabMaxValue = parsed.max_value;
        } catch {
          slabMinValue = null;
          slabMaxValue = null;
        }
      }

      const approvers: DoaApproverStepDto[] = (
        row.approver_sequence ?? []
      ).map((uid, idx) => {
        const info = userMap.get(uid);
        return {
          stepOrder: idx + 1,
          userId: uid,
          fullName: info?.fullName ?? 'Unknown Approver',
          email: info?.email ?? '',
          code: info?.code ?? null,
          isBrandAdmin: info?.isBrandAdmin ?? false,
        };
      });

      return {
        id: row.id,
        brandId: row.brand_id,
        regionId: row.region_id,
        regionLabel: metaMap.get(row.region_id)?.meta_value ?? null,
        returnTypeId: row.return_type_id,
        returnTypeLabel: metaMap.get(row.return_type_id)?.meta_value ?? null,
        returnReasonId: row.return_reason_id,
        returnReasonLabel: metaMap.get(row.return_reason_id)?.meta_value ?? null,
        returnSubReasonId: row.return_sub_reason_id,
        returnSubReasonLabel: row.return_sub_reason_id
          ? (metaMap.get(row.return_sub_reason_id)?.meta_value ?? null)
          : null,
        purchaseDurationId: row.purchase_duration_id,
        purchaseDurationLabel: row.purchase_duration_id
          ? (metaMap.get(row.purchase_duration_id)?.meta_value ?? null)
          : null,
        returnValueSlabId: row.return_value_slab_id,
        returnValueSlabLabel: slabMeta?.meta_value ?? null,
        slabMinValue,
        slabMaxValue,
        approverSequence: row.approver_sequence ?? [],
        approvers,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }
}
