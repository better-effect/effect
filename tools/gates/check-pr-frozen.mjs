// tools/scripts/check-pr-frozen.ts
import { argv } from "node:process";

// packages/kernel/src/named-error.ts
var messageHooks = /* @__PURE__ */ new WeakMap();
function NamedError(tag) {
  class NamedBase extends Error {
    constructor(fields = {}) {
      const own = Reflect.get(fields, "message");
      const hook = messageHooks.get(new.target);
      super(typeof own === "string" ? own : hook !== void 0 ? hook(fields) : tag);
      for (const key of Reflect.ownKeys(fields)) {
        if (!Object.prototype.propertyIsEnumerable.call(fields, key)) continue;
        if (key === "name") continue;
        Object.defineProperty(this, key, {
          value: Reflect.get(fields, key),
          enumerable: true,
          writable: false,
          configurable: false
        });
      }
    }
    toJSON() {
      const wire = { name: tag };
      for (const key of Object.keys(this)) wire[key] = Reflect.get(this, key);
      return wire;
    }
  }
  Object.defineProperty(NamedBase.prototype, "name", {
    value: tag,
    enumerable: false,
    writable: false,
    configurable: true
  });
  return NamedBase;
}
var TimeoutBase = NamedError("TimeoutLimitError");
var TimeoutLimitError = class extends TimeoutBase {
};
messageHooks.set(
  TimeoutLimitError,
  (fields) => `timed out after ${String(Reflect.get(fields, "ms"))} ms`
);

// packages/kernel/src/panic.ts
function panic(thrown) {
  throw thrown;
}

// packages/kernel/src/result.ts
function ok(value) {
  return { kind: "ok", value };
}
function err(error) {
  return { kind: "failure", error };
}
var UnwrapError = class extends NamedError("UnwrapError") {
};

// packages/kernel/src/internal/context.ts
var NEVER_ABORTED_SIGNAL = new AbortController().signal;
function abortReason(signal) {
  return signal.reason;
}
var HOST_TIMER_LIMIT = 2147483647;
function restOfWait(ms, elapsed) {
  const wholeMs = BigInt(Math.ceil(ms));
  const wholeElapsed = BigInt(Math.floor(elapsed));
  return wholeMs - wholeElapsed;
}
function monotonicReading() {
  return performance.now();
}
function sleepOnce(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortReason(signal));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal === void 0 ? void 0 : abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
async function sleepLong(ms, signal) {
  if (ms === Infinity) {
    for (; ; ) await sleepOnce(HOST_TIMER_LIMIT, signal);
  }
  const start = monotonicReading();
  const limit = BigInt(HOST_TIMER_LIMIT);
  for (let rest = restOfWait(ms, 0); rest > 0n; rest = restOfWait(ms, monotonicReading() - start)) {
    await sleepOnce(rest > limit ? HOST_TIMER_LIMIT : Number(rest), signal);
  }
}
function sleepOn(ms, options) {
  const signal = options?.signal ?? void 0;
  return ms > HOST_TIMER_LIMIT ? sleepLong(ms, signal) : sleepOnce(ms, signal);
}
var REAL_CLOCK = {
  now: () => Date.now(),
  sleep: sleepOn,
  monotonic: monotonicReading
};
var DEFAULT_RANDOM = () => Math.random();
function wholeAttempt(ctx) {
  const attempt = ctx?.attempt ?? 1;
  if (!Number.isInteger(attempt) || attempt < 1) {
    return panic(new RangeError("attempt must be a whole number of 1 or more"));
  }
  return attempt;
}
function resolveContext(ctx) {
  return {
    ...ctx,
    signal: ctx?.signal ?? NEVER_ABORTED_SIGNAL,
    clock: ctx?.clock ?? REAL_CLOCK,
    random: ctx?.random ?? DEFAULT_RANDOM,
    attempt: wholeAttempt(ctx)
  };
}
function monotonicNow(clock) {
  return clock.monotonic === void 0 ? clock.now() : clock.monotonic();
}
function isAborted(signal) {
  return signal?.aborted === true;
}

// packages/kernel/src/internal/ending.ts
var ENDING_SINK = /* @__PURE__ */ Symbol.for("@better-effect/core/ending");
var ENDING_LISTENERS = /* @__PURE__ */ Symbol.for("@better-effect/kernel/ending-listeners");
function reportEnding(ctx, record) {
  const ending = ctx;
  const sink = ending?.[ENDING_SINK];
  sink?.(record);
}
function isListeners(value) {
  return value instanceof Set;
}
function listenersOf(ctx) {
  const held = Object.hasOwn(ctx, ENDING_LISTENERS) ? Reflect.get(ctx, ENDING_LISTENERS) : void 0;
  if (isListeners(held)) {
    return held;
  }
  const fresh = /* @__PURE__ */ new Set();
  Object.defineProperty(ctx, ENDING_LISTENERS, {
    value: fresh,
    writable: false,
    configurable: false,
    enumerable: false
  });
  Object.defineProperty(ctx, ENDING_SINK, {
    value: (record) => {
      for (const each of fresh) {
        each(record);
      }
    },
    writable: true,
    configurable: true,
    enumerable: true
  });
  return fresh;
}
function attach(ctx, listener) {
  if (ctx !== void 0 && Object.isExtensible(ctx)) {
    const active = listenersOf(ctx);
    active.add(listener);
    return {
      ctx,
      detach: () => {
        active.delete(listener);
      }
    };
  }
  return { ctx: { ...ctx, [ENDING_SINK]: listener }, detach: () => void 0 };
}
function withSink(ctx) {
  const records = [];
  const attached = attach(ctx, (record) => {
    records.push(record);
  });
  return {
    ctx: attached.ctx,
    release: attached.detach,
    find: (value) => {
      for (let i = records.length - 1; i >= 0; i -= 1) {
        const record = records[i];
        if (record !== void 0 && Object.is(record.value, value)) {
          return record;
        }
      }
      return void 0;
    }
  };
}

// packages/kernel/src/internal/invoke.ts
var MAX_SYNC_DEPTH = 1e3;
var depth = 0;
function invoke(op, deps, ctx) {
  if (depth >= MAX_SYNC_DEPTH) {
    return Promise.resolve().then(async () => direct(await op(deps, ctx)));
  }
  depth += 1;
  try {
    return op(deps, ctx).then(direct);
  } catch (thrown) {
    return rejectWith(thrown);
  } finally {
    depth -= 1;
  }
}
function direct(result) {
  if (result.kind === "ok" || result.kind === "failure") return result;
  return panic(result.kind === "defect" ? result.defect : result.reason);
}
function rejectWith(reason) {
  return new Promise((_resolve, reject) => {
    reject(reason);
  });
}

