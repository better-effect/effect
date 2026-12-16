import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderOxlintrc } from './oxlint-config.ts';
import { REPO_ROOT } from './scopes.ts';

export const OXLINTRC = '.oxlintrc.json';

writeFileSync(path.join(REPO_ROOT, OXLINTRC), renderOxlintrc());
