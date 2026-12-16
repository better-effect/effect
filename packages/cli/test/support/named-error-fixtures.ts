import { join } from 'node:path';
import ts from 'typescript';
import { collectMechanicalFixes } from '../../src/check/fix.ts';
import { missingNamedErrorGenerator } from '../../src/check/named-error-generator.ts';
import { linkWorkspace, makeProject, realPorts } from './project.ts';
import { promiseOfOp } from '../../src/airlocks/op-promise.ts';

export const CORE_PACKAGE = JSON.stringify({
  name: 'fixture',
  type: 'module',
  dependencies: { '@better-effect/core': '1.0.0' },
});

export const FIND_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const find = op<{ errors: NotFound }>('find')(async (c) => {",
  "  const id = 'user-1';",
  '  return c.fail(new NotFound({ id }));',
  '});',
  '',
].join('\n');

export async function coreProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({ 'package.json': CORE_PACKAGE, ...files });
  await linkWorkspace(dir, ['core']);
  return dir;
}

export async function generate(
  dir: string,
  scope: readonly string[] = [],
): Promise<ReadonlyMap<string, string>> {
  const fixes = await promiseOfOp(
    collectMechanicalFixes(dir, realPorts, [missingNamedErrorGenerator], scope),
  );
  return fixes.texts;
}

export function diagnosticsOf(dir: string, file: string): readonly string[] {
  const configPath = join(dir, 'tsconfig.json');
  const read = ts.sys.readFile(configPath);
  if (read === undefined) return [];
  const parsed = ts.parseJsonConfigFileContent(
    ts.parseConfigFileTextToJson(configPath, read).config ?? {},
    ts.sys,
    dir,
  );
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const source = program.getSourceFile(join(dir, file));
  if (source === undefined) return [];
  return ts
    .getPreEmitDiagnostics(program, source)
    .map(
      (diagnostic) =>
        `TS${String(diagnostic.code)}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`,
    );
}
