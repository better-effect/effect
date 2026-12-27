# Rename repair

A pure rename changes a name and no behaviour, for example `messageId` to `messageID` or a `*Ms` name to its unit-free form. It is one commit by one agent, with no RED/GREEN split:

1. The plan says "rename repair" and lists every old and new name. It has one file list for the one agent. Its RED and GREEN lists are empty. Write the line `RED files: none` in the plan.
2. The agent renames every reference with the TypeScript language-service rename, never by hand. Turn off the prefix and suffix text of the rename (the option `providePrefixAndSuffixTextForRename` is `false`). With it on, as in an editor, an import or export keeps the old name as an alias, for example `RuleID as RuleId`. The rename covers `src`, specs, test helpers, doc samples and the `vocabulary.json` row. The language service does not read the prose of a Markdown page: replace the whole word there. A worker model runs no command. It replaces the whole word in each place that the plan lists, and the type check of the gates finds a missed one.
3. The API reports change in the same commit. A rename of a local name changes no API report and needs no changeset. The changeset goes in a second commit: the `pr-size` gate refuses a rename commit that adds, deletes or moves a file, and then counts all its lines.
4. The rename commit carries one trailer per name: `Rename-only: <old> -> <new>`. A `change` of a worker holds one subject line and no trailer. The size gate then counts each added line, so the plan of such a rename stays under the size limit.
5. The PR body proves the rename changed nothing else:
   - the spec titles are the same before and after (`rstest list`, diffed);
   - the passing count is the same;
   - the diff holds only the listed names, the API reports and the changeset.
6. A reviewer from another vendor checks the proof ("write the test verdict"), and the PR goes on to code review and merge as usual.
7. The `pr-size` gate does not count the added lines of a commit whose `Rename-only` trailers explain every changed token, so a large rename is not counted. A commit that fails the proof counts every added line, and the gate output names the first extra token.

A rename of a lint rule id is not a rename repair: the catalogue row gets `renamedFrom`, the presets and the config change, and the vocabulary gets a row. Plan it through RED and GREEN.

A rename that also changes behaviour is not a rename repair. Split it: the rename repair first, then the behaviour change through RED and GREEN.
