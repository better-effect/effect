import { isArray, isRecord } from '@better-effect/kernel/guards';

export type Before = { readonly had: true; readonly value: unknown } | { readonly had: false };
export type Prior = Record<string, Record<string, Before>>;
export type Doc = Record<string, unknown>;
export type Vars = Readonly<Record<string, string>>;

export interface Provider {
  readonly driver: string;
  readonly env: Vars;
}

export interface T3Want {
  readonly observability: Vars;
  readonly providers: Readonly<Record<string, Provider>>;
}

interface NamedEntry {
  readonly name: string;
  readonly [key: string]: unknown;
}

function beforeOf(value: unknown): Before | undefined {
  if (!isRecord(value)) return undefined;
  if (value['had'] === true) return { had: true, value: value['value'] };
  return value['had'] === false ? { had: false } : undefined;
}

export function priorOf(value: unknown): Prior {
  const prior: Prior = {};
  if (!isRecord(value)) return prior;
  for (const [section, entries] of Object.entries(value)) {
    if (!isRecord(entries)) continue;
    const kept: Record<string, Before> = {};
    for (const [key, entry] of Object.entries(entries)) {
      const before = beforeOf(entry);
      if (before !== undefined) kept[key] = before;
    }
    prior[section] = kept;
  }
  return prior;
}

function recordAt(holder: unknown, key: string): Doc | undefined {
  if (!isRecord(holder)) return undefined;
  const value = holder[key];
  return isRecord(value) ? value : undefined;
}

function remember(prior: Prior, section: string, key: string, holder: unknown): void {
  const entries = prior[section] ?? {};
  prior[section] = entries;
  if (Object.hasOwn(entries, key)) return;
  entries[key] =
    isRecord(holder) && Object.hasOwn(holder, key)
      ? { had: true, value: holder[key] }
      : { had: false };
}

function recall(prior: Prior, section: string, key: string): Before | undefined {
  return prior[section]?.[key];
}

function wasAbsent(prior: Prior, section: string, key: string): boolean {
  return recall(prior, section, key)?.had === false;
}

function giveBack(prior: Prior, section: string, holder: Doc, key: string): void {
  const before = recall(prior, section, key);
  if (before?.had === true) holder[key] = before.value;
  else Reflect.deleteProperty(holder, key);
}

function isEmpty(value: unknown): boolean {
  return isRecord(value) && Object.keys(value).length === 0;
}

function isNamed(entry: unknown): entry is NamedEntry {
  return isRecord(entry) && typeof entry['name'] === 'string';
}

function listOf(value: unknown): readonly unknown[] {
  return isArray(value) ? value : [];
}

function mergeEnvList(list: unknown, vars: Vars): unknown[] {
  const kept = listOf(list).filter((entry) => !(isNamed(entry) && Object.hasOwn(vars, entry.name)));
  return [
    ...kept,
    ...Object.entries(vars).map(([name, value]) => ({
      name,
      value,
      sensitive: false,
    })),
  ];
}

function envByName(list: unknown): Doc {
  return Object.fromEntries(
    listOf(list)
      .filter(isNamed)
      .map((entry) => [entry.name, entry]),
  );
}

function unsetEnvList(prior: Prior, list: unknown, vars: Vars, section: string): unknown[] {
  return listOf(list).flatMap((entry) => {
    if (!isNamed(entry) || !Object.hasOwn(vars, entry.name)) return [entry];
    if (entry['value'] !== vars[entry.name]) return [entry];
    const before = recall(prior, section, entry.name);
    return before?.had === true ? [before.value] : [];
  });
}

function hasEnvList(list: unknown, vars: Vars): boolean {
  return Object.entries(vars).every(([name, value]) =>
    listOf(list).some((entry) => isNamed(entry) && entry.name === name && entry['value'] === value),
  );
}

const CREATED = 'created';

export function markCreated(prior: Prior, file: string): void {
  remember(prior, CREATED, file, undefined);
}

export function wasCreated(prior: Prior, file: string): boolean {
  return wasAbsent(prior, CREATED, file);
}

export function createdNames(prior: Prior): readonly string[] {
  return Object.keys(prior[CREATED] ?? {});
}

export function forgetCreated(prior: Prior, file: string): void {
  const files = prior[CREATED];
  if (files === undefined) return;
  Reflect.deleteProperty(files, file);
  if (isEmpty(files)) Reflect.deleteProperty(prior, CREATED);
}

export interface PriorHome {
  readonly section: string;
  readonly legacy: string | undefined;
}

export function priorHomeOf(target: string, file: string, legacy: string | undefined): PriorHome {
  return { section: `${target}@${file}`, legacy };
}

function sectionOf(prior: Prior, home: PriorHome): string {
  if (Object.hasOwn(prior, home.section)) return home.section;
  return home.legacy !== undefined && Object.hasOwn(prior, home.legacy)
    ? home.legacy
    : home.section;
}

