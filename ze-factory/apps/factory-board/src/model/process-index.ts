import type { ProcessDocs, ProcessPlaces } from '@better-effect/tools-process-docs';
import {
  isTaskPage,
  jobPageKind,
  linksIn,
  section,
  liveFiles,
} from '@better-effect/tools-process-docs';
import type { ProcessEntry, ProcessStep } from '../model/lifecycle.ts';

function label(file: string): string {
  const name = file.split('/').at(-1)?.replace(/\.md$/u, '').replaceAll('-', ' ') ?? file;
  return name.charAt(0).toUpperCase() + name.slice(1).replaceAll(/\bpr\b/gu, 'PR');
}
type NameOf = (file: string) => string;
function clean(text: string, name: NameOf): string {
  return text
    .replaceAll(/`([\w-]+\/[^`]+\.md)`/gu, (_, path: string) => name(path))
    .replaceAll(/<\/?(?:fact|action)>|`/gu, '')
    .trim();
}
const headingOf = (text: string): string =>
  clean(text.split('\n')[0]?.replace(/^# (?:Task: |Route: )?/u, '') ?? '', label);
function namesIn(docs: ProcessDocs, places: ProcessPlaces): NameOf {
  return (file) => {
    const title = jobPageKind(file, places) === 'task' ? headingOf(docs.get(file) ?? '') : '';
    return title === '' ? label(file) : title;
  };
}
const sections = Object.freeze([
  Object.freeze(['when', 'When this applies'] as const),
  Object.freeze(['do', 'What to do'] as const),
  Object.freeze(['do-not', 'What to avoid'] as const),
  Object.freeze(['then', 'What happens next'] as const),
] as const);
function categoryOf(file: string, places: ProcessPlaces): ProcessEntry['category'] | undefined {
  if (file === places.entry) return 'Entry';
  const kind = jobPageKind(file, places);
  if (kind === 'task') return 'Task';
  if (kind !== undefined) return kind === 'responsibility' ? 'Responsibility' : undefined;
  if (isTaskPage(file, places)) return 'Task';
  if (file.startsWith(`${places.routes}/`)) return 'Route';
  if (file.startsWith(`${places.repositorySteps}/`)) return 'Repository step';
  return file.includes('/responsibilities/') ? 'Responsibility' : undefined;
}
export function entriesOf(docs: ProcessDocs, places: ProcessPlaces): readonly ProcessEntry[] {
  const result: ProcessEntry[] = [];
  const name = namesIn(docs, places);
  for (const file of liveFiles(docs, places)) {
    const category = categoryOf(file, places);
    if (category === undefined) continue;
    const text = docs.get(file) ?? '';
    const headingText = headingOf(text);
    const title = category === 'Entry' ? 'Route an incoming request' : headingText;
    const display = title === '' ? label(file) : title;
    const steps = stepsOf(text, places, name);
    const linked = new Set(steps.flatMap((s) => s.targets));
    const related = [...new Set(linksIn(text, places))].filter((f) => !linked.has(f) && f !== file);
    result.push({
      file,
      title: display.charAt(0).toUpperCase() + display.slice(1),
      category,
      steps,
      related,
    });
  }
  return result;
}
function stepsOf(text: string, places: ProcessPlaces, name: NameOf): ProcessStep[] {
  const steps: ProcessStep[] = [];
  const branch = section(text, 'switch');
  const sequence = branch ?? section(text, 'steps');
  if (sequence !== undefined) {
    for (const line of sequence.trim().split(/\n(?=(?:\d+\. |- ))/u)) {
      const body = line.replace(/^(?:\d+\. |- )/u, '').trim();
      if (body === '') continue;
      const targets = linksIn(body, places);
      const description = clean(body, name);
      const target = targets.at(-1);
      const shortOf = () => {
        if (branch !== undefined)
          return (description.split(':')[0] ?? description).replace(/^When /u, '');
        return target !== undefined ? name(target) : (description.split(/[.:]/u)[0] ?? description);
      };
      const short = shortOf();
      steps.push({
        title: short.length > 62 ? `${short.slice(0, 59)}…` : short,
        body: description,
        targets,
      });
    }
  } else {
    for (const [key, heading] of sections) {
      const body = section(text, key)?.trim();
      if (body !== undefined && body !== '')
        steps.push({ title: heading, body: clean(body, name), targets: linksIn(body, places) });
    }
  }
  return steps;
}
