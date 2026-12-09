export interface Attributes {
  readonly kind?: string;
  readonly severity?: 'error' | 'warn';
  readonly needs?: string;
  readonly fix?: string;
  readonly engine?: string;
  readonly status?: string;
  readonly presets?: readonly string[];
  readonly goal?: string;
}

export const ATTRIBUTES: Readonly<Record<string, Attributes>> = {
  'kernel-boundary': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
    goal: 'Raw catch, rejection handlers, the cancellation graph and host schedulers are used only in `@better-effect/kernel` (DL-191)',
  },
  'no-raw-throw': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
    goal: 'Only the kernel function `panic` throws; every other throw calls it (#2593)',
  },
  'no-foreign-fail': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    goal: "Only an op's own fail ends that op as a failure (DL-333)",
  },
  'no-weakmap-side-table': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
    goal: 'Data a module attaches to objects lives under a `Symbol.for` property, not in a module-level side table (DL-226)',
  },
  'no-throw-in-op': {
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
  'no-instant-network-retry': { needs: 'syntax-subset' },
  'name-your-ops': { severity: 'error' },
  'no-catch-all-in-op': { fix: 'suggestion' },
  'no-generic-error': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
  'no-comments': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
  },
  'core-mcwa-only': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
  },
  'no-top-level-await': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
  },
  'no-magic-option-values': {
    kind: 'enforce',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
  },
  'airlock-at-edges': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
  },
  'no-runtime-sniffing': {
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: [],
  },
  'no-wire-deps': {
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'fix',
    engine: 'L1',
    status: 'built',
    presets: ['migrate-from-effect'],
  },
  'race-semantics': {
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1',
    status: 'built',
    presets: ['migrate-from-effect'],
  },
  'unwrap-at-edges': {
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
  'no-underscore-tag': {
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
  'no-conflicting-dep-names': {
    severity: 'error',
    needs: 'types',
    fix: 'none',
    engine: 'L1+L3',
    status: 'backlog',
    presets: ['recommended', 'strict', 'migrate-from-effect', 'typed'],
  },
  'no-unused-deps': {
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'suggestion',
    engine: 'L1',
    status: 'built',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
  },
};

export const CK05_IDS: readonly string[] = [
  'no-generator-ops',
  'no-pipe-chains',
  'no-duration-string',
  'no-effect-data-shape',
];

export const RENAMES: ReadonlyArray<readonly [string, string]> = [
  ['no-raw-library-call', 'no-raw-throwing-call'],
  ['no-name-class-mismatch', 'no-tag-class-mismatch'],
  ['no-duplicate-error-name', 'unique-tag'],
  ['no-nonexhaustive-switch', 'no-nonexhaustive-tag-switch'],
  ['no-unsafe-transient', 'airlock-transient-safe'],
  ['no-conflicting-dep-names', 'consistent-dep-names'],
  ['no-throw-in-op', 'no-throw-failure'],
  ['migrate-resources', 'migrate-resources-logging'],
  ['migrate-logging', 'migrate-resources-logging'],
  ['forward-signal', 'no-dropped-signal'],
  ['require-using', 'no-undisposed-handle'],
  ['no-promise-all-in-op', 'no-promise-all-of-ops'],
  ['no-signal-swallow', 'no-swallowed-abort'],
  ['no-empty', 'no-empty-catch'],
];
