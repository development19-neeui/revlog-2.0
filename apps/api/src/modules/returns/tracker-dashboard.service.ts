import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DEFAULT_STAGE_TAT_SETTINGS,
  RETURN_TICKET_STAGE_LABELS,
  REVLOG_ATTACHMENTS_BUCKET,
  STAGE_ROLE_KEYS,
  type PaginatedResult,
  type ReturnLineItemCreatedDto,
  type ReturnTicketStage,
  type RoleKey,
  type StageTatSettingDto,
  type TatStage,
  type TrackerAssignableUserOptionDto,
  type TrackerDashboardFilterOptionsDto,
  type TrackerDashboardSummaryDto,
  type TrackerReturnDetailActivityLogDto,
  type TrackerReturnDetailAttachmentDto,
  type TrackerReturnDetailAttachmentGroupDto,
  type TrackerReturnDetailDto,
  type TrackerReturnDetailInvoiceGroupDto,
  type TrackerReturnDetailStageHistoryDto,
  type TrackerReturnDetailUserDto,
  type TrackerReturnListItemDto,
  type TrackerReturnListQueryDto,
} from '@revlog/shared-types';
import type { ResolvedAuthContext } from '../../common/interfaces/authenticated-request.interface';
import { RequestSupabaseService } from '../../database/supabase-user-client.factory';
import { TatSettingsService } from '../doa/tat-settings.service';
import { MetadataService } from '../master-data/metadata.service';
import { parseStrictIsoDate, roundCurrency } from './returns.service';

const TERMINAL_STAGES = new Set<ReturnTicketStage>([
  'CLOSED',
  'REJECTED',
  'CANCELLED',
]);

const STAGE_ROLE_SET = new Set<string>(STAGE_ROLE_KEYS);
const SIGNED_URL_EXPIRY_SECONDS = 900; // 15 minutes

interface ReturnTicketSummaryRow {
  id: string;
  brand_id: string;
  return_code: string;
  dealer_id: string;
  region_id: string;
  return_type_id: string;
  return_reason_id: string;
  return_sub_reason_id: string | null;
  purchase_duration_id: string | null;
  return_value_slab_id: string | null;
  description: string | null;
  calculated_value: number | string;
  initial_value: number | string;
  final_closed_value: number | string | null;
  value_variance: number | string | null;
  is_direct_to_warehouse: boolean;
  is_incomplete_return: boolean;
  current_stage: ReturnTicketStage;
  assigned_user_id: string | null;
  created_by: string;
  last_activity_at: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

interface DealerBriefRow {
  id: string;
  code: string;
  name: string;
  company_name?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string;
}

interface AppUserBriefRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  user_type?: string;
}

interface MembershipBriefRow {
  user_id: string;
  code: string | null;
  status?: string;
  app_users?: AppUserBriefRow | AppUserBriefRow[] | null;
}

interface StageHistoryRow {
  id: string;
  ticket_id: string;
  stage: string;
  assigned_to_user_id: string | null;
  acted_by_user_id: string | null;
  action: string;
  remarks: string | null;
  entered_at: string;
  completed_at: string | null;
}

interface ActivityLogRow {
  id: string;
  ticket_id: string;
  brand_id: string;
  actor_user_id: string | null;
  event_type: string;
  message: string;
  meta: Record<string, unknown> | null;
  created_at: string;
}

interface LineItemRow {
  id: string;
  ticket_id: string;
  product_id: string;
  product_code: string;
  product_name: string;
  unit_price_snapshot: number | string;
  invoice_number: string | null;
  invoice_date: string | null;
  is_excess_item: boolean;
  init_total_qty: number;
  init_ok_qty: number;
  init_scrap_qty: number;
  init_damaged_qty: number;
  insp_total_qty: number | null;
  insp_ok_qty: number | null;
  insp_scrap_qty: number | null;
  insp_damaged_qty: number | null;
}

interface AttachmentRow {
  id: string;
  ticket_id: string;
  brand_id: string;
  stage: string;
  file_name: string;
  file_type: string;
  file_size_bytes: number;
  storage_path: string;
  uploaded_by: string;
  created_at: string;
}

export interface ComputedTicketTat {
  elapsed_total_hours: number;
  elapsed_stage_hours: number;
  stage_threshold_hours: number | null;
  is_stage_overdue: boolean;
}

export interface StageTatRuleConfig {
  thresholdHours: number;
  escalateAfterEtaOnly: boolean;
}

function roundHours(hours: number): number {
  if (!Number.isFinite(hours) || hours <= 0) {
    return 0;
  }
  return Math.round(hours * 10) / 10;
}

export function formatIstDateKey(timestampMs: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(timestampMs));
}

export function buildStageTatMap(
  settings: readonly StageTatSettingDto[],
): Map<TatStage, StageTatRuleConfig> {
  const map = new Map<TatStage, StageTatRuleConfig>();
  for (const item of settings) {
    map.set(item.stage, {
      thresholdHours: item.thresholdHours,
      escalateAfterEtaOnly: item.escalateAfterEtaOnly,
    });
  }
  return map;
}

/**
 * Computes elapsed total hours, current stage elapsed hours, configured stage threshold,
 * and ETA-aware overdue boolean for a return ticket.
 */
