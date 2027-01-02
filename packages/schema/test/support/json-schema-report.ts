import { ok } from 'node:assert/strict';
import { isRecord } from '@better-effect/kernel/guards';
import type { ExpectedStrict, Family, Sample, Target } from './json-schema-cases.ts';

export interface ReportRow {
  readonly family: Family;
  readonly id: string;
  readonly target: Target;
  readonly built: boolean;
  readonly document?: unknown;
  readonly strict: ExpectedStrict;
  readonly samples: readonly {
    readonly value: unknown;
    readonly valid: boolean;
    readonly matches: boolean;
  }[];
  readonly compileErrors?: readonly string[];
}

export interface SharedRow {
  readonly family: Family;
  readonly works: boolean;
  readonly document?: unknown;
}

export interface Report {
  readonly rows: readonly ReportRow[];
  readonly shared: readonly SharedRow[];
  readonly bareErrors: readonly { readonly name: string; readonly message: string }[];
}

function isFamily(value: unknown): value is Family {
  return value === 'zod' || value === 'zod-mini' || value === 'valibot';
}

function isTarget(value: unknown): value is Target {
  return value === 'draft-2020-12' || value === 'draft-07';
}

function isStrict(value: unknown): value is ExpectedStrict {
  return (
    isRecord(value) &&
    (value['kind'] === 'same' ||
      ((value['kind'] === 'throws' || value['kind'] === 'build-error') &&
        typeof value['message'] === 'string'))
  );
}

function isSample(
  value: unknown,
): value is Sample & { readonly valid: boolean; readonly matches: boolean } {
  return (
    isRecord(value) && typeof value['valid'] === 'boolean' && typeof value['matches'] === 'boolean'
  );
}

function isShared(value: unknown): value is SharedRow {
  return isRecord(value) && isFamily(value['family']) && typeof value['works'] === 'boolean';
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isOptionalStringArray(value: unknown): boolean {
  return value === undefined || isStringArray(value);
}

function isRow(value: unknown): value is ReportRow {
  if (
    !isRecord(value) ||
    !isFamily(value['family']) ||
    typeof value['id'] !== 'string' ||
    !isTarget(value['target']) ||
    typeof value['built'] !== 'boolean' ||
    !isStrict(value['strict'])
  )
    return false;
  const samples = value['samples'];
  return (
    Array.isArray(samples) &&
    samples.every(isSample) &&
    isOptionalStringArray(value['compileErrors'])
  );
}

function isBareError(value: unknown): value is { readonly name: string; readonly message: string } {
  return (
    isRecord(value) && typeof value['name'] === 'string' && typeof value['message'] === 'string'
  );
}

function isReport(value: unknown): value is Report {
  return (
    isRecord(value) &&
    Array.isArray(value['rows']) &&
    value['rows'].every(isRow) &&
    Array.isArray(value['shared']) &&
    value['shared'].every(isShared) &&
    Array.isArray(value['bareErrors']) &&
    value['bareErrors'].every(isBareError)
  );
}

export function readReport(text: string): Report {
  const parsed: unknown = JSON.parse(text);
  ok(isReport(parsed), `not a JSON Schema report: ${text}`);
  return parsed;
}
