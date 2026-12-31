import { settleSync } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { DEFAULT_GATE_REUSE, GATE_REUSE_KEYS, GATE_REUSE_UNITS } from '@better-effect/zf-model';
import type { GateReuseConfig, GateReuseKey } from '@better-effect/zf-model';

const KEY = 'gateReuse';

function isPattern(value: unknown): value is string {
  if (!isString(value) || value === '') return false;
  return settleSync(() => new RegExp(value, 'u')).kind === 'ok';
}

function keyIn(section: Record<string, unknown>, problems: string[]): GateReuseKey {
  if (!Object.hasOwn(section, 'key')) return DEFAULT_GATE_REUSE.key;
  const found = GATE_REUSE_KEYS.find((key) => key === section['key']);
  if (found === undefined) problems.push(`${KEY}.key`);
  return found ?? DEFAULT_GATE_REUSE.key;
}

function ignoresIn(
  section: Record<string, unknown>,
  problems: string[],
): GateReuseConfig['ignores'] {
  if (!Object.hasOwn(section, 'ignores')) return DEFAULT_GATE_REUSE.ignores;
  const listed = section['ignores'];
  if (!isRecord(listed)) {
    problems.push(`${KEY}.ignores`);
    return DEFAULT_GATE_REUSE.ignores;
  }
  const ignores: Record<string, readonly string[]> = {};
  for (const [unit, patterns] of Object.entries(listed)) {
    if (GATE_REUSE_UNITS.includes(unit) && isArray(patterns) && patterns.every(isPattern)) {
      ignores[unit] = patterns;
    } else problems.push(`${KEY}.ignores.${unit}`);
  }
  return ignores;
}

export function gateReuseIn(
  root: unknown,
  problems: string[],
): { readonly gateReuse?: GateReuseConfig } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) return {};
  const section = root[KEY];
  if (!isRecord(section)) {
    problems.push(KEY);
    return {};
  }
  return { gateReuse: { key: keyIn(section, problems), ignores: ignoresIn(section, problems) } };
}
