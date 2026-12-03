Feature: cli holds no module-level state that a caller can change (QG-04.2, owner decision Q24)
  As a developer who imports @better-effect/cli
  I want its constants to refuse every change
  So that no caller can change what another caller reads, while the texts the CLI sends stay the same

  Scenario: [CMS-01] every exported object and array is frozen (valid)
    Given every runtime export of "packages/cli/src/index.ts", "ExitCode" among them
    When each plain object and array reachable from an export through its own properties is visited
    Then every one of them is frozen

  Scenario: [CMS-02] a write to an exported constant changes nothing (invalid)
    Given the exported "ExitCode" and "EXIT_PRIORITY"
    When "Reflect.set" writes 99 to "ExitCode.OK" and to the first entry of "EXIT_PRIORITY"
    Then both calls return false
    And "ExitCode.OK" is still 0 and the first entry is still "ExitCode.INTERNAL"
    And a write that did succeed is undone, so no later case reads it

  Scenario: [CMS-03] [regression] a cold start runs the same child program (valid)
    Given an exec port that records its calls and answers with a cold start time
    When one cold start runs the entry "/work/repo/dist/handler.js" with the event {"id":1}
    Then the one call has the arguments "--input-type=module", "-e", this program, the file of the entry and
    the event as JSON:
      """
      const { pathToFileURL } = await import('node:url');
      const [file, json] = process.argv.slice(1);
      const loaded = await import(pathToFileURL(file).href);
      await loaded.handler(JSON.parse(json), {});
      console.log(JSON.stringify({ coldStartMs: performance.now() }));
      """

  Scenario: [CMS-04] [regression] a harness that fails got the same prompt (exceptional)
    Given a "codex" launcher over an exec port that records its calls and answers with the exit code 7
    When it fixes the batch of the lines "src/a.ts:1 first" and "src/b.ts:2 second" in round 2
    Then the fix rejects, naming the exit code
    And the one call has the arguments "exec", "--full-auto" and exactly this prompt:
      """
      You are fixing findings reported by `better-effect check` in this repository. Fix as many of the findings below as you can, editing source files only. Rules: never weaken, skip, rename or delete a test or an assertion, never loosen a matcher, and never edit anything under the be-migration report folder.

      Round 2. Findings:
      src/a.ts:1 first
      src/b.ts:2 second
      """
    And the prompt hash of the launcher is the SHA-256 of the text before the empty line,
    "04c5b6cca7c053b878bdaf6a834a6a1dfcaecaf0690813c67d9c0eb1d951b08e"
