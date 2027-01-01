import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { WordingChange } from '@better-effect/zf-job-contract';
import { RUN_FILES } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import type { RunFolderPort } from '@better-effect/zf-ports';
interface File {
  readonly name: string;
  readonly text: string;
}
interface Archive {
  readonly files: readonly File[];
  readonly original: string;
  readonly fingerprint: string;
}
const SELF = 'inputs/self-review.md';
function edited(text: string, edit: WordingChange): string | undefined {
  const lines = text.split('\n');
  if (edit.before === '') return `${text.trimEnd()}\n- ${edit.after}\n`.trimStart();
  const indices = lines.flatMap((line, index) =>
    line.trim().replace(/^[-*] /u, '') === edit.before ? [index] : [],
  );
  const [index] = indices;
  if (indices.length !== 1 || index === undefined) return undefined;
  if (edit.after === '') lines.splice(index, 1);
  else lines[index] = (lines[index] ?? '').replace(edit.before, () => edit.after);
  return lines.join('\n');
}
export function changeQuestions(
  files: readonly File[],
  edit: WordingChange,
): readonly File[] | undefined {
  const found = files.filter((f) => f.name === SELF);
  if (found.length > 1) return undefined;
  const text = edited(found[0]?.text ?? '', edit);
  if (text === undefined) return undefined;
  if (found.length === 0) return [...files, { name: SELF, text }];
  return files.map((f) => (f.name === SELF ? { name: SELF, text } : f));
}
export function readArchive(
  runs: RunFolderPort,
  dir: string,
  order: WorkOrder,
): Op<Archive | undefined, StateError> {
  return op<{ errors: StateError }>('archived-input')(async (ctx) => {
    const prompt = await ctx.use(runs.readSafe(dir, RUN_FILES.orderText, Number.MAX_SAFE_INTEGER));
    if (prompt.kind !== 'text') return undefined;
    const hash = createHash('sha256').update(prompt.text);
    const files: File[] = [];
    for (const input of order.inputs) {
      if (!input.path.startsWith(`${dir}/inputs/`)) return undefined;
      const name = input.path.slice(dir.length + 1);
      if (!/^[\w.-]+(?:\/[\w.-]+)*$/u.test(name) || name.split('/').includes('..'))
        return undefined;
      const content = await ctx.use(runs.readSafe(dir, name, Number.MAX_SAFE_INTEGER));
      if (content.kind !== 'text') return undefined;
      files.push({ name, text: content.text });
      hash.update(JSON.stringify([name, content.text]));
    }
    return { files, original: prompt.text, fingerprint: hash.digest('hex') };
  });
}
