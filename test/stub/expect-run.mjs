// Checks what the stub server saw after one use of the Action.
//
//   node test/stub/expect-run.mjs <state-dir>
//
// Read from the environment (never from the command line, so a test value
// with quotes or $(...) reaches this script untouched):
//
//   EXPECT_RUNS          sessions the stub must have logged so far (required):
//                        a number, or +N for N more than at the last check
//   EXPECT_AUTHOR        diagram.json "author" of the project that arrived
//   EXPECT_PROJECT_NAME  the project directory's name as the CLI sent it
//   EXPECT_TEXT          the last wait-serial text (the expect_text input)
//   EXPECT_FAIL_TEXT     the fail_text option
//   EXPECT_WAIT_SERIAL   every wait-serial text in order, as a JSON array
//   EXPECT_SOURCE        options.source (default: action)
//   EXPECT_CLI_VERSION   the version in the CLI's hello (a leading v is ignored)
//   EXPECT_OUTCOME       passed (default), failed, or none: the Action
//                        stopped before any run, so EXPECT_RUNS is the count
//                        from before it and every output must be empty
//   OUTPUT_STATUS        the Action's `status` output, compared to the outcome
//   OUTPUT_RUN_ID        the Action's `run_id` output: this run's id, never a
//                        previous run's
//
// Always checked: the trap port was never reached, no plain HTTP request
// reached the stub, and no marker file (pwned, PRELOAD-RAN, TAMPERED-RAN,
// SIBLING-RAN) exists under GITHUB_WORKSPACE or RUNNER_TEMP.

import fs from 'node:fs';
import path from 'node:path';

const stateDir = process.argv[2];
const env = process.env;
const failures = [];
const notes = [];

function readLines(file) {
  try {
    return fs
      .readFileSync(path.join(stateDir, file), 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function check(what, actual, expected) {
  if (expected === undefined) return;
  if (actual === expected) notes.push(`ok   ${what} = ${JSON.stringify(actual)}`);
  else failures.push(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// The count at the last check, so that a case skipped on one system does
// not shift the numbers of the cases after it.
const checkedFile = path.join(stateDir, 'checked-runs');
let before = 0;
try {
  before = Number(fs.readFileSync(checkedFile, 'utf8').trim()) || 0;
} catch {
  // first check
}
const rawWant = String(env.EXPECT_RUNS ?? '');
const want = rawWant.startsWith('+') ? before + Number(rawWant.slice(1)) : Number(rawWant);
if (!/^\+?\d+$/.test(rawWant) || !Number.isInteger(want) || want < 0) {
  process.stderr.write('EXPECT_RUNS must be a number or +N\n');
  process.exit(2);
}

// The stub writes a session down when it sends run.end or when the socket
// closes, which can land a moment after the CLI has exited.
let runs = readLines('runs.jsonl');
for (let i = 0; i < 50 && runs.length < want; i++) {
  await new Promise((r) => setTimeout(r, 200));
  runs = readLines('runs.jsonl');
}
const outcome = env.EXPECT_OUTCOME ?? 'passed';
if (outcome === 'none') {
  // Give a session that should not exist the same time to show up.
  await new Promise((r) => setTimeout(r, 1000));
  runs = readLines('runs.jsonl');
}
check('sessions logged by the stub', runs.length, want);
// What the stub really logged, so one failed case does not shift the next.
fs.writeFileSync(checkedFile, `${runs.length}\n`);
const run = outcome !== 'none' && runs.length >= want ? runs[want - 1] : null;

if (run) {
  check('source', run.source, env.EXPECT_SOURCE ?? 'action');
  check('bearer', run.bearer, 'vlxci-shaped');
  check('outcome', run.outcome, outcome);
  check('author', run.author, env.EXPECT_AUTHOR);
  check('project_name', run.project_name, env.EXPECT_PROJECT_NAME);
  if (env.EXPECT_TEXT !== undefined) check('expect_text', run.wait_serial.at(-1), env.EXPECT_TEXT);
  if (env.EXPECT_FAIL_TEXT !== undefined) check('fail_text', run.fail_text, env.EXPECT_FAIL_TEXT);
  if (env.EXPECT_WAIT_SERIAL !== undefined) check('wait-serial steps', JSON.stringify(run.wait_serial), JSON.stringify(JSON.parse(env.EXPECT_WAIT_SERIAL)));
  check('cli_version', run.hello?.cli_version, env.EXPECT_CLI_VERSION?.replace(/^v/, ''));
  check('firmware blob intact', run.blobs.length > 0 && run.blobs.every((b) => b.sha_ok), true);
}
if (env.OUTPUT_STATUS !== undefined) check('status output', env.OUTPUT_STATUS, outcome === 'none' ? '' : outcome);
if (env.OUTPUT_RUN_ID !== undefined) check('run_id output', env.OUTPUT_RUN_ID, outcome === 'none' ? '' : `r_stub_${want}`);

const trap = readLines('trap.jsonl');
check('connections to the trap port', trap.length, 0);
for (const t of trap) if (t.first_line) failures.push(`trap port received: ${t.first_line}`);
const stray = readLines('http.jsonl');
check('plain HTTP requests to the stub', stray.length, 0);

const MARKERS = new Set(['pwned', 'PRELOAD-RAN', 'TAMPERED-RAN', 'SIBLING-RAN']);
function findMarkers(root, depth, found) {
  if (depth < 0) return;
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = path.join(root, e.name);
    if (MARKERS.has(e.name)) found.push(p);
    if (e.isDirectory() && !e.isSymbolicLink() && e.name !== '.git' && e.name !== 'node_modules') findMarkers(p, depth - 1, found);
  }
}
const found = [];
for (const root of [env.GITHUB_WORKSPACE, env.RUNNER_TEMP]) if (root) findMarkers(root, 6, found);
check('marker files', found.join(', '), '');

for (const n of notes) process.stdout.write(`${n}\n`);
if (failures.length) {
  for (const f of failures) process.stdout.write(`FAIL ${f}\n`);
  if (env.GITHUB_ACTIONS === 'true') process.stdout.write(`::error title=Action self-test::${failures.join('; ').replace(/[\r\n%]/g, ' ')}\n`);
  process.exit(1);
}
process.stdout.write(`all ${notes.length} checks passed\n`);
