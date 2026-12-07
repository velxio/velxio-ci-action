# Changelog

## v1.1.0 (not tagged yet)

- Inputs reach the Action's script only through the environment. A quote or
  a `$(...)` in `expect_text` (or in any input) now reaches velxio-cli as
  text. In v1.0.1 an apostrophe made the step a bash syntax error, and a
  `$(...)` ran on the runner with the token in the environment.
- velxio-cli runs from an empty directory under `RUNNER_TEMP` and is given
  the project as its argument. velxio-cli 0.2.2 and earlier load `.env`,
  `.env.local`, `.env.development` and `bunfig.toml` from the directory they
  start in, so a checkout could send the run elsewhere through a proxy or run
  its own code inside the CLI. Relative inputs (`scenario`,
  `serial_log_file`, `diagram_file`, `elf`, `firmware`, `screenshot_file`)
  still resolve against the project directory.
- `path` is relative to the workspace: `/`, `.` and an empty value all mean
  the workspace itself (in v1.0.1, `/` was the runner's filesystem root). A
  path that leaves the workspace is refused.
- `cli_version` accepts a version without its `v` (`0.2.2`, which was a 404
  in v1.0.1). `latest` is found through the redirect of the releases page,
  not the anonymous GitHub API (60 calls an hour per address, shared by
  hosted runners); the API, with the job's token, is only the fallback.
- The binary is checked against the release's `SHA256SUMS` on every run, a
  cache hit included. A cached binary that does not match is never run and
  is replaced by a fresh, checked download.
- Runs are recorded as coming from the Action (`VELXIO_CLI_SOURCE=action`),
  not from a terminal.
- The outputs come from this run's own summary file. A CLI that stops before
  writing one (a malformed token, for example) leaves them empty; v1.0.1
  could repeat an earlier run's outputs within the same job.
- On Windows, an input that looks like a path (`/ready`) reaches velxio-cli
  unchanged instead of being rewritten by Git Bash.
- A self-test on Linux, macOS and Windows against a stub server
  (`.github/workflows/selftest.yml`, `test/`).

## v1.0.1 (2026-09-21)

- Step outputs are written when the run fails, not only when it passes.

## v1.0.0 (2026-09-17)

- First release: a composite action that installs velxio-cli and runs the
  project.
- Installs the bare binary instead of unzipping the release.
