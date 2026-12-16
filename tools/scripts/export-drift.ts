import { main } from './export-drift-report.ts';
process.exitCode = await main(process.argv.slice(2), process.cwd());
