'use strict';

// Family titles and description tags are applied at registration (close-ai #3619).
const { McpServer } = require('./tool-families');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { McpError } = require('@modelcontextprotocol/sdk/types.js');
const { z } = require('zod');
const { apiRequest, createTracklyAccessError, hasAuth, maintenanceOutput } = require('../lib/client');
const { version: PACKAGE_VERSION } = require('../package.json');
const APPLY_CONTRACT = require('../contracts/trackly-apply-tools.json');
const { registerApplyTools } = require('./apply-tools');
const { FAVORITE_COMPANIES_DESCRIPTION, UNFAVORITE_COMPANIES_DESCRIPTION, favoriteCompaniesInputShape, unfavoriteCompaniesInputShape, favoriteCompaniesRequestBody } = require('./favorite-companies');
const { configureMcpAnalytics, shutdownMcpAnalytics } = require('./analytics');
const { FEED_FILTER_PARAMS, buildFeedFilterQuery, mcpArg, registryValues, assertRemoteLocationRules } = require('../lib/jobs-feed-query');
const { normalizeJobResult, unavailableJobFromError, jobFailureGuidance } = require('../lib/job-result');
const { planRefusalMessage, planRefusalFields } = require('../lib/formatters');
const {
  TrackerToolError,
  createTrackerToolHandlers,
  trackerCreateShape,
  trackerListShape,
  trackerNoteShape,
  trackerRetractShape,
  trackerStageShape,
} = require('./tracker-tools');
const {
  AUTO_APPLY_DESCRIPTION,
  AUTO_APPLY_SEARCH_FIELD_DESCRIPTION,
  AUTO_APPLY_STATUS_DESCRIPTION,
  withAutoApplySupport,
} = require('../lib/auto-apply');
const {
  AUTO_APPLY_ANNOTATIONS,
  AUTO_APPLY_STATUS_ANNOTATIONS,
  autoApplyInputSchema,
  autoApplyStatusInputSchema,
  createCloudAutoApplyHandlers,
} = require('./cloud-auto-apply');

const MCP_USER_AGENT = `trackly-mcp/${PACKAGE_VERSION}`;
const MCP_SHUTDOWN_TIMEOUT_MS = 2_000;
const MCP_MAINTENANCE_ERROR_CODE = -32002;
const MCP_ACCESS_ERROR_CODE = -32003;
const MCP_AUTH_ERROR_CODE = -32004;
const AUTH_HINT =
  'Existing members: run `trackly login` or set TRACKLY_API_KEY. ' +
  'New members need a private invite during the limited rollout; request access at https://usetrackly.app/early-access.';
const MCP_ANALYTICS_CONTEXT_DESCRIPTION =
  'Briefly explain why this tool helps the current job-search goal. Never include resume text, profile answers, demographic or work-authorization answers, application notes, credentials, or secrets.';

// The only keys trackly_ask copies from the job page it follows. Everything else
// in that response stays out of the payload: the ask result owns its own
// envelope and parse fields (success, query, parsedFilters), and the handler owns
// the guard fields (jobsUrl, jobsUrlRefused). Keep this list in sync with the
// count metadata documented in docs/trackly-tools.md.
const ASK_PAGE_METADATA_KEYS = [
  'total', 'totalIsLowerBound', 'countStatus', 'countGuidance', 'hasMore', 'pagination', 'recencyStats',
];
// Fixed text, never derived from the page body, so an unreadable response cannot
// put its own content into the agent's context through the error path either.
const INVALID_JOBS_RESPONSE_ERROR =
  'Trackly returned an unreadable job page for this search. The search did not complete; retry it, or use trackly_search_jobs with structured filters.';

// The region tags (REGION_TAGS of the backend's region classifier): the registry's locationFilter values minus
// the two scalar-only modes, which the published locationFilter adds on its own.
const REGION_TAGS = registryValues('locationFilter').filter((t) => t !== 'non_us' && t !== 'all');

// REGION_TAGS values that are safe to combine in a comma-list with other tags.
// `us` is excluded because combining it with other tags (e.g. ['us', 'europe']) is a trap:
// the backend parser at granola-followup-app/src/routes/jobscout-filter-utils.ts:73-90
// supports `us` ONLY as a single-value scalar; in a comma-list it behaves identically to
// the scalar branch and any non-us members are ignored. Callers who want 'us + europe' should
// use the scalar `all` or two separate calls. Callers who want 'not us' should use `non_us`.
const REGION_TAGS_ARRAY_SAFE = REGION_TAGS.filter((t) => t !== 'us');

// Value lists of the feed filters come from the vendored registry (contracts/feed-filters/params.json), so they
// cannot drift from it; test/feed-filters-contract.test.js checks every published argument against it.
const JOB_FUNCTIONS = registryValues('jobFunction');

// Public canonical states. The backend privately accepts retired aliases for
// old clients, but new MCP clients must never emit them.
const STATUS_VALUES = ['new', 'applied_confirmed', 'check_later', 'not_interested', 'all'];

// Employment type, NOT work-location.
const JOB_MODALITIES = registryValues('jobModality');

// Independent from geography and employment type.
const WORK_ARRANGEMENTS = registryValues('workArrangements');
// Role type filter. corporate is the default; frontline is store, warehouse, food service, driving, security,
// skilled trades and care aides; contract is 1099, freelance, AI-training and paid-consultant gigs. Omitted uses the
// student's saved preference.
const ROLE_TYPES = registryValues('roleTypes');
const US_STATES = registryValues('usStates');
const CA_PROVINCES = registryValues('caProvinces');
const INTERNSHIP_LEVELS = registryValues('internshipLevels');

// The published arguments that deliberately accept something other than their registry entry, each with why. The
// one place such a difference may live: test/feed-filters-contract.test.js fails on any other difference, and on an
// entry here that no longer differs.
const FEED_ARG_EXCEPTIONS = Object.freeze({
  locationFilter: "the array form excludes 'us' (and the scalar-only 'non_us' and 'all'): the backend drops every other tag when 'us' is in a list",
  postedWithinDays: 'also accepts 0, which the server reads as no window and which overrides the saved window',
  sponsorship: "also accepts 'all', the published spelling of no filter, which is never sent",
  keywords: 'text capped at 500 characters by the tool; the registry sets no limit for search',
});

const MCP_MISSING_CAPABILITY_VALUES = [
  'search', 'inspect', 'compare', 'rank', 'recommend', 'track', 'update', 'apply',
  'submit', 'export', 'notify', 'schedule', 'integrate', 'authenticate', 'debug', 'other',
];
const MCP_MISSING_ACTION_VALUES = [
  'find', 'read', 'compare', 'rank', 'create', 'update', 'delete', 'submit',
  'export', 'notify', 'schedule', 'connect', 'debug', 'other',
];
const MCP_MISSING_RESOURCE_VALUES = [
  'job', 'company', 'application', 'contact', 'profile', 'resume', 'preference',
  'analytics', 'account', 'tool', 'other',
];
const MCP_MISSING_DESTINATION_VALUES = [
  'trackly', 'external_site', 'file', 'email', 'calendar', 'crm', 'browser', 'other',
];

