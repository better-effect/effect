export interface SpecCopy {
  readonly name: string;
  readonly source: string;
  readonly section: string;
}

const SECTION_START = /^# API spec: /mu;
const PACKAGE_NAME = /^`@better-effect\/([a-z-]+)`/u;

export function sectionsOf(aggregate: string): ReadonlyMap<string, string> {
  const sections = aggregate.split(SECTION_START).slice(1);
  return new Map(
    sections.flatMap((section) => {
      const name = PACKAGE_NAME.exec(section)?.[1];
      return name === undefined ? [] : [[name, section] as const];
    }),
  );
}

export function copyProblem({ name, source, section }: SpecCopy): string | undefined {
  if (section.includes(source.trim())) return undefined;
  const missing = source
    .split('\n')
    .find((line) => line.trim() !== '' && !section.includes(`\n${line}\n`));
  const where = missing === undefined ? 'the order of its lines differs' : `it lacks: ${missing}`;
  return `docs/specs/api-spec-all.md, section @better-effect/${name}: the declarations are no copy of docs/specs/api-sources/${name}.d.ts; ${where}`;
}

export function touchedCopyProblems(
  now: readonly SpecCopy[],
  before: (name: string) => SpecCopy | undefined,
): readonly string[] {
  return now.flatMap((copy) => {
    const old = before(copy.name);
    const same = old?.source === copy.source && old.section === copy.section;
    const problem = same ? undefined : copyProblem(copy);
    return problem === undefined ? [] : [problem];
  });
}
