// Workflow-contract test for where trackly-cli's jobs run. The repository is
// public, so every job runs on GitHub's hosted runners and no self-hosted or
// RunsOn label may appear in any workflow. The pull-request test toggle is the
// repo variable PR_TESTS: unset or "off" skips the test steps on pull requests
// only; the job itself still reports, so a required check never waits.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");

const WORKFLOW_DIR = path.join(__dirname, "..", ".github", "workflows");
const workflowFiles = fs.readdirSync(WORKFLOW_DIR).filter((f) => f.endsWith(".yml"));
const readWorkflow = (name) => fs.readFileSync(path.join(WORKFLOW_DIR, name), "utf8");

const FORBIDDEN_RUNNER = /runs-on=|self-hosted|trackly-(fallback|autopilot|ci)|CI_RUNNER_LINUX/;
const TOGGLE_ON = "github.event_name != 'pull_request' || (vars.PR_TESTS != '' && vars.PR_TESTS != 'off')";

test("no workflow names a self-hosted, RunsOn or CI_RUNNER_LINUX runner, and every job runs on GitHub-hosted Linux", () => {
  for (const file of workflowFiles) {
    const text = readWorkflow(file);
    assert.doesNotMatch(text, FORBIDDEN_RUNNER, `${file} must not name a self-hosted or RunsOn runner`);
    const parsed = YAML.parse(text);
    for (const [name, job] of Object.entries(parsed.jobs ?? {})) {
      if (job.uses) continue; // called workflow, no runner of its own
      assert.equal(job["runs-on"], "ubuntu-latest", `${file} job ${name} must run on ubuntu-latest`);
    }
  }
});

test("the test job still reports when PR_TESTS is unset: only its test steps carry the toggle", () => {
  const ci = YAML.parse(readWorkflow("ci.yml"));
  const job = ci.jobs.test;
  assert.equal(job.if, undefined, "the job must not be skipped by an if: or required checks wait");
  assert.ok(!JSON.stringify(ci.on).includes("PR_TESTS"), "the toggle must not sit on the on: trigger");

  const gated = [
    "npm run test:contract-fixture",
    "npm run test:plugin-submission",
    "npm test",
    "npm pack --dry-run",
  ];
  for (const command of gated) {
    const step = job.steps.find((s) => s.run === command || (s.run ?? "").trim() === command);
    assert.ok(step, `step running "${command}" must exist`);
    assert.equal(step.if, TOGGLE_ON, `"${command}" must run on pull requests only when PR_TESTS is set`);
  }

  const ungated = job.steps.filter((s) => !gated.includes((s.run ?? "").trim()) && s.name !== "Notify Slack on failure");
  for (const step of ungated) {
    assert.equal(step.if, undefined, `step "${step.name ?? step.run}" must still run on every pull request`);
  }
});

test("the credentialed jobs keep their fork gate", () => {
  const credentialed = {
    "claude-code-review.yml": ["claude-review"],
    "claude-provider-diagnostic.yml": ["model-status", "provider-status"],
  };
  for (const [file, names] of Object.entries(credentialed)) {
    const { jobs } = YAML.parse(readWorkflow(file));
    if (file === "claude-provider-diagnostic.yml") assert.deepEqual(Object.keys(jobs).sort(), names, `${file}: gate every job`);
    for (const name of names) {
      assert.ok(jobs[name].if?.includes("github.event.pull_request.head.repo.full_name == github.repository"), `${file} job ${name}`);
    }
  }
});
