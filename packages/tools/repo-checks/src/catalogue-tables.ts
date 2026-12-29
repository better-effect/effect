import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { argv, stderr } from 'node:process';
import { err, NamedError, ok, op, panic, runMain } from '@better-effect/kernel';
import { movePath, readText, removePath, ToolIoError, writeFile } from '@better-effect/tools-io';
import type { ToolIoError as ToolIoFailure } from '@better-effect/tools-io';
import { AUDIT, invalid, renderBlocks, RULES } from './catalogue-tables-render.ts';
import type { Answer } from './catalogue-tables-render.ts';
import { REPOSITORY_ROOT } from './index.ts';

const COMMAND = 'pnpm nx run tools-repo-checks:catalogue-tables';

interface LocatedBlock {
  readonly contentStart: number;
  readonly contentEnd: number;
}

interface PreparedWrite {
  readonly guide: string;
  readonly matrix: string;
  readonly updated: string;
  readonly stale: readonly string[];
}

function occurrences(text: string, token: string): number[] {
  const found: number[] = [];
  let from = 0;
  while (from < text.length) {
    const at = text.indexOf(token, from);
    if (at === -1) return found;
    found.push(at);
    from = at + token.length;
  }
  return found;
}

function markerNoise(text: string, name: string): boolean {
  return text.split(/\r?\n/u).some((line) => {
    if (!line.includes(`generated:${name}`)) return false;
    return !new RegExp(`^<!-- (?:/)?generated:${name} -->$`, 'u').test(line);
  });
}

function markerLine(text: string, at: number, token: string): boolean {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = text.indexOf('\n', at);
  const before = text.slice(lineStart, at);
  const after =
    lineEnd === -1 ? text.slice(at + token.length) : text.slice(at + token.length, lineEnd);
  return before === '' && after.trim() === '';
}

function locateBlock(text: string, file: string, name: string): Answer<LocatedBlock> {
  const startToken = `<!-- generated:${name} -->`;
  const endToken = `<!-- /generated:${name} -->`;
  const starts = occurrences(text, startToken);
  const ends = occurrences(text, endToken);
  if (starts.length !== 1 || ends.length !== 1 || markerNoise(text, name)) {
    return invalid(file, `marker error for ${name}: expected one exact start and end marker`);
  }
  const start = starts[0];
  const end = ends[0];
  if (start === undefined || end === undefined) {
    return invalid(file, `marker error for ${name}: marker position is missing`);
  }
  if (
    end < start + startToken.length ||
    !markerLine(text, start, startToken) ||
    !markerLine(text, end, endToken)
  ) {
    return invalid(
      file,
      `marker error for ${name}: markers are reversed, nested or not on their own lines`,
    );
  }
  return ok({ contentStart: start + startToken.length, contentEnd: end });
}

function readBoth(
  guideFile: string,
  matrixFile: string,
): Answer<{ readonly guide: string; readonly matrix: string }> {
  const guide = readText(guideFile);
  if (guide.kind !== 'ok') return guide;
  const matrix = readText(matrixFile);
  if (matrix.kind !== 'ok') return matrix;
  return ok({ guide: guide.value, matrix: matrix.value });
}

function locatedBlocks(
  guide: string,
  file: string,
): Answer<readonly { readonly name: string; readonly range: LocatedBlock }[]> {
  const audit = locateBlock(guide, file, AUDIT);
  if (audit.kind !== 'ok') return audit;
  const rules = locateBlock(guide, file, RULES);
  if (rules.kind !== 'ok') return rules;
  if (audit.value.contentEnd > rules.value.contentStart)
    return invalid(file, `marker error: ${AUDIT} must precede ${RULES}`);
  return ok([
    { name: AUDIT, range: audit.value },
    { name: RULES, range: rules.value },
  ]);
}

function applyOutputs(
  guide: string,
  blocks: readonly { readonly name: string; readonly range: LocatedBlock }[],
  outputs: Readonly<Record<string, string>>,
): string {
  let updated = guide;
  for (const { name, range } of blocks.toReversed()) {
    const output = outputs[name] ?? '';
    updated = `${updated.slice(0, range.contentStart)}${output}${updated.slice(range.contentEnd)}`;
  }
  return updated;
}

