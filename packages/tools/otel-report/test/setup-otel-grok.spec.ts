import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { bedAt, runSetup, TIMEOUT, writeFile } from './setup-fixture.ts';
import type { Bed } from './setup-fixture.ts';

const CONFIG = 'model = "grok-x"\n\n[ui]\ntheme = "dark"\n';
const OWN = '[telemetry]\ntrace_upload = false\n';

describe('[setup-otel-grok] the setup puts the Grok OTEL settings where the CLI reads them', () => {
  let root = '';
  let bed: Bed = { home: '', base: '', bin: '' };
  let config = '';

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'setup-otel-grok-'));
    bed = bedAt(root);
    config = path.join(bed.home, '.grok/config.toml');
    writeFile(config, CONFIG);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[SOG-01] the install writes the block into the Grok config and the check passes',
    () => {
      runSetup(bed, []);
      const text = readFileSync(config, 'utf8');
      expect(text).toContain('telemetry.otel_endpoint = "http://127.0.0.1:4318"');
      expect(text).toContain('[ui]');
      expect(runSetup(bed, ['--check'])).toMatch(/OK {3}Grok /u);
    },
    TIMEOUT,
  );

  it(
    '[SOG-02] the check fails before the install and names the file',
    () => {
      expect(runSetup(bed, ['--check'])).toContain(`FAIL Grok (${config}`);
    },
    TIMEOUT,
  );

  it(
    '[SOG-03] [regression] the uninstall gives back the Grok config as it was',
    () => {
      runSetup(bed, []);
      runSetup(bed, ['--uninstall']);
      expect(readFileSync(config, 'utf8').trim()).toBe(CONFIG.trim());
    },
    TIMEOUT,
  );

  it(
    '[SOG-04] a config with its own telemetry table stays as it was, and the install says so',
    () => {
      writeFile(config, OWN);
      const out = runSetup(bed, []);
      expect(readFileSync(config, 'utf8')).toBe(OWN);
      expect(out).toContain('FAIL Grok');
      expect(out).toContain('[telemetry]');
    },
    TIMEOUT,
  );
});
