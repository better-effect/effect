import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderOxlintrc } from './oxlint-config.ts';

writeFileSync(path.resolve(import.meta.dirname, '../../../../.oxlintrc.json'), renderOxlintrc());
