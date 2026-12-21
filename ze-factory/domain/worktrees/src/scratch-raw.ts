export interface RawEntry {
  readonly oldMode: string;
  readonly newMode: string;
  readonly newSha: string;
  readonly status: string;
  readonly path: string;
}

export const GITLINK_MODE = '160000';
export const ZERO_MODE = '000000';
const RAW_HEAD: Readonly<RegExp> = Object.freeze(
  /^:(\d{6}) (\d{6}) [0-9a-f]{40,64} ([0-9a-f]{40,64}) ([A-Z])\d*$/u,
);
const REGULAR_MODES: readonly string[] = Object.freeze(['100644', '100755']);

function headOf(head: string | undefined): Omit<RawEntry, 'path'> | undefined {
  const [oldMode, newMode, newSha, status] = RAW_HEAD.exec(head ?? '')?.slice(1) ?? [];
  if (oldMode === undefined || newMode === undefined) return undefined;
  return newSha === undefined || status === undefined
    ? undefined
    : { oldMode, newMode, newSha, status };
}

function entryOf(head: string | undefined, file: string | undefined): RawEntry | undefined {
  const found = headOf(head);
  return found === undefined || file === undefined || file === ''
    ? undefined
    : { ...found, path: file };
}

export function rawEntriesOf(text: string): readonly RawEntry[] | undefined {
  if (text.trim() === '') return [];
  const parts = text.split('\0');
  if (parts.at(-1) === '') parts.pop();
  const entries: RawEntry[] = [];
  for (let at = 0; at < parts.length; at += 2) {
    const entry = entryOf(parts[at], parts[at + 1]);
    if (entry === undefined) return undefined;
    entries.push(entry);
  }
  return entries;
}

export function holdsGitlink(entries: readonly RawEntry[]): boolean {
  return entries.some((entry) => entry.oldMode === GITLINK_MODE || entry.newMode === GITLINK_MODE);
}

export function isRegularChange(entry: RawEntry): boolean {
  return (entry.status === 'A' || entry.status === 'M') && REGULAR_MODES.includes(entry.newMode);
}

export function listsGitlink(entries: string): boolean {
  return entries.split('\0').some((record) => record.startsWith(`${GITLINK_MODE} `));
}

export function hiddenPathOf(tags: string): string | undefined {
  const record = tags
    .split('\0')
    .find((each) => each !== '' && (each.startsWith('S ') || /^[a-z] /u.test(each)));
  return record?.slice(2);
}
