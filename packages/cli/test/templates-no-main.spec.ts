import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const MAIN_ID = 'airlocks/main.ts';
const UNKNOWN_ID = 'airlocks/unknown.ts';

afterAll(cleanupProjects);

describe('the process main is no generated module', () => {
  it('[NM-01] an import of a process main module writes no file', async () => {
    const dir = await makeProject({
      'src/a.ts': `import { runMain } from '../${MAIN_ID}';\nexport const start = runMain;\n`,
    });
    const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
    expect(result).toStrictEqual([]);
    expect(existsSync(join(dir, MAIN_ID))).toBe(false);
  });

  it('[NM-02] the templates hold no process main', () => {
    expect(Object.keys(TEMPLATES)).not.toContain(MAIN_ID);
  });

  it('[NM-03] [regression] an import of only the unknown module still writes its file', async () => {
    const dir = await makeProject({
      'src/a.ts': `import { UnknownFailure } from '../${UNKNOWN_ID}';\nexport const failure = UnknownFailure;\n`,
    });
    const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
    expect(result).toStrictEqual([{ module: UNKNOWN_ID, path: UNKNOWN_ID, status: 'written' }]);
    expect(await readFileText(dir, UNKNOWN_ID)).toBe(
      `// better-effect template ${UNKNOWN_ID} ${CLI_VERSION}\n${TEMPLATES[UNKNOWN_ID].text({ importStyle: 'packages', extension: '.ts' })}`,
    );
  });
});
