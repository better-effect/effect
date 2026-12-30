export type GateReuseKey = 'inputs' | 'head' | 'off';

export interface GateReuseConfig {
  readonly key: GateReuseKey;
  readonly ignores: Readonly<Record<string, readonly string[]>>;
}

export const GATE_REUSE_KEYS: readonly GateReuseKey[] = Object.freeze(['inputs', 'head', 'off']);

export const GATE_REUSE_UNITS: readonly string[] = Object.freeze([
  'api-report',
  'clean-room',
  'lint-types-affected',
  'red-lint-types',
  'vocabulary',
]);

export const DEFAULT_GATE_REUSE: GateReuseConfig = Object.freeze({
  key: 'head',
  ignores: Object.freeze({}),
});