// `sponsorship` enum matches the backend's discovery-only filter (close-ai
// PR #1578). Absent or 'all' applies no filter; only ~2% of active US jobs
// carry an explicit "sponsors" statement and ~13% an explicit "does not
// sponsor" one, so the remaining ~85% never state a policy either way.
const SPONSORSHIP_VALUES = ['all', 'exclude_no', 'only_yes'];

// `sort` enum matches backend handler at `jobscout.ts:3053` — NOT the pre-fix
// `newest|oldest|company` (backend rejects oldest/company with HTTP 400).
const SORT_VALUES = ['newest', 'match'];

// Maps the user-facing trackly_update_status action to the backend's tracker
// stage column. Backend `/api/jobscout/tracker/jobs/:id/stage` expects the
// stage value, NOT the legacy action name. Hoisted to module scope so it's not
// rebuilt on every tool invocation.
const ACTION_TO_STAGE = { applied: 'applied', saved: 'backlog', dismissed: 'discarded' };
const APPLY_BATCH_CONFLICT_CODES = new Set(
  Array.isArray(APPLY_CONTRACT.constants?.applyBatchConflictCodes)
    ? APPLY_CONTRACT.constants.applyBatchConflictCodes.filter((code) => typeof code === 'string')
    : [],
);

function createErrorResult(error, fallbackMessage, extra = {}) {
  if (error instanceof TrackerToolError) {
    // Tracker tools build their whole error body from fixed strings and IDs.
    return {
      content: [{ type: 'text', text: JSON.stringify(error.payload, null, 2) }],
      isError: true,
    };
  }
  const normalizedMaintenance = maintenanceOutput(error);
  const normalizedAccess = createTracklyAccessError(error, error?.status);
  const payload = normalizedMaintenance
    ? {
        ...normalizedMaintenance,
        error: error?.error || error?.message || fallbackMessage,
        ...extra,
      }
    : normalizedAccess
      ? {
          error: normalizedAccess.error,
          message: normalizedAccess.message,
          status: normalizedAccess.status,
          code: normalizedAccess.code,
          retryable: normalizedAccess.retryable,
          ...extra,
        }
      : {
          error: error?.error || error?.message || fallbackMessage,
          ...extra,
        };

  if (error?.status) {
    payload.status = error.status;
  }

  // Apply batch conflicts are a versioned, bounded error surface. Preserve a
  // code only when the HTTP envelope and code both match the published
  // contract; never reflect arbitrary backend error properties into MCP data.
  if (
    error?.status === 409
    && error?.error === 'apply_batch_conflict'
    && APPLY_BATCH_CONFLICT_CODES.has(error?.conflictCode)
  ) {
    payload.conflictCode = error.conflictCode;
  }

  if (
    error?.code === 'experience_filter_v2_unavailable'
    || error?.code === 'invalid_preference_revision'
    || error?.code === 'sensitive_revocation_confirmation_required'
    || error?.code === 'invalid_profile_revision'
    || error?.code === 'invalid_profile_response'
    || error?.code === 'invalid_jobs_response'
  ) {
    payload.code = error.code;
  }

  if (error?.code === 'sensitive_revocation_confirmation_required' && error?.confirmation) {
    payload.confirmation = error.confirmation;
  }

  if (error?.status === 409 && error?.error === 'sensitive_revocation_confirmation_required' && error?.confirmation) {
    payload.code = error.error;
    payload.confirmation = error.confirmation;
  }

  if (error?.status === 409 && error?.error === 'preference_revision_conflict') {
    payload.preferences = error.preferences;
    payload.discoveryPreferenceRevision = error.discoveryPreferenceRevision;
    payload.hint = 'Preferences changed elsewhere. Refetch with trackly_get_preferences, reconcile with the user, and never retry blindly with the newer revision.';
  }

  if (
    error?.status === 503
    && error?.error === 'application_profile_schema_pending'
    && error?.retryable === true
  ) {
    payload.code = error.error;
    payload.retryable = true;
  }

  const refusal = planRefusalMessage(error);
  if (['invalid_auto_apply_response', 'auto_apply_status_unknown', 'auto_apply_job_not_found'].includes(error?.code)) {
    payload.code = error.code;
    payload.retryable = false;
    payload.message = error.message;
  }
  if (refusal) {
    payload.message = refusal;
    payload.hint = refusal;
    if (error.status !== 429 || ['assist_limit_reached', 'limit_reached'].includes(error.error)) {
      payload.retryable = false;
      payload.code = error.error;
    }
    Object.assign(payload, planRefusalFields(error));
    if (typeof error.diagnostic === 'string') payload.diagnostic = error.diagnostic;
  }

  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    isError: true,
  };
}

function createAuthErrorResult() {
  return createErrorResult(
    { message: 'Not authenticated', status: 401 },
    'Not authenticated',
    { hint: AUTH_HINT }
  );
}

function throwMcpResourceError(error) {
  const normalizedMaintenance = maintenanceOutput(error);
  if (normalizedMaintenance) {
    throw new McpError(
      MCP_MAINTENANCE_ERROR_CODE,
      normalizedMaintenance.message,
      normalizedMaintenance,
    );
  }
  const normalizedAccess = createTracklyAccessError(error, error?.status);
  if (normalizedAccess) {
    throw new McpError(
      MCP_ACCESS_ERROR_CODE,
      normalizedAccess.message,
      {
        status: normalizedAccess.status,
        code: normalizedAccess.code,
        retryable: normalizedAccess.retryable,
      },
    );
  }
  if (error?.status === 401) {
    throw new McpError(
      MCP_AUTH_ERROR_CODE,
      error?.message || 'Not authenticated',
      { status: 401, hint: AUTH_HINT },
    );
  }
  throw error;
}