// packages/kernel/src/guards.ts
function isFunction(value) {
  return typeof value === "function";
}
function isNonNegativeInteger(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}
function isNonNegativeSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function isNonNegativeFinite(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function propertyOf(value, key) {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : void 0;
}
function errorMessage(thrown) {
  return thrown instanceof Error ? thrown.message : String(thrown);
}
function outcomeMessage(outcome) {
  switch (outcome.kind) {
    case "ok":
      return "";
    case "failure":
      return outcome.error.message;
    case "defect":
      return errorMessage(outcome.defect);
    case "aborted":
      return errorMessage(outcome.reason);
    default:
      return outcome;
  }
}

// packages/kernel/src/internal/join.ts
var DEFAULT_DETACH_GRACE_MS = 3e4;
var JOIN_LIST = /* @__PURE__ */ Symbol.for("@better-effect/core/join");
function isJoin(value) {
  return propertyOf(value, "work") instanceof Set && isFunction(propertyOf(value, "signal")) && isFunction(propertyOf(value, "stop")) && typeof propertyOf(value, "users") === "number";
}
function joinOf(ctx) {
  if (ctx === void 0) return void 0;
  const held = Reflect.get(ctx, JOIN_LIST);
  return isJoin(held) ? held : void 0;
}
function checkedGrace(ctx) {
  const grace = ctx?.detachGraceMs ?? DEFAULT_DETACH_GRACE_MS;
  if (!(grace >= 0)) {
    return panic(new RangeError("detachGraceMs must be 0 or more (Infinity waits)"));
  }
  return grace;
}
function startGrace(ctx, controller) {
  const grace = checkedGrace(ctx);
  const owners = [ctx?.signal, ctx?.shutdown].filter(
    (signal) => signal !== void 0
  );
  const stop = new AbortController();
  if (grace === Infinity || owners.length === 0)
    return () => {
      stop.abort();
    };
  const owner = AbortSignal.any(owners);
  const begin = () => {
    (ctx?.clock ?? REAL_CLOCK).sleep(grace, { signal: stop.signal }).then(
      () => {
        controller.abort(owner.reason);
      },
      () => void 0
    );
  };
  if (owner.aborted) begin();
  else owner.addEventListener("abort", begin, { once: true, signal: stop.signal });
  return () => {
    stop.abort();
  };
}
async function drainWork(work, release) {
  try {
    while (work.size > 0) {
      const batch = [...work];
      await Promise.all(batch);
      for (const settled of batch) work.delete(settled);
    }
  } finally {
    release();
  }
}
function joinable(ctx) {
  if (ctx?.waitUntil !== void 0) {
    return { ctx, drain: async () => drainWork(/* @__PURE__ */ new Set(), () => void 0) };
  }
  const existing = joinOf(ctx);
  let target = ctx;
  let join;
  if (existing !== void 0) {
    join = existing;
    existing.users += 1;
  } else {
    let controller;
    let stopGrace = () => void 0;
    join = {
      work: /* @__PURE__ */ new Set(),
      signal: () => {
        if (controller === void 0) {
          const fresh = new AbortController();
          stopGrace = startGrace(ctx, fresh);
          controller = fresh;
        }
        return controller.signal;
      },
      stop: () => {
        stopGrace();
      },
      users: 1
    };
    if (ctx !== void 0 && Object.isExtensible(ctx)) {
      Object.defineProperty(ctx, JOIN_LIST, { value: join, configurable: true, enumerable: true });
    } else {
      const copy = { ...ctx, [JOIN_LIST]: join };
      target = copy;
    }
  }
  const mine = join;
  const release = () => {
    mine.users -= 1;
    if (mine.users === 0) {
      mine.stop();
      if (ctx !== void 0) Reflect.deleteProperty(ctx, JOIN_LIST);
    }
  };
  const { work } = join;
  return {
    ctx: target,
    drain: async () => drainWork(work, release)
  };
}

// packages/kernel/src/outcome.ts
function withLost(ending, lost) {
  return lost === void 0 || lost.length === 0 ? ending : { ...ending, errors: lost };
}
function thrownResult(thrown, record, signal) {
  const ending = isAborted(signal) && thrown === signal?.reason || record?.kind === "aborted" ? { kind: "aborted", reason: thrown } : { kind: "defect", defect: thrown };
  return withLost(ending, record?.errors);
}
function settle(target) {
  return async (deps, ctx) => {
    const sink = withSink(ctx);
    try {
      const result = await invoke(target, deps, sink.ctx);
      if (result.kind === "ok") {
        return ok({ kind: "ok", value: result.value });
      }
      const record = sink.find(result.error);
      return ok(
        withLost(
          { kind: "failure", error: result.error },
          record?.kind === "failure" ? record.errors : void 0
        )
      );
    } catch (thrown) {
      return ok(thrownResult(thrown, sink.find(thrown), ctx?.signal));
    } finally {
      sink.release();
    }
  };
}

// packages/kernel/src/run.ts
async function run(target, deps, ctx) {
  const joined = joinable(ctx);
  try {
    const result = await settle(target)(deps ?? {}, joined.ctx);
    if (result.kind === "ok") {
      return result.value;
    }
  } catch (thrown) {
    return { kind: "defect", defect: thrown };
  } finally {
    await joined.drain();
  }
  return { kind: "defect", defect: new TypeError("settle failed") };
}

// packages/kernel/src/internal/retry-after.ts
function retryAfterOf(failure) {
  const hint = propertyOf(failure, "retryAfter");
  return typeof hint === "number" && Number.isFinite(hint) && hint > 0 ? hint : 0;
}

// packages/kernel/src/airlock.ts
var AIRLOCK_RETRY_TIMES = 3;
var AIRLOCK_RETRY_BASE = 100;
var AIRLOCK_RETRY_FACTOR = 2;
var AIRLOCK_RETRY_MAX_DELAY = 2e3;
var TIMES_MESSAGE = "airlock: times must be a count";
var DELAY_MESSAGE = "airlock: delay must be whole milliseconds";
var SPACING_MESSAGE = "airlock: give delay or policy, not both";
var POLICY_MESSAGE = "airlock: policy must return milliseconds of 0 or more, or undefined";
var isTransient = (failure) => propertyOf(failure, "transient") === true;
function isAbortEcho(thrown, signal) {
  return isAborted(signal) && (Object.is(thrown, signal.reason) || thrown instanceof Error && thrown.name === "AbortError");
}
function checkTimes(times) {
  if (!isNonNegativeSafeInteger(times)) {
    return panic(new RangeError(TIMES_MESSAGE));
  }
}
function checkSpacing(delay, policy) {
  if (delay === void 0) return;
  if (policy !== void 0) {
    return panic(new RangeError(SPACING_MESSAGE));
  }
  if (!isNonNegativeInteger(delay)) {
    return panic(new RangeError(DELAY_MESSAGE));
  }
}
function selects(choice, error) {
  if (choice === false) return false;
  if (typeof choice === "function") return choice(error);
  const tags = typeof choice === "string" ? [choice] : choice;
  return tags.includes(propertyOf(error, "name"));
}
function backoffWait(attempt, random) {
  const ceiling = Math.min(
    AIRLOCK_RETRY_MAX_DELAY,
    AIRLOCK_RETRY_BASE * AIRLOCK_RETRY_FACTOR ** (attempt - 1)
  );
  return random() * ceiling;
}
function plannedWait(rules, info) {
  if (rules.policy === void 0) return rules.delay ?? backoffWait(info.attempt, info.random);
  const asked = rules.policy(info);
  if (asked !== void 0 && !isNonNegativeFinite(asked)) {
    return panic(new RangeError(POLICY_MESSAGE));
  }
  return asked;
}
function waitOf(rules, info) {
  const planned = plannedWait(rules, info);
  return planned === void 0 ? void 0 : Math.ceil(Math.max(planned, retryAfterOf(info.error)));
}
function startRun(ctx) {
  const { signal, clock, random } = resolveContext(ctx);
  const startedAt = clock.now();
  const begun = monotonicNow(clock);
  return {
    signal,
    clock,
    infoOf: (attempt, error) => ({
      attempt,
      elapsed: monotonicNow(clock) - begun,
      startedAt,
      random,
      error
    })
  };
}
async function waitedForRetry(rules, { signal, clock, infoOf }, attempt, error) {
  if (!await selects(rules.retryOnError, error)) return false;
  signal.throwIfAborted();
  if (attempt > rules.times) return false;
  const wait = waitOf(rules, infoOf(attempt, error));
  if (wait === void 0) return false;
  if (wait > 0) await clock.sleep(wait, { signal });
  return true;
}
function airlock(options) {
  const { classify, retryOnError = isTransient, times = AIRLOCK_RETRY_TIMES } = options;
  const rules = {
    retryOnError,
    times,
    delay: options.delay,
    policy: options.policy
  };
  checkTimes(rules.times);
  checkSpacing(rules.delay, rules.policy);
  return (call) => async (_deps, ctx) => {
    const current = startRun(ctx);
    const { signal } = current;
    for (let attempt = 1; ; attempt += 1) {
      signal.throwIfAborted();
      let value;
      try {
        value = await call(signal);
      } catch (thrown) {
        if (isAbortEcho(thrown, signal)) {
          return panic(signal.reason);
        }
        const error = classify(thrown);
        if (await waitedForRetry(rules, current, attempt, error)) continue;
        if (isAborted(signal)) {
          reportEnding(ctx, { kind: "failure", value: error, errors: [signal.reason] });
        }
        return err(error);
      }
      signal.throwIfAborted();
      return ok(value);
    }
  };
}

// tools/scripts/airlocks/git.ts
import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
var GitError = class extends NamedError("GitError") {
};
var SHORT_SHA_LENGTH = 7;
var GIT_OUTPUT_LIMIT = 64 * 1024 * 1024;
var STATUS_YES = 0;
var STATUS_NO = 1;
var failing = () => airlock({
  classify: (thrown) => new GitError({ message: errorMessage(thrown) }),
  retryOnError: false
});
async function git(cwd, args, input) {
  const call = failing();
  return run(
    call(
      () => execFileSync("git", [...args], {
        cwd,
        encoding: "utf8",
        input,
        stdio: ["pipe", "pipe", "pipe"],
        maxBuffer: GIT_OUTPUT_LIMIT
      })
    )
  );
}
async function statusOf(cwd, args) {
  const probe = failing();
  return run(probe(() => spawnSync("git", [...args], { cwd, stdio: "ignore" }).status));
}
async function gitSucceeds(cwd, args) {
  const status = await statusOf(cwd, args);
  if (status.kind !== "ok") return status;
  if (status.value === STATUS_YES) return ok(true);
  if (status.value === STATUS_NO) return ok(false);
  const message = `git ${args.join(" ")}: ended with status ${String(status.value)}`;
  return err(new GitError({ message }));
}
async function mergeTree(cwd, commits) {
  const args = [
    "merge-tree",
    "--write-tree",
    "--name-only",
    "-z",
    `--merge-base=${commits.base}`,
    commits.ours,
    commits.theirs
  ];
  const call = failing();
  const merged = await run(
    call(() => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: GIT_OUTPUT_LIMIT }))
  );
  if (merged.kind !== "ok") return merged;
  const { status, stdout, stderr } = merged.value;
  if (status !== STATUS_YES && status !== STATUS_NO) {
    const detail = stderr.trim();
    const reason = detail === "" ? `ended with status ${String(status)}` : detail;
    return err(new GitError({ message: `git merge-tree: ${reason}` }));
  }
  const [tree = "", ...names] = stdout.split("\0");
  const firstBreak = names.indexOf("");
  const conflicted = firstBreak === -1 ? names : names.slice(0, firstBreak);
  return ok({ tree, conflicted });
}
async function realPath(file) {
  const resolve = failing();
  return run(resolve(() => realpathSync(file)));
}

