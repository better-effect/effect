# Toolchain (pinned)

pnpm 12.6.0 · Node 24 or newer · TypeScript 7.0.2 (the typecheck gate, package typescript-7) · TypeScript 5.9.3 (the compiler API: typescript-eslint, Nx, rslib, cli, tools) · nx 24.0.6 with @nx/js · @rslib/core 1.0.7 · @rstest/core 0.12.6 · oxlint 1.95 or newer · oxfmt 0.77 · @rslint/core 0.10.x · eslint 10 · typescript-eslint 8.74 · @oxlint/plugins.

## The shell

- The machine is macOS, and the shell is zsh with the BSD tools. There is no `timeout` command. zsh reads `?`, `*` and `[` in a word without quotes as a file pattern, and stops with `no matches found`: put quotes around each URL with a query and each `--jq` filter (#318, 13 Dec). `sed -i` needs an empty suffix: `sed -i '' <script> <file>`.
- zsh ties some lower-case names to its own state: `path` is the array of `PATH`, and `status` is read-only. Do not use them as names of your own variables, also not as a loop variable. A loop `for path in …` changed `PATH`, and the next commands were not found (#318, #3165, 14 Dec). Use a name such as `file_path`.
- The session tool can block a foreground `sleep`. Start the long command in the background and wait for its notification.
