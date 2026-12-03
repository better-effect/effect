@tools @D-Q93
Feature: api-changeset: a pull request that changes an API report adds a changeset (Q93.1)
  "node tools/scripts/api-changeset.ts" compares the working tree, committed or not, with the merge base of HEAD
  and the base in API_CHANGESET_BASE, else origin/main. Every path of every changed record counts as changed (both
  paths of a rename); only new files count as added; untracked files under .changeset and packages count as both.
  When the merge base holds no packages/<name>/etc/<name>.api.md at all, there is nothing to compare and the run
  passes with a notice. Otherwise a changed report needs a new Markdown file directly in .changeset other than
  README.md; an edited, deleted or renamed one does not count. Exit 0 when satisfied, 1 when not, 2 for a base that
  is no commit. This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or
  @upstream tag.

  Scenario: [CS-01] a changed report with a new changeset passes (valid)
    Given a base with the core report, and a pull request that changes it and adds ".changeset/brave-owls.md"
    When it is judged
    Then it passes

  Scenario: [CS-02] a changed report without a changeset fails (invalid)
    Given the same pull request without the changeset
    Then it fails with "the API report changed without a changeset: packages/core/etc/core.api.md. Add a new
      .changeset/<name>.md that describes the change (Q93.1, DL-173)"

  Scenario: [CS-03] only a new changeset file counts (invalid)
    Given a changed report plus a new ".changeset/README.md", ".changeset/config.json", ".changeset/pre.json" or
      ".changeset/pre/brave-owls.md", or ".changeset/old-cats.md" changed but not added
    Then it fails

  Scenario: [CS-04] what counts as a report change (valid and invalid)
    Given no changed report and no changeset
    Then it passes, and so does a changed "packages/core/etc/notes.md"
    But a report added for a new package while the base has other reports fails, and so does a deleted report

  Scenario: [CS-05] a base without any report passes (valid)
    Given a base with no report and a pull request that adds nine
    Then it passes with the notice "no API report on the base yet: nothing to compare"

  Scenario: [CS-06] the command reads git (valid, invalid and exceptional)
    Given a temporary git repository whose first commit holds the core report and ".changeset/old-cats.md"
    When the command runs with that commit as base after one change: the report edited and committed; the same with
      old-cats.md edited, deleted or renamed with "git mv"; the same with a new brave-owls.md committed or left
      untracked; or a new untracked report of another package with no changeset
    Then it exits 1 with the changeset message for the first four and for the untracked report, which it names
    And it exits 0 with the new changeset, committed or untracked
    And for the base "nope" it exits 2 with "base nope is not a commit here: fetch it, or set API_CHANGESET_BASE"