// tools/scripts/frozen-diff.ts
var FROZEN_PATTERNS = [
  /(^|\/)(fixtures|fixture|__snapshots__)\//,
  /(^|\/)(?<!^packages\/)test\//,
  /\.spec\.ts$/,
  /^tools\/lint-fixtures\//
];
var LEGACY_FEATURE_FILES = /^ai-plans\/bdd\/.+\.feature\.md$/u;
var RawDiffError = class extends NamedError("RawDiffError") {
};
var RAW_HEADER_FIELDS = 5;
var UNREADABLE_RECORD = "unreadable raw diff record";
var ZERO_ID = /^0+$/u;
function isFrozenPath(filePath) {
  if (LEGACY_FEATURE_FILES.test(filePath)) {
    return false;
  }
  return FROZEN_PATTERNS.some((pattern) => pattern.test(filePath));
}
function nulPaths(output) {
  return output.split("\0").filter((file) => file !== "");
}
var unreadable = (header) => err(new RawDiffError({ message: `${UNREADABLE_RECORD}: ${header}` }));
function rawHeader(header) {
  const fields = header.startsWith(":") ? header.slice(1).split(" ") : [];
  return fields.length < RAW_HEADER_FIELDS ? [] : fields;
}
function recordAt(tokens, index) {
  const [sourceMode = "", targetMode = "", sourceId = "", targetId = "", status = ""] = rawHeader(
    String(tokens[index])
  );
  const count = status.startsWith("R") || status.startsWith("C") ? 2 : 1;
  const paths = tokens.slice(index + 1, index + 1 + count);
  if (status === "" || paths.length !== count) return void 0;
  return { status, sourceMode, targetMode, sourceId, targetId, paths };
}
function parseRawDiff(output) {
  const tokens = nulPaths(output);
  const records = [];
  let index = 0;
  while (index < tokens.length) {
    const record = recordAt(tokens, index);
    if (record === void 0) return unreadable(String(tokens[index]));
    records.push(record);
    index += 1 + record.paths.length;
  }
  return ok(records);
}
function endpointOf(record) {
  const [file = ""] = record.paths;
  if (!isFrozenPath(file)) return {};
  if (record.status === "D" && !ZERO_ID.test(record.sourceId)) {
    return { removed: { path: file, key: `${record.sourceMode} ${record.sourceId}` } };
  }
  if (record.status === "A" && !ZERO_ID.test(record.targetId)) {
    return { added: { path: file, key: `${record.targetMode} ${record.targetId}` } };
  }
  return {};
}
function endpointsOf(records) {
  const listed = [];
  const removed = [];
  const added = [];
  for (const record of records) {
    const endpoint = endpointOf(record);
    if (endpoint.removed !== void 0) removed.push(endpoint.removed);
    else if (endpoint.added !== void 0) added.push(endpoint.added);
    else listed.push(...record.paths);
  }
  return { listed, removed, added };
}
async function readDiffEndpoints(cwd, revisions) {
  const output = await git(cwd, [
    "diff",
    "-z",
    "--raw",
    "--no-abbrev",
    "--no-renames",
    ...revisions,
    "--"
  ]);
  if (output.kind !== "ok") return output;
  const records = parseRawDiff(output.value);
  return records.kind === "ok" ? ok(endpointsOf(records.value)) : records;
}
function groupByKey(endpoints) {
  const groups = /* @__PURE__ */ new Map();
  for (const { path: file, key } of endpoints) {
    groups.set(key, [...groups.get(key) ?? [], file].toSorted());
  }
  return groups;
}
function unpairedPaths(removed, added) {
  const removedGroups = groupByKey(removed);
  const addedGroups = groupByKey(added);
  const keys = /* @__PURE__ */ new Set([...removedGroups.keys(), ...addedGroups.keys()]);
  return [...keys].flatMap((key) => {
    const gone = removedGroups.get(key) ?? [];
    const came = addedGroups.get(key) ?? [];
    const paired = Math.min(gone.length, came.length);
    return [...gone.slice(paired), ...came.slice(paired)];
  });
}
function filterEndpoints(endpoints, keep) {
  return {
    listed: endpoints.listed.filter(keep),
    removed: endpoints.removed.filter((endpoint) => keep(endpoint.path)),
    added: endpoints.added.filter((endpoint) => keep(endpoint.path))
  };
}
function frozenChanges(endpoints) {
  const listed = endpoints.listed.filter(isFrozenPath);
  const unpaired = unpairedPaths(endpoints.removed, endpoints.added);
  return [.../* @__PURE__ */ new Set([...listed, ...unpaired])].toSorted();
}
function frozenFiles(endpoints) {
  const files = [
    ...endpoints.listed,
    ...endpoints.removed.map((endpoint) => endpoint.path),
    ...endpoints.added.map((endpoint) => endpoint.path)
  ];
  return [...new Set(files.filter(isFrozenPath))];
}

