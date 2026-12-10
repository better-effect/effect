import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { OXLINT_PRESET_FILES, renderOxlintPreset } from './presets.ts';

function writeOxlintPresets(): void {
  const outDir = path.resolve(import.meta.dirname, '../presets/oxlint');
  mkdirSync(outDir, { recursive: true });
  for (const name of OXLINT_PRESET_FILES) {
    writeFileSync(path.join(outDir, `${name}.json`), renderOxlintPreset(name));
  }
}

writeOxlintPresets();
