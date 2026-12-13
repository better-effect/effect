import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const LIBRARY_TAG = 'scope:lib';
export const REPO_ROOT: string = path.resolve(import.meta.dirname, '../../../../..');
const PROJECT_FILE = 'project.json';

function tagsOf(file: string): readonly unknown[] {
  const project: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const tags: unknown =
    typeof project === 'object' && project !== null ? Reflect.get(project, 'tags') : [];
  return Array.isArray(tags) ? tags : [];
}

export function libraryPackages(root: string): readonly string[] {
  const packages = path.join(root, 'packages');
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => existsSync(path.join(packages, name, PROJECT_FILE)))
    .filter((name) => tagsOf(path.join(packages, name, PROJECT_FILE)).includes(LIBRARY_TAG))
    .toSorted();
}