// tools/scripts/frozen-history.ts
var FrozenGateError = class extends NamedError("FrozenGateError") {
};
var REGULAR_FILE_TYPE = "blob";
var EXIT_ERROR = 2;
var refuse = (message) => err(new FrozenGateError({ message }));
async function runAsEntry(script, own, start) {
  if (script === void 0) return void 0;
  const entry = await realPath(script);
  if (entry.kind !== "ok") {
    console.error(outcomeMessage(entry));
    return EXIT_ERROR;
  }
  return entry.value === own ? start() : void 0;
}
async function knowsCommit(cwd, sha) {
  return gitSucceeds(cwd, ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`]);
}
async function isAncestor(cwd, ancestor, descendant) {
  const answer = await gitSucceeds(cwd, ["merge-base", "--is-ancestor", ancestor, descendant]);
  return answer.kind === "failure" ? refuse(`git cannot tell whether ${ancestor} is in the history of ${descendant}`) : answer;
}
async function mergeBase(cwd, left, right) {
  const output = await git(cwd, ["merge-base", left, right]);
  return output.kind === "ok" ? ok(output.value.trim()) : output;
}
async function entryOf(cwd, commit, file) {
  const args = ["--literal-pathspecs", "ls-tree", "-z", "--full-tree", commit, "--", file];
  const output = await git(cwd, args);
  if (output.kind !== "ok") return output;
  if (output.value === "") return ok(void 0);
  const [record = "", ...rest] = output.value.split("\0").filter((part) => part !== "");
  const tab = record.indexOf("	");
  const [mode, type, id] = record.slice(0, tab).split(" ");
  const isOneEntry = rest.length === 0 && record.slice(tab + 1) === file;
  if (!isOneEntry || mode === void 0 || type === void 0 || id === void 0) {
    return refuse(`git ls-tree gave no single entry for ${file} in ${commit}`);
  }
  return ok({ mode, type, id });
}
function sameEntry(left, right) {
  if (left === void 0 || right === void 0) return left === right;
  return left.mode === right.mode && left.type === right.type && left.id === right.id;
}
async function historyOf(cwd, red, base) {
  const mergedBase = await mergeBase(cwd, base, "HEAD");
  if (mergedBase.kind !== "ok") return mergedBase;
  const redFork = await mergeBase(cwd, red, mergedBase.value);
  if (redFork.kind !== "ok") return redFork;
  return ok({ red, redFork: redFork.value, mergedBase: mergedBase.value });
}
async function versionsOf(cwd, file, history) {
  const red = await entryOf(cwd, history.red, file);
  if (red.kind !== "ok") return red;
  const fork = await entryOf(cwd, history.redFork, file);
  if (fork.kind !== "ok") return fork;
  const base = await entryOf(cwd, history.mergedBase, file);
  if (base.kind !== "ok") return base;
  const head = await entryOf(cwd, "HEAD", file);
  if (head.kind !== "ok") return head;
  return ok({ red: red.value, fork: fork.value, base: base.value, head: head.value });
}
function isRegularFile(entry) {
  return entry?.type === REGULAR_FILE_TYPE;
}
function keepsBaseEntry({ red, fork, base, head }) {
  return sameEntry(red, fork) && !sameEntry(fork, base) && sameEntry(head, base);
}
function isMergeCandidate({ red, fork, base, head }) {
  if (!isRegularFile(red) || !isRegularFile(fork) || !isRegularFile(base) || !isRegularFile(head)) {
    return false;
  }
  const sameMode = [fork, base, head].every((entry) => entry.mode === red.mode);
  return sameMode && !sameEntry(red, fork) && !sameEntry(fork, base);
}
async function isCleanMergeOfBase(cwd, file, history, versions) {
  if (!isMergeCandidate(versions)) return ok(false);
  const merged = await mergeTree(cwd, {
    ours: history.red,
    base: history.redFork,
    theirs: history.mergedBase
  });
  if (merged.kind !== "ok") return merged;
  if (merged.value.conflicted.includes(file)) return ok(false);
  const entry = await entryOf(cwd, merged.value.tree, file);
  return entry.kind === "ok" ? ok(sameEntry(entry.value, versions.head)) : entry;
}
async function isInheritedFromBase(cwd, file, history) {
  const versions = await versionsOf(cwd, file, history);
  if (versions.kind !== "ok") return versions;
  if (keepsBaseEntry(versions.value)) return ok(true);
  return isCleanMergeOfBase(cwd, file, history, versions.value);
}
async function ownFrozenChanges(endpoints, isInherited) {
  const inherited = /* @__PURE__ */ new Set();
  for (const file of frozenFiles(endpoints)) {
    const verdict = await isInherited(file);
    if (verdict.kind !== "ok") return verdict;
    if (verdict.value) inherited.add(file);
  }
  return ok(frozenChanges(filterEndpoints(endpoints, (file) => !inherited.has(file))));
}

// tools/scripts/rename-text.ts
var RENAME_TRAILER_KEY = "Rename-only";
var LINE_ADDED = "line added";
var LINE_REMOVED = "line removed";
var FINAL_NEWLINE = "final newline";
var ARROW = "->";
var IDENTIFIER = Object.freeze(/^[A-Za-z_$][\w$]*$/u);
var NO_TOKEN = "";
var REGEX_PREFIX_WORDS = /* @__PURE__ */ new Set([
  "await",
  "case",
  "delete",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield"
]);
function renameOf(text) {
  const parts = text.split(ARROW).map((part) => part.trim());
  const [oldName = NO_TOKEN, newName = NO_TOKEN] = parts;
  const valid = parts.length === 2 && IDENTIFIER.test(oldName) && IDENTIFIER.test(newName) && oldName !== newName;
  return valid ? { oldName, newName } : void 0;
}
var isQuote = (char) => char === "'" || char === '"';
var BACKSLASH = "\\";
var BLOCK_COMMENT_END = "*/";
function markTo(mask, from, to) {
  mask.fill(1, from, Math.min(to, mask.length));
  return to;
}
function endOfQuoted(text, start, quote) {
  let index = start + 1;
  while (index < text.length && text[index] !== "\n") {
    if (text[index] === BACKSLASH) index += 1;
    else if (text[index] === quote) return index + 1;
    index += 1;
  }
  return Math.min(index, text.length);
}
function endOfLine(text, start) {
  const end = text.indexOf("\n", start);
  return end === -1 ? text.length : end;
}
function endOfBlock(text, start) {
  const end = text.indexOf(BLOCK_COMMENT_END, start + 2);
  return end === -1 ? text.length : end + BLOCK_COMMENT_END.length;
}
function endOfRegex(text, start) {
  let index = start + 1;
  let inClass = false;
  while (index < text.length && text[index] !== "\n") {
    const char = text[index] ?? "";
    if (char === "/" && !inClass) return regexFlagsEnd(text, index + 1);
    if (char === BACKSLASH) index += 1;
    if (char === "[") inClass = true;
    if (char === "]" && inClass) inClass = false;
    index += 1;
  }
  return Math.min(index, text.length);
}
function regexFlagsEnd(text, start) {
  let index = start;
  while (/[A-Za-z]/u.test(text[index] ?? "")) index += 1;
  return index;
}
function wordEnd(text, start) {
  let index = start + 1;
  while (/[\w$]/u.test(text[index] ?? "")) index += 1;
  return index;
}
function numberEnd(text, start) {
  let index = start + 1;
  while (/[\w.]/u.test(text[index] ?? "")) index += 1;
  return index;
}
function scanTemplate(text, start, mask) {
  let index = start + 1;
  let opaque = start;
  while (index < text.length) {
    const char = text[index];
    if (char === BACKSLASH) {
      index += 2;
    } else if (char === "`") {
      return markTo(mask, opaque, index + 1);
    } else if (char === "$" && text[index + 1] === "{") {
      markTo(mask, opaque, index + 2);
      index = scanCode(text, index + 2, mask, true);
      opaque = index;
    } else {
      index += 1;
    }
  }
  return markTo(mask, opaque, index);
}
function opaqueEnd(text, index, mask) {
  const char = text[index] ?? "";
  const next = text[index + 1];
  if (isQuote(char)) return markTo(mask, index, endOfQuoted(text, index, char));
  if (char === "`") return scanTemplate(text, index, mask);
  if (char === "/" && next === "/") return markTo(mask, index, endOfLine(text, index));
  if (char === "/" && next === "*") return markTo(mask, index, endOfBlock(text, index));
  return void 0;
}
function skipOpaqueToken(text, state, mask) {
  if (mask[state.index] === 1) {
    return { ...state, index: state.index + 1 };
  }
  if (/\s/u.test(text[state.index] ?? "")) {
    return { ...state, index: state.index + 1 };
  }
  const end = opaqueEnd(text, state.index, mask);
  if (end === void 0) return void 0;
  const char = text[state.index] ?? "";
  const comment = char === "/" && (text[state.index + 1] === "/" || text[state.index + 1] === "*");
  return { ...state, index: end, regexAllowed: comment ? state.regexAllowed : false };
}
function regexEnd(text, state, mask) {
  if (text[state.index] !== "/") return void 0;
  if (state.regexAllowed === true) {
    const end = markTo(mask, state.index, endOfRegex(text, state.index));
    return { ...state, index: end, regexAllowed: false };
  }
  if (state.regexAllowed === void 0) {
    const end = markTo(mask, state.index, endOfLine(text, state.index));
    return { ...state, index: end };
  }
  return { ...state, index: state.index + 1, regexAllowed: true };
}
function wordState(text, state) {
  const char = text[state.index] ?? "";
  if (!/[A-Za-z_$]/u.test(char)) return void 0;
  const end = wordEnd(text, state.index);
  const word = text.slice(state.index, end);
  return { ...state, index: end, regexAllowed: REGEX_PREFIX_WORDS.has(word) };
}
function numberState(text, state) {
  if (!/[0-9]/u.test(text[state.index] ?? "")) return void 0;
  return { ...state, index: numberEnd(text, state.index), regexAllowed: false };
}
function regexStateAfter(char) {
  if ("([{".includes(char)) return true;
  if (")]}".includes(char)) return void 0;
  if (char === ".") return false;
  return ",;:?=+-*%!&|^~<>/".includes(char) ? true : void 0;
}
function punctuationState(text, state) {
  const char = text[state.index] ?? "";
  const depth2 = char === "{" ? state.depth + 1 : char === "}" ? state.depth - 1 : state.depth;
  return { ...state, index: state.index + 1, depth: depth2, regexAllowed: regexStateAfter(char) };
}
function scanCode(text, from, mask, nested) {
  let state = { index: from, depth: 0, regexAllowed: true };
  while (state.index < text.length) {
    const opaque = skipOpaqueToken(text, state, mask);
    if (opaque !== void 0) {
      state = opaque;
      continue;
    }
    const char = text[state.index] ?? "";
    if (nested && char === "}" && state.depth === 0) return state.index + 1;
    const regex = regexEnd(text, state, mask);
    if (regex !== void 0) {
      state = regex;
      continue;
    }
    const word = wordState(text, state);
    if (word !== void 0) {
      state = word;
      continue;
    }
    const number = numberState(text, state);
    state = number ?? punctuationState(text, state);
  }
  return state.index;
}
function opaqueMask(text) {
  const mask = new Uint8Array(text.length);
  scanCode(text, 0, mask, false);
  return mask;
}
function applyRenames(text, renames) {
  if (renames.length === 0) return text;
  const replacement = new Map(renames.map((rename) => [rename.oldName, rename.newName]));
  const names = [...replacement.keys()].toSorted((left, right) => right.length - left.length).map((name) => name.replaceAll("$", String.raw`\$`));
  const pattern = new RegExp(`(?<![\\w$])(?:${names.join("|")})(?![\\w$])`, "gu");
  const mask = opaqueMask(text);
  return text.replace(
    pattern,
    (name, offset) => mask[offset] === 1 ? name : replacement.get(name) ?? name
  );
}
function linesOf(text) {
  const lines = text.split("\n");
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}
function tokensOf(line) {
  return line.match(/[\w$]+|[^\s\w$]/gu) ?? [];
}
function tokenOf(expected, actual) {
  const known = new Set(tokensOf(expected));
  const found = tokensOf(actual).find((token) => !known.has(token));
  return found ?? (actual.trim() === "" ? LINE_REMOVED : actual.trim());
}
function lengthDifference(want, got) {
  const common = Math.min(want, got);
  if (got > want) return { line: common + 1, token: LINE_ADDED };
  return want > got ? { line: common + 1, token: LINE_REMOVED } : void 0;
}
function firstUnexplained(expected, actual) {
  const want = linesOf(expected);
  const got = linesOf(actual);
  const at = want.findIndex((line, index) => line !== got[index] && index < got.length);
  if (at !== -1) return { line: at + 1, token: tokenOf(want[at] ?? "", got[at] ?? "") };
  const counted = lengthDifference(want.length, got.length);
  if (counted !== void 0 || expected === actual) return counted;
  return { line: got.length, token: FINAL_NEWLINE };
}
function explainChange(before, after, renames) {
  return firstUnexplained(applyRenames(before, renames), after);
}

