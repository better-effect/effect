# Toolchain (pinned)

pnpm 12.6.0 · Node 24 or newer · TypeScript 7.0.2 (the typecheck gate, package typescript-7) · TypeScript 5.9.3 (the compiler API: typescript-eslint, Nx, rslib, cli, tools) · nx 24.0.6 with @nx/js · @rslib/core 1.0.7 · @rstest/core 0.12.6 · oxlint 1.95 or newer · oxfmt 0.77 · @rslint/core 0.10.x · eslint 10 · typescript-eslint 8.74 · @oxlint/plugins.

## The shell

- The machine is macOS, and the shell is zsh with the BSD tools. There is no `timeout` command. `sed -i` needs an empty suffix: `sed -i '' <script> <file>`.
- The session tool can block a foreground `sleep`. Start the long command in the background and wait for its notification.