export function computeTicketTat(
  ticket: {
    current_stage: ReturnTicketStage;
    created_at: string;
    last_activity_at: string;
    closed_at: string | null;
  },
  latestOpenStageEnteredAt: string | null,
  tatSettingsMap: ReadonlyMap<TatStage, StageTatRuleConfig>,
  nowMs = Date.now(),
  estimatedDeliveryDateIso: string | null = null,
): ComputedTicketTat {
  const createdMs = Date.parse(ticket.created_at);
  const endMs = ticket.closed_at ? Date.parse(ticket.closed_at) : nowMs;
  const elapsedTotalHours = Number.isFinite(createdMs)
    ? roundHours((endMs - createdMs) / 3_600_000)
    : 0;

  if (TERMINAL_STAGES.has(ticket.current_stage)) {
    return {
      elapsed_total_hours: elapsedTotalHours,
      elapsed_stage_hours: 0,
      stage_threshold_hours: null,
      is_stage_overdue: false,
    };
  }

  const stageKey = ticket.current_stage as TatStage;
  const fallbackDefaults = DEFAULT_STAGE_TAT_SETTINGS[stageKey];
  const cfg = tatSettingsMap.get(stageKey) ?? {
    thresholdHours: fallbackDefaults.thresholdHours,
    escalateAfterEtaOnly: fallbackDefaults.escalateAfterEtaOnly,
  };

  const stageAnchorIso =
    latestOpenStageEnteredAt ?? ticket.last_activity_at ?? ticket.created_at;
  const stageStartMs = Date.parse(stageAnchorIso);
  const elapsedStageHours = Number.isFinite(stageStartMs)
    ? roundHours((nowMs - stageStartMs) / 3_600_000)
    : 0;

  let isStageOverdue = false;
  if (stageKey === 'IN_TRANSIT' && cfg.escalateAfterEtaOnly) {
    if (estimatedDeliveryDateIso) {
      const etaMs = Date.parse(estimatedDeliveryDateIso);
      isStageOverdue = Number.isFinite(etaMs) && nowMs > etaMs;
    } else {
      isStageOverdue = false;
    }
  } else {
    isStageOverdue = elapsedStageHours > cfg.thresholdHours;
  }

  return {
    elapsed_total_hours: elapsedTotalHours,
    elapsed_stage_hours: elapsedStageHours,
    stage_threshold_hours: cfg.thresholdHours,
    is_stage_overdue: isStageOverdue,
  };
}

export function formatAttachmentStageLabel(stage: string): string {
  const upper = stage.trim().toUpperCase();
  if (upper === 'INITIATION') {
    return 'Initiation';
  }
  if (upper in RETURN_TICKET_STAGE_LABELS) {
    return RETURN_TICKET_STAGE_LABELS[upper as ReturnTicketStage];
  }
  return upper
    .split('_')
    .map((part) =>
      part.length > 0 ? part[0] + part.slice(1).toLowerCase() : part,
    )
    .join(' ');
}

export function canUserPostTicketComment(auth: ResolvedAuthContext): boolean {
  if (auth.isSuperAdmin || auth.isReadOnlyBrandView) {
    return false;
  }
  const userType = auth.appUser?.userType;
  if (!userType || userType === 'TRANSPORTER' || userType === 'SUPER_ADMIN') {
    return false;
  }
  if (userType === 'BRAND_ADMIN' || Boolean(auth.isBrandAdmin)) {
    return true;
  }
  const activeMembership = auth.memberships.find(
    (m) =>
      m.brandId === auth.activeBrandId &&
      m.membershipStatus === 'APPROVED' &&
      m.brandStatus === 'APPROVED',
  );
  if (activeMembership?.isBrandAdmin) {
    return true;
  }

  const effectiveRoles: readonly RoleKey[] =
    auth.activeRoles.length > 0
      ? auth.activeRoles
      : (activeMembership?.roles ?? []);

  return effectiveRoles.some((role) => STAGE_ROLE_SET.has(role));
}

@Injectable()
export class TrackerDashboardService {
  constructor(
    private readonly requestSupabase: RequestSupabaseService,
    private readonly metadataService: MetadataService,
    private readonly tatSettingsService: TatSettingsService,
  ) {}