// tools/scripts/frozen-rename.ts
var RENAME_PASS_NOTICE = "frozen paths changed only by Rename-only trailers";
var RENAME_FAIL_HEADING = "frozen paths changed beyond the Rename-only trailers:";
var SHORT_SHA_LENGTH = 7;
function parseRenameTrailer(text) {
  const rename = renameOf(text);
  return rename === void 0 ? refuse(
    `invalid ${RENAME_TRAILER_KEY} trailer "${text}": write <old> -> <new> with two different identifiers`
  ) : ok(rename);
}
var shortOf = (sha) => sha.slice(0, SHORT_SHA_LENGTH);
async function trailersOf(cwd, sha) {
  const format = `--format=%(trailers:key=${RENAME_TRAILER_KEY},valueonly,unfold)`;
  const output = await git(cwd, ["show", "-s", format, sha]);
  if (output.kind !== "ok") return output;
  return ok(output.value.split("\n").filter((trailer) => trailer.trim() !== ""));
}
async function stepsOf(cwd, from) {
  const listed = await git(cwd, [
    "rev-list",
    "--reverse",
    "--topo-order",
    "--parents",
    `${from}..HEAD`
  ]);
  if (listed.kind !== "ok") return listed;
  const steps = [];
  for (const line of listed.value.split("\n").filter((entry) => entry !== "")) {
    const [sha = "", ...parents] = line.split(" ");
    const trailers = await trailersOf(cwd, sha);
    if (trailers.kind !== "ok") return trailers;
    steps.push({ sha, parents, trailers: trailers.value.map((trailer) => trailer.trim()) });
  }
  return ok(steps);
}
function clashes(renames, rename) {
  return renames.some(
    (other) => other !== rename && (other.oldName === rename.oldName || other.oldName === rename.newName || other.newName === rename.oldName)
  );
}
function renamesOf(step) {
  const parsed = step.trailers.map((text) => ({ text, outcome: parseRenameTrailer(text) }));
  const short = shortOf(step.sha);
  const refused = parsed.flatMap(
    ({ outcome }) => outcome.kind === "failure" ? [`${outcome.error.message} (${short})`] : []
  );
  if (refused.length > 0) return { renames: [], problems: refused };
  const renames = parsed.flatMap(({ outcome }) => outcome.kind === "ok" ? [outcome.value] : []);
  const clashing = parsed.filter(
    ({ outcome }) => outcome.kind === "ok" && clashes(renames, outcome.value)
  );
  const quoted = clashing.map(({ text }) => `"${text}"`).join(" and ");
  const message = `${quoted} name one token twice or chain: write each name once (${short})`;
  return { renames, problems: clashing.length === 0 ? [] : [message] };
}
async function changedFrozen(cwd, from, to) {
  const endpoints = await readDiffEndpoints(cwd, [from, to]);
  return endpoints.kind === "ok" ? ok(frozenChanges(endpoints.value)) : endpoints;
}
async function textOf(cwd, entry) {
  return git(cwd, ["cat-file", "blob", entry.id]);
}
async function proveFile(cwd, edge, file, renames) {
  const before = await entryOf(cwd, edge.parent, file);
  if (before.kind !== "ok") return before;
  const after = await entryOf(cwd, edge.sha, file);
  if (after.kind !== "ok") return after;
  if (before.value === void 0) return ok(`${file}: file added`);
  if (after.value === void 0) return ok(`${file}: file removed`);
  if (before.value.mode !== after.value.mode) return ok(`${file}: mode changed`);
  const old = await textOf(cwd, before.value);
  if (old.kind !== "ok") return old;
  const now = await textOf(cwd, after.value);
  if (now.kind !== "ok") return now;
  const bad = explainChange(old.value, now.value, renames);
  return ok(bad === void 0 ? void 0 : `${file}:${String(bad.line)}:${bad.token}`);
}
async function proveStep(cwd, step) {
  const [parent] = step.parents;
  const files = parent === void 0 ? ok([]) : await changedFrozen(cwd, parent, step.sha);
  if (files.kind !== "ok") return files;
  const short = shortOf(step.sha);
  const named = renamesOf(step);
  const none = { names: named.renames.length, problems: named.problems, touched: /* @__PURE__ */ new Map() };
  if (files.value.length === 0 || parent === void 0 || named.problems.length > 0) {
    return ok(none);
  }
  if (step.trailers.length === 0) {
    const lines = files.value.map(
      (file) => `${file}: changed without a ${RENAME_TRAILER_KEY} trailer (${short})`
    );
    return ok({ ...none, problems: lines });
  }
  const problems = [];
  for (const file of files.value) {
    const found = await proveFile(cwd, { parent, sha: step.sha }, file, named.renames);
    if (found.kind !== "ok") return found;
    if (found.value !== void 0) problems.push(`${found.value} (${short})`);
  }
  const touched = new Map(files.value.map((file) => [file, [named.renames]]));
  return ok({ ...none, problems, touched });
}
async function equalsParent(cwd, others, file, here) {
  for (const other of others) {
    const there = await entryOf(cwd, other, file);
    if (there.kind !== "ok") return there;
    if (there.value?.id === here.id) return ok(true);
  }
  return ok(false);
}
async function isCleanMerge(cwd, parents, file, here) {
  const [first, second] = parents;
  const fork = await mergeBase(cwd, first, second);
  if (fork.kind !== "ok") return fork;
  const trio = await Promise.all(
    [first, fork.value, second].map(async (rev) => entryOf(cwd, rev, file))
  );
  const onEverySide = trio.every((entry2) => entry2.kind === "ok" && entry2.value !== void 0);
  if (!onEverySide) return ok(false);
  const merged = await mergeTree(cwd, { ours: first, base: fork.value, theirs: second });
  if (merged.kind !== "ok") return merged;
  if (merged.value.conflicted.includes(file)) return ok(false);
  const entry = await entryOf(cwd, merged.value.tree, file);
  return entry.kind === "ok" ? ok(sameEntry(entry.value, here)) : entry;
}
async function mergeExplains(cwd, step, file) {
  const here = await entryOf(cwd, step.sha, file);
  if (here.kind !== "ok") return here;
  if (here.value === void 0) return ok(false);
  const [first = "", ...others] = step.parents;
  const same = await equalsParent(cwd, others, file, here.value);
  if (same.kind !== "ok" || same.value) return same;
  const [second] = others;
  if (second === void 0 || others.length > 1) return ok(false);
  return isCleanMerge(cwd, [first, second], file, here.value);
}
async function proveMerge(cwd, step) {
  const [first] = step.parents;
  if (first === void 0) return ok([]);
  const files = await changedFrozen(cwd, first, step.sha);
  if (files.kind !== "ok") return files;
  const problems = [];
  for (const file of files.value) {
    const explained = await mergeExplains(cwd, step, file);
    if (explained.kind !== "ok") return explained;
    if (!explained.value) problems.push(`${file}: changed by the merge ${shortOf(step.sha)}`);
  }
  return ok(problems);
}
async function chainProblem(cwd, from, file, groups) {
  const start = await entryOf(cwd, from, file);
  if (start.kind !== "ok") return start;
  const end = await entryOf(cwd, "HEAD", file);
  if (end.kind !== "ok") return end;
  if (start.value === void 0 || end.value === void 0) return ok(void 0);
  const old = await textOf(cwd, start.value);
  if (old.kind !== "ok") return old;
  const now = await textOf(cwd, end.value);
  if (now.kind !== "ok") return now;
  const expected = groups.reduce((text, renames) => applyRenames(text, renames), old.value);
  const bad = firstUnexplained(expected, now.value);
  return ok(bad === void 0 ? void 0 : `${file}:${String(bad.line)}:${bad.token}`);
}
async function proveChain(cwd, from, touched) {
  const files = await changedFrozen(cwd, from, "HEAD");
  if (files.kind !== "ok") return files;
  const problems = [];
  for (const file of files.value) {
    const found = await chainProblem(cwd, from, file, touched.get(file) ?? []);
    if (found.kind !== "ok") return found;
    if (found.value !== void 0) problems.push(found.value);
  }
  return ok(problems);
}
async function proveAll(cwd, steps) {
  let names = 0;
  const problems = [];
  const touched = /* @__PURE__ */ new Map();
  for (const step of steps) {
    const merged = step.parents.length > 1;
    const proof = merged ? ok({ names: 0, problems: [], touched: /* @__PURE__ */ new Map() }) : await proveStep(cwd, step);
    if (proof.kind !== "ok") return proof;
    const own = merged ? await proveMerge(cwd, step) : ok(proof.value.problems);
    if (own.kind !== "ok") return own;
    names += proof.value.names;
    problems.push(...own.value);
    for (const [file, groups] of proof.value.touched) {
      touched.set(file, [...touched.get(file) ?? [], ...groups]);
    }
  }
  return ok({ names, problems, touched });
}
async function renameRepair(cwd, from) {
  const steps = await stepsOf(cwd, from);
  if (steps.kind !== "ok") return steps;
  const walked = steps.value.filter((step) => step.parents.length < 2);
  if (!walked.some((step) => step.trailers.length > 0)) return ok(void 0);
  const proof = await proveAll(cwd, steps.value);
  if (proof.kind !== "ok") return proof;
  const chain = proof.value.problems.length === 0 ? await proveChain(cwd, from, proof.value.touched) : ok([]);
  if (chain.kind !== "ok") return chain;
  return ok({ names: proof.value.names, problems: [...proof.value.problems, ...chain.value] });
}

