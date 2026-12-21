import { ok, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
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
import type { ReleaseTree, VersionRunner } from './constants.ts';
import { fail } from './errors.ts';
import type { Step } from './errors.ts';
import { majorChangesets, markdownFiles } from './changesets.ts';
import { readVersionConstants, syncVersionConstants } from './literals.ts';
import { members, readGroupVersion, readJson, writeManifestVersion } from './manifests.ts';
import type { Member } from './manifests.ts';
import { restoringOnFailure, restoringOnFailureOf } from './restore.ts';

function checkNeverCommits({ root }: ReleaseTree): Step<void> {
  const config = readJson(root, CONFIG_FILE);
  if (config.kind !== 'ok') return config;
  const { commit } = config.value;
  return commit === false
    ? ok(undefined)
    : fail(
        `${CONFIG_FILE}: commit must be false, got ${JSON.stringify(commit)}; release:version never commits`,
      );
}

function checkPrereleaseMode({ root }: ReleaseTree): Step<void> {
  const pre = readJson(root, PRE_FILE);
  if (pre.kind !== 'ok') return pre;
  const { mode, tag } = pre.value;
  return mode === PRERELEASE_MODE && tag === PRERELEASE_TAG
    ? ok(undefined)
    : fail(
        `${PRE_FILE}: expected prerelease mode "${PRERELEASE_MODE}" with tag "${PRERELEASE_TAG}", got mode ${JSON.stringify(mode)} and tag ${JSON.stringify(tag)}`,
      );
}

function checkLiterals(tree: ReleaseTree, expected: string): Step<void> {
  const constants = readVersionConstants(tree);
  if (constants.kind !== 'ok') return constants;
  const wrong = constants.value.find((constant) => constant.version !== expected);
  return wrong === undefined
    ? ok(undefined)
    : fail(`${wrong.file}: ${wrong.name} reads ${wrong.version}, expected ${expected}`);
}

function checkNoMajor({ root }: ReleaseTree): Step<void> {
  const majors = majorChangesets(root);
  if (majors.kind !== 'ok') return majors;
  return majors.value.length === 0
    ? ok(undefined)
    : fail(
        `a major changeset would leave the 0.1 line: ${majors.value.join(', ')}; write a breaking change as minor`,
      );
}

function checkGroupVersion(tree: ReleaseTree): Step<void> {
  const version = readGroupVersion(tree);
  if (version.kind !== 'ok') return version;
  if (version.value === BOOTSTRAP_SOURCE_VERSION) {
    return fail(
      `the group is still at ${version.value}: run pnpm release:version ${BOOTSTRAP_FLAG} once first`,
    );
  }
  if (!ALPHA_VERSION_PATTERN.test(version.value)) {
    return fail(`the group version ${version.value} is off the 0.1.0-alpha.N line`);
  }
  return checkLiterals(tree, version.value);
}

function checkReleaseStart(tree: ReleaseTree): Step<void> {
  for (const check of [checkNeverCommits, checkPrereleaseMode, checkNoMajor, checkGroupVersion]) {
    const checked = check(tree);
    if (checked.kind !== 'ok') return checked;
  }
  return ok(undefined);
}

const versioned = (tree: ReleaseTree, run: VersionRunner): Op<Step<string>> =>
  op('changeset-version')(async () => {
    const ran = callRunner(run, tree.root);
    if (ran.kind !== 'ok') return Promise.resolve(ran);
    const next = readGroupVersion(tree);
    if (next.kind !== 'ok') return Promise.resolve(next);
    if (!ALPHA_VERSION_PATTERN.test(next.value)) {
      return Promise.resolve(
        fail(
          `changeset version produced ${next.value}, which is off the 0.1.0-alpha.N line; the tree is restored`,
        ),
      );
    }
    const synced = syncVersionConstants(tree, next.value);
    return Promise.resolve(synced.kind === 'ok' ? ok(next.value) : synced);
  });

export const releaseVersion = (
  tree: ReleaseTree,
  run: VersionRunner = runChangesetVersion,
): Op<Step<string>> =>
  op('release-version')(async (ctx) => {
    const started = checkReleaseStart(tree);
    if (started.kind !== 'ok') return started;
    return ctx.use(restoringOnFailureOf(tree, versioned(tree, run)));
  });

function checkBootstrapStart(tree: ReleaseTree): Step<readonly Member[]> {
  const mode = checkPrereleaseMode(tree);
  if (mode.kind !== 'ok') return mode;
  const consumed = markdownFiles(tree.root, CONSUMED_DIR);
  if (consumed.kind !== 'ok') return consumed;
  if (consumed.value.length > 0) {
    return fail(
      `consumed changesets exist, so a release has already run: ${consumed.value.join(', ')}`,
    );
  }
  const group = members(tree);
  if (group.kind !== 'ok') return group;
  const moved = group.value.find((member) => member.version !== BOOTSTRAP_SOURCE_VERSION);
  if (moved !== undefined) {
    return fail(
      `${moved.file}: ${moved.name} reads ${moved.version}, the bootstrap starts from ${BOOTSTRAP_SOURCE_VERSION}`,
    );
  }
  const literals = checkLiterals(tree, BOOTSTRAP_SOURCE_VERSION);
  return literals.kind === 'ok' ? group : literals;
}

export function bootstrapAlpha(tree: ReleaseTree): Step<readonly string[]> {
  const group = checkBootstrapStart(tree);
  if (group.kind !== 'ok') return group;
  return restoringOnFailure(tree, () => {
    for (const member of group.value) {
      const written = writeManifestVersion(tree.root, member.file, BOOTSTRAP_TARGET_VERSION);
      if (written.kind !== 'ok') return written;
    }
    const sites = syncVersionConstants(tree, BOOTSTRAP_TARGET_VERSION);
    if (sites.kind !== 'ok') return sites;
    return ok([...group.value.map((member) => member.file), ...sites.value]);
  });
}