function wrapTool(handler, fallbackMessage, jobIdKey) {
  return async (params, extra) => {
    const successResult = (value) => ({
      content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
      ...(jobIdKey ? { structuredContent: value } : {}),
    });
    const failureResult = (error) => {
      const result = createErrorResult(error, fallbackMessage, error?.status === 401 ? { hint: AUTH_HINT } : {});
      if (!jobIdKey) return result;
      const payload = JSON.parse(result.content[0].text);
      const guidance = jobFailureGuidance(error);
      if (payload.code === 'maintenance_mode' || createTracklyAccessError(error, error?.status)
        || (error?.status === 429 && payload.retryable === false)) {
        guidance.category = payload.code === 'maintenance_mode' ? 'maintenance'
          : 'access';
        guidance.error = payload.error;
        guidance.retryable = payload.retryable;
        guidance.maxRetries = payload.retryable ? 1 : 0;
        if (!payload.retryable) delete guidance.retryAfterSeconds;
        guidance.nextStep = { message: payload.guidance || payload.message || payload.error };
      }
      if (error?.status === 429 && guidance.retryable) {
        payload.message = guidance.nextStep.message;
        delete payload.hint;
      }
      return { ...result, ...successResult({ ...payload, ...guidance }) };
    };
    try {
      if (!hasAuth()) {
        return jobIdKey ? failureResult({ message: 'Not authenticated', status: 401 }) : createAuthErrorResult();
      }

      const result = await handler(params);
      return successResult(jobIdKey ? normalizeJobResult(result, params[jobIdKey]) : result);
    } catch (error) {
      const unavailable = jobIdKey && unavailableJobFromError(error, params[jobIdKey]);
      if (unavailable) return successResult(unavailable);
      if (extra && typeof extra === 'object') {
        const statusPrefix = Number.isInteger(error?.status) ? `HTTP ${error.status}: ` : '';
        extra.__mcp_analytics_error = error instanceof Error
          ? error
          : new Error(
            `${statusPrefix}${error?.error || error?.message || fallbackMessage}`,
            { cause: error },
          );
      }
      return failureResult(error);
    }
  };
}

function projectPreferenceResponse(result, experienceFilterV2Available = null) {
  const user = result?.user || {};
  return {
    success: result?.success === true,
    experienceFilterV2Available: experienceFilterV2Available === null
      ? user.experienceFilterV2Available === true
      : experienceFilterV2Available === true,
    preferences: user.preferences || result?.preferences || {},
  };
}

// Descriptions of the feed filters without a hand-written argument: each is generated from its registry entry, under its
// mcpArg or wire name. A registry param with neither fails test/feed-filters-contract.test.js.
const GENERATED_FEED_ARG_DESCRIPTIONS = {
  autoApplyAvailable: 'true keeps only postings Trackly Apply (cloud) can take. It filters the results and does not request anything. false or omitted applies no filter.',
  sector: 'Company sectors (industries), any of. Unknown values are rejected.',
  seniority: 'Seniority levels, any of. Derived from the title and the parsed description; jobs with no derivable level are hidden.',
  skills: 'Skills a job must name in its parsed required or preferred skills, whole-word and case-insensitive; at most 10 skills. Jobs with no parsed skills never match. See skillsMode.',
  skillsMode: 'any (default) keeps jobs naming at least one of skills; all keeps jobs naming every one.',
  minExperienceYears: 'Hide jobs that require fewer than this many years, for example to drop entry-level roles. Jobs with no stated requirement stay (see experienceUnknown).',
  maxExperienceYears: 'Hide jobs that require more than this many years. Jobs with no stated requirement stay.',
  experienceUnknown: 'Jobs whose posting states no years of experience: include (default) keeps them, hide drops them, only returns just those.',
  minMatchScore: 'Hide jobs whose match score (the 0-100 number shown on each job) is below this. 0 means any. Jobs with no score yet stay.',
  hideHiddenCompanies: 'true drops jobs at companies you hid. false or omitted keeps them.',
  q: 'Keyword query: AND by default, "quoted phrases", -negation, OR and parentheses (depth 2), and field prefixes title:, company:, desc:. Whole-word matching. Invalid syntax is rejected, never widened.',
  qIn: 'Where q matches: title (title and company, the default) or all (also the description).',
  salaryCeilingUsd: 'Maximum annual USD pay: hides jobs whose listed annual USD range starts above this amount. Jobs with no stated pay, hourly or non-USD pay stay.',
  salaryUnlisted: 'hide keeps only jobs that list pay (any amount, period or currency). include (default) also keeps jobs with no listed pay.',
  salaryHourlyFloorUsd: 'Minimum hourly USD pay in whole dollars: keeps hourly USD jobs whose highest positive stored bound reaches this. Annual, unknown and non-USD pay stay.',
  salaryHourlyCeilingUsd: 'Maximum hourly USD pay in whole dollars: hides hourly USD jobs whose lowest positive stored bound is above this. Annual, unknown and non-USD pay stay.',
};

function feedArgType(entry) {
  const d = entry.values;
  let type;
  if (d.kind === 'enum') type = z.enum(d.values);
  else if (d.kind === 'int') type = z.number().int().min(d.min).max(d.max);
  else if (d.kind === 'bool') type = z.boolean();
  else if (d.kind === 'string') type = z.string().max(d.maxLength ?? 500);
  else throw new Error(`feed filter ${entry.param}: no zod type for value kind ${d.kind}`);
  return entry.multiple ? z.array(type).min(1).max(entry.maxItems ?? Math.max(d.values?.length ?? 1, 1)) : type;
}

const GENERATED_FEED_ARGS = Object.fromEntries(FEED_FILTER_PARAMS
  .filter((entry) => GENERATED_FEED_ARG_DESCRIPTIONS[entry.param] !== undefined)
  .map((entry) => [mcpArg(entry), feedArgType(entry).optional().describe(GENERATED_FEED_ARG_DESCRIPTIONS[entry.param])]));

