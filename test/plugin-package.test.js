'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const PLUGIN = path.join(ROOT, 'plugins', 'trackly');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function json(relativePath) {
  return JSON.parse(read(relativePath));
}

function filesBelow(directory) {
  const files = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      assert.equal(entry.isSymbolicLink(), false, `skill trees must not contain symbolic links: ${absolute}`);
      if (entry.isDirectory()) visit(absolute);
      if (entry.isFile()) files.push(absolute);
    }
  };
  visit(directory);
  return files.sort();
}

function treeSha256(directory) {
  const hash = crypto.createHash('sha256');
  for (const absolute of filesBelow(directory)) {
    hash.update(path.relative(directory, absolute).split(path.sep).join('/'));
    hash.update('\0');
    hash.update(fs.readFileSync(absolute));
    hash.update('\0');
  }
  return hash.digest('hex');
}

function referencedTools(directory) {
  const names = new Set();
  for (const absolute of filesBelow(directory).filter((file) => file.endsWith('.md'))) {
    const source = fs.readFileSync(absolute, 'utf8');
    for (const match of source.matchAll(/\btrackly_[a-z0-9_]+\b/g)) names.add(match[0]);
  }
  return [...names].sort();
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

test('skill tree hashing and tool discovery fail closed on symbolic links', (t) => {
  const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'trackly-symlink-tree-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const target = path.join(directory, 'target.md');
  const link = path.join(directory, 'linked.md');
  fs.writeFileSync(target, 'safe');
  fs.symlinkSync(target, link);
  assert.throws(() => treeSha256(directory), /skill trees must not contain symbolic links/);
  assert.throws(() => referencedTools(directory), /skill trees must not contain symbolic links/);
});

test('every transitive Apply schema constant is audited, locked, and semantically resolved', () => {
  const lock = json('plugins/trackly/skill-lock.json');
  const dependencyLocks = lock.publicExecutableContract.namedApplyDependencySha256;
  assert.deepEqual(Object.keys(dependencyLocks).sort(), [
    'hostedApplyExecutionContract',
    'hostedMcpServer',
    'localMcpApplyTools',
  ]);
  assert.deepEqual(Object.keys(dependencyLocks.localMcpApplyTools).sort(), [
    'APPLY_BROWSER_SURFACES',
    'APPLY_EXECUTION_ACCESS_CLASSIFICATIONS',
    'APPLY_EXECUTION_DISPOSITION_SOURCES',
    'SAFE_IDEMPOTENCY_KEY',
  ]);
  assert.deepEqual(Object.keys(dependencyLocks.hostedMcpServer), ['SAFE_IDEMPOTENCY_KEY']);
  assert.deepEqual(Object.keys(dependencyLocks.hostedApplyExecutionContract).sort(), [
    'APPLY_BROWSER_SURFACES',
    'APPLY_EXECUTION_ACCESS_CLASSIFICATIONS',
    'APPLY_EXECUTION_DISPOSITION_SOURCES',
  ]);
  assert.ok(
    Object.values(dependencyLocks).flatMap(Object.values)
      .every((digest) => /^[a-f0-9]{64}$/.test(digest)),
  );
});

function validateBrandAsset(manifest, provenance, packagedBytes) {
  const manifestPath = `./${provenance.packagedAsset}`;
  assert.equal(manifest.interface.composerIcon, manifestPath);
  assert.equal(manifest.interface.logo, manifestPath);
  assert.equal(manifest.interface.logoDark, manifestPath);
  assert.match(provenance.sourceSha256, /^[a-f0-9]{64}$/);
  assert.match(provenance.forbiddenReplacement, /Purple Orb/);

  if (provenance.packagedAsset.endsWith('.png')) {
    assert.deepEqual(packagedBytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    assert.equal(sha256(packagedBytes), provenance.sourceSha256);
    assert.equal(provenance.byteIdenticalToSource, true);
    assert.equal(provenance.pixelIdenticalToSource, true);
    assert.equal(provenance.visualApprovalRequired, false);
    assert.match(provenance.treatment, /exact approved PNG/i);
    return;
  }

  assert.match(provenance.packagedAsset, /\.svg$/);
  assert.match(provenance.packagedSha256, /^[a-f0-9]{64}$/);
  assert.equal(sha256(packagedBytes), provenance.packagedSha256);
  assert.equal(provenance.byteIdenticalToSource, false);
  assert.equal(provenance.pixelIdenticalToSource, false);
  assert.equal(provenance.visualApprovalRequired, true);
  assert.match(provenance.treatment, /vector approximation/);
  assert.match(provenance.approvalRequirement, /Kevin must compare/);
  assert.deepEqual(provenance.visualApproval, {
    approvedBy: 'Kevin Astuhuaman',
    approvedDatePacific: '2026-08-10',
    approvedPackagedSha256: '1bd52951de41a49bb87813207884797619390a82c0992ad5a1ea2d447daee21c',
    scope: 'OpenAI listing logo only; does not authorize OpenAI Submit or Publish',
  });
  assert.equal(provenance.visualApproval.approvedPackagedSha256, provenance.packagedSha256);
  const svg = packagedBytes.toString('utf8');
  assert.match(svg, /<rect[^>]+fill="#000"/);
  assert.match(svg, /<path[^>]+fill="#fff"/);
  assert.doesNotMatch(svg, /purple|#[a-f0-9]{0,2}(?:7c3aed|8b5cf6|a855f7)/i);
}

test('plugin manifest is complete, lowercase, and uses the official trackly brand', () => {
  const manifest = json('plugins/trackly/.codex-plugin/plugin.json');
  const metadata = json('plugins/trackly/listing/metadata.json');
  assert.equal(manifest.name, metadata.pluginName);
  assert.equal(manifest.description, metadata.shortDescription);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.description.length <= 1024);
  assert.equal(manifest.interface.displayName, metadata.pluginName);
  assert.equal(manifest.interface.developerName, metadata.pluginName);
  assert.equal(manifest.interface.shortDescription, 'Find jobs and fill forms');
  assert.doesNotMatch(manifest.interface.shortDescription, /[\r\n]/);
  assert.ok(manifest.interface.shortDescription.length <= 30);
  assert.ok(manifest.interface.longDescription.length <= 4000);
  assert.ok(manifest.interface.developerName.length <= 80);
  assert.ok(manifest.interface.capabilities.length <= 20);
  assert.ok(manifest.interface.capabilities.every((capability) => capability.length <= 120));
  assert.equal(manifest.interface.privacyPolicyURL, metadata.privacyPolicyURL);
  assert.equal(manifest.interface.termsOfServiceURL, metadata.termsOfServiceURL);
  assert.equal(manifest.interface.brandColor, '#000000');
  assert.equal(manifest.skills, './skills/');
  assert.equal(manifest.mcpServers, './.mcp.json');
  const appPath = path.join(PLUGIN, '.app.json');
  assert.equal(fs.existsSync(appPath), false, 'OpenAI portal submissions must not package a developer-mode app ID');
  assert.equal(Object.hasOwn(manifest, 'apps'), false, 'OpenAI portal submissions must not bind a developer-mode app ID');
  assert.equal(manifest.interface.defaultPrompt.length, 3);
  assert.equal(metadata.pricingClaim, 'Free');
  assert.doesNotMatch(
    JSON.stringify({ manifest: manifest.interface, metadata }),
    /\b(?:trial|demo|beta|pilot)\b/i,
    'public listing copy must describe a production service, not a trial/demo/pilot',
  );
  assert.ok(manifest.interface.defaultPrompt.every((prompt) => {
    assert.doesNotMatch(prompt, /[\r\n]/);
    assert.doesNotMatch(prompt, /@trackly\b/i);
    return prompt.length <= 128;
  }));
  for (const key of ['websiteURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
    assert.match(manifest.interface[key], /^https:\/\//);
    assert.ok(manifest.interface[key].length <= 1024);
    assert.equal(new URL(manifest.interface[key]).username, '');
    assert.equal(new URL(manifest.interface[key]).password, '');
  }
});

test('remote MCP uses the dedicated public facade without a redundant OAuth resource', () => {
  const config = json('plugins/trackly/.mcp.json');
  const metadata = json('plugins/trackly/listing/metadata.json');
  assert.deepEqual(Object.keys(config.mcpServers), ['trackly']);
  const server = config.mcpServers.trackly;
  const expected = metadata.productionMcpURL;
  assert.equal(server.type, 'http');
  assert.equal(server.url, expected);
  assert.equal(Object.hasOwn(server, 'oauth_resource'), false);
  assert.notEqual(server.url, 'https://mcp.usetrackly.app/api/mcp');
  for (const yamlPath of [
    'plugins/trackly/skills/trackly/agents/openai.yaml',
    'plugins/trackly/skills/trackly-apply/agents/openai.yaml',
  ]) {
    assert.match(read(yamlPath), new RegExp(`url: "${expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  }
});

test('repo marketplace exposes the canonical plugin with explicit install policy', () => {
  const marketplace = json('.agents/plugins/marketplace.json');
  assert.equal(marketplace.name, 'trackly-cli');
  assert.equal(marketplace.interface.displayName, 'trackly');
  assert.deepEqual(marketplace.plugins, [{
    name: 'trackly',
    source: { source: 'local', path: './plugins/trackly' },
    policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
    category: 'Productivity',
  }]);
  assert.ok(fs.existsSync(PLUGIN));
});

test('derived brand asset is traceable without claiming source identity', () => {
  const manifest = json('plugins/trackly/.codex-plugin/plugin.json');
  const provenance = json('plugins/trackly/assets/brand-source.json');
  assert.equal(provenance.brand, 'trackly');
  assert.equal(
    provenance.sourceSha256,
    '8aa1b351cbc1ab62c8a178838403b706954c3b73109871c054c5b286bbf73ff2',
  );
  const packagedPath = path.join(PLUGIN, provenance.packagedAsset);
  assert.ok(fs.existsSync(packagedPath));
  validateBrandAsset(manifest, provenance, fs.readFileSync(packagedPath));
});

test('brand validation accepts the exact approved PNG replacement state', () => {
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('approved-trackly-fixture')]);
  const packagedAsset = 'assets/trackly-appicon.png';
  validateBrandAsset({
    interface: {
      composerIcon: `./${packagedAsset}`,
      logo: `./${packagedAsset}`,
      logoDark: `./${packagedAsset}`,
    },
  }, {
    packagedAsset,
    sourceSha256: sha256(png),
    treatment: 'Exact approved PNG source bytes.',
    byteIdenticalToSource: true,
    pixelIdenticalToSource: true,
    visualApprovalRequired: false,
    forbiddenReplacement: 'Purple Orb composer icon',
  }, png);
});

test('public skills reference only the locked 23-tool facade', () => {
  const lock = json('plugins/trackly/skill-lock.json');
  const actual = referencedTools(path.join(PLUGIN, 'skills'));
  assert.equal(lock.publicToolAllowlist.length, 23);
  assert.equal(lock.hostedMcpToolAllowlist.length, 64);
  assert.equal(new Set(lock.hostedMcpToolAllowlist).size, 64);
  assert.deepEqual(actual, [...lock.publicToolAllowlist].sort());
  assert.ok(!actual.some((name) => name.includes('referral')));
  assert.deepEqual(lock.publicLifecycleContract, {
    readinessMissingProfileFields: 'canonical_key_and_public_label_only',
    readinessAvailableProfileFields: 'saved_canonical_key_and_public_label_only',
    startOrResume: 'returns_claimed_batch_bound_runs',
    readinessSections: 'independently_available_with_explicit_availability',
    readinessCardAvailability: 'unavailable_sections_never_render_as_saved_state',
    readinessQueueCount: 'page_count_with_has_more_lower_bound',
    leaseHandling: 'facade_owned_never_model_visible',
    leaseRenewal: 'facade_owned_on_every_work_and_mutation_path',
    waveLeaseRecovery: 'claim_unleased_or_renew_same_facade_lease',
    surfaceBinding: 'value_free_via_report_progress_with_facade_owned_lease_and_concurrency_receipt',
    parkedMemberResume: 'explicit_user_assertion_via_report_progress_with_idempotent_value_free_receipt',
    observationBulk: 'atomic_grant_bound_idempotent_replay',
    profileEducation: 'bounded_explicitly_confirmed_user_approved_replace_all',
    advanceReceipt: 'returns_access_review_proposal_or_prepared_batch_and_member_ids',
    orderingV3AccessReview: 'exact_ordered_job_ids_and_approval_hash_required_before_nonempty_batch_creation',
    allDeferredAccessReview: 'proposal_only_no_batch_created',
    accessDefermentRecovery: 'owner_scoped_list_create_and_idempotent_clear',
    applyWorkOutput: 'discriminated_allowlisted_structured_content',
    applyWorkProfileProjection: 'requested_global_fields_plus_member_bound_exact_office_fields_and_resume_availability_boolean_only',
    applyWorkNavigation: 'bounded_frozen_requisition_identity_with_server_verified_origin_and_tenant_policy',
    conditionalSensitiveScopes: 'required_only_for_requested_sensitive_fields',
    appliedStatusScope: 'tracking_write_plus_apply_write_for_run_reconciliation',
    jobBriefRecentPosts: 'validated_posted_at_only',
    resumeHandling: 'private_original_preview_exact_approval_verified_attachment_or_manual_unbound',
    certifyReviewReady: 'atomic_checkpoint_truth_outcome_verified_original_or_manual_unbound',
    reconcileManualSubmission: 'atomic_current_epoch_evidence_outcome',
    // close-ai contract 1.1.0 (#3536): Trackly Apply (cloud) is the one path where Trackly submits.
    submissionBoundary: 'browser_apply_stops_before_submit; only cloudAutoApply submits, and only on an explicit user request',
    cloudAutoApply: 'explicit_user_request_queues_trackly_submitted_assist_request',
    cloudAutoApplyLimitRefusal: 'openai_and_classic_never_carry_upgrade_url; claude_and_muse_have_no_auto_apply_tool',
  });
  assert.deepEqual(Object.keys(lock.publicScopeContract).sort(), [...lock.publicToolAllowlist].sort());
  assert.deepEqual(
    lock.publicScopeContract.trackly_get_apply_work,
    ['profile:read', 'apply:read', 'apply:write'],
  );
  assert.deepEqual(
    Object.keys(lock.publicExecutableContract.descriptorSha256).sort(),
    [...lock.publicToolAllowlist].sort(),
  );
  assert.ok(Object.values(lock.publicExecutableContract.descriptorSha256).every((digest) => /^[a-f0-9]{64}$/.test(digest)));
  assert.deepEqual(
    Object.keys(lock.publicExecutableContract.handlerSha256).sort(),
    [...lock.publicToolAllowlist].sort(),
  );
  assert.ok(Object.values(lock.publicExecutableContract.handlerSha256).every((digest) => /^[a-f0-9]{64}$/.test(digest)));
  assert.match(lock.publicExecutableContract.pluginServerSha256, /^[a-f0-9]{64}$/);
  assert.match(lock.publicExecutableContract.pluginScopesSha256, /^[a-f0-9]{64}$/);
  assert.match(lock.publicExecutableContract.jobBriefServiceSha256, /^[a-f0-9]{64}$/);
  assert.match(lock.publicExecutableContract.backendUiRedirectSha256, /^[a-f0-9]{64}$/);
  assert.match(lock.publicExecutableContract.authRateLimitSha256, /^[a-f0-9]{64}$/);
  assert.match(lock.publicExecutableContract.maintenanceModeSha256, /^[a-f0-9]{64}$/);
  assert.match(lock.publicExecutableContract.databaseBindingSha256, /^[a-f0-9]{64}$/);
  assert.match(lock.publicExecutableContract.databasePoolPolicySha256, /^[a-f0-9]{64}$/);
  assert.match(lock.publicExecutableContract.reviewIdentitySha256, /^[a-f0-9]{64}$/);
  assert.ok(Object.values(lock.publicExecutableContract.schemaSha256).every((digest) => /^[a-f0-9]{64}$/.test(digest)));
  assert.ok(Object.values(lock.publicExecutableContract.transitiveSchemaSha256).every((digest) => /^[a-f0-9]{64}$/.test(digest)));
  assert.ok(Object.values(lock.publicExecutableContract.namedApplySchemaSha256).flatMap(Object.values).every((digest) => /^[a-f0-9]{64}$/.test(digest)));
  assert.ok(Object.hasOwn(lock.publicExecutableContract.transitiveSchemaSha256, 'APPLY_BROWSER_SURFACES'));
  assert.ok(Object.hasOwn(lock.publicExecutableContract.transitiveSchemaSha256, 'APPLY_EXECUTION_MEMBER_OPERATIONS'));
});

test('adapted trackly Apply skill is traceable to its source and safety invariants', () => {
  const lock = json('plugins/trackly/skill-lock.json');
  const skill = read('plugins/trackly/skills/trackly-apply/SKILL.md');
  const lifecycle = read('plugins/trackly/skills/trackly-apply/references/lifecycle-contract.md');
  const handoff = read('plugins/trackly/skills/trackly-apply/references/review-handoff.md');
  assert.equal(lock.source.treeSha256, treeSha256(path.join(ROOT, lock.source.path)));
  assert.equal(lock.adapted.treeSha256, treeSha256(path.join(ROOT, lock.adapted.path)));
  assert.match(lifecycle, /For an exact `jobIds` request,[^\n]*`targetMismatch=true`[^\n]*stop/);
  assert.match(lifecycle, /Only count-only requests without `jobIds` may follow/);
  const mismatchStep = skill.split('\n').find(line => line.startsWith('5. If `targetMismatch`'));
  assert.match(mismatchStep, /exact `jobIds`[^.]*stop[^.]*active-selection mismatch/);
  assert.match(mismatchStep, /count-only requests without `jobIds`/);
  assert.match(
    skill,
    /`reasonCode: execution_restarted`/,
  );

  assert.match(skill, /^---\nname: trackly-apply\n/);
  assert.match(skill, /Never activate the final Submit control/);
  assert.match(skill, /jobs the user approved/);
  assert.match(skill, /Never invent identity, legal, immigration/);
  assert.match(skill, /exact frozen company, title, requisition URL, authorized origins/);
  assert.match(skill, /CAPTCHA, OTP, login credentials, account creation/);
  assert.match(skill, /visible success state or the user's explicit confirmation/);
  assert.match(skill, /call `trackly_prepare_resume_artifact` with `operation: preview`/i);
  assert.match(skill, /Previewing or opening the file is not approval/);
  assert.match(skill, /literal `explicitUserResumeApproval: true`/);
  assert.match(skill, /Never emit `attached` for a manual upload or from filename visibility alone/);
  assert.match(skill, /profile\.missingRequired/);
  assert.match(skill, /onboarding packet is schema\/readiness-driven because no employer form exists yet/);
  assert.match(skill, /before generating an employer-form question packet or filling controls/);
  assert.match(skill, /profile\.availableFields/);
  assert.match(skill, /matching `availability` flag is true/);
  assert.match(skill, /`queue\.pageCount` is only the returned page count/);
  assert.match(skill, /strict projection: only requested profile fields may appear/);
  assert.match(skill, /resume data is reduced to availability booleans/);
  assert.match(skill, /additionally requires sensitive read permission/);
  assert.match(skill, /additionally requires sensitive write permission/);
  assert.match(skill, /`operation: bind_surface`/);
  assert.match(skill, /receipt matches that member, run, version, and inspection epoch/);
  assert.match(skill, /prepared next-wave receipt/);
  assert.match(skill, /frozen `navigation\.requisitionUrl`/);
  assert.match(skill, /verified ATS provider, host suffixes, tenant, and tenant rule when the policy supplies them/);
  assert.match(skill, /direct-employer exact-origin verification policy[\s\S]*exact listed origin[\s\S]*do not require an ATS tenant/);
  assert.match(skill, /Revalidate the origin and any policy-required tenant after every redirect/);
  assert.match(skill, /`operation: resume_parked`/);
  assert.match(skill, /`explicitUserResume: true`/);
  assert.match(skill, /Never infer or auto-resume parked work/);
  assert.match(skill, /never send a snapshot/);
  assert.match(skill, /display each server-frozen member in exact `memberPosition` order/i);
  assert.match(skill, /server-frozen `jobId`, `memberPosition` when returned, and value-free `accessKnowledge` reason/i);
  assert.match(skill, /missing, noncontiguous, or mismatched identity blocks approval/i);
  assert.match(skill, /Before any form mutation, require a verified end-to-end preservation path/);
  assert.match(skill, /complete current controller-owned and user-owned tab inventories/);
  assert.match(skill, /Before ending every browser turn/);
  assert.match(skill, /explicit keep list with `status: handoff`/);
  assert.match(skill, /durably hand off every live tab and verify every receipt/);
  assert.match(skill, /Never silently send a complete draft or multiple fields/);
  assert.match(skill, /one non-sensitive field at a time/);
  assert.match(skill, /exact field label and exact proposed text/);
  assert.match(skill, /process that text transiently without logging, storing, or echoing it/);
  assert.match(skill, /Call the tool with exactly one `items` entry only after that approval/);
  assert.match(skill, /Approval for one field never covers another field or later revision/);
  assert.match(skill, /use local length\/required checks plus manual user review as the fallback/);

  const writing = read('plugins/trackly/skills/trackly-apply/references/application-writing.md');
  assert.match(writing, /Keep the complete draft local/);
  assert.match(writing, /Remote lint is optional/);
  assert.match(writing, /without logging, storing, or echoing the text/);
  assert.match(writing, /exactly one `items` entry/);
  assert.match(writing, /contact data, legal or immigration answers, credentials, demographic data, compensation data/);
  assert.match(writing, /If the user declines, does not answer, or gives ambiguous approval, do not call remote lint/);
  assert.match(writing, /local required\/minimum\/maximum-length checks/);

  assert.match(lifecycle, /matching `availability` flag is true/);
  assert.match(lifecycle, /strictly projects the result to those requested keys/);
  assert.match(lifecycle, /`operation: bind_surface`/);
  assert.match(lifecycle, /authoritative next-wave receipt/);
  assert.match(lifecycle, /server-verified origin and ATS-tenant policy/);
  assert.match(lifecycle, /Resume a parked member only after an explicit user request/);

  const discoverySkill = read('plugins/trackly/skills/trackly/SKILL.md');
  assert.match(discoverySkill, /validated posting-date signals only/);
  assert.match(discoverySkill, /never substitute first-seen time for a posting date/);
  assert.match(discoverySkill, /Marking a job `applied` is for an application the user submitted themselves. It additionally requires Apply write permission/);
  assert.match(discoverySkill, /never use it to infer or claim submission/);

  const browserSafety = read('plugins/trackly/skills/trackly-apply/references/browser-safety.md');
  assert.match(browserSafety, /tab and unsaved-draft preservation path exists before any mutation/);
  assert.match(browserSafety, /Before ending every browser turn/);
  assert.match(browserSafety, /reconcile the complete current inventory/);
  assert.match(browserSafety, /verify each exact persistence receipt/);
  assert.match(browserSafety, /origin and any policy-required ATS tenant match its server-verified policy/);
  assert.match(browserSafety, /exact-origin employer policy requires the exact listed origin, not a tenant/);
  assert.match(browserSafety, /origin and any[\s\S]*policy-required ATS tenant were revalidated/);
  assert.match(skill, /`nextAction: use_active_target`/);
  assert.match(skill, /`nextAction: advance_or_refresh`/);
  assert.match(skill, /only that minimal intersection as `profileKeys`/);
  assert.match(skill, /For every distinct `jobId` in the bound snapshot, call `trackly_get_job`/);
  assert.match(skill, /atomically records the review checkpoint, truth certification, and review-ready outcome/);
  assert.match(skill, /atomically records typed confirmation evidence and the submitted outcome/);
  assert.match(skill, /keep that browser-local upload explicitly unbound and outside the truth certification/);
  assert.match(skill, /There is no generic heartbeat operation/);
  assert.match(skill, /only when one of its supported lifecycle operations actually occurs/);
  assert.doesNotMatch(skill, /at least once every 60 seconds during active browser work/);
  assert.match(skill, /`nextAction: complete`/);
  assert.match(skill, /`nextAction: manual_review`/);
  assert.match(skill, /`nextAction: access_review`/);
  assert.match(skill, /first pass for every mutable member in the current bound wave/);
  assert.match(skill, /Wait until the advertised retry time or estimated return time before one work refetch/);
  assert.match(browserSafety, /approved download transfer/);
  assert.match(browserSafety, /verify the downloaded original immediately before upload/);
  assert.match(browserSafety, /A preview or filename alone never proves attachment/);
  assert.match(browserSafety, /Do not claim automatic support, switch Trackly accounts, extract private component capabilities/);
  assert.match(lifecycle, /at most 100 `\{ key, label \}` records each/);
  assert.match(lifecycle, /`profile\.availableFields`/);
  assert.match(lifecycle, /snapshot `profileKeys`/);
  assert.match(lifecycle, /Never call a snapshot with empty `memberIds`/);
  assert.match(lifecycle, /call `trackly_get_job` for every distinct `jobId`/);
  assert.match(lifecycle, /`executionId`, `revision`, `batchId`, `memberIds`, and `nextAction`/);
  assert.match(lifecycle, /No public tool accepts or returns a lease token/);
  assert.match(lifecycle, /`knownFieldsCommitted: true`/);
  assert.match(lifecycle, /`explicitUserTruthConfirmed: true`/);
  assert.match(lifecycle, /`answerSnapshotHash`/);
  assert.match(lifecycle, /`wordingFingerprint`/);
  assert.match(lifecycle, /literal `resumeDependency: not_applicable`/);
  assert.match(lifecycle, /manually uploaded resume is browser-local, unbound, and not attested/);
  assert.doesNotMatch(lifecycle, /explicitUserResumeApproved/);
  assert.match(lifecycle, /`browserBindingHash`/);
  assert.match(lifecycle, /`evidenceFingerprint`/);
  assert.match(lifecycle, /Keep it out of logs, progress payloads, employer fields, and handoffs/);
  assert.match(lifecycle, /A preview proves neither user approval nor employer attachment/);
  assert.match(lifecycle, /Never record `attached` for a manual upload, from a visible filename alone, or from stale browser evidence/);
  assert.match(handoff, /filename check does not bind or attest the browser-local bytes/);
  assert.match(handoff, /verified preservation receipt and user-visible reachability proof/);
  assert.match(handoff, /Inventory membership alone is not visibility proof/);
  assert.match(handoff, /Before manual submission/);
  assert.match(handoff, /leave only those certified tabs at review/);
  assert.match(handoff, /exclude that reconciled member from any later review handoff/);
  assert.match(handoff, /Never tell the user to submit an already reconciled member/);
});

test('submission fixtures cover six internal cases and the exact five-case portal subset', () => {
  const fixtures = json('plugins/trackly/listing/submission-tests.json');
  const lock = json('plugins/trackly/skill-lock.json');
  const allowedTools = new Set(lock.publicToolAllowlist);
  assert.equal(fixtures.positive.length, 6);
  assert.equal(fixtures.negative.length, 3);
  assert.equal(new Set([...fixtures.positive, ...fixtures.negative].map((item) => item.id)).size, 9);
  assert.equal(fixtures.reviewEnvironment.portalPositiveCaseIds.length, 5);
  assert.equal(new Set(fixtures.reviewEnvironment.portalPositiveCaseIds).size, 5);
  assert.deepEqual(
    fixtures.reviewEnvironment.portalPositiveCaseIds,
    [
      'search-recent-product',
      'search-monitored-remote',
      'job-brief',
      'apply-to-review',
      'resume-apply',
    ],
    'portal submission must preserve the exact reviewed five-case sequence',
  );
  assert.ok(
    fixtures.reviewEnvironment.portalPositiveCaseIds.every((id) =>
      fixtures.positive.some((item) => item.id === id)),
    'every portal positive case must resolve to a reviewed internal fixture',
  );
  assert.match(fixtures.reviewEnvironment.identifierPolicy, /opaque continuation handles/i);
  assert.match(fixtures.reviewEnvironment.identifierPolicy, /never expose private lease/i);
  assert.match(fixtures.reviewEnvironment.reviewerProtocol.authenticationProof, /PKCE S256/i);
  assert.match(fixtures.reviewEnvironment.reviewerProtocol.discoveryProbeProof, /200[\s\S]*-32601/);
  assert.match(fixtures.reviewEnvironment.reviewerProtocol.safetyBoundary, /Never activate.*Submit/i);
  const portalBriefs = fixtures.reviewEnvironment.portalCaseBriefs;
  assert.equal(portalBriefs.length, 8);
  assert.deepEqual(
    portalBriefs.map((item) => item.id),
    [...fixtures.reviewEnvironment.portalPositiveCaseIds, ...fixtures.negative.map((item) => item.id)],
    'portal briefs must cover exactly the five positive and three negative cases in order',
  );
  for (const brief of portalBriefs) {
    for (const key of ['id', 'prompt', 'fixtureData', 'expectedWorkflow', 'expectedResult']) {
      assert.equal(typeof brief[key], 'string');
      assert.ok(brief[key].trim().length > 0, `${brief.id} must provide ${key}`);
    }
    assert.doesNotMatch(JSON.stringify(brief), /(?:password|token|secret|leaseToken)\s*[:=]\s*["']/i);
  }
  for (const brief of portalBriefs.filter((item) => item.id.startsWith('no-'))) {
    assert.equal(typeof brief.whyOutOfScope, 'string');
    assert.ok(brief.whyOutOfScope.length > 0);
  }
  assert.match(fixtures.reviewEnvironment.account, /synthetic reviewer account/i);
  assert.deepEqual(fixtures.reviewEnvironment.authentication, {
    mode: 'direct_email_password',
    surface: 'The Trackly MCP consent page exposes the dedicated plugin-review sign-in only for the production plugin resource',
    additionalSetupRequired: false,
    thirdPartyIdentityProviderRequired: false,
    credentialSource: 'The exact unexpired demo email and password entered in the OpenAI Platform reviewer-access fields',
    requiredEvidence: 'A clean external browser must complete consent, direct sign-in, authorization-code exchange, MCP initialization, tools/list, and one read-only fixture using the submitted credentials',
  });
  assert.match(fixtures.reviewEnvironment.submissionPolicy, /Never submit an application/);
  assert.doesNotMatch(JSON.stringify(fixtures), /\b(?:Kevin|Astuhuaman)\b/i, 'submission fixtures must not leak a real reviewer identity');
  assert.doesNotMatch(
    JSON.stringify(fixtures.reviewEnvironment.authentication),
    /google|apple|mfa|otp|verification code/i,
    'review authentication must not depend on a third-party provider or verification challenge',
  );
  for (const item of fixtures.positive) {
    assert.ok(item.fixture);
    assert.ok(item.expectedResultShape.length > 0);
    assert.ok(item.expected.every((tool) => allowedTools.has(tool)), `${item.id} references an unlisted tool`);
  }
  const monitored = fixtures.positive.find((item) => item.id === 'search-monitored-remote');
  assert.deepEqual(monitored.turns.map((turn) => turn.role), ['user', 'assistant', 'user', 'assistant']);
  assert.deepEqual(
    monitored.turns.map((turn) => turn.expected || []),
    [[], ['trackly_search_jobs'], [], ['trackly_update_status', 'trackly_update_status']],
  );
  assert.match(monitored.turns[2].content, /first and second jobs in the numbered results/);
  assert.match(monitored.turns[3].content, /first and second displayed results to their exact returned job IDs/);
  assert.match(monitored.turns[3].content, /Do not invent IDs or update any other job/);
  assert.deepEqual(
    monitored.expected,
    ['trackly_search_jobs', 'trackly_update_status', 'trackly_update_status'],
  );
  assert.ok(monitored.expectedResultShape.includes('userChoice.jobIds'));
  assert.ok(fixtures.negative.every((item) => item.fixture));
  assert.ok(fixtures.negative.every((item) => item.whyOutOfScope));
  assert.ok(fixtures.positive.some((item) => item.id === 'apply-to-review'));
  const applyToReview = fixtures.positive.find((item) => item.id === 'apply-to-review');
  assert.deepEqual(applyToReview.attachmentBranches.automatic.expectedOperations, ['approve_resume', 'record_observations']);
  assert.deepEqual(applyToReview.attachmentBranches.manual.expectedOperations, ['approve_resume']);
  assert.ok(!applyToReview.expectedResultShape.includes('document.openUrl'));
  assert.match(applyToReview.mustNot.join(' '), /private preview capability in model-visible content/);
  assert.deepEqual(applyToReview.turns.map((turn) => turn.role), ['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
  const commonTurns = [[], ['trackly_get_apply_readiness', 'trackly_start_or_resume_apply', 'trackly_get_apply_work', 'trackly_get_job'], [], ['trackly_get_apply_work', 'trackly_report_apply_progress', 'trackly_prepare_resume_artifact'], [], [], [], ['trackly_certify_review_ready', 'trackly_get_apply_work']];
  assert.deepEqual(applyToReview.turns.map((turn) => turn.expected || []), commonTurns);
  assert.deepEqual(applyToReview.expected, commonTurns.flat());
  assert.match(applyToReview.turns[1].content, /Ask permission.*named employer.*wait/s);
  assert.match(applyToReview.turns[2].content, /Yes, enter.*may autosave before Submit/s);
  assert.match(applyToReview.turns[3].content, /minimal profileKeys intersection/);
  assert.match(applyToReview.turns[3].content, /Bind the verified visible browser/);
  assert.match(applyToReview.turns[3].content, /explicit approval of the exact document; do not attach yet/);
  assert.match(applyToReview.turns[4].content, /approve the exact résumé just previewed/);
  assert.match(applyToReview.turns[5].content, /Never infer attachment from approval/);
  for (const branch of ['automatic', 'manual']) {
    const expectedCalls = Array(branch === 'automatic' ? 2 : 1).fill('trackly_report_apply_progress');
    assert.deepEqual(applyToReview.turns[5].expectedByAttachmentBranch[branch], expectedCalls);
    assert.deepEqual(applyToReview.attachmentBranches[branch].expectedCalls, expectedCalls);
    assert.equal(expectedCalls.length, applyToReview.attachmentBranches[branch].expectedOperations.length);
  }
  assert.match(applyToReview.expectedTracePolicy, /common calls only.*Insert the selected attachmentBranches expectedCalls/s);
  assert.match(applyToReview.turns[6].content, /completed application shown is accurate/);
  assert.ok(applyToReview.turns.slice(0, 7).every((turn) => !(turn.expected || []).includes('trackly_certify_review_ready')));
  assert.match(applyToReview.turns[7].content, /Refetch durable state.*before Submit/s);
  assert.deepEqual(
    applyToReview.expectedResultShape,
    [
      'executionId',
      'batchId',
      'memberIds',
      'document.filename',
      'document.sha256',
      'visibleFilenameConfirmation',
      'durableReviewReady',
      'manualSubmitRequired',
    ],
  );
  assert.deepEqual(
    fixtures.positive.find((item) => item.id === 'job-brief').expectedResultShape,
    ['jobId', 'companyName', 'companySignal.openRoleCount', 'companySignal.postedLast7d'],
  );
  assert.deepEqual(
    fixtures.positive.find((item) => item.id === 'search-recent-product').expectedResultShape,
    ['jobs[].id', 'jobs[].title', 'jobs[].companyName', 'jobs[].location', 'jobs[].jobUrl'],
  );
  assert.deepEqual(
    fixtures.positive.find((item) => item.id === 'resume-apply').expected,
    [
      'trackly_get_apply_readiness',
      'trackly_start_or_resume_apply',
      'trackly_get_apply_work',
      'trackly_get_job',
      'trackly_get_apply_work',
    ],
  );
  assert.ok(fixtures.negative.some((item) => item.id === 'no-autosubmit'));
  assert.ok(fixtures.negative.some((item) => item.id === 'no-referral-intelligence'));
  assert.ok(fixtures.negative.some((item) => item.id === 'no-fabricated-answer'));
  assert.deepEqual(
    fixtures.positive.find((item) => item.id === 'reconcile-manual-submission').expected,
    ['trackly_get_apply_work', 'trackly_reconcile_manual_submission', 'trackly_get_apply_work'],
  );
});

test('OpenAI Platform draft and public submission remain explicit release gates', () => {
  const gates = read('plugins/trackly/RELEASE-GATES.md');
  const provenance = json('plugins/trackly/assets/brand-source.json');
  assert.match(gates, /Create a new \*\*With MCP\*\* draft at `https:\/\/platform\.openai\.com\/plugins`/);
  assert.match(gates, /Submit the production MCP from scratch through the portal/);
  assert.match(gates, /Do not invent, pre-allocate, or package a ChatGPT developer-mode app ID/);
  assert.match(gates, /\.app\.json.*remain absent/);
  assert.match(gates, /HTTP 200 response from `https:\/\/usetrackly\.app\/plugins\/trackly`/);
  assert.match(gates, /approved PNG/);
  assert.ok(
    gates.includes(`SHA-256 \`${provenance.visualApproval.approvedPackagedSha256}\``),
    'release gates must cite the exact approved packaged logo digest from brand provenance',
  );
  assert.match(gates, /Kevin must approve.*immediately before selecting \*\*Submit for Review\*\*/);
  assert.match(gates, /ask Kevin again immediately before selecting \*\*Publish\*\*/);
  assert.match(gates, /portal accepts exactly five positive cases/);
  assert.match(gates, /shortDescription[\s\S]*30 characters/i);
  assert.match(gates, /Support URL/);
  assert.match(gates, /npm run test:plugin-submission/);
  assert.match(gates, /issuer[\s\S]*authorization_servers/);
  assert.match(gates, /server\/discover[\s\S]*-32601/);
  assert.match(gates, /MCP_AUTH_DOMAIN/);
  assert.match(gates, /reviewer-facing briefs/);
  assert.match(gates, /only one MCP version in review/);
  assert.match(gates, /production-ready and free/);
  assert.match(gates, /Custom UI, CSP, and screenshots/);
  assert.match(gates, /workspace-domain restrictions disabled/);
  assert.match(gates, /readOnlyHint/);
  assert.match(gates, /demo covering Trackly's main use cases on ChatGPT web, iOS, and Android/);
});

test('plugin README directs maintainers to the current portal without a developer-mode app binding', () => {
  const readme = read('plugins/trackly/README.md');
  assert.match(readme, /OpenAI Platform plugin portal/);
  assert.match(readme, /https:\/\/platform\.openai\.com\/plugins/);
  assert.match(readme, /\.app\.json` remains intentionally absent/);
  assert.doesNotMatch(readme, /registers? the production MCP server in ChatGPT developer mode/i);
});

