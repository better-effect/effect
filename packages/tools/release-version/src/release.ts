import { ok } from '@better-effect/kernel';
import { callRunner, runChangesetVersion } from './airlocks/changeset-process.ts';
import {
  ALPHA_VERSION_PATTERN,
  BOOTSTRAP_FLAG,
  BOOTSTRAP_SOURCE_VERSION,
  BOOTSTRAP_TARGET_VERSION,
  CONFIG_FILE,
  CONSUMED_DIR,
  PRE_FILE,
  PRERELEASE_MODE,
  PRERELEASE_TAG,
} from './constants.ts';
import type { VersionRunner } from './constants.ts';
import { fail } from './errors.ts';
import type { Step } from './errors.ts';
import { majorChangesets, markdownFiles } from './changesets.ts';
import { readVersionConstants, syncVersionConstants } from './literals.ts';
import { members, readGroupVersion, readJson, writeManifestVersion } from './manifests.ts';
import type { Member } from './manifests.ts';
import { restoringOnFailure } from './restore.ts';

function checkNeverCommits(root: string): Step<void> {
  const config = readJson(root, CONFIG_FILE);
  if (config.kind !== 'ok') return config;
  const { commit } = config.value;
  return commit === false
    ? ok(undefined)
    : fail(
        `${CONFIG_FILE}: commit must be false, got ${JSON.stringify(commit)}; release:version never commits`,
      );
}

function checkPrereleaseMode(root: string): Step<void> {
  const pre = readJson(root, PRE_FILE);
  if (pre.kind !== 'ok') return pre;
  const { mode, tag } = pre.value;
  return mode === PRERELEASE_MODE && tag === PRERELEASE_TAG
    ? ok(undefined)
    : fail(
        `${PRE_FILE}: expected prerelease mode "${PRERELEASE_MODE}" with tag "${PRERELEASE_TAG}", got mode ${JSON.stringify(mode)} and tag ${JSON.stringify(tag)}`,
      );
}

function checkLiterals(root: string, expected: string): Step<void> {
  const constants = readVersionConstants(root);
  if (constants.kind !== 'ok') return constants;
  const wrong = constants.value.find((constant) => constant.version !== expected);
  return wrong === undefined
    ? ok(undefined)
    : fail(`${wrong.file}: ${wrong.name} reads ${wrong.version}, expected ${expected}`);
}

function checkNoMajor(root: string): Step<void> {
  const majors = majorChangesets(root);
  if (majors.kind !== 'ok') return majors;
  return majors.value.length === 0
    ? ok(undefined)
    : fail(
        `a major changeset would leave the 0.1 line: ${majors.value.join(', ')}; write a breaking change as minor`,
      );
}

function checkGroupVersion(root: string): Step<void> {
  const version = readGroupVersion(root);
  if (version.kind !== 'ok') return version;
  if (version.value === BOOTSTRAP_SOURCE_VERSION) {
    return fail(
      `the group is still at ${version.value}: run pnpm release:version ${BOOTSTRAP_FLAG} once first`,
    );
  }
  if (!ALPHA_VERSION_PATTERN.test(version.value)) {
    return fail(`the group version ${version.value} is off the 0.1.0-alpha.N line`);
  }
  return checkLiterals(root, version.value);
}

function checkReleaseStart(root: string): Step<void> {
  for (const check of [checkNeverCommits, checkPrereleaseMode, checkNoMajor, checkGroupVersion]) {
    const checked = check(root);
    if (checked.kind !== 'ok') return checked;
  }
  return ok(undefined);
}

export function releaseVersion(
  root: string,
  run: VersionRunner = runChangesetVersion,
): Step<string> {
  const started = checkReleaseStart(root);
  if (started.kind !== 'ok') return started;
  return restoringOnFailure(root, () => {
    const ran = callRunner(run, root);
    if (ran.kind !== 'ok') return ran;
    const next = readGroupVersion(root);
    if (next.kind !== 'ok') return next;
    if (!ALPHA_VERSION_PATTERN.test(next.value)) {
      return fail(
        `changeset version produced ${next.value}, which is off the 0.1.0-alpha.N line; the tree is restored`,
      );
    }
    const synced = syncVersionConstants(root, next.value);
    return synced.kind === 'ok' ? ok(next.value) : synced;
  });
}

function checkBootstrapStart(root: string): Step<readonly Member[]> {
  const mode = checkPrereleaseMode(root);
  if (mode.kind !== 'ok') return mode;
  const consumed = markdownFiles(root, CONSUMED_DIR);
  if (consumed.kind !== 'ok') return consumed;
  if (consumed.value.length > 0) {
    return fail(
      `consumed changesets exist, so a release has already run: ${consumed.value.join(', ')}`,
    );
  }
  const group = members(root);
  if (group.kind !== 'ok') return group;
  const moved = group.value.find((member) => member.version !== BOOTSTRAP_SOURCE_VERSION);
  if (moved !== undefined) {
    return fail(
      `${moved.file}: ${moved.name} reads ${moved.version}, the bootstrap starts from ${BOOTSTRAP_SOURCE_VERSION}`,
    );
  }
  const literals = checkLiterals(root, BOOTSTRAP_SOURCE_VERSION);
  return literals.kind === 'ok' ? group : literals;
}

export function bootstrapAlpha(root: string): Step<readonly string[]> {
  const group = checkBootstrapStart(root);
  if (group.kind !== 'ok') return group;
  return restoringOnFailure(root, () => {
    for (const member of group.value) {
      const written = writeManifestVersion(root, member.file, BOOTSTRAP_TARGET_VERSION);
      if (written.kind !== 'ok') return written;
    }
    const sites = syncVersionConstants(root, BOOTSTRAP_TARGET_VERSION);
    if (sites.kind !== 'ok') return sites;
    return ok([...group.value.map((member) => member.file), ...sites.value]);
  });
}
