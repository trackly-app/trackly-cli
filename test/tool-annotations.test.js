'use strict';

// Side-effect hints (trackly-cli #159): every tool a client lists says whether it can change
// anything. The expected values follow what each handler and its endpoint do, not the tool name.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../mcp/server');
const { TOOL_ANNOTATIONS } = require('../mcp/tool-annotations');
const { configureMcpAnalytics, shutdownMcpAnalytics } = require('../mcp/analytics');

const READ_ONLY = [
  'trackly_search_jobs', 'trackly_search_companies', 'trackly_list_companies', 'trackly_get_stats',
  'trackly_get_preferences', 'trackly_get_job_brief', 'trackly_contacts_at_company',
  'trackly_get_company_workspace', 'trackly_list_tracker_applications', 'trackly_auto_apply_status',
  'trackly_get_application_profile', 'trackly_get_profile_onboarding', 'trackly_lint_application_text',
  'trackly_get_apply_queue', 'trackly_list_apply_access_deferments', 'trackly_get_apply_protocol',
  'trackly_get_active_apply_execution', 'trackly_get_apply_execution',
  'trackly_list_recoverable_apply_executions', 'trackly_list_apply_review_handoffs',
  'trackly_get_apply_batch', 'trackly_get_apply_evidence',
  'trackly_validate_apply_resume_upload', 'trackly_validate_apply_tab_keep_set',
];

const DESTRUCTIVE = [
  'trackly_update_experience_limits', 'trackly_unfavorite_companies', 'trackly_update_application_profile',
  'trackly_retract_tracker_event', 'trackly_auto_apply', 'trackly_stop_apply_execution', 'trackly_cancel_apply_batch',
  // Replaces the job's current status, removes a saved deferment, and deletes expired resume copies.
  'trackly_update_status', 'trackly_clear_apply_access_deferment', 'trackly_prepare_resume',
  // An outcome ends the run.
  'trackly_record_application_outcome', 'trackly_record_application_outcomes',
  // Removes write permission from the confirmed resume copy.
  'trackly_verify_prepared_resume',
];

// Writers for which repeating the same call adds nothing.
const IDEMPOTENT = [
  'trackly_get_job', 'trackly_create_tracker_application', 'trackly_update_tracker_stage',
  'trackly_add_tracker_note', 'trackly_retract_tracker_event', 'trackly_favorite_companies',
  'trackly_unfavorite_companies', 'trackly_start_apply_execution', 'trackly_recover_exact_apply_members',
  'trackly_claim_apply_review_handoff', 'trackly_resume_parked_apply_member',
  'trackly_approve_apply_execution_resume', 'trackly_advance_apply_execution',
  'trackly_record_apply_execution_dispositions', 'trackly_stop_apply_execution',
  'trackly_defer_apply_access', 'trackly_clear_apply_access_deferment', 'trackly_create_apply_batch',
  'trackly_cancel_apply_batch', 'trackly_get_active_apply_batch', 'trackly_approve_apply_batch_resume',
  'trackly_bind_apply_surface', 'trackly_record_apply_surface_evidence',
  'trackly_record_apply_submission_evidence', 'trackly_certify_apply_batch_truth',
  'trackly_record_application_outcomes', 'trackly_verify_prepared_resume',
];

// Named like reads or checks, but each can write or is marked as a writer out of caution.
const READ_NAMED_WRITERS = [
  'trackly_get_job', 'trackly_ask', 'trackly_get_active_apply_batch', 'trackly_get_apply_execution_snapshot',
  'trackly_prepare_resume', 'trackly_verify_prepared_resume', 'trackly_diagnose_local_path', 'get_more_tools',
];

async function listedTools(t, { analytics = false } = {}) {
  const server = createServer();
  if (analytics) {
    const configured = configureMcpAnalytics(server, {
      env: {},
      loadSdk: () => require('@posthog/mcp'),
      createRelay: () => ({ capture() {}, flush: async () => {}, _shutdown: async () => {} }),
    });
    assert.equal(configured?.enabled, true, 'analytics instrumentation must start');
  }
  const client = new Client({ name: 'tool-annotations-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  t.after(async () => {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
    await shutdownMcpAnalytics(server).catch(() => {});
  });
  return (await client.listTools()).tools;
}

for (const analytics of [false, true]) {
  test(`every listed tool states its side effects (analytics ${analytics ? 'on' : 'off'})`, async (t) => {
    const tools = await listedTools(t, { analytics });
    const missing = tools.filter(({ annotations }) => typeof annotations?.readOnlyHint !== 'boolean').map(({ name }) => name);
    assert.deepEqual(missing, [], `${missing.length} of ${tools.length} tools lack readOnlyHint`);
    for (const { name, annotations } of tools) {
      assert.equal(typeof annotations.openWorldHint, 'boolean', `${name} openWorldHint`);
      // The MCP defaults for a writer are destructive and not idempotent, so writers say both.
      if (annotations.readOnlyHint) continue;
      assert.equal(typeof annotations.destructiveHint, 'boolean', `${name} destructiveHint`);
      assert.equal(typeof annotations.idempotentHint, 'boolean', `${name} idempotentHint`);
    }
  });
}

test('the read-only, destructive and open-world sets are exact', async (t) => {
  const tools = await listedTools(t);
  const names = (filter) => tools.filter(({ annotations }) => filter(annotations)).map(({ name }) => name).sort();
  assert.deepEqual(names((hints) => hints.readOnlyHint === true), [...READ_ONLY].sort());
  assert.deepEqual(names((hints) => hints.destructiveHint === true), [...DESTRUCTIVE].sort());
  assert.deepEqual(names((hints) => hints.idempotentHint === true), [...IDEMPOTENT].sort());
  // Reading a job can fetch the employer's public listing page when no usable description is stored.
  assert.deepEqual(names((hints) => hints.openWorldHint === true), ['trackly_get_job']);
  for (const name of READ_NAMED_WRITERS) {
    assert.equal(tools.find((tool) => tool.name === name)?.annotations?.readOnlyHint, false, name);
  }
});

test('the hint registry names only registered tools', async (t) => {
  const listed = new Set((await listedTools(t)).map(({ name }) => name));
  assert.deepEqual(Object.keys(TOOL_ANNOTATIONS).filter((name) => !listed.has(name)), []);
});
