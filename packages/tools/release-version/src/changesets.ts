import { ok } from '@better-effect/kernel';
import path from 'node:path';
import { listNames, pathExists } from './airlocks/file-system.ts';
import {
  CHANGESET_DIR,
  CONTINUATION_LINE,
  ENTRY_LINE,
  FENCE,
  NOT_A_CHANGESET,
  YAML_COMMENT,
} from './constants.ts';
import { fail } from './errors.ts';
import type { Step } from './errors.ts';
import { readText } from './manifests.ts';

export function markdownFiles(root: string, folder: string): Step<readonly string[]> {
  const full = path.join(root, folder);
  if (!pathExists(full)) return ok([]);
  const names = listNames(full);
  if (names.kind !== 'ok') return names;
  return ok(
    names.value
      .filter((name) => name.endsWith('.md') && !NOT_A_CHANGESET.test(name))
      .map((name) => `${folder}/${name}`),
  );
}

function unsupportedChangeset(file: string): Step<never> {
  return fail(
    `${file}: unsupported front matter; between two --- lines, write each release as 'package': patch`,
  );
}

function frontMatter(file: string, text: string): Step<readonly string[]> {
  const [first, ...rest] = text.trimStart().split(/\r?\n/u);
  const end = rest.findIndex((line) => line.trim() === FENCE);
  if (first?.trimEnd() !== FENCE || end < 0) return unsupportedChangeset(file);
  return ok(
    rest
      .slice(0, end)
      .map((line) => line.replace(YAML_COMMENT, ''))
      .filter((line) => line.trim() !== ''),
  );
}

function declaredBumps(file: string, text: string): Step<readonly string[]> {
  const lines = frontMatter(file, text);
  if (lines.kind !== 'ok') return lines;
  const bumps: string[] = [];
  let awaitsBump = false;
  for (const line of lines.value) {
    const match: RegExpExecArray | null = (awaitsBump ? CONTINUATION_LINE : ENTRY_LINE).exec(line);
    if (match === null) return unsupportedChangeset(file);
    const bump: string | undefined = match[2];
    awaitsBump = bump === undefined;
    if (bump !== undefined) bumps.push(bump);
  }
  return awaitsBump ? unsupportedChangeset(file) : ok(bumps);
}

export function majorChangesets(root: string): Step<readonly string[]> {
  const files = markdownFiles(root, CHANGESET_DIR);
  if (files.kind !== 'ok') return files;
  const majors: string[] = [];
  for (const file of files.value) {
    const text = readText(root, file);
    if (text.kind !== 'ok') return text;
    const bumps = declaredBumps(file, text.value);
    if (bumps.kind !== 'ok') return bumps;
    if (bumps.value.includes('major')) majors.push(file);
  }
  return ok(majors);
}
