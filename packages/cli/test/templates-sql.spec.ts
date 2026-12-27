import { it, expect, afterAll, describe } from '@rstest/core';
import { TEMPLATES } from '../src/generate.ts';
import { sqlTemplate } from '../src/templates/sql.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { readFileText, cleanupProjects } from './support/project.ts';
import {
  DRIVER_MODULES,
  importOf,
  written,
  FAILURES_ID,
  moduleId,
  PACKAGES_STYLE,
  present,
  IMPORT_STYLES,
  EXTENSIONS,
  NO_RETRY_TEXT,
  FIXTURE_TIMEOUT_MS,
  EXISTING_IDS,
} from './support/templates-sql-cases.ts';
import { generated, fixture } from './support/templates-sql-fixture.ts';

afterAll(cleanupProjects);

describe('cli/templates-sql', () => {
  it('[SQ-01] an import of one driver airlock writes sql-failures.ts and that driver, in registry order (valid)', async () => {
    for (const module of DRIVER_MODULES) {
      const { dir, result } = await generated({ 'src/a.ts': importOf(module) });
      expect(result).toStrictEqual([written(FAILURES_ID), written(moduleId(module))]);
      for (const id of [FAILURES_ID, moduleId(module)]) {
        const template = sqlTemplate(id === FAILURES_ID ? 'sql-failures' : module);
        expect(await readFileText(dir, id)).toBe(
          `// better-effect template ${id} ${CLI_VERSION}\n${template.text(PACKAGES_STYLE)}`,
        );
      }
    }
  });

  it('[SQ-02] an import of all three driver airlocks writes airlocks/sql-failures.ts once and airlocks/pg.ts, airlocks/mysql.ts and airlocks/sqlite.ts, four entries in all (valid)', async () => {
    const source = DRIVER_MODULES.map(importOf).join('');
    const { result } = await generated({ 'src/a.ts': source });
    expect(result).toStrictEqual([
      written(FAILURES_ID),
      ...DRIVER_MODULES.map((module) => written(moduleId(module))),
    ]);
  });

  it('[SQ-03] a file that is already there is never overwritten, whichever of the two it is (valid)', async () => {
    const mineFailures = await generated({
      'src/a.ts': importOf('pg'),
      [FAILURES_ID]: '// mine\n',
    });
    expect(mineFailures.result).toStrictEqual([present(FAILURES_ID), written(moduleId('pg'))]);
    expect(await readFileText(mineFailures.dir, FAILURES_ID)).toBe('// mine\n');
    const minePg = await generated({ 'src/a.ts': importOf('pg'), [moduleId('pg')]: '// mine\n' });
    expect(minePg.result).toStrictEqual([written(FAILURES_ID), present(moduleId('pg'))]);
    expect(await readFileText(minePg.dir, moduleId('pg'))).toBe('// mine\n');
  });

  it('[SQ-04] every driver text names sql-failures with the project extension and carries retryOnError: false (valid)', () => {
    for (const importStyle of IMPORT_STYLES) {
      for (const extension of EXTENSIONS) {
        for (const module of DRIVER_MODULES) {
          const text = sqlTemplate(module).text({ importStyle, extension });
          expect(text, `${module} ${importStyle} ${extension}`).toContain(
            `from './sql-failures${extension}'`,
          );
          expect(text, `${module} ${importStyle} ${extension}`).toContain(NO_RETRY_TEXT);
        }
      }
    }
  });

  it(
    '[SQ-04] the four texts of the packages style type-check under strict (valid)',
    async () => {
      const { tsc } = await fixture();
      expect(tsc.output).toBe('');
      expect(tsc.code).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it('[SQ-17] a file that imports the six existing modules writes exactly those six, in registry order, with the current texts (valid)', async () => {
    const existing = Object.values(TEMPLATES)
      .map((template) => template.path)
      .filter((id) => EXISTING_IDS.includes(id));
    expect(existing).toStrictEqual(EXISTING_IDS);
    const imports = EXISTING_IDS.map(
      (id, index) =>
        `import { v${String(index)} } from '../${id}';\nexport { v${String(index)} };\n`,
    ).join('');
    const { dir, result } = await generated({ 'src/a.ts': imports });
    expect(result.map((entry) => entry.module)).toStrictEqual(EXISTING_IDS);
    expect(result.every((entry) => entry.status === 'written')).toBe(true);
    for (const template of Object.values(TEMPLATES)) {
      if (!EXISTING_IDS.includes(template.path)) continue;
      const line = template.path.startsWith('airlocks/')
        ? `// better-effect template ${template.path} ${CLI_VERSION}\n`
        : '';
      expect(await readFileText(dir, template.path)).toBe(
        `${line}${template.text(PACKAGES_STYLE)}`,
      );
    }
  });
});
