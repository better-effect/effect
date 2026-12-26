import { isArray, isRecord, isString } from '@better-effect/kernel/guards';

export interface MarkedFile {
  readonly pattern: string;
  readonly generator: string;
}

export interface RunnerGenerator {
  readonly writes: string;
  readonly command: readonly string[];
}

const MARKED_LINE = /^\/?(?<pattern>\S+)\s(?:.*\s)?generator=(?<generator>\S+)/u;
const WRITTEN_BY_A_TOOL = 'tool:';

export function markedFiles(attributes: string): readonly MarkedFile[] {
  return attributes.split('\n').flatMap((line) => {
    const { pattern, generator } = MARKED_LINE.exec(line)?.groups ?? {};
    return pattern === undefined || generator === undefined ? [] : [{ pattern, generator }];
  });
}

export function runnerGenerators(config: string): readonly RunnerGenerator[] {
  const parsed: unknown = JSON.parse(config);
  const listed = isRecord(parsed) ? parsed['generators'] : undefined;
  return (isArray(listed) ? listed : []).flatMap((entry) => {
    const writes = isRecord(entry) ? entry['writes'] : undefined;
    const command = isRecord(entry) ? entry['command'] : undefined;
    if (!isArray(command)) return [];
    const places = (isArray(writes) ? writes : [writes]).filter(isString);
    return places.map((place) => ({ writes: place, command: command.filter(isString) }));
  });
}

const targetOf = (word: string): string => word.replace(/^(?:tools|\$1):/u, '');

function wroteBy({ pattern, generator }: MarkedFile, entry: RunnerGenerator): boolean {
  const name = generator.replace(/^(?:nx|script:[^:]+):/u, '');
  const place = entry.writes.replaceAll('$1', '*');
  return entry.command.some((word) => targetOf(word) === name) && pattern.startsWith(place);
}

export function generatorProblems(
  marked: readonly MarkedFile[],
  entries: readonly RunnerGenerator[],
): readonly string[] {
  return marked
    .filter(({ generator }) => !generator.startsWith(WRITTEN_BY_A_TOOL))
    .filter((file) => !entries.some((entry) => wroteBy(file, entry)))
    .map(
      ({ pattern, generator }) =>
        `.gitattributes: ${pattern} has the generator ${generator}, and no entry of "generators" in ze-factory/config/ze-factory.json runs it for that place. Add the entry`,
    );
}
