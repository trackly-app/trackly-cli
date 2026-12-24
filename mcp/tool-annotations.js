'use strict';

// Side-effect hints for the MCP tools (trackly-cli #159), by tool name. The McpServer subclass in
// tool-families.js applies them at registration, so the registration call sites keep the shape the
// contract verifiers parse. Hints written at a call site (Tracker, Trackly Apply (cloud)) win.
//
// The values describe what the handler and its endpoint do, not the tool name or HTTP method:
// - readOnlyHint is true only when a call changes nothing the user, a run or this computer keeps.
//   A tool that can write in some cases is not read-only, and a doubtful one is marked as a writer.
//   Setting up an empty record on first use does not count as a change.
// - destructiveHint is true when a write can delete, overwrite, revoke or end something.
// - idempotentHint is true only when repeating the same call adds nothing, for example because the
//   server replays its idempotency key.
// - openWorldHint is true only when a call reaches beyond Trackly's own API and this computer.

const READ_ONLY = Object.freeze({ readOnlyHint: true, openWorldHint: false });

function writes({ destructive = false, idempotent = false, openWorld = false } = {}) {
  return Object.freeze({
    readOnlyHint: false, destructiveHint: destructive, idempotentHint: idempotent, openWorldHint: openWorld,
  });
}

const WRITE = writes();
const REPEATABLE_WRITE = writes({ idempotent: true });
const DESTRUCTIVE_WRITE = writes({ destructive: true });
const REPEATABLE_DESTRUCTIVE_WRITE = writes({ destructive: true, idempotent: true });

const TOOL_ANNOTATIONS = Object.freeze({
  // Jobs
  trackly_search_jobs: READ_ONLY,
  // Opening an unscored job scores it and stores the score, and a missing description is fetched
  // from the employer's listing page and stored.
  trackly_get_job: writes({ idempotent: true, openWorld: true }),
  // Each call spends a model request, so it is marked as a writer out of caution.
  trackly_ask: WRITE,
  // Companies
  trackly_search_companies: READ_ONLY,
  trackly_list_companies: READ_ONLY,
  trackly_request_company: WRITE,
  trackly_favorite_companies: REPEATABLE_WRITE,
  trackly_unfavorite_companies: REPEATABLE_DESTRUCTIVE_WRITE,
  // Network
  trackly_get_job_brief: READ_ONLY,
  trackly_contacts_at_company: READ_ONLY,
  trackly_get_company_workspace: READ_ONLY,
  // Preferences
  trackly_get_preferences: READ_ONLY,
  trackly_update_experience_limits: DESTRUCTIVE_WRITE,
  // Profile
  trackly_get_application_profile: READ_ONLY,
  trackly_get_profile_onboarding: READ_ONLY,
  trackly_update_application_profile: DESTRUCTIVE_WRITE,
  trackly_lint_application_text: READ_ONLY,
  // Job status
  // Replaces the job's current status.
  trackly_update_status: DESTRUCTIVE_WRITE,
  trackly_get_stats: READ_ONLY,
  // Trackly Apply (local)
  trackly_get_apply_queue: READ_ONLY,
  trackly_list_apply_access_deferments: READ_ONLY,
  trackly_defer_apply_access: REPEATABLE_WRITE,
  trackly_clear_apply_access_deferment: REPEATABLE_DESTRUCTIVE_WRITE,
  trackly_stop_apply_execution: REPEATABLE_DESTRUCTIVE_WRITE,
  // Apply step
  trackly_get_apply_protocol: READ_ONLY,
  trackly_start_apply_execution: REPEATABLE_WRITE,
  trackly_get_active_apply_execution: READ_ONLY,
  trackly_get_apply_execution: READ_ONLY,
  // Marked as a writer out of caution: the endpoint is shared and not read-only for every caller.
  trackly_get_apply_execution_snapshot: WRITE,
  trackly_advance_apply_execution: REPEATABLE_WRITE,
  trackly_record_apply_execution_dispositions: REPEATABLE_WRITE,
  trackly_resume_parked_apply_member: REPEATABLE_WRITE,
  trackly_approve_apply_execution_resume: REPEATABLE_WRITE,
  trackly_list_recoverable_apply_executions: READ_ONLY,
  trackly_recover_exact_apply_members: REPEATABLE_WRITE,
  trackly_list_apply_review_handoffs: READ_ONLY,
  trackly_claim_apply_review_handoff: REPEATABLE_WRITE,
  trackly_create_apply_batch: REPEATABLE_WRITE,
  trackly_cancel_apply_batch: REPEATABLE_DESTRUCTIVE_WRITE,
  trackly_get_apply_batch: READ_ONLY,
  // Marks batches whose members are all finished as completed before it looks for an active one.
  trackly_get_active_apply_batch: REPEATABLE_WRITE,
  trackly_claim_apply_batch: WRITE,
  trackly_checkpoint_apply_batch: WRITE,
  trackly_bind_apply_surface: REPEATABLE_WRITE,
  trackly_record_apply_surface_evidence: REPEATABLE_WRITE,
  trackly_record_apply_submission_evidence: REPEATABLE_WRITE,
  trackly_approve_apply_batch_resume: REPEATABLE_WRITE,
  trackly_certify_apply_batch_truth: REPEATABLE_WRITE,
  trackly_start_apply_run: WRITE,
  trackly_get_apply_evidence: READ_ONLY,
  trackly_report_apply_observation: WRITE,
  trackly_report_apply_observations: WRITE,
  // An outcome ends the run. A repeated single call is not always deduplicated.
  trackly_record_application_outcome: DESTRUCTIVE_WRITE,
  trackly_record_application_outcomes: REPEATABLE_DESTRUCTIVE_WRITE,
  // Saves a new private copy of the resume and removes Trackly's own expired copies.
  trackly_prepare_resume: DESTRUCTIVE_WRITE,
  // Removes write permission from the confirmed copy on disk.
  trackly_verify_prepared_resume: REPEATABLE_DESTRUCTIVE_WRITE,
  // Creates and removes a probe file to test whether the folder is writable. A failed cleanup leaves
  // the file behind, so each repeat can add one.
  trackly_diagnose_local_path: WRITE,
  trackly_validate_apply_resume_upload: READ_ONLY,
  trackly_validate_apply_tab_keep_set: READ_ONLY,
  // Feedback: sends the missing-capability report to Trackly.
  get_more_tools: WRITE,
});

module.exports = { TOOL_ANNOTATIONS };
