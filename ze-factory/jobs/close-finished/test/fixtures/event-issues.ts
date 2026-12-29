export const EVENT_TITLES: readonly (readonly [number, string])[] = Object.freeze([
  [3525, 'event: the owner calls 1.0'],
  [5214, 'event: the workflow CI finishes on the current head of PR #5161'],
  [5213, 'event: the workflow CI finishes on the current head of PR #5125'],
  [5211, 'event: the workflow CI finishes on the current head of PR #5191'],
  [5197, 'event: the workflow CI finishes on the current head of PR #5144'],
  [5146, 'event: the workflow CI finishes on the current head of PR #5047'],
  [5138, 'event: the workflow CI finishes on the current head of PR #5092'],
  [5129, 'event: the workflow CI finishes on the current head of PR #5056'],
  [5128, 'event: the workflow CI finishes on the current head of PR #4952'],
  [5117, 'event: the workflow CI finishes on the current head of PR #5050'],
  [5102, 'event: the workflow CI finishes on the current head of PR #5032'],
  [5086, 'event: the workflow CI finishes on the current head of PR #5006'],
  [5064, 'event: the workflow CI finishes on the current head of PR #5025'],
  [5043, 'event: the workflow CI finishes on the current head of PR #5008'],
  [4845, 'event: a person adds the commitAllow entry for ci.yml of #4075'],
  [4088, 'event: the CI job Verdict passes on head 14cb5c4b4 of PR #4038'],
  [5116, 'event: the dry run of dependencies-migration on main is posted on #4586'],
  [4803, "event: the G4 mirror holds the vocabulary table (owner's Drive paste and sync)"],
  [5142, 'event: a person moves the old green worktree of #489 out of .worktrees on win-valorkin'],
  [3526, 'event: TypeScript 7.1 stable, with typescript-eslint and @nx/js peers for 7.x'],
  [
    5156,
    "event: the architecture mirror writes retryOnError: false for the airlock option (owner's Drive edit and sync)",
  ],
]);

export const BODY_5146: string = [
  '## The event',
  '```sh',
  'gh api "repos/better-effect/effect/commits/$(gh api repos/better-effect/effect/pulls/5047 --jq .head.sha)/check-runs?per_page=100" --jq \'[.check_runs[] | select(.name == "CI" and .status == "completed")] | length\'',
  '```',
].join('\n');

export const BODY_5211: string = [
  '## The check command',
  '```sh',
  'gh pr view 5191 -R better-effect/effect --json statusCheckRollup --jq \'[.statusCheckRollup[] | select(.__typename == "CheckRun" and .workflowName == "CI" and .name != "Verdict" and .name != "CI") | .status] | if length > 0 and all(.[]; . == "COMPLETED") then "finished" else "not finished" end\'',
  '```',
].join('\n');

export const BODY_4088: string = [
  'PR #4038 (issue #2407) waits for one event: the CI job `Verdict` passes on its head `14cb5c4b4840233c79a4e087dae3ecab21564c6b`.',
  '1. Open https://github.com/better-effect/effect/runs/159733482525, the failed `Verdict` job, and re-run the failed jobs of its CI run. `CI` failed with `Verdict` and runs again with it.',
  '```sh',
  'gh api "repos/better-effect/effect/commits/14cb5c4b4840233c79a4e087dae3ecab21564c6b/check-runs?check_name=Verdict&filter=latest" --jq \'[.check_runs[].conclusion] | any(. == "success")\'',
  '```',
].join('\n');

export const QUESTION_5102 = '## Q#5102: what starts CI on the head of PR #5032?';
export const QUESTION_5129 = '## Q<n>: what starts CI on the head of PR #5056?';
