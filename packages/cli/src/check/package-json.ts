import type { CheckFinding } from '../types.ts';

/** Fields of package.json that map package names to versions (or, for overrides, to nested maps). */
const DEPENDENCY_FIELDS: readonly string[] = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
  'overrides',
  'resolutions',
];

/** True for `effect` and every `@effect/*` package. */
export function isEffectPackage(name: string): boolean {
  return name === 'effect' || name.startsWith('@effect/');
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Package name inside an override or resolution key (`parent>effect`, `effect@3`, `**\/effect`). */
function nameOfKey(key: string): string {
  const afterParent = key.slice(key.lastIndexOf('>') + 1);
  const bare = afterParent.startsWith('**/') ? afterParent.slice(3) : afterParent;
  const at = bare.indexOf('@', 1);
  return at > 0 ? bare.slice(0, at) : bare;
}

interface Place {
  readonly field: string;
  readonly key: string;
}

function collect(value: unknown, field: string, found: Place[]): void {
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (isEffectPackage(nameOfKey(key))) found.push({ field, key });
    collect(child, field, found);
  }
}

/** CK-02: Effect packages in any dependency-like field of package.json, except the ones in `keep` (still imported by a source; the import is the finding). */
export function checkPackageJson(
  packageJson: Readonly<Record<string, unknown>>,
  file: string,
  keep: ReadonlySet<string> = new Set(),
): readonly CheckFinding[] {
  const places: Place[] = [];
  for (const field of DEPENDENCY_FIELDS) collect(packageJson[field], field, places);
  const pnpm = packageJson['pnpm'];
  if (isRecord(pnpm)) collect(pnpm['overrides'], 'pnpm.overrides', places);
  return places
    .filter(({ key }) => !keep.has(nameOfKey(key)))
    .map(({ field, key }) => ({
      rule: 'CK-02',
      file,
      message: `\`${key}\` is still listed in \`${field}\`; remove it (better-effect has no Effect dependency).`,
    }));
}
