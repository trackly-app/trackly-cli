# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- The Trackly Apply skills and plugin texts say that a Trackly team member checks and submits a Trackly Apply (cloud) application.
- The Trackly Apply (cloud) texts say that equal-opportunity answers are left out when you declined demographic data use.

## [0.30.0] - 2027-01-01

### Added
- `trackly jobs` and the local `trackly_search_jobs` offer every feed filter of the shared contract (`contracts/feed-filters/`, synced from close-ai): industry (`--sector`, MCP `sectors`), seniority, skills with `--skills-mode`, minimum and maximum years of experience, `--experience-unknown`, minimum match score, hidden companies (`--hide-hidden-companies`), and keyword queries with `--q` and `--q-in`. The CLI also gets `--us-states`, `--ca-provinces`, `--internship-levels`, `--favorite-companies-only`, `--posted-within-days` and `--salary-floor-usd`, which the MCP already had.
- Both build the query in one place (`lib/jobs-feed-query.js`), the way TracklyWeb sends it: terms in the keyword text that use quotes, `-`, brackets or `title:`/`company:`/`desc:` go out as `q`, the other words stay a plain `search`, text with an uppercase `OR` outside brackets goes whole as `q`, and `c++` or `R&D` arrive intact. A flag or argument that is off (`favoriteCompaniesOnly: false`) is no longer sent.
- A lowercase `or` between two words in keyword text means either one: `sales or marketing remote` finds remote jobs in sales or marketing. `trackly jobs` says so when the server ignored a keyword, such as a single letter.
- `trackly jobs --auto-apply-available` and the MCP `autoApplyAvailable` argument keep only jobs Trackly Apply (cloud) can take. The filter requests nothing.
- `trackly jobs` takes `all` for `--function`, `--us-states`, `--ca-provinces` and `--internship-levels`, which ignores the saved choice for that filter.
- `trackly jobs --role-types` and the MCP `roleTypes` argument accept `contract`: 1099, freelance, AI-training and paid-consultant gigs, hidden unless chosen.
- `trackly jobs` takes `--salary-ceiling-usd`, `--salary-unlisted`, `--salary-hourly-floor-usd` and `--salary-hourly-ceiling-usd`, and the local MCP takes the same filters. Hourly pay is never converted to annual pay.

### Changed
- Trackly Apply (cloud) is described as on the hosted server: a Trackly team member checks and submits the application.
- `--salary-floor-usd` and the MCP `salaryFloorUsd` match a pay range that reaches the floor: a $140,000-$200,000 job passes a $150,000 floor.
- When the applications that a school or promotion gives an account are used up, the CLI and the local MCP say so and, when known, give the day more open. That message shows no upgrade link. Plan limits read as before.
- Removed "Never invent industry, specialization, exclusion or literal-search controls" from the `trackly_search_jobs` description.