export function envSet(doc: Doc, prior: Prior, want: Vars, home: PriorHome): void {
  const section = sectionOf(prior, home);
  remember(prior, section, 'env', doc);
  const env = recordAt(doc, 'env');
  for (const key of Object.keys(want)) remember(prior, `${section}.env`, key, env);
  doc['env'] = { ...env, ...want };
}

export function envUnset(doc: Doc, prior: Prior, want: Vars, home: PriorHome): void {
  const env = recordAt(doc, 'env');
  if (env === undefined) return;
  const section = sectionOf(prior, home);
  for (const [key, value] of Object.entries(want))
    if (env[key] === value) giveBack(prior, `${section}.env`, env, key);
  if (isEmpty(env) && recall(prior, section, 'env')?.had !== true)
    Reflect.deleteProperty(doc, 'env');
}

export function envHas(doc: Doc, want: Vars): boolean {
  const env = recordAt(doc, 'env');
  return Object.entries(want).every(([key, value]) => env?.[key] === value);
}

export function nestedSet(
  doc: Doc,
  prior: Prior,
  home: PriorHome,
  group: string,
  key: string,
  value: unknown,
): void {
  const section = sectionOf(prior, home);
  remember(prior, section, group, doc);
  const holder = recordAt(doc, group);
  remember(prior, `${section}.${group}`, key, holder);
  doc[group] = { ...holder, [key]: value };
}

export function nestedUnset(
  doc: Doc,
  prior: Prior,
  home: PriorHome,
  group: string,
  key: string,
  value: unknown,
): void {
  const holder = recordAt(doc, group);
  if (holder === undefined) return;
  const section = sectionOf(prior, home);
  if (holder[key] === value) giveBack(prior, `${section}.${group}`, holder, key);
  if (isEmpty(holder) && recall(prior, section, group)?.had !== true)
    Reflect.deleteProperty(doc, group);
}

export function nestedHas(doc: Doc, group: string, key: string, value: unknown): boolean {
  return recordAt(doc, group)?.[key] === value;
}

export function t3Set(doc: Doc, prior: Prior, want: T3Want): void {
  remember(prior, 't3', 'observability', doc);
  remember(prior, 't3', 'providerInstances', doc);
  const observability = recordAt(doc, 'observability');
  for (const key of Object.keys(want.observability))
    remember(prior, 't3.observability', key, observability);
  doc['observability'] = { ...observability, ...want.observability };
  const instances = recordAt(doc, 'providerInstances') ?? {};
  doc['providerInstances'] = instances;
  for (const [id, provider] of Object.entries(want.providers)) {
    remember(prior, 't3.instances', id, instances);
    remember(prior, 't3.environment', id, instances[id]);
    const byName = envByName(recordAt(instances, id)?.['environment']);
    for (const name of Object.keys(provider.env)) remember(prior, `t3.env.${id}`, name, byName);
    const current = recordAt(instances, id) ?? { driver: provider.driver };
    current['environment'] = mergeEnvList(current['environment'], provider.env);
    instances[id] = current;
  }
}

function unsetObservability(doc: Doc, prior: Prior, want: Vars): void {
  const observability = recordAt(doc, 'observability');
  if (observability === undefined) return;
  for (const [key, value] of Object.entries(want))
    if (observability[key] === value) giveBack(prior, 't3.observability', observability, key);
  if (isEmpty(observability) && wasAbsent(prior, 't3', 'observability'))
    Reflect.deleteProperty(doc, 'observability');
}

function unsetInstance(instances: Doc, prior: Prior, id: string, provider: Provider): void {
  const current = recordAt(instances, id);
  if (current === undefined) return;
  if (current['environment'] !== undefined)
    current['environment'] = unsetEnvList(
      prior,
      current['environment'],
      provider.env,
      `t3.env.${id}`,
    );
  if (listOf(current['environment']).length === 0 && wasAbsent(prior, 't3.environment', id))
    Reflect.deleteProperty(current, 'environment');
  const onlyDriver = Object.keys(current).every((key) => key === 'driver');
  if (onlyDriver && wasAbsent(prior, 't3.instances', id)) Reflect.deleteProperty(instances, id);
}

export function t3Unset(doc: Doc, prior: Prior, want: T3Want): void {
  unsetObservability(doc, prior, want.observability);
  const instances = recordAt(doc, 'providerInstances');
  if (instances === undefined) return;
  for (const [id, provider] of Object.entries(want.providers))
    unsetInstance(instances, prior, id, provider);
  if (isEmpty(instances) && wasAbsent(prior, 't3', 'providerInstances'))
    Reflect.deleteProperty(doc, 'providerInstances');
}

export function t3Missing(doc: Doc, want: T3Want): readonly string[] {
  const observability = recordAt(doc, 'observability');
  const instances = recordAt(doc, 'providerInstances');
  return [
    ...Object.entries(want.observability)
      .filter(([key, value]) => observability?.[key] !== value)
      .map(([key]) => `observability.${key}`),
    ...Object.entries(want.providers)
      .filter(
        ([id, provider]) => !hasEnvList(recordAt(instances, id)?.['environment'], provider.env),
      )
      .map(([id]) => `providerInstances.${id}.environment`),
  ];
}