// tools/scripts/check-pr-frozen.ts
var RED_SHA_LINE = /^RED-SHA:[ \t]*([0-9a-f]{7,40})[ \t]*\r?$/gimu;
var ENV_BODY = "PR_BODY";
var ENV_DRAFT = "PR_DRAFT";
var ENV_BASE = "BASE_SHA";
var EXIT_PASS = 0;
var EXIT_VIOLATION = 1;
var DRAFT_NOTICE = "draft pull request without RED-SHA: frozen paths are not locked yet";
var NOT_NEEDED_NOTICE = "no frozen path changed; no RED-SHA needed";
var NEEDS_BASELINE = "a ready pull request that changes frozen paths needs a RED-SHA line from RED review";
function readBaseline(body) {
  const shas = new Set(
    Array.from(body.matchAll(RED_SHA_LINE), (match) => String(match[1]).toLowerCase())
  );
  if (shas.size > 1) {
    return refuse(
      `the pull request body holds different RED-SHA lines (${[...shas].join(", ")}); RED review keeps one`
    );
  }
  const [sha] = shas;
  return ok(sha);
}
function report(heading, files) {
  console.log(heading);
  for (const file of [...files].toSorted()) {
    console.log(file);
  }
  return EXIT_VIOLATION;
}
function pass(notice) {
  console.log(notice);
  return EXIT_PASS;
}
async function checkWithoutBaseline(cwd, baseSha, isDraft) {
  if (isDraft) return ok(pass(DRAFT_NOTICE));
  const endpoints = await readDiffEndpoints(cwd, [`${baseSha}...HEAD`]);
  if (endpoints.kind !== "ok") return endpoints;
  const prFrozen = frozenChanges(endpoints.value);
  if (prFrozen.length === 0) return ok(pass(NOT_NEEDED_NOTICE));
  return checkRenameRepair(cwd, baseSha, prFrozen);
}
async function checkRenameRepair(cwd, baseSha, prFrozen) {
  const from = await mergeBase(cwd, baseSha, "HEAD");
  if (from.kind !== "ok") return from;
  const verdict = await renameRepair(cwd, from.value);
  if (verdict.kind !== "ok") return verdict;
  if (verdict.value === void 0) return ok(report(NEEDS_BASELINE, prFrozen));
  const { names, problems } = verdict.value;
  return ok(
    problems.length === 0 ? pass(`${RENAME_PASS_NOTICE} (${String(names)} names)`) : report(RENAME_FAIL_HEADING, problems)
  );
}
async function verifyBaseline(cwd, redSha, baseSha) {
  const known = await knowsCommit(cwd, redSha);
  if (known.kind !== "ok") return known;
  if (!known.value) return ok({ code: EXIT_ERROR, message: `unknown commit ${redSha}` });
  const inHead = await isAncestor(cwd, redSha, "HEAD");
  if (inHead.kind !== "ok") return inHead;
  if (!inHead.value) {
    const message2 = `RED-SHA ${redSha} is not in the history of the pull request head`;
    return ok({ code: EXIT_VIOLATION, message: message2 });
  }
  const inBase = await isAncestor(cwd, redSha, baseSha);
  if (inBase.kind !== "ok") return inBase;
  if (!inBase.value) return ok(void 0);
  const message = `RED-SHA ${redSha} is in the history of the base branch; it must name the RED commit of this pull request`;
  return ok({ code: EXIT_VIOLATION, message });
}
async function checkAgainstBaseline(cwd, redSha, baseSha) {
  const refusal = await verifyBaseline(cwd, redSha, baseSha);
  if (refusal.kind !== "ok") return refusal;
  if (refusal.value !== void 0) {
    console.log(refusal.value.message);
    return ok(refusal.value.code);
  }
  const history = await historyOf(cwd, redSha, baseSha);
  if (history.kind !== "ok") return history;
  const endpoints = await readDiffEndpoints(cwd, [redSha, "HEAD"]);
  if (endpoints.kind !== "ok") return endpoints;
  const violations = await ownFrozenChanges(
    endpoints.value,
    async (file) => isInheritedFromBase(cwd, file, history.value)
  );
  if (violations.kind !== "ok") return violations;
  const short = redSha.slice(0, SHORT_SHA_LENGTH);
  return ok(
    violations.value.length === 0 ? pass(`frozen paths unchanged since ${short}`) : report(`frozen paths changed since ${short}:`, violations.value)
  );
}
async function gate(env, cwd) {
  const baseSha = env[ENV_BASE];
  if (baseSha === void 0 || baseSha === "") {
    return refuse(`${ENV_BASE} is missing; usage: set ${ENV_BODY}, ${ENV_DRAFT} and ${ENV_BASE}`);
  }
  const redSha = readBaseline(env[ENV_BODY] ?? "");
  if (redSha.kind !== "ok") return redSha;
  return redSha.value === void 0 ? checkWithoutBaseline(cwd, baseSha, env[ENV_DRAFT] === "true") : checkAgainstBaseline(cwd, redSha.value, baseSha);
}
async function main(env, cwd) {
  const outcome = await gate(env, cwd);
  if (outcome.kind === "ok") return outcome.value;
  console.error(outcomeMessage(outcome));
  return EXIT_ERROR;
}
var code = await runAsEntry(
  argv[1],
  import.meta.filename,
  async () => main(process.env, process.cwd())
);
if (code !== void 0) process.exitCode = code;
export {
  main
};
