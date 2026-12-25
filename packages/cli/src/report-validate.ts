import { CONFIDENCES, OUTCOMES } from './report-model.ts';
import type { MigrationReport } from './report-model.ts';

function sumOf(counts: Readonly<Record<string, number>>): number {
  return Object.values(counts).reduce((total, value) => total + value, 0);
}

export function validateReport(report: MigrationReport): readonly string[] {
  const faults: string[] = [];
  const sites = report.files.flatMap((file) => file.sites);
  for (const site of sites) {
    if (site.row.id === '') faults.push(`site ${site.id}: empty row id`);
    if (site.group === '') faults.push(`site ${site.id}: empty group`);
    if (!CONFIDENCES.includes(site.confidence)) faults.push(`site ${site.id}: bad confidence`);
    if (!OUTCOMES.includes(site.outcome)) faults.push(`site ${site.id}: bad outcome`);
  }
  const { summary } = report;
  const expected: readonly [string, number, number][] = [
    ['files', summary.files, report.files.length],
    ['sites', summary.sites, sites.length],
    ['byOutcome', sumOf(summary.byOutcome), sites.length],
    ['byConfidence', sumOf(summary.byConfidence), sites.length],
    ['byTarget', sumOf(summary.byTarget), sites.length],
    ['byGroup', sumOf(summary.byGroup), sites.length],
  ];
  for (const [name, actual, wanted] of expected) {
    if (actual !== wanted) {
      faults.push(`summary.${name} is ${String(actual)} but the report holds ${String(wanted)}`);
    }
  }
  return faults;
}
