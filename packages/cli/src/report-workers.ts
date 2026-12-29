import { isRecord } from '@better-effect/kernel/guards';
import { compare } from './report-model.ts';

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown): Fields => (isRecord(value) ? value : {});

function numberText(size: unknown, measure: 'min' | 'minGzip'): string {
  const value = fieldsOf(size)[measure];
  return typeof value === 'number' ? String(value) : 'not measured';
}

function sizeLines(label: string, before: Fields, after: Fields): readonly string[] {
  const entries = [...new Set([...Object.keys(before), ...Object.keys(after)])].toSorted(compare);
  return entries.map((entry) => {
    const was = before[entry];
    const now = after[entry];
    const min = `min ${numberText(was, 'min')} -> ${numberText(now, 'min')}`;
    const gzip = `gzip ${numberText(was, 'minGzip')} -> ${numberText(now, 'minGzip')}`;
    return `- ${label} ${entry}: ${min}, ${gzip}`;
  });
}

export function bundleSizeLines(harness: Fields | undefined): readonly string[] {
  if (harness === undefined) return [];
  const workers = harness['workers'];
  if (!isRecord(workers)) return [];
  const bundle = fieldsOf(harness['bundle']);
  const before = fieldsOf(workers['before']);
  const after = fieldsOf(workers['after']);
  const notes = new Set(
    [before['note'], after['note']].filter((note): note is string => typeof note === 'string'),
  );
  return [
    '## Bundle size',
    '',
    ...sizeLines('rslib', fieldsOf(bundle['before']), fieldsOf(bundle['after'])),
    ...sizeLines('Workers', fieldsOf(before['sizes']), fieldsOf(after['sizes'])),
    '',
    ...[...notes].flatMap((note) => [note, '']),
  ];
}
