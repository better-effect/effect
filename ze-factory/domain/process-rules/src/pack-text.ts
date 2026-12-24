export interface PackSection {
  readonly path: string;
  readonly lines: readonly string[];
}
export interface PackPointer {
  readonly path: string;
  readonly bytes: number;
}
export interface PackSource {
  readonly path: string;
  readonly digest: string;
}
export interface StatePack {
  readonly sections: readonly PackSection[];
  readonly values: readonly string[];
  readonly rows: readonly string[];
  readonly knowledge: readonly PackPointer[];
  readonly later: readonly PackPointer[];
  readonly ends: readonly string[];
  readonly sources: readonly PackSource[];
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function sectionLines(section: PackSection): readonly string[] {
  return ['', `### \`${section.path}\``, '', ...section.lines];
}

function part(title: string, note: string, lines: readonly string[]): readonly string[] {
  return lines.length === 0 ? [] : ['', `## ${title}`, '', note, '', ...lines];
}

function pointerLine(pointer: PackPointer): string {
  return `- \`${pointer.path}\` (${String(pointer.bytes)} bytes)`;
}

const STEPS_NOTE =
  'These are the process files of your entry, in order, copied from the main clone. Do not open them again. Start at the first one. A step that names the next file means its section below. "Go back to your task" means: write the result and end the turn. The agent-director does each step that beats, posts, pushes or runs a command.';

export function packLines(pack: StatePack): readonly string[] {
  return [
    '## The steps',
    '',
    STEPS_NOTE,
    ...pack.sections.flatMap(sectionLines),
    ...part(
      'The steps that are not copied',
      'Open a file of this list when a step sends you to it.',
      pack.later.map(pointerLine),
    ),
    ...part(
      'Where your run ends',
      'These files belong to another state. When a step sends you to one of them, write the result and end the turn.',
      pack.ends.map((path) => `- \`${path}\``),
    ),
    ...part('The limits that the steps name', 'Each row gives a name and its value.', pack.values),
    ...part(
      'The blocked cases and the other effects',
      'Copied from the file of the work order.',
      pack.rows,
    ),
    ...part(
      'Knowledge files',
      'Open one only when a step needs its answer. Do not open the files of the markers, the limits, the codes or the work order: their rows are in this order.',
      pack.knowledge.map(pointerLine),
    ),
  ];
}

export function packBytes(pack: StatePack): number {
  return byteLength(`${packLines(pack).join('\n')}\n`);
}