  async getDashboardSummary(
    brandId: string,
    currentUserId: string | null,
    nowMs = Date.now(),
  ): Promise<TrackerDashboardSummaryDto> {
    const supabase = this.requestSupabase.getClient();

    const [ticketsRes, openHistoryRes, tatSettings] = await Promise.all([
      supabase
        .from('return_tickets')
        .select(
          'id, current_stage, assigned_user_id, created_at, last_activity_at, closed_at',
        )
        .eq('brand_id', brandId)
        .returns<
          Array<{
            id: string;
            current_stage: ReturnTicketStage;
            assigned_user_id: string | null;
            created_at: string;
            last_activity_at: string;
            closed_at: string | null;
          }>
        >(),
      supabase
        .from('ticket_stage_history')
        .select('ticket_id, stage, entered_at, completed_at')
        .eq('brand_id', brandId)
        .is('completed_at', null)
        .order('entered_at', { ascending: false })
        .returns<
          Array<{
            ticket_id: string;
            stage: string;
            entered_at: string;
            completed_at: string | null;
          }>
        >(),
      this.tatSettingsService.listSettings(brandId),
    ]);

    if (ticketsRes.error) {
      throw new BadRequestException(
        `Failed to load dashboard summary: ${ticketsRes.error.message}`,
      );
    }
    if (openHistoryRes.error) {
      throw new BadRequestException(
        `Failed to load stage history for TAT summary: ${openHistoryRes.error.message}`,
      );
    }

    const latestOpenByTicket = this.indexLatestOpenStageEntry(
      openHistoryRes.data ?? [],
    );
    const tatMap = buildStageTatMap(tatSettings);
    const todayIst = formatIstDateKey(nowMs);

    const summary: TrackerDashboardSummaryDto = {
      OPEN_TODAY: 0,
      ASSIGNED_TO_ME: 0,
      APPROVAL: 0,
      TRANSPORT_ASSIGN: 0,
      PICKUP_PENDING: 0,
      IN_TRANSIT: 0,
      WAREHOUSE_RECEIPT: 0,
      INSPECTION: 0,
      CLOSURE_PENDING: 0,
      CLOSED: 0,
      REJECTED: 0,
      GT_24H: 0,
      GT_48H: 0,
      STAGE_BREACHED: 0,
    };

    for (const ticket of ticketsRes.data ?? []) {
      const stage = ticket.current_stage;
      const isTerminal = TERMINAL_STAGES.has(stage);

      if (stage === 'APPROVAL') summary.APPROVAL += 1;
      else if (stage === 'TRANSPORT_ASSIGN') summary.TRANSPORT_ASSIGN += 1;
      else if (stage === 'PICKUP_PENDING') summary.PICKUP_PENDING += 1;
      else if (stage === 'IN_TRANSIT') summary.IN_TRANSIT += 1;
      else if (stage === 'WAREHOUSE_RECEIPT') summary.WAREHOUSE_RECEIPT += 1;
      else if (stage === 'INSPECTION') summary.INSPECTION += 1;
      else if (
        stage === 'CLOSURE_TYPE_PENDING' ||
        stage === 'CLOSURE_SETTLEMENT'
      ) {
        summary.CLOSURE_PENDING += 1;
      } else if (stage === 'CLOSED') summary.CLOSED += 1;
      else if (stage === 'REJECTED') summary.REJECTED += 1;

      if (!isTerminal) {
        const createdMs = Date.parse(ticket.created_at);
        if (Number.isFinite(createdMs) && formatIstDateKey(createdMs) === todayIst) {
          summary.OPEN_TODAY += 1;
        }
        if (currentUserId && ticket.assigned_user_id === currentUserId) {
          summary.ASSIGNED_TO_ME += 1;
        }

        const tat = computeTicketTat(
          ticket,
          latestOpenByTicket.get(ticket.id) ?? null,
          tatMap,
          nowMs,
        );
        if (tat.elapsed_total_hours > 24) {
          summary.GT_24H += 1;
        }
        if (tat.elapsed_total_hours > 48) {
          summary.GT_48H += 1;
        }
        if (tat.is_stage_overdue) {
          summary.STAGE_BREACHED += 1;
        }
      }
    }

    return summary;
  }

  async getDashboardFilterOptions(
    brandId: string,
  ): Promise<TrackerDashboardFilterOptionsDto> {
    const supabase = this.requestSupabase.getClient();

    const [groupAliases, allMetadata, membershipsRes] = await Promise.all([
      this.metadataService.listGroupSettings(brandId),
      this.metadataService.list(brandId, undefined, undefined, true),
      supabase
        .from('user_brand_memberships')
        .select(
          'user_id, code, status, app_users!inner(id, full_name, email, phone, user_type)',
        )
        .eq('brand_id', brandId)
        .eq('status', 'APPROVED')
        .in('app_users.user_type', ['BRAND_ADMIN', 'BUSINESS_USER'])
        .returns<MembershipBriefRow[]>(),
    ]);

    if (membershipsRes.error) {
      throw new BadRequestException(
        `Failed to load assignable users: ${membershipsRes.error.message}`,
      );
    }

    const regions = allMetadata
      .filter((m) => m.metaKey === 'REGION')
      .map((m) => ({ id: m.id, label: m.metaValue }));
    const returnTypes = allMetadata
      .filter((m) => m.metaKey === 'RETURN_TYPE')
      .map((m) => ({ id: m.id, label: m.metaValue }));

    const assignableUsers: TrackerAssignableUserOptionDto[] = [];
    for (const row of membershipsRes.data ?? []) {
      const userObj = Array.isArray(row.app_users)
        ? row.app_users[0]
        : row.app_users;
      if (!userObj) continue;
      assignableUsers.push({
        userId: row.user_id,
        fullName: userObj.full_name,
        email: userObj.email,
        code: row.code ?? null,
      });
    }
    assignableUsers.sort((a, b) => a.fullName.localeCompare(b.fullName));

    return {
      groupAliases,
      regions,
      returnTypes,
      assignableUsers,
    };
  }

