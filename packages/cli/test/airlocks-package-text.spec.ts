import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { PackageTextMissing, readPackageText } from '../src/airlocks/package-text.ts';
import { cleanupProjects, makeProject } from './support/project.ts';

const PACKAGE_NAME = '@example/tables';
const TEXT_PATH = 'src/airlock/table.ts';
const TEXT = "export const title = 'Zürich';\n";

async function importerWithPackage(): Promise<string> {
  const dir = await makeProject({
    [`node_modules/${PACKAGE_NAME}/package.json`]: JSON.stringify({
      name: PACKAGE_NAME,
      version: '1.2.3',
    }),
    [`node_modules/${PACKAGE_NAME}/${TEXT_PATH}`]: TEXT,
  });
  return join(dir, 'importer.ts');
}

afterAll(cleanupProjects);

describe('cli/airlocks/package-text', () => {
  it('[PTX-01] [regression] a file of an installed package is read as UTF-8 text', async () => {
    const from = await importerWithPackage();
    expect(readPackageText(PACKAGE_NAME, TEXT_PATH, from)).toStrictEqual({
      kind: 'ok',
      value: TEXT,
    });
  });

  it('[PTX-02] [regression] a package that is not installed gives a PackageTextMissing with the package and the path', async () => {
    const from = await importerWithPackage();
    const read = readPackageText('@example/absent', TEXT_PATH, from);
    const error = read.kind === 'failure' ? read.error : undefined;
    expect(error).toBeInstanceOf(PackageTextMissing);
    expect(error?.packageName).toBe('@example/absent');
    expect(error?.path).toBe(TEXT_PATH);
    expect(error?.cause).toBeDefined();
  });

  it('[PTX-03] [regression] a file that the package does not hold gives a PackageTextMissing with the package and the path', async () => {
    const from = await importerWithPackage();
    const read = readPackageText(PACKAGE_NAME, 'src/airlock/absent.ts', from);
    const error = read.kind === 'failure' ? read.error : undefined;
    expect(error).toBeInstanceOf(PackageTextMissing);
    expect(error?.packageName).toBe(PACKAGE_NAME);
    expect(error?.path).toBe('src/airlock/absent.ts');
    expect(error?.cause).toBeDefined();
  });
});
