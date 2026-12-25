import { unreachable } from '@better-effect/core';
import type { UpgradeRecord } from '../../src/upgrade.ts';
import type { FakeWorld } from './fake-ports.ts';
import { CWD } from './upgrade-fakes.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function fieldOf(value: unknown, key: string): unknown {
  return isRecord(value) ? Reflect.get(value, key) : undefined;
}

function isUpgradeRecord(value: unknown): value is UpgradeRecord {
  return isRecord(value) && typeof value['exitCode'] === 'number' && Array.isArray(value['stages']);
}

function isReportView(value: unknown): value is ReportView {
  return (
    isRecord(value) &&
    Array.isArray(value['problems']) &&
    isRecord(value['summary']) &&
    Array.isArray(value['files'])
  );
}

export function readReport(text: string): ReportView {
  const parsed: unknown = JSON.parse(text);
  return isReportView(parsed) ? parsed : unreachable('report.json is not a migration report');
}

export function worldJSON(w: FakeWorld, relative: string): unknown {
  const parsed: unknown = JSON.parse(w.files.get(`${CWD}/${relative}`) ?? '{}');
  return parsed;
}

export function dependenciesOf(manifest: unknown): Readonly<Record<string, unknown>> {
  const dependencies = fieldOf(manifest, 'dependencies');
  return isRecord(dependencies) ? dependencies : {};
}

export function removedNamesOf(report: unknown): readonly unknown[] {
  const removed = fieldOf(fieldOf(report, 'dependencies'), 'removed');
  return Array.isArray(removed)
    ? removed.map((entry) => fieldOf(entry, 'name'))
    : unreachable('report.dependencies.removed is not a list');
}

export function countOf(value: unknown, key: string): number {
  const count = fieldOf(value, key);
  return typeof count === 'number' ? count : 0;
}

export function record(w: FakeWorld, dir = 'be-migration'): UpgradeRecord {
  const text = w.files.get(`${CWD}/${dir}/upgrade.json`);
  if (text === undefined) return unreachable('no upgrade.json written');
  const parsed: unknown = JSON.parse(text);
  return isUpgradeRecord(parsed) ? parsed : unreachable('upgrade.json is not an upgrade record');
}

interface ReportView {
  problems: string[];
  summary: { byGroup: Record<string, number>; byTarget: Record<string, number> };
  files: {
    sites: {
      group: string;
      outcome: string;
      confidence: string;
      row: { id: string };
      to: { kind: string; module?: string };
    }[];
  }[];
}

export function reportOf(w: FakeWorld): ReportView {
  return readReport(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}');
}