function createServer() {
  const server = new McpServer({
    name: 'trackly',
    version: PACKAGE_VERSION,
  });

  server.registerTool(
    'trackly_search_jobs',
    { description: 'Search and filter job postings. Returns one matching page with title, company, location, structured fields and backend pagination. Use jobFunctions for multiple roles, region for multiple regions, and usStates/caProvinces for geographic detail. Work arrangement is independent from geography and employment type. Unknown sponsorship and non-comparable salary data stay visible with exclude_no and salaryFloorUsd. Use sectors, seniority, skills, experience, minMatchScore and q for the matching filters; ask when sponsorship intent is ambiguous. A numeric total with totalIsLowerBound=true (also in pagination) is only a lower bound. If the total is unavailable, returned matching jobs remain valid. Explain countGuidance and use hasMore/pagination; do not retry just for totals. matchScoreStatus=pending identifies owned waiting work for the current parsed resume and selected description: retryable description parsing or a live job-specific score item. Otherwise a missing score remains not_scored. Explain matchScoreReason: parse_required and score_required describe prerequisites, outside_scoring_window means outside the automatic 30-day window, description_unavailable means no usable description, inactive means a closed posting, and not_scored means unknown. Never estimate a missing numeric score. ' + AUTO_APPLY_SEARCH_FIELD_DESCRIPTION,
    inputSchema: z.object({
      ...GENERATED_FEED_ARGS,
      function: z.enum(JOB_FUNCTIONS).optional().describe('Job function filter. One of: ' + JOB_FUNCTIONS.join(', ')),
      jobFunctions: z.array(z.enum(JOB_FUNCTIONS)).min(1).max(14).optional().describe('Multiple job functions, combined with OR. Use instead of function. Omit both to request all 14 functions.'),
      companyId: z.number().int().positive().optional().describe('Filter jobs by company ID (get from trackly_search_companies)'),
      region: z.array(z.enum(REGION_TAGS)).min(1).max(10).optional().describe('Region tags combined with OR, including us. Use instead of locationFilter; this avoids its legacy mixed-US list limitation. Geographic child behavior follows the backend location rollout.'),
      usStates: z.array(z.enum(US_STATES)).min(1).max(53).optional().describe('US state codes, DC, PR, or REMOTE. Multiple values select alternatives. REMOTE alongside codes also includes remote jobs. Under canonical location enforcement children select their parent; legacy rollout keeps compatibility behavior. Do not combine with remote=true.'),
      caProvinces: z.array(z.enum(CA_PROVINCES)).min(1).max(14).optional().describe('Canadian province/territory codes or REMOTE. Multiple values select alternatives. REMOTE alongside codes also includes remote jobs. Parent-scoped OR requires canonical location enforcement. Do not combine with remote=true.'),
      internshipLevels: z.array(z.enum(INTERNSHIP_LEVELS)).min(1).max(4).optional().describe('Internship education levels, combined with OR: undergraduate, graduate, mba, not_specified. Applies to internships in jobModality=internship or all; full-time jobs remain unaffected. This does not change the saved/default modality: set jobModality explicitly when you want internships.'),
      favoriteCompaniesOnly: z.boolean().optional().describe('true limits results to your favorited companies; false or omitted applies no filter.'),
      postedWithinDays: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(7), z.literal(14), z.literal(30)]).optional().describe('Posting-recency window in days: 1, 3, 7, 14, or 30; 0 disables the saved window. Uses the backend discovery-date policy; not an incremental-sync cursor. Omitted uses the saved/default window only when status is omitted, new, or all; explicit pipeline statuses skip that saved window. Explicit values apply in every view.'),
      salaryFloorUsd: z.number().int().min(0).max(1_000_000).optional().describe('Annual USD minimum salary floor. Keeps jobs whose listed annual USD range reaches this amount (range overlap: a $140,000-$200,000 job passes a $150,000 floor); unknown, hourly and non-USD salaries remain visible; hourly pay is never converted. 0 disables the floor. Omitted uses saved/default preferences only when status is omitted, new, or all; explicit pipeline statuses skip the saved floor. Explicit values apply in every view. This is not a guaranteed salary threshold.'),
      since: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/).optional().describe('Incremental sync: jobs first seen by Trackly since this ISO-8601 date/timestamp, not employer posting dates. Must be within the past 90 days and not in the future; backend validates the range. Prefer a timestamp with timezone. Since does not reset filters. Saved posting and salary constraints apply only when status is omitted, new, or all; use postedWithinDays=0 and salaryFloorUsd=0 to disable them. Explicit pipeline views skip saved filters; explicit request filters still apply.'),
      locationFilter: z.union([
        z.enum(['us', 'non_us', 'all']),
        z.enum(REGION_TAGS),
        z.array(z.enum(REGION_TAGS_ARRAY_SAFE)).min(1),
      ]).optional().describe(
        "Region tag filter. Pass ONE of: (a) a single scalar from 'us', 'non_us', 'all', or a REGION_TAGS value ('europe', 'latam', 'middle_east', 'asia', 'africa', 'canada', 'oceania', 'remote', 'unknown'); or (b) an array of region tags for multi-region (e.g. ['europe', 'canada']). The array form excludes 'us' — combining 'us' with other tags causes the backend to silently drop the others. For 'not US' use the scalar 'non_us' alone."
      ),
      jobModality: z.enum(JOB_MODALITIES).optional().describe(
        'Employment type (NOT work arrangement). full_time = full-time roles, internship = internships, all = both. Use workArrangements for remote, hybrid, or in-person classification.'
      ),
      workArrangements: z.array(z.enum(WORK_ARRANGEMENTS)).min(1).max(4).optional().describe(
        'Work arrangement filter, independent from geography and employment type. Values: remote, hybrid, in_person, unspecified. Multiple values use OR semantics.'
      ),
      roleTypes: z.array(z.enum(ROLE_TYPES)).min(1).max(3).optional().describe(
        "Role type filter: corporate (default), frontline (store, warehouse, food service, driving, security, skilled trades, care aides), contract (contract and freelance gigs: 1099, freelance, AI-training and paid-consultant gigs), or any combination; a job that is both frontline and a gig needs both. Omitted uses the student's saved preference. Applies to status new and all; pipeline views (applied_confirmed, check_later, not_interested) are never filtered by role type."
      ),
      remote: z.boolean().optional().describe('Filter to global remote-only jobs (maps to usStates=REMOTE). Do not combine with region/locationFilter or geographic child arrays. For remote work within a region, use workArrangements=["remote"] with region instead.'),
      status: z.enum(STATUS_VALUES).optional().describe(
        'Filter by YOUR application pipeline state. Not a generic job-posting status. Values: ' + STATUS_VALUES.join(', ')
      ),
      sort: z.enum(SORT_VALUES).optional().describe('Sort order: newest (default) or match (highest match score first; requires resume). Backend rejects legacy oldest/company with HTTP 400.'),
      sponsorship: z.enum(SPONSORSHIP_VALUES).optional().describe(
        "Visa sponsorship: all applies no filter; exclude_no removes reliable explicit no statements and keeps yes plus unknown/not mentioned; only_yes requires reliable explicit yes and excludes unknown. 'Not no' means exclude_no, never only_yes. Ask when intent is ambiguous. Filtering requires status=new (defaulted when omitted); the backend ignores sponsorship on other pipeline views."
      ),
      limit: z.number().int().min(1).max(100).optional().describe('Page size, integer 1-100; MCP default 20 for concise agent results. Request up to the full API limit of 100 when needed.'),
      offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional().describe('Pagination offset, non-negative integer. Keep filters and sort unchanged when paging; live catalog changes can move rows.'),
      keywords: z.string().max(500).optional().describe('Keyword search. Plain words use the first 8 words of at least 2 characters; each must appear in the job title, location or company name, and semantic matches from the job text are also included. Shorter words and later words are ignored. Terms with a double quote, a leading minus, brackets or a field prefix (title:, company:, desc:) are sent as q (whole-word matching) and ANDed with the plain words; a lowercase or between two words makes them one (a OR b) group. Text with a top-level uppercase OR, or sent with qIn "all", goes whole to q. q takes at most 12 terms and 200 characters, and unbalanced syntax is rejected, never widened.'),
    }).strict() },
    wrapTool(async (params) => {
      if (params.function !== undefined && params.jobFunctions !== undefined) {
        throw new Error('Use either function or jobFunctions, not both.');
      }
      if (params.region !== undefined && params.locationFilter !== undefined) {
        throw new Error('Use either region or locationFilter, not both.');
      }
      assertRemoteLocationRules({
        remote: params.remote === true,
        hasParent: params.region !== undefined || params.locationFilter !== undefined,
        usStates: params.usStates,
        caProvinces: params.caProvinces,
      });
      // The feed filters go through the one registry-driven builder (lib/jobs-feed-query.js). When `function`
      // isn't specified, request ALL canonical functions so the backend takes the all-roles short-circuit
      // (isAllJobFunctionsSelection); otherwise its legacy fallback defaults to `is_pm_role = TRUE` and
      // returns 0 for companies with no PM roles (Cahoot and Iterative Health, 2026-05-20).
      const selection = Object.fromEntries(FEED_FILTER_PARAMS.map((entry) => [entry.param, params[mcpArg(entry)]]));
      selection.jobFunction = params.jobFunctions ?? (params.function !== undefined ? params.function : JOB_FUNCTIONS);
      if (params.remote === true) selection.usStates = ['REMOTE'];
      const qs = buildFeedFilterQuery(selection);
      if (params.region !== undefined) qs.set('region', params.region.join(','));
      if (params.since !== undefined) qs.set('since', params.since);
      if (params.companyId !== undefined) qs.set('companyId', String(params.companyId));
      if (params.status !== undefined) qs.set('status', params.status);
      if (params.sort !== undefined) qs.set('sort', params.sort);
      // The backend applies the sponsorship filter only on the literal status=new discovery view; without this
      // default an agent passing a filtering mode alone would get silently unfiltered results. Mirrors
      // close-ai src/mcp/server.ts.
      if (params.sponsorship !== undefined && params.sponsorship !== 'all' && params.status === undefined) {
        qs.set('status', 'new');
      }
      qs.set('limit', String(params.limit ?? 20));
      if (params.offset !== undefined) qs.set('offset', String(params.offset));
      // The REST mapper keeps the retired autoApplySupported constant false; set the Trackly Apply
      // (cloud) answer and, when one applies, a nextSteps line, as the hosted search does.
      return withAutoApplySupport(
        await apiRequest('GET', `/api/jobscout/jobs?${qs.toString()}`, null, false, false, MCP_USER_AGENT),
      );
    }, 'Failed to search jobs')
  );

  server.tool(
    'trackly_get_job',
    'Get full details for a Trackly job ID returned by search or your saved queue. Match scores are saved results only. For a missing score, explain matchScoreReason; parse_required/score_required are prerequisites; only matchScoreStatus=pending confirms owned waiting parse or score work, outside_scoring_window is outside the automatic 30-day window, description_unavailable means no usable description, inactive means a closed posting, and not_scored is unknown. Missing or closed postings return availability=unavailable with retryable=false and a next step; do not retry that ID. Failures include a category and retry guidance.',
    {
      id: z.number().int().positive().safe().describe('Positive numeric Trackly job ID from trackly_search_jobs or your saved queue, not an employer requisition ID or URL. Correct invalid arguments before retrying.'),
    },
    wrapTool(async ({ id }) => {
      return apiRequest('GET', `/api/jobscout/jobs/${id}`, null, false, false, MCP_USER_AGENT);
    }, 'Failed to fetch job', 'id')
  );

  server.tool(
    'trackly_search_companies',
    'Semantic search for companies by name, domain, or keywords.',
    {
      query: z.string().max(500).describe('Search query'),
      limit: z.number().max(50).optional().describe('Max results (default 10)'),
    },
    wrapTool(async ({ query, limit }) => {
      const qs = new URLSearchParams({ q: query });
      if (limit) qs.set('limit', String(limit));
      return apiRequest('GET', `/api/jobscout/companies/search?${qs.toString()}`, null, false, false, MCP_USER_AGENT);
    }, 'Failed to search companies')
  );

  server.tool(
    'trackly_list_companies',
    'List all tracked companies with their active job counts.',
    {
      limit: z.number().max(50).optional().describe('Max results'),
      offset: z.number().min(0).optional().describe('Pagination offset'),
    },
    wrapTool(async ({ limit, offset }) => {
      const qs = new URLSearchParams();
      if (limit) qs.set('limit', String(limit));
      if (offset !== undefined) qs.set('offset', String(offset));
      return apiRequest('GET', `/api/jobscout/companies?${qs.toString()}`, null, false, false, MCP_USER_AGENT);
    }, 'Failed to list companies')
  );

  server.tool(
    'trackly_get_stats',
    'Get job tracker metrics: total jobs, companies, application status counts.',
    {},
    wrapTool(async () => {
      return apiRequest('GET', '/api/jobscout/me', null, false, false, MCP_USER_AGENT);
    }, 'Failed to fetch stats')
  );

  server.tool(
    'trackly_get_preferences',
    'Read the authenticated user\'s discovery preferences, including selected and effective job functions, role-specific experience limits and active state, and the discoveryPreferenceRevision required for a safe update.',
    {},
    wrapTool(async () => {
      const result = await apiRequest('GET', '/api/jobscout/me', null, false, false, MCP_USER_AGENT);
      return projectPreferenceResponse(result);
    }, 'Failed to fetch preferences')
  );

  server.tool(
    'trackly_update_experience_limits',
    'Atomically replace the complete role-specific experience-limit map. Each value is the highest stated minimum years requirement the user wants for that job function. When Trackly enforcement is active, a job is included when its stated minimum is less than or equal to the limit. Jobs with no stated minimum remain visible. An empty object clears the saved limits. experienceFilterV2Available reports edit capability, not enforcement state. Read discoveryPreferenceRevision with trackly_get_preferences first. If the backend returns a revision conflict, refetch and reconcile with the user; never retry blindly with the newer revision.',
    {
      experienceLimitsByJobFunction: z.partialRecord(z.enum(JOB_FUNCTIONS), z.number().int().min(0).max(60)).describe(
        'Complete replacement map from canonical job-function slug to maximum acceptable stated minimum years. Use {} to turn role-specific experience filtering off.'
      ),
      expectedPreferenceRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).describe(
        'The non-negative safe-integer discoveryPreferenceRevision returned by the latest trackly_get_preferences call. A stale revision is rejected instead of overwriting newer choices.'
      ),
    },
    wrapTool(async ({ experienceLimitsByJobFunction, expectedPreferenceRevision }) => {
      const current = await apiRequest('GET', '/api/jobscout/me', null, false, false, MCP_USER_AGENT);
      if (current?.user?.experienceFilterV2Available !== true) {
        throw {
          status: 403,
          code: 'experience_filter_v2_unavailable',
          error: 'Role-specific experience preferences are not available for this account yet. No changes were saved.',
        };
      }
      const currentPreferences = current?.user?.preferences || {};
      const currentRevision = currentPreferences.discoveryPreferenceRevision;
      if (!Number.isSafeInteger(currentRevision) || currentRevision < 0) {
        throw {
          status: 502,
          code: 'invalid_preference_revision',
          error: 'Trackly did not return a valid preference revision. No changes were saved.',
        };
      }
      if (currentRevision !== expectedPreferenceRevision) {
        throw {
          status: 409,
          error: 'preference_revision_conflict',
          preferences: currentPreferences,
          discoveryPreferenceRevision: currentRevision,
        };
      }
      const result = await apiRequest('PUT', '/api/jobscout/preferences', {
        experienceLimitsByJobFunction,
        experienceFilterVersion: 2,
        expectedPreferenceRevision,
      }, false, false, MCP_USER_AGENT);
      return projectPreferenceResponse(result, true);
    }, 'Failed to update experience limits')
  );

  server.tool(
    'trackly_update_status',
    // The hosted /api/mcp text (close-ai #3619, one status story): applied also records the Tracker entry.
    'Record a job\'s status on the user\'s job list: applied, saved or dismissed. Applied is for an application the user submitted themselves. It also records the job on the Tracker: it creates the job\'s one Tracker entry, or moves its saved or contacted entry to applied, and returns trackerEntry (created, linked, moved, existing, skipped or failed; a failed Tracker step is safe to repeat). Saved and dismissed change only the job list and never the Tracker. Later outcomes go on the Tracker: interview, offer, rejected or withdrawn with trackly_update_tracker_stage, and a pause with trackly_add_tracker_note.',
    {
      id: z.number().describe('Job posting ID'),
      action: z.enum(['applied', 'saved', 'dismissed']).describe('Status action'),
    },
    wrapTool(async ({ id, action }) => {
      // Backend expects the stage name, not the human-friendly action name.
      // ACTION_TO_STAGE is defined at module scope (mirrors the same map in bin/trackly).
      const stage = ACTION_TO_STAGE[action];
      if (!stage) {
        // Defensive: the z.enum above already rejects values outside applied|saved|dismissed,
        // but if the enum is ever widened the mapping must be updated in lockstep — fail loud
        // rather than silently sending an unintended stage.
        throw new Error(`trackly_update_status: unknown action "${action}" — expected applied|saved|dismissed`);
      }
      return apiRequest('POST', `/api/jobscout/tracker/jobs/${id}/stage`, { stage }, false, false, MCP_USER_AGENT);
    }, 'Failed to update job status')
  );

  // Tracker (Waypoint) tools, mirrored from the hosted MCP (close-ai #3600).
  const tracker = createTrackerToolHandlers(
    (method, path, body) => apiRequest(method, path, body ?? null, false, false, MCP_USER_AGENT),
  );

  server.registerTool(
    'trackly_list_tracker_applications',
    {
      description: 'List your Tracker entries (the /tracker board: saved, contacted, applied, screen, assessment, interview, final, offer, accepted, declined, rejected, withdrawn). Filter by stage, company or role text, or a Trackly job ID. Returns each entry\'s id, jobPostingId, company, role, currentStage, stageEnteredAt, version and link. Pass applicationId alone to get that entry with its events. Use it to find the applicationId for trackly_update_tracker_stage, trackly_add_tracker_note or trackly_retract_tracker_event. Contact email addresses are never returned.',
      inputSchema: z.object(trackerListShape()).strict(),
      annotations: { title: 'List Tracker entries', readOnlyHint: true, openWorldHint: false },
    },
    wrapTool((params) => tracker.list(params), 'Failed to list Tracker entries'),
  );

  server.registerTool(
    'trackly_create_tracker_application',
    {
      description: 'Add a job to the Tracker board (Quick Add) when it has no Tracker entry yet. Creating an entry records the job as applied: the new entry starts in the applied stage, dated appliedOn when given. Only call it after the user explicitly confirms they applied, and pass explicitUserConfirmed=true. Pass jobId, or companyName and roleTitle. Move the entry afterwards with trackly_update_tracker_stage, for example to interview. If the job, or the same company and role, is already on the board, nothing is written and the existing entry is returned with created=false. A repeated call never adds a second entry. Recording a Trackly job as applied with trackly_update_status creates this entry too, so this tool is mainly for applications that are not Trackly jobs (companyName and roleTitle).',
      inputSchema: z.object(trackerCreateShape()).strict(),
      annotations: { title: 'Add a job to the Tracker', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    wrapTool((params) => tracker.create(params), 'Failed to create the Tracker entry'),
  );

  server.registerTool(
    'trackly_update_tracker_stage',
    {
      description: 'Move one Tracker entry to a new stage (for example rejected or interview), as if the user dragged the card on the /tracker board, with the same history, undo and conflict checks. Pass exactly one of applicationId or jobId. Moving an entry never changes the job list status: marking an entry rejected here keeps its Applied record and does not dismiss the job. There is no "paused" stage: record a pause with trackly_add_tracker_note and leave the stage unchanged. If the entry is already in that stage nothing is written. Returns not_found when the job has no Tracker entry yet (this tool never creates one; trackly_update_status with applied or trackly_create_tracker_application creates it), tracker_unavailable when the Tracker is switched off, and version_conflict with the entry\'s current version and stage if it kept changing; nothing is written on any error.',
      inputSchema: z.object(trackerStageShape()).strict(),
      annotations: { title: 'Move a Tracker entry to a stage', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    wrapTool((params) => tracker.updateStage(params), 'Failed to update the Tracker stage'),
  );

  server.registerTool(
    'trackly_add_tracker_note',
    {
      description: 'Add a dated note to one Tracker entry without changing its stage. Pass exactly one of applicationId or jobId. Use it to record a pause ("employer paused hiring Nov 9"), since there is no paused stage, or any outcome evidence; say where the evidence came from. A repeated call with the same text and date does not add a second note. Returns not_found, tracker_unavailable or version_conflict without writing anything.',
      inputSchema: z.object(trackerNoteShape()).strict(),
      annotations: { title: 'Add a Tracker note', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    wrapTool((params) => tracker.addNote(params), 'Failed to add the Tracker note'),
  );

  server.registerTool(
    'trackly_retract_tracker_event',
    {
      description: 'Undo one Tracker event that the user names: retract a single stage change, note or other event by its eventId, as the undo on the /tracker board does. Only call it when the user asked to undo that specific event; never to clean up or to retry. The event stays in history marked as retracted and the entry\'s stage is recomputed. Retracting an already retracted event changes nothing. The only stage event of an entry, and a retraction itself, cannot be retracted. Returns not_found, tracker_unavailable or version_conflict without writing anything.',
      inputSchema: z.object(trackerRetractShape()).strict(),
      annotations: { title: 'Retract a Tracker event', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    wrapTool((params) => tracker.retract(params), 'Failed to retract the Tracker event'),
  );

  server.tool(
    'trackly_ask',
    'Natural language job search. Describe what you are looking for and the AI parses it into structured filters. Returns one page and has no pagination input. Results preserve matchScoreReason and count metadata: totalIsLowerBound=true means the total is a lower bound; total=null means unknown. Explain countGuidance, then continue with trackly_search_jobs using supported structured filters and offset. Never repeat this natural-language query to paginate: it returns the same first page.',
    {
      query: z.string().max(500).describe('Natural language search query, e.g. "PM jobs at fintech companies in SF"'),
    },
    wrapTool(async ({ query }) => {
      const askResult = await apiRequest('GET', `/api/jobscout/ask?q=${encodeURIComponent(query)}`, null, false, false, MCP_USER_AGENT);
      if (askResult.jobsUrl) {
        // Path allowlist: /ask returns a jobsUrl string. normalizeEndpoint already blocks
        // cross-origin fetches, but a compromised backend could emit a same-origin path
        // outside the job API. Only follow the two handlers /ask is designed to
        // route to. Mirrors the same guard in bin/trackly:cmdAsk.
        const JOBS_URL_ALLOWLIST = /^\/api\/(v1|jobscout)\/jobs(\?|$)/;
        if (JOBS_URL_ALLOWLIST.test(askResult.jobsUrl)) {
          const jobsResult = await apiRequest('GET', askResult.jobsUrl, null, false, false, MCP_USER_AGENT);
          // The followed page is backend-controlled data, not an envelope to trust.
          // Require a real page first: lib/client.js resolves every 2xx verbatim,
          // so an empty body, a proxy's HTML interstitial (surfaced as `raw`) or a
          // body reporting its own failure would otherwise be answered as a
          // successful search with zero jobs. An unreadable page is a failed
          // search, not an empty one.
          const jobs = jobsResult?.jobs ?? jobsResult?.data;
          if (!Array.isArray(jobs) || jobsResult.success === false) {
            throw {
              status: 502,
              code: 'invalid_jobs_response',
              error: INVALID_JOBS_RESPONSE_ERROR,
            };
          }
          // Copy only the documented count metadata. A blanket spread of the page
          // let it overwrite the ask-owned parse fields the agent needs
          // (parsedFilters, query, success), set the guard fields this handler
          // owns (jobsUrl, which had to be re-pinned, and jobsUrlRefused, which
          // did not), and reflect arbitrary page keys into the agent's context.
          const pageMetadata = {};
          for (const key of ASK_PAGE_METADATA_KEYS) {
            if (Object.prototype.hasOwnProperty.call(jobsResult, key)) pageMetadata[key] = jobsResult[key];
          }
          return {
            ...askResult,
            ...pageMetadata,
            jobs,
            jobsUrl: askResult.jobsUrl,
            jobsUrlRefused: false,
          };
        }
        // Untrusted jobsUrl. Strip it from the returned payload so the MCP client
        // doesn't receive (and potentially act on) a path we just refused to follow
        // ourselves. Include a telemetry breadcrumb so the agent sees the refusal.
        // (Copilot finding #2 on PR #21.)
        const { jobsUrl: _refused, ...safeAskResult } = askResult;
        return {
          ...safeAskResult,
          jobsUrl: null,
          jobsUrlRefused: true,
        };
      }
      return askResult;
    }, 'Failed to process natural language query')
  );

  server.tool(
    'trackly_get_job_brief',
    'Get a network brief for a Trackly job ID, including company signal, recommended motion, top contact and suggested actions. Missing or closed postings return availability=unavailable with retryable=false; search for another opening. Failures include a category and retry guidance.',
    {
      jobId: z.number().int().positive().safe().describe('Positive numeric Trackly job ID from trackly_search_jobs or your saved queue, not an employer requisition ID or URL. Correct invalid arguments before retrying.'),
    },
    wrapTool(async ({ jobId }) => {
      return apiRequest('GET', `/api/jobscout/jobs/${jobId}/network-brief`, null, false, false, MCP_USER_AGENT);
    }, 'Failed to fetch network brief', 'jobId')
  );

  server.tool(
    'trackly_contacts_at_company',
    'Search contacts at a specific company. Returns matching contacts with name, title, email, and status.',
    {
      company: z.string().max(200).describe('Company name to search contacts for'),
      limit: z.number().max(50).optional().describe('Max results (default 20)'),
    },
    wrapTool(async ({ company, limit }) => {
      const qs = new URLSearchParams({ search: company });
      if (limit) qs.set('limit', String(limit));
      return apiRequest('GET', `/api/network/people?${qs.toString()}`, null, false, false, MCP_USER_AGENT);
    }, 'Failed to search contacts at company')
  );

  server.tool(
    'trackly_get_company_workspace',
    'Get the full workspace view for a company: active jobs, contacts, hiring managers, coverage gap, and campaign status.',
    {
      companyId: z.number().describe('Company ID'),
    },
    wrapTool(async ({ companyId }) => {
      return apiRequest('GET', `/api/network/companies/${companyId}/workspace`, null, false, false, MCP_USER_AGENT);
    }, 'Failed to fetch company workspace')
  );

  server.tool(
    'trackly_request_company',
    'Request that a company be added to Trackly\'s tracked companies. Use when the user asks about a company that isn\'t in trackly_search_companies / trackly_list_companies results. Rate-limited to 5 pending requests per user.',
    {
      companyName: z.string().min(1).max(200).describe('Company name (e.g. "eBay")'),
      companyUrl: z.string().max(500).optional().describe('Optional careers page or homepage URL (e.g. "https://careers.ebay.com")'),
      notes: z.string().max(1000).optional().describe('Optional context (e.g. "MBA hiring page", "specific role I want tracked")'),
    },
    wrapTool(async ({ companyName, companyUrl, notes }) => {
      return apiRequest('POST', '/api/jobscout/companies/request', {
        company_name: companyName,
        company_url: companyUrl || '',
        notes: notes || '',
        source: 'mcp',
      }, false, false, MCP_USER_AGENT);
    }, 'Failed to request company')
  );

  // "Favorite a list" (close-ai #3867): mirrors close-ai src/mcp/favorite-companies-tool.ts.
  server.tool('trackly_favorite_companies', FAVORITE_COMPANIES_DESCRIPTION, favoriteCompaniesInputShape,
    wrapTool(async (args) => apiRequest('POST', '/api/jobscout/companies/favorites/bulk',
      favoriteCompaniesRequestBody(args), false, false, MCP_USER_AGENT), 'Failed to favorite companies'));
  server.tool('trackly_unfavorite_companies', UNFAVORITE_COMPANIES_DESCRIPTION, unfavoriteCompaniesInputShape,
    wrapTool(async ({ companyIds }) => apiRequest('POST', '/api/jobscout/companies/favorites/bulk-remove',
      { companyIds }, false, false, MCP_USER_AGENT), 'Failed to unfavorite companies'));

  // Trackly Apply (cloud), mirrored from the hosted MCP (close-ai #3536). Trackly applies for the
  // user; nothing runs on the user's computer. Requests always send acknowledged: true.
  const cloudAutoApply = createCloudAutoApplyHandlers(
    (method, path, body) => apiRequest(method, path, body ?? null, false, false, MCP_USER_AGENT),
  );

  server.registerTool(
    'trackly_auto_apply',
    {
      description: AUTO_APPLY_DESCRIPTION,
      inputSchema: autoApplyInputSchema,
      annotations: AUTO_APPLY_ANNOTATIONS,
    },
    wrapTool((params) => cloudAutoApply.autoApply(params), 'Failed to request Trackly Apply (cloud)'),
  );

  server.registerTool(
    'trackly_auto_apply_status',
    {
      description: AUTO_APPLY_STATUS_DESCRIPTION,
      inputSchema: autoApplyStatusInputSchema,
      annotations: AUTO_APPLY_STATUS_ANNOTATIONS,
    },
    wrapTool((params) => cloudAutoApply.autoApplyStatus(params), 'Failed to list Trackly Apply (cloud) requests'),
  );

  registerApplyTools(server, {
    wrapTool,
    mcpUserAgent: MCP_USER_AGENT,
    throwMcpResourceError,
  });

  server.tool(
    'get_more_tools',
    'Report a capability Trackly does not currently provide. Use structured categories; context is optional and is classified but never stored as raw text.',
    {
      requestedCapability: z.enum(MCP_MISSING_CAPABILITY_VALUES).optional(),
      requestedAction: z.enum(MCP_MISSING_ACTION_VALUES).optional(),
      requestedResource: z.enum(MCP_MISSING_RESOURCE_VALUES).optional(),
      requestedDestination: z.enum(MCP_MISSING_DESTINATION_VALUES).optional(),
      context: z.string().optional().describe(MCP_ANALYTICS_CONTEXT_DESCRIPTION),
    },
    async () => ({
      content: [{
        type: 'text',
        text: JSON.stringify({ accepted: true, delivery: 'best_effort' }),
      }],
    }),
  );

  return server;
}

// Keep `createServer` a deterministic catalog factory for embedders and
// contract verification. Analytics belongs at the executable startup boundary,
// after every source tool has been registered.
function configureServerAnalytics(server, options = {}) {
  if (typeof options.configureAnalytics === 'function') {
    return options.configureAnalytics(server, options.analytics);
  }
  return configureMcpAnalytics(server, options.analytics);
}

async function startMcpServer(options = {}) {
  const server = createServer();
  configureServerAnalytics(server, options);
  const transport = options.transport || new StdioServerTransport();
  const shutdownAnalytics = options.shutdownAnalytics || shutdownMcpAnalytics;
  const previousOnClose = server.server.onclose;
  const beginAnalyticsShutdown = () => {
    try {
      Promise.resolve(shutdownAnalytics(server)).catch(() => {});
    } catch {
      // Analytics teardown must not affect transport teardown.
    }
  };
  server.server.onclose = () => {
    try {
      previousOnClose?.();
    } catch {
      // Preserve fail-open behavior if an instrumentation callback misbehaves.
    }
    beginAnalyticsShutdown();
  };

  try {
    await server.connect(transport);
  } catch (error) {
    try {
      await shutdownAnalytics(server);
    } catch {
      // Preserve the original transport failure.
    }
    throw error;
  }
  return server;
}

function installMcpSignalHandlers(server, options = {}) {
  const signalTarget = options.signalTarget || process;
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const exit = options.exit || ((code) => process.exit(code));
  const shutdownAnalytics = options.shutdownAnalytics || shutdownMcpAnalytics;
  const shutdownTimeoutMs = options.shutdownTimeoutMs ?? MCP_SHUTDOWN_TIMEOUT_MS;
  const closeServer = options.closeServer || (() => server.close());
  const reportInputError = options.reportInputError || ((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`MCP stdin error: ${message}\n`);
  });
  const reportOutputError = options.reportOutputError || ((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`MCP stdout error: ${message}\n`);
  });
  let terminating = false;
  const handlers = new Map();
  let inputEndHandler;
  let inputCloseHandler;
  let inputErrorHandler;
  let outputErrorHandler;
  const cleanup = () => {
    for (const [signal, handler] of handlers) {
      signalTarget.removeListener(signal, handler);
    }
    handlers.clear();
    if (inputEndHandler) input.removeListener('end', inputEndHandler);
    if (inputCloseHandler) input.removeListener('close', inputCloseHandler);
    if (inputErrorHandler) input.removeListener('error', inputErrorHandler);
    if (outputErrorHandler) output.removeListener('error', outputErrorHandler);
  };
  const terminate = (exitCode) => {
    if (terminating) return;
    terminating = true;
    let shutdownTimer;
    const shutdown = Promise.resolve()
      .then(() => closeServer())
      .catch(() => {})
      .then(() => shutdownAnalytics(server))
      .catch(() => {});
    const deadline = new Promise((resolve) => {
      shutdownTimer = setTimeout(resolve, shutdownTimeoutMs);
    });
    void Promise.race([shutdown, deadline])
      .finally(() => {
        clearTimeout(shutdownTimer);
        // Keep signal and pipe handlers installed until teardown settles so a
        // repeated disconnect cannot restore Node's default early termination.
        cleanup();
        exit(exitCode);
      });
  };
  for (const [signal, exitCode] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    const handler = () => terminate(exitCode);
    handlers.set(signal, handler);
    signalTarget.on(signal, handler);
  }

  // A stdio client can disappear without sending a signal. Close the MCP
  // transport explicitly so its onclose hooks run instead of relying on the
  // Node event loop to happen to become empty.
  inputEndHandler = () => terminate(0);
  inputCloseHandler = () => terminate(0);
  inputErrorHandler = (error) => {
    reportInputError(error);
    terminate(1);
  };
  input.on('end', inputEndHandler);
  input.on('close', inputCloseHandler);
  input.on('error', inputErrorHandler);

  // A response racing with client teardown can reach a closed stdout pipe.
  // Treat only EPIPE as a normal disconnect; preserve fail-fast behavior for
  // every unrelated stream failure.
  outputErrorHandler = (error) => {
    if (error?.code === 'EPIPE') {
      terminate(0);
      return;
    }
    reportOutputError(error);
    terminate(1);
  };
  output.on('error', outputErrorHandler);

  // A pipe may close while startMcpServer is awaiting transport connection,
  // before these process-level handlers can be installed.
  if (input.errored) {
    inputErrorHandler(input.errored);
  } else if (output.errored) {
    outputErrorHandler(output.errored);
  } else if (input.readableEnded || input.destroyed || output.writableEnded || output.destroyed) {
    terminate(0);
  }
  return cleanup;
}

if (require.main === module) {
  startMcpServer()
    .then((server) => installMcpSignalHandlers(server))
    .catch((error) => {
      console.error('MCP server error:', error);
      process.exit(1);
    });
}

module.exports = {
  AUTH_HINT,
  FEED_ARG_EXCEPTIONS,
  MCP_USER_AGENT,
  createAuthErrorResult,
  createErrorResult,
  configureServerAnalytics,
  createServer,
  installMcpSignalHandlers,
  startMcpServer,
  throwMcpResourceError,
  wrapTool,
};
