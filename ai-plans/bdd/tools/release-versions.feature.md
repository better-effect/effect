Feature: one version for every package, moved by changesets (tools/scripts/release-version.ts, .changeset; #398, DL-173, DL-180)
  As a maintainer of the workspace
  I want one command to move every @better-effect package, and every place that repeats its version, to the next alpha version
  So that no published package and no installed version literal drifts apart, and nothing leaves the 0.1 alpha line by accident

  The group is every package manifest under packages that is not private; all of them share one version on the
  0.1.0-alpha.N line. Four source files repeat that version as a literal: every entry of RELEASE_VERSIONS in
  packages/cli/src/deps.ts, CLI_VERSION in packages/cli/src/upgrade/run.ts, PLUGIN_VERSION in
  packages/lint/src/presets.ts and SCAFFOLD_VERSION in tools/scripts/new-package.ts. releaseVersion bumps the group
  through a version runner (the real one runs changeset version) and then rewrites the literals. bootstrapAlpha is
  the one-time step that moves the group from 0.1.0 to 0.1.0-alpha.0. Nothing commits, tags or publishes.

  @RV-01 @D-Q93 @D-Q102
  Scenario: [RV-01] the repository is configured for one fixed group in alpha prerelease mode (valid)
    Given .changeset/config.json and .changeset/pre.json of the repository
    When they are read as JSON
    Then the config has fixed [["@better-effect/*"]], commit false, access "public", baseBranch "main", format "oxfmt" and changelog "@changesets/cli/changelog"
    And pre.json has mode "pre" and tag "alpha"

  @RV-02 @D-Q102
  Scenario: [RV-02] every public package of the repository holds the same alpha version (valid)
    Given every package manifest under packages that is not private
    When their versions are read
    Then all are equal, the value matches 0.1.0-alpha.N, and readGroupVersion returns it

  @RV-03 @D-Q102
  Scenario: [RV-03] the real changeset version moves the whole group to the next alpha (valid)
    Given a temp copy of the workspace manifests and of the repository's changeset configuration, with formatting off
    And one new minor changeset for one package that describes a breaking change and has no migration note
    When the real changeset version command runs in the copy
    Then every public package moves from 0.1.0-alpha.N to 0.1.0-alpha.N+1
    And that package's CHANGELOG.md holds the summary
    And the changeset moved into .changeset/pre

  @RV-04 @D-Q93
  Scenario: [RV-04] a new package of the scope joins the group with no config change (valid)
    Given the same copy with one extra @better-effect package and one patch changeset for another package
    When the real changeset version command runs in the copy
    Then the extra package gets the same new version as the others and the config is unchanged

  @RV-05 @D-Q102
  Scenario: [RV-05] the repository has no pending major changeset (valid)
    Given the pending changesets of the repository
    When majorChangesets reads them
    Then it returns an empty list

  @RV-05 @D-Q102
  Scenario: [RV-05] a pending major changeset is named (invalid)
    Given a temp tree with a patch changeset whose comment says major, a README.md in .changeset and a changeset
      with a major entry among its packages
    When majorChangesets reads it
    Then it returns exactly that one file, for single, double or no quotes around the package name,
      and for the bump written bare, in double quotes, in single quotes or followed by a comment

  @RV-06 @D-Q93
  Scenario: [RV-06] packages with different versions have no group version (invalid)
    Given a temp tree where two public packages hold different versions
    When readGroupVersion runs
    Then it throws and the message names both packages

  @RV-06
  Scenario: [RV-06] a private package does not take part in the group version (valid)
    Given a temp tree where only a private package holds another version
    When readGroupVersion runs
    Then it returns the version of the public packages

  @RV-07
  Scenario: [RV-07] the sync rewrites every version literal and nothing else (valid)
    Given a temp copy of the four literal sites at an old version, with other text that spells the same version
    When syncVersionConstants runs with a new version
    Then every RELEASE_VERSIONS entry, CLI_VERSION, PLUGIN_VERSION and SCAFFOLD_VERSION hold the new version
    And every other byte of those files is unchanged and the four files are returned as changed

  @RV-08
  Scenario: [RV-08] the literals of the repository equal the group version (valid)
    Given the four literal sites of the repository
    When they are read
    Then every literal equals the group version

  @RV-09
  Scenario: [RV-09] a literal site without its constant stops the sync before any write (exceptional)
    Given a temp copy of the literal sites where one file lacks its constant, or is missing
    When syncVersionConstants runs with a new version
    Then it throws, the message names that file, and no file changes

  @RV-10 @D-Q102
  Scenario: [RV-10] a release run bumps the group once and then the literals (valid)
    Given a temp tree with commit false, alpha prerelease mode, a pending patch, one group version on the alpha line and equal literals
    When releaseVersion runs with a runner that moves the group to the next alpha
    Then the runner was called once with the tree, the new version is returned and every literal holds it

  @RV-10
  Scenario: [RV-10] a release run without a runner argument runs the real changeset version (valid)
    Given a temp copy of the workspace manifests, the changeset configuration and the literal sites, with one pending patch
    When releaseVersion runs with no runner
    Then the next alpha version is returned, every public package and every literal hold it
    And the changeset moved into .changeset/pre

  @RV-10 @D-Q102
  Scenario: [RV-10] a release run refuses an unmet precondition before the runner (invalid)
    Given that tree with one precondition broken: no config.json, a config.json that is not JSON, commit true, commit absent,
      no pre.json, another prerelease mode, another tag, a pending major written bare or in quotes, differing group versions,
      everything at 0.1.0 with a pending patch, a group at 0.1.1-alpha.0 or at 0.2.0, a literal missing,
      or a literal that differs from the group version
    When releaseVersion runs
    Then it throws with a message that names the reason, the runner is never called and every file keeps its bytes
    And for commit true or absent the message reads ".changeset/config.json: commit must be false, got <value>; release:version never commits"
    And for the group at 0.1.0 the message names --bootstrap-alpha

  @RV-11
  Scenario: [RV-11] the root manifest wires changesets (valid)
    Given the root package.json
    When it is read
    Then the script changeset is "changeset", the script release:version is "node tools/scripts/release-version.ts"
    And @changesets/cli is a dev dependency and the installed version is 3.1.0

  @RV-12 @D-Q102
  Scenario: [RV-12] the bootstrap moves the group to 0.1.0-alpha.0 and the next release gives alpha.1 (valid)
    Given a temp copy of the workspace with every group manifest and literal at 0.1.0, in alpha prerelease mode,
      with one pending patch changeset
    When bootstrapAlpha runs
    Then every public package manifest and every literal read 0.1.0-alpha.0, those files are returned as changed
    And no other file changes, the root manifest and the pending changeset included
    And the real changeset version then moves the group to 0.1.0-alpha.1

  @RV-13
  Scenario: [RV-13] the bootstrap refuses a tree it was not made for (invalid)
    Given a temp tree with no pre.json, another prerelease mode, another tag, one manifest not at 0.1.0,
      a consumed changeset in .changeset/pre, a literal missing, a literal not at 0.1.0,
      or a tree the bootstrap has already moved
    When bootstrapAlpha runs
    Then it throws with a message that names the reason and every file keeps its bytes

  @RV-14
  Scenario: [RV-14] a release run that fails after the runner started restores the tree (exceptional)
    Given a tree that meets every precondition and holds an uncommitted edit in a literal file
    When the runner changes manifests, writes changelogs and moves a changeset into .changeset/pre, and then throws,
      or returns after removing a literal so that the sync fails, or returns after moving only some packages
    Then releaseVersion throws and the tree is byte for byte what it was: created files and folders gone,
      the moved changeset back, the uncommitted edit kept and no literal changed

  @RV-14 @D-Q102
  Scenario: [RV-14] a runner that leaves the alpha line is refused and undone (exceptional)
    Given a tree that meets every precondition
    When the runner moves the whole group to 0.1.1-alpha.0 and consumes the changeset
    Then releaseVersion throws "changeset version produced 0.1.1-alpha.0, which is off the 0.1.0-alpha.N line; the tree is restored"
    And the tree is byte for byte what it was before the call

  @RV-15 @D-Q102
  Scenario: [RV-15] [regression] a major bump on one indented line below its package is named (invalid)
    Given a changeset whose major stands alone on an indented line below its package,
      written bare, in double quotes, in single quotes or after a comment line
    When majorChangesets reads it
    Then it returns exactly that file

  @RV-16 @D-Q102
  Scenario: [RV-16] [regression] front matter that cannot be judged line by line stops the run (invalid)
    Given a changeset that spells major as a flow map, a block scalar, an anchor with an alias, a tag, an escape,
      a question mark key or an indented map, or that has text before its first fence
    When majorChangesets reads it
    Then it throws and the message names the file

  @RV-17
  Scenario: [RV-17] [regression] an empty front matter declares nothing (valid)
    Given a changeset with an empty front matter
    When majorChangesets reads it
    Then it returns an empty list

  @RV-18
  Scenario: [RV-18] [regression] a path whose bytes did not change is not written by the restore (exceptional)
    Given a tree that meets every precondition, with one literal file that is read-only, dated in the past
      and left unchanged
    When releaseVersion runs with a runner that changes other files and throws
    Then it throws the runner's own error, every path has its bytes again
    And the read-only file keeps its date

  @RV-19
  Scenario: [RV-19] [regression] a path that cannot be restored is named and the others are still restored (exceptional)
    Given a tree that meets every precondition
    When releaseVersion runs with a runner that replaces one literal file with a folder,
      changes the literal files listed after it and throws
    Then the error names that file and its cause is the runner's error
    And the later files have their bytes again

  @RV-20
  Scenario: [RV-20] [regression] an import from a process whose first argument is no file runs nothing (valid)
    Given a copy of the script in a temp tree
    When a Node process with experimental-feature warnings off reads from standard input, or evaluates code with a
      missing path as its first argument, and imports the copy
    Then it exits 0 and both its standard output and its standard error are empty

  @RV-21
  Scenario: [RV-21] [regression] a direct start with an unknown argument is a usage error (invalid)
    Given a copy of the script in a temp tree and a linked folder that leads to it
    When the copy is started with an unknown argument by its own path and through the linked folder
    Then each start exits 2 and prints the usage line
