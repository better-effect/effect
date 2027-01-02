import { createHash } from 'node:crypto';
import type { TrackerComment } from '@better-effect/zf-model';

const BODY = 65535;
const PART = 65000;
const END = '\nEND';
function hash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
function split(text: string): string[] {
  const parts: string[] = [];
  let part = '';
  for (const char of text) {
    if (part.length + char.length > PART) {
      parts.push(part);
      part = '';
    }
    part += char;
  }
  parts.push(part);
  return parts;
}
export function learningRecord(body: string): readonly string[] {
  if (body.length <= BODY) return [body];
  const key = hash(body);
  const chunks = split(body);
  const parts = chunks.map(
    (text, i) => `LEARNING PART ${key} ${String(i)} ${hash(text)}\n${text}${END}`,
  );
  const header = body.split('\n')[0] ?? '';
  return [...parts, `${header}\nParts ${key} ${String(parts.length)}`];
}
function collect(notes: readonly TrackerComment[]): Map<string, Map<number, string>> {
  const found = new Map<string, Map<number, string>>();
  for (const note of notes) {
    if (!note.trusted) continue;
    const match = /^LEARNING PART ([a-f0-9]{64}) (\d+) ([a-f0-9]{64})\n/u.exec(note.body);
    if (!match || !note.body.endsWith(END)) continue;
    const [, key = '', index, checksum] = match;
    const text = note.body.slice(match[0].length, -END.length);
    if (hash(text) !== checksum) continue;
    const parts = found.get(key) ?? new Map<number, string>();
    parts.set(Number(index), text);
    found.set(key, parts);
  }
  return found;
}
export function learningRecords(notes: readonly TrackerComment[]): readonly TrackerComment[] {
  const pages = collect(notes);
  const result: TrackerComment[] = [];
  for (const note of notes) {
    if (note.body.startsWith('LEARNING PART ')) continue;
    const match = /^(LEARNING (?:WINDOW|COVERAGE|LINKS) [^\n]+)\nParts ([a-f0-9]{64}) (\d+)$/u.exec(
      note.body,
    );
    if (!match) {
      result.push(note);
      continue;
    }
    const [, header = '', key = '', count] = match;
    const chunks = pages.get(key);
    if (chunks?.size !== Number(count)) continue;
    const body = Array.from({ length: chunks.size }, (_, i) => chunks.get(i)).join('');
    if (body.startsWith(`${header}\n`) && hash(body) === key) result.push({ ...note, body });
  }
  return result;
}