### Fixed
- The local MCP server sends usage analytics under one random id per install (`~/.trackly/analytics-id`), instead of a new one at every start, which counted each start as a new person. Signing in or out replaces the id, and a key in `TRACKLY_API_KEY` still gets a new one at every start. Nothing is saved for an account that opted out.
- `trackly jobs` rejects integer flag text that is not a canonical decimal (`030`, `+5`, `-5`) instead of rewriting it, matching the shared feed-filter contract (close-ai 624b5c5ff).
- Every local MCP tool now states its side effects (`readOnlyHint`, `openWorldHint`, and for tools that write, `destructiveHint` and `idempotentHint`), so a client can tell a search from a change. Before, 60 of 67 tools said nothing. Tools that look like reads but can write are not marked read-only: `trackly_get_job` can score a job and save the score, `trackly_get_active_apply_batch` closes finished batches, and `trackly_diagnose_local_path` writes and removes a test file. Tools that replace, clear, end or delete something are marked destructive, including `trackly_update_status`, `trackly_clear_apply_access_deferment`, `trackly_prepare_resume`, `trackly_verify_prepared_resume` and the two that record an application outcome. (#159)
- `hono` 4.13.28 and `@hono/node-server` 2.1.13 clear the open security advisories in the published dependencies.

## [0.29.0] - 2026-11-15

### Added
- Favorite a list (close-ai #3867). Two MCP tools, mirrored from the hosted server (close-ai #3870):
  - `trackly_favorite_companies` favorites up to 100 companies in one call. It takes Trackly company IDs (`companyIds`), names or website/careers URLs that Trackly matches (`names`), and names to request without matching (`requestNames`). The result lists `favorited`, `alreadyFavorite`, `needsChoice`, `requested`, `favoriteWhenAdded` and `failed`:
    - `needsChoice` covers a name that matched a differently named company, several companies, or a likely misspelling; nothing is written for it.
    - `requested` covers companies Trackly doesn't monitor yet; they are requested and favorited automatically once added.
    - `failed` carries per-item codes such as `rate_limited` or `unidentified_url`.
  - `trackly_unfavorite_companies` removes up to 100 favorites by ID, for example to undo.
  - Both tools are in the Companies family ("Companies · Favorite a list", "Companies · Unfavorite").
  - Matching, the company-request limit (20 per rolling 60 seconds) and the 100-company total are enforced by Trackly. The tools refuse more than 100 entries before calling the API.

### Security
- `hono` 4.13.18 and `@hono/node-server` 2.1.8 (patch releases) clear three moderate npm advisories in the published dependency graph (#209).

## [0.28.0] - 2026-11-11

### Changed
- MCP tool families (close-ai #3619). Every local MCP tool now has a family title, `<Family> · <Action>` (for example "Tracker · Move stage"), as both `title` and `annotations.title`, and its description starts with the family tag, for example `[Tracker]`. Families, in catalog order: Jobs, Companies, Network, Preferences, Profile, Job status, Tracker, Trackly Apply (local), Apply step, Trackly Apply (cloud), Chat, Feedback. Internal steps of a Trackly Apply (local) run are titled "Apply step · <Action>", tagged `[Trackly Apply · protocol step]` and say they are called by the Trackly Apply skill during a run. `mcp/tool-families.js` mirrors close-ai's registry plus the four local-only tools, and applies the labels once at registration. No tool name, input schema, scope or output shape changed; refresh your client's tool discovery to see the new titles.
- One status story. `trackly_update_status` with `applied` is for an application you submitted yourself, and it now also records the job on your Tracker board (the backend creates the job's one entry or moves a saved or contacted entry to applied, and returns `trackerEntry`). Saved and dismissed change only the job list. `trackly_record_application_outcome(s)` are described as Trackly Apply run receipts; a submitted receipt also reaches the Tracker. The Tracker tool descriptions no longer say `trackly_update_status` only sets the job-list status.
- `trackly mark-applied <id>` (and `trackly apply <id>`) now says what happened on your Tracker board when the backend reports it: added, linked to the matching card or moved to applied, or a warning when the board was not updated (switched off, more than one matching card, or a failed step that is safe to repeat, worded from the backend's reason code). `--json` output is unchanged and carries the backend's `trackerEntry` as returned.
- The approved names everywhere: "Trackly Apply (local)" (your own AI agent fills the form in your browser and stops before Submit; you submit) and "Trackly Apply (cloud)" (Trackly applies for you; nothing runs on your computer; the command stays `trackly auto-apply` and the tools `trackly_auto_apply` and `trackly_auto_apply_status`). CLI help, `trackly apply`, plan-limit messages, the README "MCP Tools Reference" and `docs/trackly-tools.md` use them, and both references are now grouped under family headings with titles.
- Skills: npm Trackly Apply (local) skill 4.9.6, Claude skill and plugin 1.0.2, classic Codex plugin 1.1.6. They explain the "Apply step" titles, say that recording applied also records the Tracker, and the Claude skill no longer asks to add a Tracker entry after a reconciled submission, because applied records it on its own.
- Listing kits: the ChatGPT 1.0.9 and Claude v2 catalogs and READMEs carry the family titles, and `npm run test:plugin-submission` fails when a kit title differs from the registry.

### Added
- `test/skill-tool-references.test.js`: every `trackly_*` name in each shipped skill must exist on its surface's catalog (npm skill against the local MCP, Claude skill against the captured Claude catalog, classic skills against the captured classic catalog). `test/tool-families.test.js` checks titles, tags, the registry order and the family grouping of the README and tool docs.

### Maintenance
- Recapture the coordinated hosted-contract gate against the deployed close-ai `8f7ba68e` (deploy run 43001328904, 2026-11-11 3:03 AM PST, with #3635 tool families and #3631 one status story). All 51 deployable paths preserve the reviewed #3635 head `9d495993`, so no inherited exception applies. The classic facade keeps its 23 names, schemas, annotations and scopes; only the `trackly_update_status` descriptor and handler (status story, `trackerSync: false` where a directory's Tracker tools are off) and the plugin-server bytes move. The gate now also byte-locks close-ai's status story and tool family sources and locks how they compose family titles and description tags, and `scripts/verify-tool-families.js` compares the npm registry with close-ai's. The hosted Tracker `tools/list` fixture is recaptured at `8f7ba68e`, and the listing-kit catalogs and 1.0.9 package manifest digest point at the same commit.

## [0.27.0] - 2026-11-11

Trackly Apply (cloud) is available in the CLI and the npm MCP server, now that the hosted MCP serves the same tools (close-ai #3536, in production since 2026-11-10 10:18 PM PST). Trackly offers three different ways to apply, and this release names them the same way everywhere:

- **Trackly Apply (local):** your own AI agent (Claude in Chrome, Codex or computer use) fills the application in your browser and stops before Submit; you submit. Set it up with `trackly agent setup`.
- **Trackly Apply (cloud):** you only request it and Trackly applies to the employer for you; nothing runs on your computer.
- **Mark applied:** you applied on your own and record it.

### Added
- `trackly auto-apply <jobId>` requests Trackly Apply (cloud) for one job, with your default resume or `--resume-id <id>`. `trackly auto-apply --status` lists your requests and `trackly auto-apply --help` explains Trackly Apply (cloud) next to the other two ways. Every request sends `acknowledged: true`: asking Trackly to apply is your consent for Trackly staff to use every saved profile answer, sensitive ones included, to complete the application.
- Two MCP tools, mirrored from the hosted MCP: `trackly_auto_apply` (Trackly Apply (cloud) for one job the user explicitly asked for; strict `jobId` input) and `trackly_auto_apply_status` (read-only request list, optionally for up to 200 `jobIds`, at most 50 results plus `hasMore`). The local MCP now registers 65 tools; the hosted MCP has 62.
- `trackly_search_jobs` sets `autoApplySupported: true` on jobs Trackly Apply (cloud) can apply to (active US Greenhouse, Lever and Ashby postings) instead of passing through the server's retired constant, and adds a `nextSteps` line when some of them are still open to you, as the hosted search does. `trackly jobs` marks those jobs with the `trackly auto-apply <id>` command.

### Changed
- `trackly apply` with no job ID names Trackly Apply (local), Trackly Apply (cloud) (`trackly auto-apply <jobId>`) and mark applied (`trackly mark-applied <jobId>`). `trackly apply <jobId>` still marks the job applied, as in 0.25.0 and 0.26.0, with a hint to use `trackly mark-applied`. The JSON keys of the no-ID guide are unchanged.
- Help, README, `docs/trackly-tools.md` and refusal messages use "Trackly Apply (local)" and "Trackly Apply (cloud)". Tool names, input schemas, scopes and the `trackly auto-apply` command name are unchanged.
- Skills: the npm Trackly Apply (local) skill 4.9.5 and the Codex plugin 1.1.5 skills explain the three ways to apply side by side, so an agent calls `trackly_auto_apply` only when the user asks Trackly to apply for them. The Claude skill 1.0.1 and Claude plugin 1.0.1 say that Trackly Apply (cloud) is not offered on the Claude connector. Installed 4.9.4 skills keep working; `trackly agent setup` updates them.

### Maintenance
- Recapture the coordinated hosted-contract gate against the deployed close-ai `96781f59` (deploy run 42965813816, after the #3536 merge `3ea1ab64`). The classic facade is contract 1.1.0 with 23 tools: it adds `trackly_auto_apply` and `trackly_auto_apply_status`, and the `trackly_search_jobs` descriptor gains the `autoApplySupported` sentence. The gate now byte-locks the close-ai source which supplies those descriptors, and pins the Trackly Apply (cloud) refusal branch and annotations. The ChatGPT kit catalog is 40 tools (thirteen new in the 1.0.9 Rescan); the Claude catalog is unchanged at 37.
- Removes the 0.26.0 hold (`cloudAutoApply.released`) and its test preload instead of adding a second switch.

## [0.26.0] - 2026-11-10

### Changed
- MCP search distinguishes pending prerequisites from jobs outside the scoring window and preserves explicit lower-bound counts. `trackly_ask` forwards documented count/recency metadata, preserves its interpretation and validated URL, omits unrelated page fields, and returns the `invalid_jobs_response` tool error for unreadable follow-on pages.
- Clearer names for the three ways to apply. `trackly mark-applied <jobId>` records a job you applied to yourself. `trackly apply <jobId>` still does the same, as in 0.25.0, and suggests `mark-applied`. `trackly apply` with no job ID explains Trackly Apply (your own agent fills the form in your browser and you submit; set up with `trackly agent setup`), cloud auto-apply and mark applied.
- `trackly whoami` reads the account identity and optional plan from `/api/jobscout/me`.
- Limit messages display server-provided plan details; other 429 responses use temporary rate-limit guidance. JSON refusals include structured status, message and retry guidance on stdout with a nonzero exit code.

### Added
- Trackly Apply skill for Claude (close-ai #3601). Each GitHub release attaches `trackly-apply-claude-skill-<version>.zip` (claude.ai skill upload) and `trackly-claude-plugin-<version>.zip` (Claude Code plugin bundling the skill and the Claude connector `https://mcp.usetrackly.app/api/plugin/trackly/claude/mcp`). The skill is adapted from the ChatGPT 1.0.9 Apply skill to the Claude tool names, reads only typed `nextAction` values and error codes, uses only `browserSurface: claude_in_chrome`, and keeps the never-Submit, exact-file and navigation-origin rules. Archives are deterministic and listed in `SHA256SUMS`.
- Directory listing kits: `plugins/trackly/listing/openai/` for the ChatGPT `trackly-openai` 1.0.9 update (38 tools, eleven new) and `plugins/trackly/listing/claude/` for the Claude v2 listing edit (21 tools, plus 16 Apply tools for allowlisted accounts). `npm run test:plugin-submission` now checks both kits, the Claude plugin manifest and connector, and that every tool the Claude skill names exists in the Claude catalog.
- Five Tracker MCP tools, mirrored from the hosted MCP (close-ai #3603): `trackly_list_tracker_applications`, `trackly_create_tracker_application`, `trackly_update_tracker_stage`, `trackly_add_tracker_note` and `trackly_retract_tracker_event`. Agents can list `/tracker` board entries, add a job the user confirms applying to, move an entry to any of the 12 stages (for example rejected or interview) with a dated note, add notes, and undo one named event. They call the board's own routes with the user's credentials, read before every write, retry once on a version conflict, use deterministic idempotency keys, and never return contact email addresses. The local MCP now registers 63 tools; the hosted MCP has 60.
- Cloud auto-apply (`trackly auto-apply <jobId>` with `--status` and `--resume-id`, and the local MCP `trackly_auto_apply`) is implemented but held out of this release until the hosted MCP ships the same tool. When released, a request sends `acknowledged: true`: asking Trackly to auto-apply is consent for staff to use every profile answer, sensitive ones included, to complete the application.
- Search output shows `autoApplySupported` when returned by the server.

### Maintenance

- Recapture the coordinated hosted-contract gate against the deployed close-ai `5d443853` (close-ai #3544, after the #3604 directory-parity merge). The classic 21-tool facade keeps every schema and annotation, and only the `trackly_search_jobs` and `trackly_get_job` descriptions gained the match-score status sentence, now locked with its source constant; the gate now pins the eleven directory-only registrations, the classic-surface name guard, the Claude resume-preview branch and the byte-locked directory surface registry that supplies the ChatGPT and Claude scope rows.

## [0.25.0] - 2026-11-04

### Added

- Add the role type filter to job search: `trackly_search_jobs` accepts `roleTypes` (`corporate`, `frontline`, or both) and `trackly jobs` accepts `--role-types`. Omitted uses the student's saved preference (corporate by default). It applies to status `new` and `all`; pipeline views are never filtered by role type. The hosted MCP carries the identical parameter.

## [0.24.0] - 2026-11-02

### Fixed

- Support Claude Code with Claude in Chrome in Apply skill 4.9.4 and plugin 1.1.4: direct file-input upload proofs, persistent MCP-group tabs with explicit inventory limits, versioned ATS binding codes, strict scenario observation results, saved-job prerequisites, and semantic Ashby Yes/No targeting. Local contract 3.9.4 retains shared hosted contract 3.9.3; the local validator accepts explicit direct-file support while preserving chooser proofs and all review gates.

### Added

- Add authorized post-submission confirmation-email cleanup to the native and public plugin Apply skills: Superhuman Done with an authorized Gmail archive fallback, exact-account handling, action-required thread protection, idempotency, and fresh provider readback. Inbox content remains outside Trackly.

## [0.23.0] - 2026-10-29

### Fixed

- Keep named Apply jobs as an exact ordered selection. Apply contract 3.9.3 forwards selected job IDs, rejects mismatched targets before a request, and never replaces rejected selections with unrelated queued jobs.
- Ship Apply skill 4.9.3 and plugin 1.1.3 with the exact-selection and same-key recovery instructions.
- Pin the Node HTTP adapter to the patched 2.1.3 release; the installed package audit remains free of advisory exceptions.

## [0.22.3] - 2026-10-27

### Changed

- Usage analytics are part of the free product and can no longer be turned off from the account. The CLI no longer stores or honors the local `mcpAnalyticsOptOut` marker: an existing marker is ignored when config is read and dropped the next time config is saved, so installs that were opted out resume anonymous MCP lifecycle analytics. Logout and credential removal clear credentials exactly as before but no longer contact the analytics-preference endpoint or treat an unreachable server as an opt-out. What is captured, the content-free projection and the backend relay are unchanged.

### Maintenance

- Recapture the checked-in hosted MCP contract fixture and lock resume security sources against close-ai 6be6d4d21, including the `readinessMissingProfileKey` collection labels from close-ai #3158. Release-gate documentation now cites that recapture. No shipped tool or schema changes.

## [0.22.2] - 2026-10-24

### Security

- Update fast-uri to 3.1.9, body-parser to 2.4.0 and Zod to 4.6.7 after newly reported advisories blocked the zero-exception release audit. Preserve Apply response refinements through an explicit base schema compatible with Zod 4.

### Fixed

- Ship Apply skill 4.9.2 and plugin 1.1.2 with guided setup: ask only for missing answers, explain how to upload and select a default resume with the connected account, verify each save, and request explicit profile confirmation. Distinguish incomplete setup from disabled or unavailable Apply capability and preserve existing answers.

## [0.22.1] - 2026-10-20

### Fixed

- Explain successful search pages whose totals are temporarily unavailable. Matching jobs and pagination remain usable; follow count guidance instead of repeatedly retrying for a total. Add real stdio regression coverage for unavailable totals, known zero and actual page failures.

## [0.22.0] - 2026-10-20

- **Changed contract:** Job lookups now report recognized unavailable postings as successful structured results, remove stale brief recommendations, and require positive safe integer Trackly IDs. Clients should follow `availability`, `category` and retry guidance.

### Fixed

- Return a structured, non-error result for recognized missing/removed jobs and explicitly inactive postings. Explain that the job is no longer available, direct agents to current openings, and prohibit retries of the same unavailable ID. Closed briefs omit stale application actions; detecting closure requires the backend availability field.
- Give actual job-detail and brief failures closed categories and explicit retry guidance. Preserve authentication refresh and existing maintenance/access instructions; add no automatic retry loop. Validate positive numeric Trackly IDs and explain their source.

## [0.21.2] - 2026-10-19

### Fixed

- Populate MCP error types with closed categories and client attribution with a fixed family label on every analytics event. Successful calls use `none`; missing client metadata uses `unknown`, and unrecognized clients use `other`.
- Preserve HTTP status when capturing handled API failures, so job-detail and network-brief 404/429/500 responses are classified correctly. Error and exception categories survive repeated privacy projection. Raw queries, conversation text and private response content remain excluded.

## [0.21.1] - 2026-10-19

### Fixed

- Clarify that omitted posting-window and salary-floor filters inherit saved preferences only with status omitted, `new`, or `all`. Explicit pipeline views skip those saved constraints; explicit request filters still apply. Match the coordinated hosted MCP descriptions without changing query behavior.

## [0.21.0] - 2026-10-19

### Added

- MCP search filters for multiple job functions, region arrays, US states and Canadian provinces (including REMOTE), internship levels, favorite companies, posting windows, annual USD salary floor and first-seen sync timestamps. Existing function/location aliases remain available.
- Exact search-filter documentation, client install/update instructions and sponsorship submission checks. Unknown sponsorship remains visible with `exclude_no`; unknown or non-comparable salaries remain visible with the salary floor.

### Fixed

- Reject unsupported search controls and conflicting aliases before HTTP. Preserve strict runtime schemas when analytics adds optional context; real SDK regression coverage reproduces the prior silent argument loss.
- Make the advertised 20-result MCP default explicit, allow the API's full 100-result page, and validate integer pagination. Protocol telemetry is covered through real initialization; no client model identifier is inferred.

The industry/literal-discovery candidate remains unreleased until its backend capability is available. Hosted MCP and client installations follow separate update and verification lifecycles.

## [0.20.1] - 2026-10-10

- Ship Trackly Apply 4.9.1 and plugin 1.1.1: resolve profile-lookup validators from the loaded skill directory, require explicit work mode with revision-zero support only for fixed inspection, and reject empty fixed-inspection selections. Behavioral regressions cover both native and plugin lookup gates and preserve the exhausted accessible-execution exception.

## [0.20.0] - 2026-10-10

### Changed

- Release universal Trackly Apply 4.9.0, replacing the personal policy suffix. Local and plugin skills accept documented, awaited per-tab handoff marks with exact inventory checks, without fabricating returned persistence receipts.
- Resolve every visible field against the current contextual profile before asking; commit compatible known answers first, defer optional unknown demographics, and keep unavailable lookups and live consent distinct. Ship a value-free question-packet validator in both skill packs.
- Update the plugin to 1.1.0 with the same browser and profile policies. Skills-only installation preserves MCP registration and authentication.


## [0.19.0] - 2026-10-10

### Changed

- Ship the checksummed Trackly Apply policy revision `4.8.0-kevin.1` across
  local and Cloud skill installations. Documented `markHandoff()` calls are
  checked against exact tab inventories and revalidated on later turns;
  completed calls are observations, never fabricated persistence receipts.
- Add `agent setup --skills-only` so Cloud and existing clients can install
  the same skill without changing MCP registration or authentication. Keep
  the numeric upstream skill version for protocol compatibility and report
  the policy revision separately.

### Security

- Bump `@modelcontextprotocol/sdk` 1.30.0 to 1.32.1 (GHSA-6qxp-vccf-f47h, an
  OAuth-client issue; the local MCP server is stdio-only and uses no SDK OAuth
  client), `proxy-addr` 2.0.7 to 2.0.8 through Express's existing range
  (GHSA-jqcg-44mw-7w3h), and the dev-only `sharp` 0.35.4 to 0.35.5
  (GHSA-wq5f-xc86-pv6w), so `npm audit` is clean again.

## [0.18.6] - 2026-09-19

### Changed

- Recapture the hosted contract fixture, `skill-lock.json` digests, and the
  verifier locks from the deployed close-ai merge `aa74d3e5` (close-ai #1988).
  `trackly_defer_apply_access` and `trackly_clear_apply_access_deferment` are
  now locked as non-destructive, and the fixture records Apply 3.9.2. The
  verifier also reviews the backend changes since the last capture: middleware
  and CORS ahead of the plugin route, the plugin-scoped MCP CORS, MCP issuer
  and origin configuration, OAuth default scopes, and new profile field
  sensitivity classes (#152).
- Mirror Apply MCP contract 3.9.2. Forward bounded legacy adapter codes so the
  backend can authorize existing executions by their frozen contract generation.
  New executions retain strict published-adapter enforcement.

## [0.18.5] - 2026-09-18

### Changed

- Refresh public metric copy from the 2026-09-18 production
  `public-marketing-metrics-v1` report (262,201 jobs, 5,486 companies, rounded
  down to 250K+ jobs and 5,400+ companies) across `package.json`,
  `server.json`, and the README.
- Make the MCP Registry remote header note OAuth-first: leave it blank to sign
  in with OAuth; the `trk_` API key is optional for headless clients.
- README: add the hosted Claude Code OAuth command, state tool counts precisely
  (58 local stdio tools, 55 hosted tools: the hosted server omits 4 local-only
  tools and adds `trackly_chat`), link the hosted connector page, and point the
  Claude Code manual config at a project `.mcp.json`.
- Record that the plugin submission needs no UserInfo endpoint because trackly
  does not use workspace domain restrictions.

### Fixed

- Omit generated lockfiles from the Claude review inline copy before the 100 KB
  cap so source hunks are not truncated out of the trusted window. A review that
  dropped lockfiles stays PARTIAL; lockfile-only PRs are packed from the raw
  lockfile diff. Terminal-record grammar is unchanged.
- Pack complete files into that same 100 KB window, preferring scripts over
  tests, instead of mid-file truncation. Skipped files stay PARTIAL. A rejected
  terminal result now logs reconstructable shape flags without publishing it.
- Quote the taught Partial LGTM line in the opaque/packed review NOTE, and log
  rejected terminal-record lines from the last standalone header, so a
  fail-closed publish can be reconstructed without loosening the extractor
  grammar.

- Recover a complete Claude terminal review when the model wraps the taught
  metadata or clean-verdict lines in inline code, or prefixes the required
  header with planning text. Issue autolinks, trailing prose, and incomplete
  last results still fail closed.

## [0.18.4] - 2026-09-15

### Fixed

- Keep the MCP registry `server.json` description at or under 100 characters
  after stale public-metrics fallback copy so `publish.yml` can register the
  package. npm `0.18.3` already shipped; this does not change plugin preflight.
- Omit generated lockfiles from the Claude review copy only when the raw diff
  exceeds the 100 KB cap, so small version-bump PRs still show lockfile hunks.

## [0.18.3] - 2026-09-09

### Changed

- Harden the separate OpenAI plugin submission preflight and enforce it in CLI CI.
- Clarify listing copy, synthetic reviewer cases, and the distinction between a CLI release and OpenAI portal acceptance.

## [0.18.2] - 2026-09-09

### Security

- Pin `hono` to `4.13.7` so a clean packed-consumer `npm run security:audit`
  closes GHSA-gqvv-2mrq-wpjv (`toSSG()` path traversal), GHSA-g6gw-c38x-mqfc
  (`parseBody()` memory exhaustion), and GHSA-crvj-82cr-hjcx (query-parser
  fragment differentials). Patched in 4.13.5+; other dependencies, the stdio
  MCP transport, and Apply schemas are unchanged. The local MCP server still
  does not initialize an HTTP server.

## [0.18.1] - 2026-09-05

### Fixed

- Align Apply access-review parsing and guidance with the compact 3.8.x
  proposal wire shape, including all-deferred and recovery-blocked zero-member reviews and active
  execution recovery envelopes, while retaining the 3.8.1 provider-scope
  contract for the coordinated backend release. Legacy all-deferred receipts
  without deferment mappings remain safe stop/expiry states until refreshed.
  Proposal approval and replay bindings now use bounded in-memory caches.
- Fail the Claude review workflow closed when its recovered output contains
  intermediate planning text instead of a complete terminal review verdict.
- Recapture the hosted contract fixture from the deployed backend merge of
  provider-wide deferments (close-ai #1769, merge `254e1c6f`) after migration
  507 completed, lock the backend's `owner_scoped_list_create_and_idempotent_clear`
  deferment lifecycle, update the locked start-or-resume data flow, and let the
  reachability check accept hoisted helper function declarations.
- Bind the hosted plugin lifecycle into the contract fixture and run the local
  registration reachability checks in fixture-only mode, so CI can no longer
  pass while the backend-coupled verifier would fail.
- Validate every Claude review finding location against a trusted changed-line
  map built from the exact diff the reviewer saw, covering added and deleted
  lines and ignoring forged file headers; a misstated path or line now fails
  the terminal review record closed, and the trusted base extractor must
  support that validation before a record is published. Diffs containing
  binary or otherwise opaque entries are reviewed as partial coverage.

## [0.18.0] - 2026-09-04

### Added

- Published MCP contract 3.8.1 access knowledge: frozen `proposedWave`
  identities and receipts, `nextAction: access_review`, and hash-bound
  `accessReviewApproval` on `trackly_advance_apply_execution`.
- Added `trackly_list_apply_access_deferments`, `trackly_defer_apply_access`,
  and `trackly_clear_apply_access_deferment` so agents can persist or clear
  job/company/provider deferments from a Trackly `jobId` without submitting
  provider names, URLs, or raw chat. Provider scope is the approved global
  policy boundary and applies across companies until explicitly cleared.
- Updated Trackly Apply skill 4.8.0 and protocol 3.7.0 so historical OPEN
  can schedule work but a fresh live probe remains required before form
  filling.

### Fixed

- `trackly mcp` now closes its server and flushes bounded analytics when the
  parent client closes stdin or its output pipe, avoiding orphaned processes
  and noisy `EPIPE` crashes during client shutdown.

## [0.17.1] - 2026-08-24

### Added

- Expanded Trackly Apply skill 4.7.1 with value-free whole-form accounting,
  deterministic answer-retrieval evidence, complete education and employment
  reconciliation, and a seven-stage resume audit before review handoff.
- Added independent employer, Trackly, and browser handoff states so an agent
  cannot claim review readiness when the user-visible tab is unverified.

### Fixed

- Bound every Apply checkpoint action to its canonical continuation value in
  the local MCP schema, including the non-continuing manual-review handoff.
- Made oversized local checkpoint receipts fail immediately instead of
  continuing to consume the input stream.

## [0.17.0] - 2026-08-21

### Added

- Updated Trackly Apply skill 4.7.0 with a concise operational run card, a
  real-form access state machine, and a local value-free phase-checkpoint
  validator for selection, access, deterministic fill, review, and submission
  reconciliation.
- Added privacy-safe schema-cache, identical-template grouping, request-budget,
  and telemetry guidance derived from the Execution 17 browser recovery.

### Changed

- The latest explicit target is now a hard target, exact accessible jobs must be
  approved before form mutation, all deterministic fields must be filled before
  one true-gap question packet, and Humanizer runs automatically when available.

## [0.16.0] - 2026-08-18

### Added

- `trackly_search_jobs` now accepts `sponsorship` (`all`, `exclude_no`,
  `only_yes`), mirroring the hosted MCP parameter exactly so hosted and npm
  clients stay in contract parity.
- `trackly jobs --sponsorship <value>` exposes the same discovery-only visa
  sponsorship filter from the CLI, validating the three accepted values.
- `trackly job <id>` prints a `Sponsorship:` line when the backend returns a
  sponsorship status: "Sponsors visa", "No sponsorship", or "Not mentioned"
  when no reliable explicit statement exists.

## [0.15.0] - 2026-08-17

### Added

- Updated Trackly Apply skill 4.6.0 with a mandatory deterministic answer
  resolver that classifies exact profile answers, safe derivations, supported
  drafts, missing facts, live consent, and forbidden inference before asking
  the user or mutating a form.
- Added status-aware employment, ordinary-name versus government-ID,
  experience-range, strict input-type, consent, and supported-writing rules.
- Added MCP contract 3.7.3 office-scoped profile context and member-bound
  snapshot projections so commute answers remain isolated between different
  offices, employers, members, and recovery lineages.

### Changed

- Accessible-first scheduling is now a hard invariant: known authentication,
  account-creation, OTP, and pre-form-CAPTCHA work is parked without starting a
  draft while accessible candidates remain.
- Contact and autocomplete verification now requires live committed control
  state and handles masked phone formatting without trusting static attributes.

## [0.14.2] - 2026-08-16

### Fixed

- Local MCP analytics now explicitly report `$mcp_source=local`, making local
  stdio traffic distinguishable from hosted MCP traffic in production analysis.

## [0.14.1] - 2026-08-12

### Added

- Added default-on, opt-out MCP analytics through Trackly's backend relay,
  including lifecycle activity, tool outcomes, sanitized exceptions, runtime
  metadata, agent-supplied intent, and missing-capability reports.
- Every local MCP tool now accepts optional job-search `context`; sensitive
  resume, profile, demographic/work-authorization, and application-note
  content is excluded from rich analytics payloads.

### Changed

- The instrumented local MCP surface now exposes 55 tools, including
  `get_more_tools` for missing-capability feedback.
- The supported Node.js range is now `^20.20.0 || >=22.22.0`, matching the
  pinned PostHog MCP instrumentation packages.

### Fixed

- Analytics capture fails closed when a tool name is absent and always fails
  open relative to MCP calls, transport startup, and shutdown.

## [0.14.0] - 2026-08-12

### Added

- Added protocol 3.6 exact-member recovery discovery and recovery tools with
  bounded, validated MCP results and no replacement candidates.
- Added scoped review-handoff claims so broad manual-submission statements are
  reconciled only against one explicit member set.
- Added local-only tab keep-set and resume-upload proof validators. Browser tab
  IDs, filenames, paths, form values, and page text remain local.
- Updated Trackly Apply skill 4.5.0 with independent tab/form/authority
  recovery receipts, provider-positive success detection, deterministic
  operator handoffs, and capability-negotiated upload stages.

## [0.13.4] - 2026-08-11

### Fixed

- Align the packaged Apply contract with hosted contract 3.6.3, including the
  dedicated recovery outcome used after authorization replacement.
- Accept the exact MCP `server/discover` compatibility probe without widening
  OAuth access, so OpenAI can fall back to the supported legacy protocol and
  complete its required tool scan.
- Lock hosted/local schemas, intentional hosted-only tools, and source/merge
  provenance through the coordinated contract verifier.

## [0.13.3] - 2026-08-03

### Added

- Added jurisdiction and corporate-family context to the application-profile
  contract, plus reusable keys for country authorization, employer interview
  history, corporate-family engagement, candidate-AI acknowledgement, and
  consumer hardware / IoT / retail experience.
- Added a deterministic answer-compounding receipt: one live-schema audit, one
  bulk profile write, and one verification refetch per question packet.

### Fixed

- Validate jurisdiction-scoped application answers against the real ISO 3166-1
  alpha-2 country list instead of accepting arbitrary two-letter placeholders.
- Preserve retryable application-profile schema rollout errors through local MCP.
- Trackly Apply skill 4.4.2 no longer declares existing profile answers to be
  schema gaps merely because a compact execution snapshot omitted contextual
  data.
- Existing bound tabs are never revealed by creating replacement app-shell
  tabs. Visibility and cleanup claims now require exact adapter receipts or
  explicitly complete user and controller inventories.
- Review handoff now explains that Trackly saves verification state while the
  employer draft remains only in the live browser tab.

## [0.13.2] - 2026-08-03

### Fixed

- Replaced stale current CLI, README, and MCP Registry scale claims with the
  conservative public metrics snapshot: 170K+ active jobs across 3,800+
  monitored companies.
- Pinned patched HTTP and URI dependency versions required for a clean
  production security audit.

## [0.13.1] - 2026-08-03

### Fixed

- Trackly Apply skill 4.4.1 now distinguishes a mutable active execution from
  a preserved terminal execution. Stopped or closed waves remain visible for
  reconciliation but are never reopened, mutated, or continued.
- Recovery now requires `active: true` before fetching a compact snapshot or
  following execution work. A `preserved: true` response is read-only and its
  only valid next action is `none`.

## [0.13.0] - 2026-08-02

### Added

- Added compact Apply execution snapshots, explicit parked-member resumption,
  and execution-scoped exact-resume approval through MCP contract 3.6.0.
- Added local, value-free application-text linting and exact-path filesystem
  diagnosis, including `trackly agent diagnose-path`.
- Published a fail-closed semantic browser upload contract and Trackly Apply
  skill 4.4.0 progress, approval-scope, legal-clarification, and parked-job gates.

### Changed

- Accessible executions now treat backend-provided mutability and allowed
  operations as authoritative and reuse unchanged resume content approval
  without weakening immediate per-run file verification.

## [0.12.1] - 2026-08-02

### Fixed

- Added an explicit, idempotent legacy fixed-batch cancellation path so a
  user-confirmed “start fresh” request can begin accessible execution
  immediately without waiting for batch expiry or losing job and tab state.
- Clarified that resume content approval covers the complete current eligible
  run set, while local file preparation and upload happen only for forms that
  actually expose a Resume/CV control.
- Preserved structured Apply conflict codes so agents can distinguish stale
  state, active submission, and execution-owned child batches.
- Updated Trackly Apply skill 4.3.1 to preserve cancelled-batch tabs, revoke
  their mutation authority, and never offer expiry reminders as the normal
  recovery path.

## [0.12.0] - 2026-08-01

### Added

- Apply protocol 3.4 and skill 4.3 add server-owned accessible executions:
  “fill the next N” now continues through one recent-first Check Later snapshot
  until N unauthenticated forms are durably ready for manual review.
- Six execution MCP tools expose recovery, authoritative progress, immutable
  continuation waves, typed access dispositions, transactional advance, and
  safe stop behavior.
- The browser harness now preserves user-edited and unknown non-empty fields
  with a private local provenance ledger and supports consented no-draft probe
  cleanup without weakening origin, resume, truth, or manual-Submit gates.

### Changed

- Explicit “inspect the next N records” requests keep the existing immutable
  fixed-batch behavior. Authentication walls and static exclusions remain in
  Check Later and no longer consume accessible-completion targets.

## [0.11.0] - 2026-08-01

### Added

- Trackly Apply skill 4.2.8 renders server-owned onboarding screens in their
  published order, explains questions with user-facing rationales, validates
  published consistency rules, and retains a legacy-schema fallback.
- After a submitted application is durably reconciled, the skill can offer once
  to learn the user's writing voice from one to three answers they approved.
  Saving requires active sensitive-storage consent and an explicit yes; pasted
  samples remain an optional fallback.

## [0.10.2] - 2026-08-01

### Changed

- `trackly_update_application_profile` now forwards the full request —
  including `sensitiveRevocationConfirmToken` — to the backend, which owns
  the sensitive-storage revocation guard at the service layer (close-ai
  #1294). The local pre-flight guard is removed so no client-side copy can
  drift or be bypassed by version skew; the service's 409 challenge is
  relayed verbatim.

## [0.10.1] - 2026-08-01

### Added

- `trackly_update_application_profile` now requires explicit two-step
  confirmation (contract 3.4.0) before revoking sensitive-storage consent,
  which permanently deletes all stored sensitive and restricted answers.
  The first call saves nothing and returns a challenge listing the affected
  keys; nothing is deleted until the confirmation token is echoed back.

## [0.10.0] - 2026-08-01

### Added

- Trackly Apply skill 4.2.7 offers a one-time, batch-scoped duplicate-receipt
  check through a user's separately connected agent inbox. Trackly remains
  mailbox-blind, connector availability is never treated as consent, and
  declining or lacking a connector never blocks application work.
- Inbox receipt matches remain local and may produce only the existing redacted
  provider-receipt evidence. A receipt still cannot authorize submission or an
  Applied status without a success page or explicit user confirmation.

### Fixed

- Recovered batch members with an existing run now rebind that exact run instead
  of starting again. Inbox setup pauses, failed searches, and unconfirmed receipt
  matches also retain explicit local recovery states so optional receipt checks
  cannot trigger late searches or duplicate form mutation.

## [0.9.5] - 2026-07-31

### Fixed

- Trackly Apply skill 4.2.6 and MCP contract 3.3.3 now advertise the narrow
  legacy repair path correctly: a protocol 3.3.1 run may reconcile only from
  retained current-epoch explicit user-confirmation evidence. Passive
  success-page repair remains limited to protocol 3.3.2 or newer.

## [0.9.4] - 2026-07-31

### Fixed

- Align the local Trackly MCP server with Apply contract 3.3.2 so agents can
  safely use the backend's idempotent manual-submission reconciliation path.

## [0.9.3] - 2026-07-31

### Fixed

- Trackly Apply skill 4.2.5 treats current-epoch explicit user confirmation as
  authoritative for protocol 3.3.2 stale-projection repair, while preserving
  stronger stored success-page evidence and the manual-submit boundary.
- Prior-submission receipts are reconciled before browser mutation, and
  accessible frozen-batch members are handled before credential-gated members
  without changing the server-owned batch membership or order.

## [0.9.2] - 2026-07-30

### Fixed

- Trackly Apply skill 4.2.4 preserves the complete live application-tab set
  through browser-session finalization and requires user-visible handoff proof
  before claiming a review form is open.
- Education and employment history are entered newest-first, and intentionally
  blank current employment is no longer confused with the most recent employer.
- With backend apply protocol 3.3.2 or newer, current-epoch success-page
  receipts are reconciled without fabricating a retroactive review checkpoint
  when Trackly's run projection is stale.

## [0.9.1] - 2026-07-29

### Fixed

- Trackly Apply skill 4.2.3 now records the literal `review_ready` outcome and
  verifies `awaiting_manual_submit` before handing forms to the user. After a
  manual submission, it records the separate literal `submitted` outcome.
- Local MCP prompts and tool descriptions now expose the same ordered
  reconciliation contract, preventing split member/run state from stranding a
  confirmed application.

## [0.9.0] - 2026-07-29

### Changed

- Raised the minimum supported runtime to Node.js 20. This pre-1.0 minor
  release makes the compatibility boundary explicit.
- Trackly Apply skill 4.2.2 treats submission outcome reconciliation as a
  durable commit gate before closing confirmation tabs or claiming a job moved
  to Applied.
- Added one-retry frozen-member start recovery, explicit control-plane failure
  routing, and a complete-known-fields comparison before review.
- Added live-beta ATS mechanics for Greenhouse file/select controls, Ashby
  binary and repeatable education controls, and HiBob two-step attachments.
- Upgraded the MCP SDK and pinned the advisory-fixed Hono Node adapter. The CLI
  now requires supported Node.js 20+ and ships with zero npm audit exceptions.

## [0.8.1] - 2026-07-24

### Added

- Trackly Apply skill 4.2.1 and protocol 3.3.1 freeze recent-first batches before
  browser work, inspect the full batch before asking one grouped set of
  questions, and preserve member/run identity across interruptions.
- Added exact batch resume approval, late truth certification, browser-surface
  reconciliation, missing-tab recovery, and typed redacted submission evidence.
- Hosted and local MCP expose the same versioned batch contract; hosted MCP
  retains the documented local-file exception for resume preparation.

### Security

- Added an exact-shape npm audit gate for the temporarily unreachable
  `GHSA-frvp-7c67-39w9` transitive advisory. CI rejects every additional
  advisory or change to its severity, affected range, or dependency path, and
  real stdio initialization verifies that Trackly never loads the affected
  HTTP/static-file code.
- Added a packed-consumer smoke test so release validation executes the CLI
  from the actual npm tarball rather than only from the repository checkout.

## [0.7.3] - 2026-07-22

### Added

- `trackly preferences` and the local MCP tools `trackly_get_preferences` and `trackly_update_experience_limits` expose bounded role-specific experience preferences with canonical job functions and clear inclusive wording.

### Fixed

- Preference updates require the server capability flag and an exact safe revision, preventing unavailable or stale clients from overwriting newer choices. Preference output no longer implies that saved limits are already enforced.

## [0.7.2] - 2026-07-20

### Fixed

- Trackly Apply skill 4.1.1 no longer recreates the obsolete company-ownership timestamp gate. Protocol 3.2 can authorize the exact HTTPS origin of a job ingested directly from an employer careers source while still failing closed on redirects, iframe origin changes, unknown sources, aggregators, and explicit ATS tenant contradictions.
- Browser identity checks now require the run-bound company and role, plus the requisition identifier when the stored job URL exposes one, before private profile data is entered.

## [0.7.1] - 2026-07-17

### Added

- `trackly agent evidence` and `trackly_get_apply_evidence` expose an authenticated, aggregate beta report without contact values, answers, addresses, page text, or local paths.
- Trackly Apply skill 4.1 records committed `critical_contact_integrity` and `manual_submit_boundary` proof before every review-ready outcome.

### Changed

- Apply protocol/tool contract 3.1 distinguishes required onboarding completeness from optional reusable coverage and employer-specific contextual questions.
- `hono` is now a direct `^4.12.30` dependency, guaranteeing the patched runtime for every npm consumer instead of relying on a package-local override.

## [0.7.0] - 2026-07-16

### Added

- Bundled Trackly Apply skill 4.0.0 consumes the backend-owned ATS capability and origin catalog, enabling constrained guided mode across named enterprise and mid-market ATS providers while keeping LinkedIn-hosted and unverified employer forms manual-only.
- Provider capabilities now carry required integrity scenarios, risks, and explicit stop conditions instead of a binary supported/unsupported claim.

### Changed

- Agent doctor now requires Apply protocol 3.0.0 and skill major 4 for the breaking cross-ATS guided-mode contract.
- The versioned Apply MCP tool contract is now 3.0.0. `trackly_report_apply_observation.metadata.committed` is required, so older observation callers must update before using CLI 0.7.0.
- Guided runs stop before start on any queue blocker, validate redirects and data-receiving iframes against backend-authorized origins, and require every backend-published integrity scenario before review.
- Unknown employer forms never share provider-scoped answers across companies.

## [0.6.4] - 2026-07-16

### Added

- Trackly Apply now gates resume preparation on semantic browser readiness, binds every application tab to its exact job and run, and reclaims the mapping after handoffs or browser-control interruptions.
- Application profile schema 1.3 adds safely scoped answers for prior employer work, close relationships at an employer, relocation assistance, gender-identity wording, and optional future-opportunity data retention.
- Redacted per-run scenario coverage records which browser, resume, semantic-control, validation, consent, and handoff mechanics were actually exercised.

### Fixed

- Coordinate-only browser interaction can no longer substitute for observable semantic form control.
- Accuracy and truthfulness certifications remain per-run attestations and are never persisted as reusable profile answers.
- Bundled Trackly Apply skill 3.0.0 and tool contract 2.1.0 enforce a breaking compatibility gate so older 2.x skills stop before the stronger browser harness runs.

## [0.6.3] - 2026-07-15

### Added

- Trackly Apply can calibrate free-text application answers from optional, private voice samples and style preferences stored in the user's Trackly profile. The bundled anti-slop gate is self-contained, avoids em dashes by default, and does not require a separate Humanizer skill.
- Explicit next-N batching freezes the approved job set and preserves each job, run, browser tab, and resume-integrity proof through `review_ready` without submitting.

### Fixed

- Boolean ATS controls are selected and verified by semantic value rather than option order, preventing `Yes` answers such as age eligibility from being committed as `No`.
- Missing education months remain unknown until the user confirms them; browser defaults are never accepted as profile truth.
- Contradictory ATS states such as an initial “already applied” message are reconciled against the exact requisition before recording the final outcome.
- Optional controls without validation errors no longer fail the required-field integrity gate after a correct committed selection.
- Bundled Trackly Apply skill 2.2.0 includes the stronger semantic, batching, education-date, ATS-reconciliation, and writing-integrity rules.

## [0.6.2] - 2026-07-15

### Fixed

- Trackly Apply now treats consent to a background check after advancement as explicit reusable consent. Unknown answers are asked before form selection, saved at the user's chosen scope, and never inferred from unrelated privacy, demographic, recruiting-data, criminal-record, professional-reference, or general application consent.
- Bundled Trackly Apply skill 2.1.0 recognizes the canonical `consent.background_check_if_advanced` profile field while remaining compatible with the 2.x application protocol.

## [0.6.1] - 2026-07-14

### Fixed

- Prepared resumes preserve the exact user-facing filename supplied by Trackly, while unique cache identifiers remain private parent-directory names and never appear in employer upload chips.
- Prepared-resume results require visual confirmation bound to the exact SHA-256, application run, and expiring local file before upload. The bundled skill directs agents to preview the exact bytes and always display the exact local path.
- Expired-resume cleanup supports the nested private cache layout safely, including concurrent cleanup by multiple Trackly processes.
- A local pre-attach verifier validates a signed prepare-issued proof, recomputes the confirmed resume fingerprint, validates its run and expiration, and locks the exact file read-only immediately before browser attachment.
- Removed the retired `applying` status from the final CLI help surface.
- Bundled Trackly Apply skill 2.0.0 and tool contract 2.0.0 make the run-bound exact-file confirmation gate an explicit breaking safety upgrade.

## [0.6.0] - 2026-07-14

### Added

- `trackly jobs --work-arrangement remote,hybrid` filters by the first-class work-arrangement dimension independently from region and employment type. Canonical values are `remote`, `hybrid`, `in_person`, and `unspecified`.
- Local MCP `trackly_search_jobs` accepts the typed `workArrangements` array with the same independent, multi-select semantics as Trackly Web, iOS, and macOS. Natural-language `trackly_ask` uses the backend's matching work-arrangement mapping.

## [0.5.2] - 2026-07-14

### Fixed

- Canonical `maintenance_mode` responses now retain HTTP/service status, retry time, ETA, and request ID across REST requests, OAuth refresh, resume downloads, human/JSON CLI output, and local MCP errors; `planned_maintenance` remains a compatibility alias only.
- Maintenance no longer clears valid OAuth credentials or triggers a blind retry. Trackly Apply now waits, refetches protocol/profile state, and resumes the existing browser run without creating a duplicate or clicking Submit.
- The bundled Trackly Apply skill is versioned `1.0.1`, so `agent doctor` marks pre-maintenance `1.0.0` installs stale and `agent setup` replaces them with the new recovery rules.

## [0.5.1] - 2026-07-13

### Fixed

- Claude agent setup now recovers when stale config metadata references Trackly but Claude's user-scoped MCP registry already removed it, while preserving every other removal failure.

## [0.5.0] - 2026-07-13

### Added

- Public, sanitized `trackly-apply` skill for Codex and Claude Code on macOS. It fetches profile and browser rules from Trackly, fills only user-approved queued applications, verifies committed form state, and always stops before Submit.
- `trackly agent setup --client codex|claude|both` installs one canonical skill copy and registers the local MCP server. `trackly agent doctor` checks authentication, client registration, skill/protocol compatibility, profile completeness, default resume, permissions, and cache cleanup.
- Nine Trackly Apply MCP tools for queue execution, versioned profile onboarding, scoped answer updates, run outcomes, redacted observations, and secure local resume preparation.
- Local default-resume caching with mode-0600 files, SHA-256/type validation, and two-hour expiry cleanup.

### Security

- The public skill contains no user profile, resume, address, answers, application logs, or absolute personal paths. OTP and human-verification values are never stored, and submission remains manual.

## [0.4.2] - 2026-06-14

### Fixed

- **Automated npm publishing now actually triggers itself.** `auto-release.yml` creates the GitHub Release/tag with `GITHUB_TOKEN`, which (per GitHub's recursion-prevention rule) does **not** fire `publish.yml`'s `release:`/`push: tags` events — so v0.4.0 and v0.4.1 each required a manual Release recreate to reach npm. `publish.yml` now also triggers on the merge-to-main `push` (a PAT-created event that reliably fires), gated to actual version bumps, and publishing still runs from `publish.yml` so npm Trusted Publishing's OIDC subject is unchanged. Added a `workflow_dispatch` trigger as a manual fallback (`gh workflow run publish.yml`).

## [0.4.1] - 2026-06-14

### Added

- **`NO_COLOR` / `FORCE_COLOR` support.** Color output now follows the [no-color.org](https://no-color.org/) convention — `NO_COLOR` (present and non-empty) disables ANSI color, `FORCE_COLOR` (set and not `0`/`false`) forces it on, otherwise color is used only on a TTY. Error output keys on stderr's TTY-ness. Makes the CLI a better citizen in logs, CI, and pipelines.
- **`config` rejects contradictory flags.** `trackly config --api-key … --clear-api-key` (and the `--base-url`/`--clear-base-url` pair) now error instead of silently letting one win.

### Changed

- **Login uses an OS-assigned ephemeral callback port** (`listen(0)`) with a 1024–65535 guard, replacing the fixed 19847–20846 range and its retry loop — eliminates the rare port-collision failure. Ctrl-C during login now closes the callback server cleanly via a single, properly-removed SIGINT handler.

## [0.4.0] - 2026-06-14

### Fixed

- **Concurrent token refresh could silently log you out mid-session.** In the long-lived MCP server, simultaneous tool calls that each hit a 401 would each fire `POST /api/auth/refresh` in parallel. The backend rotates the refresh token on use, so the second in-flight refresh sent a now-stale token, got a 4xx, and cleared the stored OAuth credentials — logging the user out even though the first refresh had succeeded. Refreshes are now coalesced (single-flight) within a process, so concurrent 401s share one refresh and both retry with the freshly-rotated token. (Note: this does not coordinate across multiple separate `trackly` processes sharing `~/.trackly/config.json`.)
- **Unexpected HTTP redirects are now surfaced as clear errors.** `apiRequest` previously treated any `<400` status as success, so a 3xx response would resolve with the redirect headers as bogus data. 3xx is now rejected with an explicit "Unexpected redirect" message.
- **Unreadable config now gives an actionable error.** A `~/.trackly/config.json` that exists but isn't readable (EACCES/EPERM) now reports "Trackly config is not readable … Check file permissions" instead of a generic error.
- **Invalid `--base-url` values report a clear message** ("Invalid base URL: …") at both the global-flag and `config` call sites.
- Non-JSON API error responses now always carry a usable `message` for diagnostics.

### Added

- **Typo and wrong-command flag detection.** Mistyped or misplaced flags (e.g. `trackly jobs --regoin us`, or `trackly jobs --url x`) are now rejected with a "did you mean …?" suggestion instead of being silently ignored — which previously returned, for example, an unfiltered job feed that looked filtered. Deprecated `--location`/`--modality` still get their richer migration messages. `--help`/`--version` are unaffected.

### Tests

- New end-to-end CLI integration suite (flag → query-param/body mapping, deprecation + conflict guards, unknown-flag rejection, `--json` output), formatter unit tests, a concurrent-refresh test, a 3xx test, and an EACCES test. Shared test helpers extracted to `test/helpers.js`.

## [0.3.2] - 2026-05-27

### Fixed

- **CI: explicit `npm install -g npm@11` step added before publish.** v0.3.0 and v0.3.1 publish attempts both failed with `ENEEDAUTH` because Node 22.22.3 (what `setup-node@v5.0.0` installs) ships npm **10.9.8** by default, which has NO OIDC Trusted Publishing code path. The PR #36 / #38 Trusted Publishing wiring was correct (npm dashboard configured, .npmrc auth-line stripping working, `id-token: write` permission set) but blocked at the CLI level. PR #39 adds an explicit npm upgrade step pinned to `npm@11` plus a runtime gate (`npm --version` ≥ 11.5.1) so future npm releases that downgrade or break the OIDC path fail loudly instead of silently shipping unattested. With npm 11.5.1+ in place, OIDC token exchange activates and the publish authenticates without `NODE_AUTH_TOKEN`.

## [0.3.1] - 2026-05-27

### Fixed

- **CI publish failed at v0.3.0 with HTTP 404; OIDC token exchange was skipped.** PR #36's R1 fix stripped the stale `_authToken=` line from `~/.npmrc`, but `actions/setup-node` writes its `.npmrc` to the path in `$NPM_CONFIG_USERCONFIG` (`/home/runner/work/_temp/.npmrc` on GitHub-hosted runners) — NOT `~/.npmrc`. The actually-read file still had the empty `_authToken=` line, which tricked npm into skipping the OIDC token exchange. The Publish run signed a provenance statement (sigstore logIndex=1645376188) but the npm tarball PUT returned 404 because no auth header was sent. v0.3.1 retargets the strip step at `$NPM_CONFIG_USERCONFIG` and adds an explicit `NODE_AUTH_TOKEN: ""` at the publish step to clear any setup-node-injected job-level value. v0.3.0 GitHub release was deleted (never reached npm); the git tag remains in history. All v0.3.0 user-facing content (request-company command + MCP tool + Trusted Publishing) ships in v0.3.1.

## [0.3.0] - 2026-05-27

### Added

- **`trackly request-company <name>` CLI command + `trackly_request_company` MCP tool** (PR #32). Lets users request that a company be added to Trackly's tracked companies — useful when the company they care about isn't in `trackly_search_companies` / `trackly_list_companies` results yet. CLI: `trackly request-company "eBay" --url https://careers.ebay.com --notes "MBA hiring page"`. MCP tool follows the same shape (`companyName`, optional `companyUrl`, optional `notes`). Rate-limited to 5 pending requests per user. Closes the parity gap with TracklyWeb / TracklyApp / TracklyMac which already had this UI. Total MCP tool count: 10 → 11.

### Security

- **CI: npm publish migrated to Trusted Publishing** (PR #36, closes #7). Removed `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}` from `publish.yml`. npm now authenticates via GitHub Actions OIDC token (`id-token: write` permission already set at the job level). Eliminates the 90-day npm-token expiry class of failure that hit v0.1.11 (Apr 11, 2026) and v0.2.7 (May 20, 2026 — manual laptop publish bypass). Provenance attestations continue to land via the `--provenance` flag.
- **CI: Node bumped to 22 in publish.yml** (PR #36 R1). Trusted Publishing OIDC requires npm CLI 11.5.1+, which ships with Node 22.14+. Node 20 ships npm 10.x with no OIDC publish-auth path. Other workflows stay on Node 20 (they don't publish). Caught by Cursor Bugbot HIGH on R0 — without R1 the next release would have failed at `npm publish` with `ENEEDAUTH`.
- **CI: `.npmrc` auth-line cleanup step added before publish** (PR #36 R1). `actions/setup-node` with `registry-url` writes `//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}` to `~/.npmrc`. With `NODE_AUTH_TOKEN` unset, the empty value tricks npm into thinking auth is configured and skipping the OIDC token exchange. `sed`-strips the stale line so OIDC activates. Documented at `actions/setup-node#1551`.
- **`qs` transitive dependency advisory patched** (PR #33). GHSA-q8mj-m7cp-5q26 (CVSS 5.3 DoS in `qs.stringify` with `encodeValuesOnly` + null/undefined in comma arrays). Lockfile-only update; `qs@6.15.2` is above the vulnerable range 6.11.1-6.15.1. `npm audit` now reports 0 vulnerabilities at all severity levels.

### Maintenance

- **GitHub Actions: bumped `actions/checkout` v4 → v5.0.1 and `actions/setup-node` v4 → v5.0.0** across all 7 workflow files (PR #33). Node 24 runtime is the default for actions after June 2 2026; the new SHAs work on Node 24. Pinned by commit SHA per the existing supply-chain hardening policy.
- **`social-preview.png` committed to repo root** (PR #33). 1456×720 OpenGraph / Twitter card for the GitHub repo + npm package page. Untracked in working tree since March 7.
- **`AGENTS.md` updated** to reflect the Trusted Publishing path + a stronger warning against manual laptop publishes referencing the v0.2.7 unattested-release gap.

## [0.2.8] - 2026-05-23

### Fixed

- **CI provenance attestation restored for v0.2.7.** `trackly-cli@0.2.7`'s npm release lacks a provenance attestation (`npm view trackly-cli@0.2.7 dist.attestations` returns empty) because the package was published manually from a laptop after the CI Publish workflow's first attempt failed on a pre-rotation NPM_TOKEN (issue #29). NPM_TOKEN was rotated to Automation type in the v0.2.7 cycle, but the workflow re-run hit `E403 EPUBLISHCONFLICT` since the version was already on npm. v0.2.8 is a no-code-change release whose sole purpose is to ship a clean attested tarball via the CI path. Verifies the rotated token works.

  **Correction (2026-05-26):** Earlier wording of this entry claimed v0.2.5 and v0.2.6 were also unattested, but that's wrong. Both shipped with SLSA v1 provenance via CI Node 20.20.2 — the npm publish step succeeded; only the downstream MCP Registry publish step failed in those releases (see "CI: MCP Registry publish step was failing" in the v0.2.6 entry). Only v0.2.7 has `dist.attestations` empty.

## [0.2.7] - 2026-05-20

### Fixed

- **`trackly_search_jobs(companyId)` returned 0 for any company without PM-classified roles.** The MCP URL builder dropped the `jobFunction` query param entirely when the caller omitted `function`. The backend then fell through to a legacy filter defaulting to PM roles. Surfaced 2026-05-20 on two unrelated freshly-activated companies — Cahoot (id=3349, smartrecruiters, 5 jobs none PM) and Iterative Health (id=3350, greenhouse, 46 jobs none PM) — both returning `total: 0` from `search_jobs` despite having jobs in the DB. Fixed in [PR #27](https://github.com/trackly-app/trackly-cli/pull/27): when `params.function` is undefined, send `jobFunction` as the full 14-item canonical function list. This triggers the backend's all-roles selection. Added regression test in `test/mcp-schema.test.js` that textually asserts both the new defaulting expression AND absence of the old buggy `if (params.function !== undefined) qs.set(...)` pattern (including the braced/multi-line form, per Copilot R1 feedback).

## [0.2.6] - 2026-05-13

### Changed

- **MCP Registry namespace migrated from `io.github.kevinastuhuaman/trackly` → `io.github.trackly-app/trackly`.** The `trackly-cli` repo and its 7 sibling Trackly repos (TracklyApp, TracklyMac, TracklyWeb, close-ai, homebrew-trackly, trackly-cli-video, TracklyAndroid) moved from Kevin's personal GitHub account to the `trackly-app` GitHub Organization on 2026-05-13. The organization structure allowed trusted collaborators to hold explicit repository roles (impossible on user-owned repos — see `github-user-repo-permission-limits` memory). The MCP Registry derives publish permissions from the repo's GitHub owner via OIDC, so the namespace must reflect the new owner. **Existing installs at the old namespace continue working — the old MCP Registry entry remains active, and the npm package itself is unchanged.** New installs from Claude Code/Cursor/Codex will resolve `io.github.trackly-app/trackly` going forward. The old entry will be flagged as `deprecated` with a status message pointing to the new namespace.
- **Repository URL updated** in `package.json` + `server.json` from `github.com/kevinastuhuaman/trackly-cli` → `github.com/trackly-app/trackly-cli`. GitHub redirects keep old `git clone` and API calls working indefinitely, but downstream tooling should use the canonical URL.

### Fixed

- **CI: MCP Registry publish step was failing.** v0.2.5's release auto-published to npm but the MCP Registry sync step (in `publish.yml`) failed at `mcp-publisher login github-oidc` with `failed to validate OIDC token: invalid audience: expected https://registry.modelcontextprotocol.io, got [mcp-registry]`. Upstream `mcp-publisher` v1.7.6 (Apr 30, 2026) bound the OIDC token exchange to a per-deployment audience, fixing this. Bumped pin from v1.6.0 → v1.7.8 in both `publish.yml` and `publish-mcp-registry.yml`, with the matching SHA256 (`48230dbec85bd88a0d42977ef533cddda23235f0db4331b9263ce53b432cb75c`) verified from the upstream `registry_1.7.8_checksums.txt`. Future releases will sync to MCP Registry again.

## [0.2.5] - 2026-05-06

### Fixed

- **Setup-guide URL was 404.** Since v0.2.0, README + `docs/trackly-tools.md` linked users to `https://usetrackly.app/connect` for the visual co-work setup guide, but the page on TracklyWeb was published at `/connector` (singular). Anyone clicking the link from npm or GitHub hit a hard 404. Both references corrected to `/connector` (the canonical, live URL — already linked from `usetrackly.app/cli` and `usetrackly.app` footer).

## [0.2.4] - 2026-04-20

### Security

- **CI: all `uses:` actions pinned to commit SHA** across `auto-release.yml`, `ci.yml`, `docs-drift.yml`, `publish.yml`, `publish-mcp-registry.yml`. Previously `@v4` tags could be re-pointed upstream to a malicious commit without our repo seeing the change. `claude.yml` and `claude-code-review.yml` were already SHA-pinned.
- **CI: added `permissions: contents: read`** as the default for `ci.yml` and `docs-drift.yml`. Publish + auto-release workflows continue to opt into `contents: write` / `id-token: write` at the job level explicitly.
- **`@claude` workflows: added `github.actor` + `author_association` allowlist.** Previously any GitHub user could comment `@claude` on an issue/PR and trigger an agent run that holds AWS Bedrock credentials. Now gated on `kevinastuhuaman` OR `OWNER`/`MEMBER`/`COLLABORATOR` association. Same gate applied to `claude-code-review.yml` (fork PRs from unknown authors no longer auto-run Claude with production secrets).
- **HTTP client: 10 MB response-body cap** in `lib/client.js`. A malicious or misconfigured `TRACKLY_BASE_URL` can no longer stream unbounded data and OOM the long-lived MCP process. Destroyed-request errors are reported to the caller.
- **`/ask` response: `jobsUrl` path allowlist** (regex: `/^\/api\/(v1|jobscout)\/jobs(\?|$)/`). `normalizeEndpoint` already blocked cross-origin fetches, but a compromised backend could still emit an unrelated privileged same-origin path that the CLI/MCP would fetch with the user's Authorization header. Both `bin/trackly:cmdAsk` and `mcp/server.js:trackly_ask` now refuse any `jobsUrl` outside the allowlist, and the MCP tool strips the refused URL from its return payload so the client doesn't receive it either.

## [0.2.3] - 2026-04-20

### Security

- **Supply chain: pinned `mcp-publisher` download + SHA256 verification in publish workflows.** Previously `.github/workflows/publish.yml` and `publish-mcp-registry.yml` piped `releases/latest` straight through `tar xz`, running any upstream-compromised binary inside a workflow that held OIDC + `NPM_TOKEN`. Now pinned to `v1.6.0` with SHA256 `2de4ac3b…405d42`.
- **Supply chain: npm publish now runs with `--provenance`.** README/CLAUDE.md claimed provenance attestations were active since 0.1.1, but `npm view trackly-cli@0.2.2 dist.attestations` was empty — docs shipped ahead of reality. The publish workflow now sets `--provenance` AND verifies the attestation landed on the registry (post-publish smoke), so a degraded provenance pipeline fails the release instead of silently shipping an unattested tarball.
- **Dependency CVEs: regenerated `package-lock.json` to pull `hono@4.12.14` + `@hono/node-server@1.19.14`.** Closes GHSA-92pp-h63x-v22m (middleware bypass via repeated slashes) and GHSA-26pp-8wgv-hjvm (cookie name validation). Both were moderate; neither was reachable at runtime because trackly-cli uses stdio MCP not HTTP, but `npm audit` now reports 0 vulnerabilities.
- **Token storage: atomic config write.** `saveConfig` now writes to `~/.trackly/config.json.tmp.<pid>` (mode 0600) and `fs.renameSync`s into place. A crash or SIGKILL mid-write no longer leaves a truncated config that silently loses auth.
- **Token storage: clear dead refresh tokens instead of retrying forever.** `refreshAccessToken` now calls `clearConfig()` on 400/401/403 from `/api/auth/refresh`, so an invalidated session doesn't trigger a doomed refresh attempt on every subsequent 401. Transient network errors (no `status`) still leave the token in place.
- **Secret hygiene: `--api-key` on command line now warns + scrubs argv.** The flag value is visible in `ps auxww` to local users and lands in shell history. The CLI now prints a one-line stderr warning (silenceable with `TRACKLY_NO_WARN=1`) and replaces the value in `process.argv` with `***` to defeat in-process leaks (e.g. an MCP tool accidentally logging `process.argv`). The `ps` vector itself is lost the moment the process starts — use `TRACKLY_API_KEY` env var or `trackly config --api-key` to avoid it entirely.

## [0.2.2] - 2026-04-20

### Fixed

- **CRITICAL: `trackly apply` / `save` / `dismiss` status updates returned HTTP 404.** Backend retired the old `/api/jobscout-tracker/status` endpoint in favor of `/api/jobscout/tracker/jobs/:id/stage` with stage mapping (`applied → applied`, `saved → backlog`, `dismissed → discarded`). CLI and local MCP now POST to the new endpoint with the correct stage value. On versions up to and including `0.2.1`, these commands hit the removed path and the backend returned a 404 HTML error — the tracker state was never updated server-side, even though the CLI exit code and (non-JSON) output did not make the failure obvious.
- **MCP sort enum drift** — `0.2.1` was published with the pre-PR-#17 code (Auto-Release only fires on version bumps; the sort fix merged but no bump triggered). This release actually ships `SORT_VALUES=['newest','match']` in the published tarball.

### Added

- `test/mcp-schema.test.js` regression test for the status-endpoint drift: asserts neither `bin/trackly` nor `mcp/server.js` contain a live `apiRequest('POST', ...)` to `/api/jobscout-tracker/status`, and both define the stage mapping.

## [0.2.1] - 2026-04-19

### Fixed

- **CLI query param mapping** — `cmdJobs` now correctly maps `--region` to `locationFilter`, `--job-type` to `jobModality` instead of the old `location`/`modality` that the backend ignored. Deprecated `--location` / `--modality` flags are explicitly rejected with migration hints (previously they silently passed through and were ignored).
- **CLI response fields** — `outputJobs` and `cmdJob` now read the real camelCase fields (`companyName`, `jobUrl`, `postedAt`, `firstSeenAt`, `description`, `totalJobCount`) instead of the snake_case names that never existed in production. `trackly job <id>` and `trackly jobs` now render all columns correctly instead of rendering blanks.
- **MCP `trackly_search_jobs` schema** — added missing `partnerships` to the function enum (14 canonical values now). `locationFilter` uses a 3-branch union matching the real backend parser (scalar specials, scalar region tag, array of region tags). `jobModality` values are `full_time | internship | all` (backend reality) instead of the old `remote | hybrid | onsite` (which the backend silently ignored). New explicit `remote` boolean param for the common remote-filter case. `status` values now match the real backend allowlist.
- **MCP schema `['us', 'europe']` leak** — the array branch of `locationFilter` no longer accepts `'us'` (which would cause the backend to silently drop the other entries). Zod rejects the invalid mix up front.
- **Docs** — `docs/trackly-tools.md` and `README.md` reflect the new flag surface; old examples claiming `--modality remote` are gone.

### Added

- New CLI flags: `--region <tag>`, `--job-type <full_time|internship|all>`, `--remote` boolean shorthand for `usStates=REMOTE`.
- `trackly jobs <id> --location us` now routes through cmdJobs so the deprecated-flag migration error fires (previously silently routed to cmdJob and dropped the filter).

## [0.1.10] - 2026-03-13

### Changed

- CI audit level upgraded from `moderate` to `high` (stops transitive false positives)
- Added Slack notification to #trackly-critical on CI failure
- Strict API key validation — rejects invalid keys immediately instead of warn-and-save
- Documented function enum mismatch gotcha in CLAUDE.md

## [0.1.9] - 2026-03-13

### Fixed

- README: `product_management` → `product` to match actual DB column values
- README: "7 MCP tools" → "10 MCP tools", added 3 missing tools to reference table
- CLI error message: "trackly applied" → "trackly apply"
- Added `--company` flag to CLI examples and docs/trackly-tools.md

## [0.1.8] - 2026-03-13

### Fixed

- **Critical:** jobFunction enum values in MCP now match DB (`product` not `product_management`) — filters were silently returning 0 results
- CLI parameter mapping: `function` → `jobFunction`, `keywords` → `search`
- Security: upgraded hono to fix prototype pollution (GHSA-v8w9-8mx6-g223)

### Added

- `--company` flag to CLI jobs command for company ID filtering

## [0.1.7] - 2026-03-12

### Added

- `companyId` filter on `trackly_search_jobs` MCP tool

### Fixed

- MCP `function` parameter now correctly maps to backend `jobFunction`
- MCP `keywords` parameter now correctly maps to backend `search`

## [0.1.6] - 2026-03-12

### Added

- `trackly contacts` — list/search contacts at companies
- `trackly brief` — get network brief for a job
- `trackly referral start/status` — start and check referral campaigns
- `trackly company-brief` (with `--refresh` flag) and `trackly company-workspace` commands
- `trackly_get_job_brief`, `trackly_contacts_at_company`, `trackly_get_company_workspace` MCP tools
- Funding series and valuation displayed in CLI job output

### Changed

- CLI onboarding improved: 3 auth options (OAuth, config, env var), login timeout 2→5 min, API key fallback on failure, retry up to 3 ports

## [0.1.5] - 2026-03-10

### Changed

- OAuth callback server hardened
- CSRF state parameter added to OAuth flow
- SSRF prevention on ask results
- Refresh token retry guard
- HTTPS enforcement for token refresh
- Zod validation for all MCP inputs

## [0.1.4] - 2026-03-08

### Added

- Implemented API key usage in the CLI via `--api-key`, `TRACKLY_API_KEY`, and `trackly config --api-key`
- Added `trackly config`, `trackly version`, `trackly status`, and `trackly companies search <query>` command support
- Added request timeout handling, manifest regression tests, CLI parser tests, and MCP startup smoke tests

### Changed

- MCP registry manifest now launches the package with the `mcp` subcommand and includes website metadata
- CLI and public docs now match the actual command surface and auth flows
- Authenticated requests now require HTTPS unless the target is localhost
- Browser login flow now opens URLs without shell interpolation

## [0.1.3] - 2026-03-07

### Changed
- Differentiated User-Agent headers: CLI sends `trackly-cli/0.1.3`, MCP sends `trackly-mcp/0.1.3`
- Enables server-side channel attribution for discovery metrics

## [0.1.2] - 2026-03-07

### Added

- Published to Official MCP Registry as `io.github.kevinastuhuaman/trackly`
- Added `mcpName` field to package.json for registry verification

## [0.1.1] - 2026-03-07

### Added

- SECURITY.md with vulnerability reporting policy and token storage documentation
- LICENSE file (MIT)
- CI/CD workflows for automated testing and npm publishing with provenance
- CHANGELOG.md following Keep a Changelog format
- FUNDING.yml for GitHub Sponsors

### Changed

- Enhanced npm package.json metadata (keywords, repository, homepage, funding)
- README rewritten with badges, feature comparison table, and GEO optimization
- MCP server input validation hardened with z.enum and limits

## [0.1.0] - 2026-03-07

### Added

- Initial release
- 14 CLI commands for job application tracking
- 7 MCP tools for AI assistant integration
- Google OAuth login flow
- API key management
- Natural language job search
