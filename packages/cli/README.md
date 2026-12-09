# cli

Migrate Effect code, then verify the migrated tree.

## Usage

```text
Usage: better-effect <command> [options]

Commands:
  upgrade   migrate Effect code to better-effect
              [--only <glob>] [--no-bench] [--report-dir <dir>]
  check     verify a migrated tree
              [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]

Options:
  --help    show this text
```

The upgrade command migrates Effect code and writes a migration report.

The check command verifies a migrated tree.
