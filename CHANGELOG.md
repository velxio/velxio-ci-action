# Changelog

## v1.1.0 (not tagged yet)

- Inputs reach the Action's script only through the environment. A quote or
  a `$(...)` in `expect_text` (or in any input) now reaches velxio-cli as
  text. In v1.0.1 an apostrophe made the step a bash syntax error, and a
  `$(...)` ran on the runner with the token in the environment.
- velxio-cli runs from an empty directory under `RUNNER_TEMP` and is given
  the project as its argument. velxio-cli 0.2.2 and earlier load `.env`,
  `.env.local`, `.env.development` and `bunfig.toml` from the directory they
  start in, so a checkout's `bunfig.toml` could preload its own code into
  the CLI, where the token is in the environment, and its `.env` files
  reached the CLI's environment. Relative inputs (`scenario`,
  `serial_log_file`, `diagram_file`, `elf`, `firmware`, `screenshot_file`)
  still resolve against the project directory.
- `path` is relative to the workspace: `/`, `.` and an empty value all mean
  the workspace itself (in v1.0.1, `/` was the runner's filesystem root). An
  absolute path inside the workspace (`${{ github.workspace }}/firmware`)
  works as in v1.0.1. A path that leaves the workspace is refused: one with
  a `..` in it, an absolute path elsewhere under the runner's work
  directory, and on Windows any drive path outside the workspace (v1.0.1
  ran those).
- `cli_version` accepts a version without its `v` (`0.2.2`, which was a 404
  in v1.0.1). `latest` is found through the redirect of the releases page,
  not the anonymous GitHub API (60 calls an hour per address, shared by
  hosted runners); the API is only the fallback. It gets the job's token
  only when the job runs on github.com: from GitHub Enterprise Server or
  ghe.com the token stays with its own server and the fallback is
  anonymous.
- The binary is checked against the release's `SHA256SUMS` on every run, a
  cache hit included. A cached binary that does not match is never run and
  is replaced by a fresh, checked download. What runs is a checked copy in
  a directory of its own under `RUNNER_TEMP`, and that directory, not the
  tool cache, is what goes on `PATH`: nothing else restored with the cache
  (a `mktemp` or a `sed` beside the binary, a DLL next to the `.exe`) runs.
  In v1.0.1 the cache directory went on `PATH` unchecked.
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