function prepareWrite(guideFile: string, matrixFile: string): Answer<PreparedWrite> {
  const inputs = readBoth(guideFile, matrixFile);
  if (inputs.kind !== 'ok') return inputs;
  const blocks = locatedBlocks(inputs.value.guide, guideFile);
  if (blocks.kind !== 'ok') return blocks;
  const rendered = renderBlocks(inputs.value.matrix, matrixFile);
  if (rendered.kind !== 'ok') return rendered;
  const lineEnding = inputs.value.guide.includes('\r\n') ? '\r\n' : '\n';
  const outputs = Object.fromEntries(
    Object.entries(rendered.value).map(([name, text]) => [name, text.replaceAll('\n', lineEnding)]),
  );
  const stale = blocks.value
    .filter(
      ({ name, range }) =>
        inputs.value.guide.slice(range.contentStart, range.contentEnd) !== outputs[name],
    )
    .map(({ name }) => name);
  return ok({
    guide: inputs.value.guide,
    matrix: inputs.value.matrix,
    updated: applyOutputs(inputs.value.guide, blocks.value, outputs),
    stale,
  });
}

function staleError(names: readonly string[]): Answer<never> {
  return err(
    new ToolIoError({
      code: 'STALE_TABLES',
      message: `generated blocks ${names.join(', ')} differ; run ${COMMAND}`,
    }),
  );
}

function cleanupFailure(temp: string, failure: ToolIoFailure): Answer<never> {
  const removed = removePath(temp);
  if (removed.kind !== 'failure') return err(failure);
  return err(
    new ToolIoError({
      message: `${failure.message}; cleanup failed for ${temp}: ${removed.error.message}`,
      code: failure.code,
      cause: [failure.cause, removed.error.cause],
    }),
  );
}

function stageAndMove(
  temporary: string,
  guideFile: string,
  matrixFile: string,
  prepared: PreparedWrite,
): Answer<void> {
  const staged = writeFile(temporary, prepared.updated);
  if (staged.kind !== 'ok') return staged;
  const current = readBoth(guideFile, matrixFile);
  if (current.kind !== 'ok') return current;
  if (current.value.guide !== prepared.guide || current.value.matrix !== prepared.matrix) {
    return invalid(guideFile, 'inputs changed during catalogue table generation');
  }
  return movePath(temporary, guideFile);
}

function publish(guideFile: string, matrixFile: string, prepared: PreparedWrite): Answer<void> {
  const temporary = `${guideFile}.${process.pid}.${randomUUID()}.tmp`;
  const published = stageAndMove(temporary, guideFile, matrixFile, prepared);
  if (published.kind !== 'failure') return published;
  return cleanupFailure(temporary, published.error);
}

function syncCatalogueTables(
  guideFile: string,
  matrixFile: string,
  mode: 'check' | 'write',
): Answer<void> {
  const prepared = prepareWrite(guideFile, matrixFile);
  if (prepared.kind !== 'ok') return prepared;
  if (prepared.value.stale.length === 0) return ok(undefined);
  if (mode === 'check') return staleError(prepared.value.stale);
  return publish(guideFile, matrixFile, prepared.value);
}

class CatalogueTablesExit extends NamedError('CatalogueTablesExit')<{ readonly code: number }> {}

const isMain =
  argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(argv[1])).href;
if (isMain) {
  runMain(
    op<{ errors: CatalogueTablesExit }>('catalogue-tables-entry')(async (context) => {
      const guide = path.join(REPOSITORY_ROOT, 'docs/agent-guide/agent-guide.md');
      const matrix = path.join(REPOSITORY_ROOT, 'docs/architecture/arc42/G3.md');
      const outcome = await Promise.resolve(syncCatalogueTables(guide, matrix, 'write'));
      if (outcome.kind === 'defect') return panic(outcome.defect);
      if (outcome.kind === 'failure') {
        stderr.write(`${outcome.error.message}\n`);
        return context.fail(new CatalogueTablesExit({ code: 1 }));
      }
      return 0;
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}

export { syncCatalogueTables };
