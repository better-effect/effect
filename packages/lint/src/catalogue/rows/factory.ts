import type {
  CatalogueMessage,
  CatalogueRow,
  CompilerFlagNeed,
  InternalSetting,
  LintHost,
  PresetName,
  RuleEngine,
  RuleFix,
  RuleNeeds,
} from '../../catalogue.ts';

import { ROOT_ERROR, deepFreeze } from '../internal-settings.ts';

type Pair = readonly [what: string, fix: string];

type Letter = 'R' | 'RS' | 'S' | 'M' | 'T' | 'TS' | 'flag' | 'none';

const SYNTAX_HOSTS: readonly LintHost[] = Object.freeze<LintHost[]>(['oxlint']);
const TYPED_HOSTS: readonly LintHost[] = Object.freeze<LintHost[]>(['eslint']);

const TYPE_READERS: ReadonlySet<string> = Object.freeze(
  new Set([
    'explicit-return-type',
    'forward-signal',
    'migrate-concurrency',
    'migrate-gen',
    'migrate-option',
    'migrate-promise-interop',
    'no-floating-op',
    'no-leaky-failure-body',
    'no-orphan-promise',
    'no-raw-library-call',
    'no-retry-if',
    'no-tag-on-data',
    'no-undeclared-use',
    'no-unmapped-failure',
    'no-wire-deps',
  ]),
);

const PRESETS_OF: Readonly<Record<Letter, readonly PresetName[]>> = Object.freeze({
  R: Object.freeze<PresetName[]>(['recommended', 'strict', 'migrate-from-effect']),
  RS: Object.freeze<PresetName[]>(['recommended', 'strict']),
  S: Object.freeze<PresetName[]>(['strict']),
  M: Object.freeze<PresetName[]>(['migrate-from-effect']),
  T: Object.freeze<PresetName[]>([]),
  TS: Object.freeze<PresetName[]>([]),
  flag: Object.freeze<PresetName[]>([]),
  none: Object.freeze<PresetName[]>([]),
});

const TYPE_CHECKED_OF: Readonly<Record<Letter, readonly PresetName[]>> = Object.freeze({
  R: Object.freeze<PresetName[]>(['recommended-type-checked', 'strict-type-checked']),
  RS: Object.freeze<PresetName[]>(['recommended-type-checked', 'strict-type-checked']),
  S: Object.freeze<PresetName[]>(['strict-type-checked']),
  T: Object.freeze<PresetName[]>(['recommended-type-checked', 'strict-type-checked']),
  TS: Object.freeze<PresetName[]>(['strict-type-checked']),
  M: Object.freeze<PresetName[]>([]),
  flag: Object.freeze<PresetName[]>([]),
  none: Object.freeze<PresetName[]>([]),
});

interface RowInput {
  readonly id: string;
  readonly kind: CatalogueRow['kind'];
  readonly goal: string;
  readonly severity: CatalogueRow['severity'];
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  readonly engine: RuleEngine;
  readonly letter: Letter;
  readonly messages: Readonly<Record<string, Pair>>;
  readonly status: CatalogueRow['status'];
  readonly renamedFrom?: string;
  readonly docRow: string;
  readonly internal?: readonly InternalSetting[];
  readonly requires?: readonly CompilerFlagNeed[];
}

function messagesOfPairs(
  pairs: Readonly<Record<string, Pair>>,
): Readonly<Record<string, CatalogueMessage>> {
  const out: Record<string, CatalogueMessage> = {};
  for (const [key, [what, fix]] of Object.entries(pairs)) out[key] = Object.freeze({ what, fix });
  return Object.freeze(out);
}

function defaultSettings(
  input: RowInput,
  presets: readonly PresetName[],
): readonly InternalSetting[] {
  if (input.status !== 'built' || input.kind === 'borrowed') return [];
  const changed: InternalSetting = { gate: 'changed', level: 'error' };
  if (!presets.includes('recommended')) return [changed];
  return [{ gate: 'root', level: input.severity }, changed];
}

function requirementsOf(input: RowInput): Partial<Pick<CatalogueRow, 'requires'>> {
  if (input.requires === undefined) return {};
  return { requires: deepFreeze(input.requires) };
}

function hostOf({ id, kind, needs }: RowInput): readonly LintHost[] {
  const typed = kind === 'borrowed' || needs === 'types' || TYPE_READERS.has(id);
  return typed ? TYPED_HOSTS : SYNTAX_HOSTS;
}

function toRow(input: RowInput): CatalogueRow {
  const presets: readonly PresetName[] = [
    ...PRESETS_OF[input.letter],
    ...(input.needs === 'types' ? TYPE_CHECKED_OF[input.letter] : []),
  ];
  const base = {
    id: input.id,
    kind: input.kind,
    goal: input.goal,
    severity: input.severity,
    needs: input.needs,
    fix: input.fix,
    engine: input.engine,
    presets: Object.freeze(input.letter === 'none' ? [] : presets),
    host: hostOf(input),
    internal: deepFreeze([...defaultSettings(input, presets), ...(input.internal ?? [])]),
    ...requirementsOf(input),
    messages: messagesOfPairs(input.messages),
    status: input.status,
    docRow: input.docRow,
  };
  return Object.freeze(
    input.renamedFrom === undefined ? base : { ...base, renamedFrom: input.renamedFrom },
  );
}

const PLAN = 'lint-and-tooling-plan §3';
const MIGRATION = 'migration-automatic §2';

export function migrate(
  id: string,
  goal: string,
  fix: RuleFix,
  messages: Readonly<Record<string, Pair>>,
  renamedFrom?: string,
): CatalogueRow {
  const input: RowInput = {
    id,
    kind: 'migrate',
    goal,
    severity: 'error',
    needs: 'syntax-subset',
    fix,
    engine: 'L1',
    letter: 'M',
    messages,
    status: 'built',
    docRow: MIGRATION,
    internal: [ROOT_ERROR],
    ...(renamedFrom === undefined ? {} : { renamedFrom }),
  };
  return toRow(input);
}

interface PlanBase {
  readonly id: string;
  readonly goal: string;
  readonly severity: 'error' | 'warn';
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  readonly engine?: RuleEngine;
  readonly letter: Letter;
  readonly status?: 'built' | 'backlog';
  readonly renamedFrom?: string;
  readonly kind?: CatalogueRow['kind'];
  readonly docRow?: string;
  readonly internal?: readonly InternalSetting[];
  readonly requires?: readonly CompilerFlagNeed[];
}

type PlanInput = PlanBase &
  (
    | { readonly messages: Readonly<Record<string, Pair>> }
    | { readonly what: string; readonly how: string }
  );

function messagesOfPlan(input: PlanInput): Readonly<Record<string, Pair>> {
  return 'messages' in input ? input.messages : { found: [input.what, input.how] };
}

export function plan(input: PlanInput): CatalogueRow {
  const row: RowInput = {
    id: input.id,
    kind: input.kind ?? 'enforce',
    goal: input.goal,
    severity: input.severity,
    needs: input.needs,
    fix: input.fix,
    engine: input.engine ?? 'L1',
    letter: input.letter,
    messages: messagesOfPlan(input),
    status: input.status ?? 'backlog',
    docRow: input.docRow ?? PLAN,
    ...(input.renamedFrom === undefined ? {} : { renamedFrom: input.renamedFrom }),
    ...(input.internal === undefined ? {} : { internal: input.internal }),
    ...(input.requires === undefined ? {} : { requires: input.requires }),
  };
  return toRow(row);
}