  async listReturns(
    brandId: string,
    currentUserId: string | null,
    query: TrackerReturnListQueryDto,
    nowMs = Date.now(),
  ): Promise<PaginatedResult<TrackerReturnListItemDto>> {
    const safePage =
      Number.isInteger(query.page) && (query.page ?? 1) >= 1
        ? (query.page as number)
        : 1;
    const safeLimit =
      Number.isInteger(query.limit) && (query.limit ?? 20) >= 1
        ? Math.min(query.limit as number, 100)
        : 20;

    if (
      query.minValue !== undefined &&
      query.maxValue !== undefined &&
      query.minValue > query.maxValue
    ) {
      throw new BadRequestException('minValue cannot be greater than maxValue');
    }

    const dateFromValid = query.dateFrom
      ? parseStrictIsoDate(query.dateFrom)
      : null;
    if (query.dateFrom && !dateFromValid) {
      throw new BadRequestException('dateFrom must be a valid YYYY-MM-DD date');
    }

    const dateToValid = query.dateTo ? parseStrictIsoDate(query.dateTo) : null;
    if (query.dateTo && !dateToValid) {
      throw new BadRequestException('dateTo must be a valid YYYY-MM-DD date');
    }

    const supabase = this.requestSupabase.getClient();
    let ticketQuery = supabase
      .from('return_tickets')
      .select(
        'id, brand_id, return_code, dealer_id, region_id, return_type_id, current_stage, initial_value, calculated_value, assigned_user_id, is_direct_to_warehouse, last_activity_at, created_at, closed_at',
      )
      .eq('brand_id', brandId)
      .order('last_activity_at', { ascending: false });

    if (query.regionId) {
      ticketQuery = ticketQuery.eq('region_id', query.regionId);
    }
    if (query.returnTypeId) {
      ticketQuery = ticketQuery.eq('return_type_id', query.returnTypeId);
    }
    if (query.assignedUserId) {
      ticketQuery = ticketQuery.eq('assigned_user_id', query.assignedUserId);
    }
    if (query.myActionItems && currentUserId) {
      ticketQuery = ticketQuery.eq('assigned_user_id', currentUserId);
    }
    if (query.stage) {
      if (query.stage === 'CLOSURE_PENDING') {
        ticketQuery = ticketQuery.in('current_stage', [
          'CLOSURE_TYPE_PENDING',
          'CLOSURE_SETTLEMENT',
        ]);
      } else {
        ticketQuery = ticketQuery.eq('current_stage', query.stage);
      }
    }

    const [ticketsRes, tatSettings] = await Promise.all([
      ticketQuery.returns<ReturnTicketSummaryRow[]>(),
      this.tatSettingsService.listSettings(brandId),
    ]);

    if (ticketsRes.error) {
      throw new BadRequestException(
        `Failed to fetch return tickets: ${ticketsRes.error.message}`,
      );
    }

    let rows = ticketsRes.data ?? [];

    // Apply numeric value, IST date range, and myActionItems active-stage filters
    if (query.myActionItems) {
      rows = rows.filter(
        (r) =>
          Boolean(currentUserId) &&
          r.assigned_user_id === currentUserId &&
          !TERMINAL_STAGES.has(r.current_stage),
      );
    }

    if (query.minValue !== undefined && Number.isFinite(query.minValue)) {
      const minV = query.minValue;
      rows = rows.filter((r) => Number(r.initial_value) >= minV);
    }
    if (query.maxValue !== undefined && Number.isFinite(query.maxValue)) {
      const maxV = query.maxValue;
      rows = rows.filter((r) => Number(r.initial_value) <= maxV);
    }

    if (dateFromValid) {
      rows = rows.filter((r) => {
        const ms = Date.parse(r.created_at);
        return Number.isFinite(ms) && formatIstDateKey(ms) >= dateFromValid;
      });
    }
    if (dateToValid) {
      rows = rows.filter((r) => {
        const ms = Date.parse(r.created_at);
        return Number.isFinite(ms) && formatIstDateKey(ms) <= dateToValid;
      });
    }

    if (rows.length === 0) {
      return { items: [], total: 0, page: safePage, limit: safeLimit };
    }

    const ticketIds = rows.map((r) => r.id);
    const dealerIds = Array.from(new Set(rows.map((r) => r.dealer_id)));
    const assignedUserIds = Array.from(
      new Set(
        rows
          .map((r) => r.assigned_user_id)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const metaIds = Array.from(
      new Set(rows.flatMap((r) => [r.region_id, r.return_type_id])),
    );

    const [dealersRes, usersRes, historyRes, metaMap] = await Promise.all([
      supabase
        .from('dealers')
        .select('id, code, name')
        .eq('brand_id', brandId)
        .in('id', dealerIds)
        .returns<DealerBriefRow[]>(),
      assignedUserIds.length > 0
        ? supabase
            .from('app_users')
            .select('id, full_name, email, phone')
            .in('id', assignedUserIds)
            .returns<AppUserBriefRow[]>()
        : Promise.resolve({ data: [] as AppUserBriefRow[], error: null }),
      supabase
        .from('ticket_stage_history')
        .select('ticket_id, stage, entered_at, completed_at')
        .eq('brand_id', brandId)
        .in('ticket_id', ticketIds)
        .is('completed_at', null)
        .order('entered_at', { ascending: false })
        .returns<
          Array<{
            ticket_id: string;
            stage: string;
            entered_at: string;
            completed_at: string | null;
          }>
        >(),
      this.metadataService.getItemsByIds(brandId, metaIds),
    ]);

    if (dealersRes.error) {
      throw new BadRequestException(
        `Failed to load dealer references: ${dealersRes.error.message}`,
      );
    }
    if (usersRes.error) {
      throw new BadRequestException(
        `Failed to load assigned user references: ${usersRes.error.message}`,
      );
    }
    if (historyRes.error) {
      throw new BadRequestException(
        `Failed to load stage history: ${historyRes.error.message}`,
      );
    }

    const dealerMap = new Map<string, DealerBriefRow>();
    for (const d of dealersRes.data ?? []) {
      dealerMap.set(d.id, d);
    }

    const userMap = new Map<string, AppUserBriefRow>();
    for (const u of usersRes.data ?? []) {
      userMap.set(u.id, u);
    }

    const latestOpenByTicket = this.indexLatestOpenStageEntry(
      historyRes.data ?? [],
    );
    const tatMap = buildStageTatMap(tatSettings);
    const searchLower = query.search?.trim().toLowerCase() ?? '';

    const enriched: TrackerReturnListItemDto[] = [];
    for (const row of rows) {
      const dealer = dealerMap.get(row.dealer_id);
      const dealerName = dealer?.name ?? 'Unknown Dealer';
      const dealerCode = dealer?.code ?? '—';

      if (searchLower) {
        const matchesSearch =
          row.return_code.toLowerCase().includes(searchLower) ||
          dealerName.toLowerCase().includes(searchLower) ||
          dealerCode.toLowerCase().includes(searchLower);
        if (!matchesSearch) {
          continue;
        }
      }

      const tat = computeTicketTat(
        row,
        latestOpenByTicket.get(row.id) ?? null,
        tatMap,
        nowMs,
      );

      if (query.tatFilter) {
        const isTerminal = TERMINAL_STAGES.has(row.current_stage);
        if (query.tatFilter === 'GT_24H') {
          if (isTerminal || tat.elapsed_total_hours <= 24) continue;
        } else if (query.tatFilter === 'GT_48H') {
          if (isTerminal || tat.elapsed_total_hours <= 48) continue;
        } else if (query.tatFilter === 'STAGE_OVERDUE') {
          if (!tat.is_stage_overdue) continue;
        }
      }

      const assignedUser = row.assigned_user_id
        ? userMap.get(row.assigned_user_id)
        : undefined;

      enriched.push({
        id: row.id,
        return_code: row.return_code,
        dealer_name: dealerName,
        dealer_code: dealerCode,
        region_name: metaMap.get(row.region_id)?.metaValue ?? null,
        return_type_name: metaMap.get(row.return_type_id)?.metaValue ?? null,
        current_stage: row.current_stage,
        initial_value: roundCurrency(Number(row.initial_value)),
        calculated_value: roundCurrency(Number(row.calculated_value)),
        assigned_user_id: row.assigned_user_id,
        assigned_user_name: assignedUser?.full_name ?? null,
        assigned_user_phone: assignedUser?.phone ?? null,
        is_direct_to_warehouse: row.is_direct_to_warehouse,
        elapsed_total_hours: tat.elapsed_total_hours,
        elapsed_stage_hours: tat.elapsed_stage_hours,
        stage_threshold_hours: tat.stage_threshold_hours,
        is_stage_overdue: tat.is_stage_overdue,
        created_at: row.created_at,
      });
    }

    const total = enriched.length;
    const startIdx = (safePage - 1) * safeLimit;
    const pagedItems = enriched.slice(startIdx, startIdx + safeLimit);

    return {
      items: pagedItems,
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  async getReturnDetail(
    brandId: string,
    ticketId: string,
    nowMs = Date.now(),
  ): Promise<TrackerReturnDetailDto> {
    const supabase = this.requestSupabase.getClient();

    const { data: ticket, error: ticketErr } = await supabase
      .from('return_tickets')
      .select('*')
      .eq('brand_id', brandId)
      .eq('id', ticketId)
      .maybeSingle<ReturnTicketSummaryRow>();

    if (ticketErr) {
      throw new BadRequestException(
        `Failed to load return ticket: ${ticketErr.message}`,
      );
    }
    if (!ticket) {
      throw new NotFoundException(`Return ticket ${ticketId} not found`);
    }

    const metaIds = [
      ticket.region_id,
      ticket.return_type_id,
      ticket.return_reason_id,
      ...(ticket.return_sub_reason_id ? [ticket.return_sub_reason_id] : []),
      ...(ticket.purchase_duration_id ? [ticket.purchase_duration_id] : []),
      ...(ticket.return_value_slab_id ? [ticket.return_value_slab_id] : []),
    ];

    const [
      dealerRes,
      lineItemsRes,
      stageHistoryRes,
      activityLogsRes,
      attachmentsRes,
      groupAliases,
      metaMap,
      tatSettings,
    ] = await Promise.all([
      supabase
        .from('dealers')
        .select('id, code, name, company_name, phone, email, address')
        .eq('brand_id', brandId)
        .eq('id', ticket.dealer_id)
        .maybeSingle<DealerBriefRow>(),
      supabase
        .from('return_line_items')
        .select('*')
        .eq('brand_id', brandId)
        .eq('ticket_id', ticket.id)
        .order('invoice_date', { ascending: true })
        .order('invoice_number', { ascending: true })
        .order('product_code', { ascending: true })
        .returns<LineItemRow[]>(),
      supabase
        .from('ticket_stage_history')
        .select('*')
        .eq('brand_id', brandId)
        .eq('ticket_id', ticket.id)
        .order('entered_at', { ascending: true })
        .returns<StageHistoryRow[]>(),
      supabase
        .from('ticket_activity_logs')
        .select('*')
        .eq('brand_id', brandId)
        .eq('ticket_id', ticket.id)
        .order('created_at', { ascending: true })
        .returns<ActivityLogRow[]>(),
      supabase
        .from('ticket_attachments')
        .select('*')
        .eq('brand_id', brandId)
        .eq('ticket_id', ticket.id)
        .order('created_at', { ascending: true })
        .returns<AttachmentRow[]>(),
      this.metadataService.listGroupSettings(brandId),
      this.metadataService.getItemsByIds(brandId, metaIds),
      this.tatSettingsService.listSettings(brandId),
    ]);

    if (lineItemsRes.error) {
      throw new BadRequestException(
        `Failed to load ticket line items: ${lineItemsRes.error.message}`,
      );
    }
    if (stageHistoryRes.error) {
      throw new BadRequestException(
        `Failed to load ticket stage history: ${stageHistoryRes.error.message}`,
      );
    }
    if (activityLogsRes.error) {
      throw new BadRequestException(
        `Failed to load ticket activity logs: ${activityLogsRes.error.message}`,
      );
    }
    if (attachmentsRes.error) {
      throw new BadRequestException(
        `Failed to load ticket attachments: ${attachmentsRes.error.message}`,
      );
    }

    const historyRows = stageHistoryRes.data ?? [];
    const logRows = activityLogsRes.data ?? [];
    const attachmentRows = attachmentsRes.data ?? [];

    // Resolve all referenced users & brand employee codes
    const allUserIds = new Set<string>();
    if (ticket.assigned_user_id) allUserIds.add(ticket.assigned_user_id);
    if (ticket.created_by) allUserIds.add(ticket.created_by);
    for (const h of historyRows) {
      if (h.assigned_to_user_id) allUserIds.add(h.assigned_to_user_id);
      if (h.acted_by_user_id) allUserIds.add(h.acted_by_user_id);
    }
    for (const log of logRows) {
      if (log.actor_user_id) allUserIds.add(log.actor_user_id);
    }
    for (const att of attachmentRows) {
      if (att.uploaded_by) allUserIds.add(att.uploaded_by);
    }

    const userIdsArray = Array.from(allUserIds);
    const [usersRes, membershipsRes] = await Promise.all([
      userIdsArray.length > 0
        ? supabase
            .from('app_users')
            .select('id, full_name, email, phone')
            .in('id', userIdsArray)
            .returns<AppUserBriefRow[]>()
        : Promise.resolve({ data: [] as AppUserBriefRow[], error: null }),
      userIdsArray.length > 0
        ? supabase
            .from('user_brand_memberships')
            .select('user_id, code')
            .eq('brand_id', brandId)
            .in('user_id', userIdsArray)
            .returns<MembershipBriefRow[]>()
        : Promise.resolve({ data: [] as MembershipBriefRow[], error: null }),
    ]);

    const userCodeById = new Map<string, string | null>();
    for (const m of membershipsRes.data ?? []) {
      userCodeById.set(m.user_id, m.code ?? null);
    }

    const userDetailMap = new Map<string, TrackerReturnDetailUserDto>();
    for (const u of usersRes.data ?? []) {
      userDetailMap.set(u.id, {
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        phone: u.phone ?? null,
        code: userCodeById.get(u.id) ?? null,
      });
    }

    // Generate 15-minute signed URLs for every attachment
    const enrichedAttachments: TrackerReturnDetailAttachmentDto[] =
      await Promise.all(
        attachmentRows.map(async (att) => {
          let signedUrl: string | null = null;
          try {
            const { data: signedData } = await supabase.storage
              .from(REVLOG_ATTACHMENTS_BUCKET)
              .createSignedUrl(att.storage_path, SIGNED_URL_EXPIRY_SECONDS);
            signedUrl = signedData?.signedUrl ?? null;
          } catch {
            signedUrl = null;
          }

          return {
            id: att.id,
            stage: att.stage,
            file_name: att.file_name,
            file_type: att.file_type,
            file_size_bytes: att.file_size_bytes,
            storage_path: att.storage_path,
            signed_url: signedUrl,
            uploaded_by: att.uploaded_by,
            uploaded_by_name:
              userDetailMap.get(att.uploaded_by)?.full_name ?? null,
            created_at: att.created_at,
          };
        }),
      );

    // Group attachments by stage preserving chronological order
    const attachmentGroupMap = new Map<
      string,
      TrackerReturnDetailAttachmentGroupDto
    >();
    for (const att of enrichedAttachments) {
      let group = attachmentGroupMap.get(att.stage);
      if (!group) {
        group = {
          stage: att.stage,
          stage_label: formatAttachmentStageLabel(att.stage),
          attachments: [],
        };
        attachmentGroupMap.set(att.stage, group);
      }
      group.attachments.push(att);
    }

    // Map line items and group by invoice_number + invoice_date
    const mappedLineItems: ReturnLineItemCreatedDto[] = (
      lineItemsRes.data ?? []
    ).map((row) => ({
      id: row.id,
      ticketId: row.ticket_id,
      productId: row.product_id,
      productCode: row.product_code,
      productName: row.product_name,
      unitPriceSnapshot: roundCurrency(Number(row.unit_price_snapshot)),
      invoiceNumber: row.invoice_number,
      invoiceDate: row.invoice_date,
      isExcessItem: row.is_excess_item,
      initTotalQty: row.init_total_qty,
      initOkQty: row.init_ok_qty,
      initScrapQty: row.init_scrap_qty,
      initDamagedQty: row.init_damaged_qty,
      inspTotalQty: row.insp_total_qty,
      inspOkQty: row.insp_ok_qty,
      inspScrapQty: row.insp_scrap_qty,
      inspDamagedQty: row.insp_damaged_qty,
    }));

    const invoiceGroupMap = new Map<
      string,
      TrackerReturnDetailInvoiceGroupDto
    >();
    for (const item of mappedLineItems) {
      const invNo = item.invoiceNumber?.trim() || 'Excess / Uninvoiced';
      const invDate = item.invoiceDate ?? null;
      const key = `${invNo}__${invDate ?? ''}`;
      let group = invoiceGroupMap.get(key);
      if (!group) {
        group = {
          invoice_number: invNo,
          invoice_date: invDate,
          items_count: 0,
          total_init_qty: 0,
          total_insp_qty: null,
          subtotal_value: 0,
          items: [],
        };
        invoiceGroupMap.set(key, group);
      }
      group.items.push(item);
      group.items_count += 1;
      group.total_init_qty += item.initTotalQty;
      if (item.inspTotalQty !== null) {
        group.total_insp_qty = (group.total_insp_qty ?? 0) + item.inspTotalQty;
      }
      group.subtotal_value = roundCurrency(
        group.subtotal_value + item.unitPriceSnapshot * item.initTotalQty,
      );
    }

    // Compute per-stage history duration hours
    const mappedStageHistory: TrackerReturnDetailStageHistoryDto[] =
      historyRows.map((h) => {
        const startMs = Date.parse(h.entered_at);
        const endMs = h.completed_at
          ? Date.parse(h.completed_at)
          : ticket.closed_at
            ? Date.parse(ticket.closed_at)
            : nowMs;
        const elapsedHours = Number.isFinite(startMs)
          ? roundHours((endMs - startMs) / 3_600_000)
          : 0;

        return {
          id: h.id,
          stage: h.stage,
          stage_label: formatAttachmentStageLabel(h.stage),
          assigned_to_user_id: h.assigned_to_user_id,
          assigned_to_user_name: h.assigned_to_user_id
            ? (userDetailMap.get(h.assigned_to_user_id)?.full_name ?? null)
            : null,
          acted_by_user_id: h.acted_by_user_id,
          acted_by_user_name: h.acted_by_user_id
            ? (userDetailMap.get(h.acted_by_user_id)?.full_name ?? null)
            : null,
          action: h.action,
          remarks: h.remarks ?? null,
          entered_at: h.entered_at,
          completed_at: h.completed_at ?? null,
          elapsed_hours: elapsedHours,
        };
      });

    const mappedActivityLogs: TrackerReturnDetailActivityLogDto[] = logRows.map(
      (log) => {
        const actor = log.actor_user_id
          ? userDetailMap.get(log.actor_user_id)
          : undefined;
        return {
          id: log.id,
          actor_user_id: log.actor_user_id,
          actor_name: actor?.full_name ?? null,
          actor_code: actor?.code ?? null,
          event_type: log.event_type,
          message: log.message,
          meta: log.meta ?? {},
          created_at: log.created_at,
        };
      },
    );

    const openHistoryEntry = [...historyRows]
      .reverse()
      .find((h) => h.completed_at === null);
    const tatMap = buildStageTatMap(tatSettings);
    const tat = computeTicketTat(
      ticket,
      openHistoryEntry?.entered_at ?? null,
      tatMap,
      nowMs,
    );

    const calculatedVal = roundCurrency(Number(ticket.calculated_value));
    const initialVal = roundCurrency(Number(ticket.initial_value));
    const finalClosedVal =
      ticket.final_closed_value !== null &&
      ticket.final_closed_value !== undefined
        ? roundCurrency(Number(ticket.final_closed_value))
        : null;
    const valueVariance =
      ticket.value_variance !== null && ticket.value_variance !== undefined
        ? roundCurrency(Number(ticket.value_variance))
        : finalClosedVal !== null
          ? roundCurrency(finalClosedVal - initialVal)
          : null;

    const dealerRow = dealerRes.data;

    return {
      id: ticket.id,
      brand_id: ticket.brand_id,
      return_code: ticket.return_code,
      current_stage: ticket.current_stage,
      is_direct_to_warehouse: ticket.is_direct_to_warehouse,
      is_incomplete_return: ticket.is_incomplete_return,
      calculated_value: calculatedVal,
      initial_value: initialVal,
      final_closed_value: finalClosedVal,
      value_variance: valueVariance,
      is_value_overridden: Math.abs(initialVal - calculatedVal) >= 0.01,
      description: ticket.description ?? null,
      region_id: ticket.region_id,
      region_name: metaMap.get(ticket.region_id)?.metaValue ?? null,
      return_type_id: ticket.return_type_id,
      return_type_name: metaMap.get(ticket.return_type_id)?.metaValue ?? null,
      return_reason_id: ticket.return_reason_id,
      return_reason_name:
        metaMap.get(ticket.return_reason_id)?.metaValue ?? null,
      return_sub_reason_id: ticket.return_sub_reason_id,
      return_sub_reason_name: ticket.return_sub_reason_id
        ? (metaMap.get(ticket.return_sub_reason_id)?.metaValue ?? null)
        : null,
      purchase_duration_id: ticket.purchase_duration_id,
      purchase_duration_name: ticket.purchase_duration_id
        ? (metaMap.get(ticket.purchase_duration_id)?.metaValue ?? null)
        : null,
      return_value_slab_id: ticket.return_value_slab_id,
      return_value_slab_name: ticket.return_value_slab_id
        ? (metaMap.get(ticket.return_value_slab_id)?.metaValue ?? null)
        : null,
      group_aliases: groupAliases,
      dealer: {
        id: dealerRow?.id ?? ticket.dealer_id,
        code: dealerRow?.code ?? '—',
        name: dealerRow?.name ?? 'Unknown Dealer',
        company_name: dealerRow?.company_name ?? null,
        phone: dealerRow?.phone ?? null,
        email: dealerRow?.email ?? null,
        address: dealerRow?.address ?? '',
      },
      assigned_user: ticket.assigned_user_id
        ? (userDetailMap.get(ticket.assigned_user_id) ?? null)
        : null,
      created_by_user: userDetailMap.get(ticket.created_by) ?? null,
      elapsed_total_hours: tat.elapsed_total_hours,
      elapsed_stage_hours: tat.elapsed_stage_hours,
      stage_threshold_hours: tat.stage_threshold_hours,
      is_stage_overdue: tat.is_stage_overdue,
      last_activity_at: ticket.last_activity_at,
      created_at: ticket.created_at,
      updated_at: ticket.updated_at,
      closed_at: ticket.closed_at ?? null,
      line_items: mappedLineItems,
      invoice_groups: Array.from(invoiceGroupMap.values()),
      attachments: enrichedAttachments,
      attachment_groups: Array.from(attachmentGroupMap.values()),
      stage_history: mappedStageHistory,
      activity_logs: mappedActivityLogs,
    };
  }

  async addComment(
    brandId: string,
    auth: ResolvedAuthContext,
    ticketId: string,
    rawComment: string,
  ): Promise<TrackerReturnDetailActivityLogDto> {
    if (!canUserPostTicketComment(auth)) {
      throw new ForbiddenException(
        'General users have read-only access and cannot post comments',
      );
    }

    const actorUserId = auth.appUser?.id;
    if (!actorUserId) {
      throw new ForbiddenException(
        'Authenticated app_users profile is required to post comments',
      );
    }

    const comment = rawComment.trim();
    if (!comment) {
      throw new BadRequestException('Comment cannot be empty');
    }
    if (comment.length > 1000) {
      throw new BadRequestException('Comment cannot exceed 1000 characters');
    }

    const supabase = this.requestSupabase.getClient();
    const { data: ticket, error: ticketErr } = await supabase
      .from('return_tickets')
      .select('id, brand_id, return_code, current_stage')
      .eq('brand_id', brandId)
      .eq('id', ticketId)
      .maybeSingle<{
        id: string;
        brand_id: string;
        return_code: string;
        current_stage: ReturnTicketStage;
      }>();

    if (ticketErr) {
      throw new BadRequestException(
        `Failed to verify return ticket: ${ticketErr.message}`,
      );
    }
    if (!ticket) {
      throw new NotFoundException(`Return ticket ${ticketId} not found`);
    }

    if (TERMINAL_STAGES.has(ticket.current_stage)) {
      throw new ConflictException(
        'Cannot add comments to a closed or rejected return',
      );
    }

    const { data: insertedLog, error: logErr } = await supabase
      .from('ticket_activity_logs')
      .insert({
        ticket_id: ticket.id,
        brand_id: brandId,
        actor_user_id: actorUserId,
        event_type: 'COMMENT',
        message: comment,
        meta: {},
      })
      .select('*')
      .single<ActivityLogRow>();

    if (logErr || !insertedLog) {
      if (logErr?.code === '42501') {
        throw new ForbiddenException(
          'Posting ticket comment was blocked by RLS policy',
        );
      }
      throw new BadRequestException(
        `Failed to post comment: ${logErr?.message ?? 'Unknown error'}`,
      );
    }

    const nowIso = new Date().toISOString();
    await supabase
      .from('return_tickets')
      .update({
        last_activity_at: nowIso,
        updated_at: nowIso,
      })
      .eq('brand_id', brandId)
      .eq('id', ticket.id);

    const activeMembership = auth.memberships.find(
      (m) => m.brandId === brandId,
    );

    return {
      id: insertedLog.id,
      actor_user_id: actorUserId,
      actor_name: auth.appUser?.fullName ?? null,
      actor_code: activeMembership?.code ?? null,
      event_type: insertedLog.event_type,
      message: insertedLog.message,
      meta: insertedLog.meta ?? {},
      created_at: insertedLog.created_at,
    };
  }

  private indexLatestOpenStageEntry(
    rows: ReadonlyArray<{
      ticket_id: string;
      entered_at: string;
      completed_at: string | null;
    }>,
  ): Map<string, string> {
    const map = new Map<string, string>();
    for (const row of rows) {
      if (row.completed_at !== null) continue;
      const existing = map.get(row.ticket_id);
      if (!existing || row.entered_at > existing) {
        map.set(row.ticket_id, row.entered_at);
      }
    }
    return map;
  }
}
