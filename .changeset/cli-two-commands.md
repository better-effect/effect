---
'@better-effect/cli': minor
---

The public commands are upgrade and check.

Removed commands: bench and report.

Removed flags: --deps-from, --import-style, --semantics, --no-install, --gate, --allow-node-mismatch, --explain, --write-config, --polish, and check --strict.

Removed exports: runBenchCommand, parseBenchArgs, BenchOptions, ParsedBenchArgs, ExitCode.GATE, HarnessOptions.gate, and UpgradeOptions.gate.

Exit code 5 is removed. HarnessResult.exitCode is 0 or 4.
