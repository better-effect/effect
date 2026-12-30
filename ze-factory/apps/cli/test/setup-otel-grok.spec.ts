import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { bedAt, runSetup, TIMEOUT, writeFile } from './support/setup-fixture.ts';
import type { Bed } from './support/setup-fixture.ts';

const CONFIG = 'model = "grok-x"\n\n[ui]\ntheme = "dark"\n';
const OWN = '[telemetry]\ntrace_upload = false\n';
const OWN_OTEL = [
  '[telemetry]',
  'otel_enabled = true',
  'otel_metrics_exporter = "otlp"',
  'otel_logs_exporter = "otlp"',
  'otel_endpoint = "http://127.0.0.1:4318"',
  'otel_protocol = "http/protobuf"',
  '',
  '[ui]',
  'theme = "dark"',
  '',
].join('\n');
const OWN_OTHER_ENDPOINT = OWN_OTEL.replace('127.0.0.1:4318', '10.0.0.9:4318');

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

  it(
    '[SOG-05] an own telemetry table that holds each otel key passes the check and the install, and stays as it was',
    () => {
      writeFile(config, OWN_OTEL);
      expect(runSetup(bed, ['--check'])).toContain(
        `OK   Grok (${config}, otel keys in its own [telemetry] table)`,
      );
      expect(runSetup(bed, [])).toContain(
        `OK   Grok (${config}, otel keys in its own [telemetry] table)`,
      );
      expect(readFileSync(config, 'utf8')).toBe(OWN_OTEL);
    },
    TIMEOUT,
  );

  it(
    '[SOG-06] an own telemetry table with another endpoint fails the check and names the keys to set by hand',
    () => {
      writeFile(config, OWN_OTHER_ENDPOINT);
      expect(runSetup(bed, ['--check'])).toContain(
        `FAIL Grok (${config} has its own [telemetry] table: set the otel_* keys by hand)`,
      );
    },
    TIMEOUT,
  );

  it(
    '[SOG-07] an install that skips Grok and Codex leaves both configs as they were and still sets up Claude Code (valid)',
    () => {
      const codex = path.join(bed.home, '.codex/config.toml');
      const claude = path.join(bed.home, '.claude/settings.json');
      writeFile(codex, CONFIG);
      writeFile(claude, '{}');
      const out = runSetup(bed, ['--skip=grok', '--skip=codex']);
      expect(readFileSync(config, 'utf8')).toBe(CONFIG);
      expect(readFileSync(codex, 'utf8')).toBe(CONFIG);
      expect(readFileSync(claude, 'utf8')).toContain('OTEL_');
      expect(out).not.toMatch(/(?:OK|FAIL|SKIP) +(?:Grok|Codex)/u);
    },
    TIMEOUT,
  );

  it(
    '[SOG-08] a skip of an unknown harness, or with the uninstall, is refused and changes nothing (invalid)',
    () => {
      expect(runSetup(bed, ['--skip=ghost'])).toContain('--skip=ghost names no harness');
      expect(runSetup(bed, ['--uninstall', '--skip=grok'])).toContain('does not go with');
      expect(runSetup(bed, ['--skip=grok', '--wrong'])).toContain('unknown argument: --wrong');
      expect(readFileSync(config, 'utf8')).toBe(CONFIG);
    },
    TIMEOUT,
  );
});
