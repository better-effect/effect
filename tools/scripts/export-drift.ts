// Usage: node tools/scripts/export-drift.ts [--root <dir>] [--upstream <dir>] [--pin <commit>]
import { main } from './export-drift-report.ts';
process.exitCode = main(process.argv.slice(2), process.cwd());
