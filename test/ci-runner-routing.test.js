// Workflow-contract test for the quota-fallback runner routing (PR #119).
// The fork gate below is the security boundary that keeps stranger fork-PR
// code off the persistent AWS bridge runners (trackly-cli is public); this
// test exists so a future workflow edit cannot silently weaken or drop it.
// Mirrors close-ai src/__tests__/ci-runner-boundary.test.ts and TracklyWeb
// src/lib/analytics/deploy-env.test.ts.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const workflows = (name) =>
  fs.readFileSync(
    path.join(__dirname, "..", ".github", "workflows", name),
    "utf8",
  );

const FORK_GATE =
  "github.event.pull_request.head.repo.full_name == github.repository";
// ci.yml / docs-drift.yml also run on push-to-main (trusted), so they route
// non-PR events to the bridge too; claude-code-review.yml is PR-only.
const ROUTED_WITH_PUSH =
  `runs-on: \${{ (github.event_name != 'pull_request' || ${FORK_GATE}) && vars.CI_RUNNER_LINUX || 'ubuntu-latest' }}`;
const RUNSON = "runs-on=trackly-fallback/runner=2cpu-linux-x64";

test("PR-facing Linux jobs use the fork-gated quota-fallback routing", () => {
  const expected = {
    "ci.yml": ROUTED_WITH_PUSH,
    "docs-drift.yml": ROUTED_WITH_PUSH,
  };
  for (const [file, routed] of Object.entries(expected)) {
    const text = workflows(file);
    assert.ok(text.includes(routed), `${file} must contain the exact gated runs-on expression`);
    assert.ok(!/runs-on:.*(?:self-hosted|trackly-ci)/.test(text), `${file} must not hardcode a self-hosted label`);
  }
});

test("credentialed review uses RunsOn after checking the PR repository", () => {
  const jobs = require("yaml").parse(workflows("claude-code-review.yml")).jobs;
  assert.equal(jobs["claude-review"]["runs-on"], RUNSON);
  assert.ok(jobs["claude-review"].if.includes(FORK_GATE));
});

test("credential-bearing release workflows never route to shared runners", () => {
  for (const file of ["publish.yml", "auto-release.yml", "publish-mcp-registry.yml"]) {
    const text = workflows(file);
    assert.ok(!text.includes("vars.CI_RUNNER_LINUX"), `${file} must not use CI_RUNNER_LINUX (holds npm/release credentials)`);
  }
});

// Explicit exception: credential diagnostics retain raw SDK execution records
// only in a fresh per-job runner's temporary directory.
const HOSTED_DIAGNOSTIC_EXCEPTIONS = {
  "claude-provider-diagnostic.yml": ["provider-status", "model-status"],
};
test("credential diagnostic jobs stay on ephemeral RunsOn runners", () => {
  const YAML = require("yaml");
  for (const [file, jobs] of Object.entries(HOSTED_DIAGNOSTIC_EXCEPTIONS)) {
    const text = workflows(file);
    const parsed = YAML.parse(text);
    assert.deepEqual(Object.keys(parsed.jobs).sort(), [...jobs].sort());
    assert.ok(!text.includes("vars.CI_RUNNER_LINUX"));
    for (const name of jobs) {
      assert.equal(parsed.jobs[name]["runs-on"], RUNSON);
      assert.ok(parsed.jobs[name].if.includes(FORK_GATE));
    }
  }
});
