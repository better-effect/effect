@cli @DL-37 @CK-05 @G-06 @PC-113 @EA-14
Feature: dist scan under the path rules of Windows (packages/cli)
  As a maintainer who publishes the packages from a Windows machine
  I want the scan of the built files to ask the file system about paths in the form of the host
  So that a clean build is not refused there as if it held symbolic links

  The scan itself is described in "dist-scan.feature.md". It builds every path it asks about with the path rules
  of the host and names paths in findings with forward slashes. This feature has its own file because the rules of
  Windows replace those of the host for the whole spec file.

  The case already passes on the main branch. It guards the host path form, so its name carries [regression]
  (owner decision Q86).

  Scenario: [HP-01] [regression] the scan builds and compares paths in the form of the host
    Given the path rules of Windows in place of the rules of the host
    And a file system that accepts either separator and gives real paths with backslashes only
    And in it a package "\pkg" with sideEffects ["./dist/setup.js"], a clean "dist\setup.js" and
    "dist\nested\late.js" with a top-level await
    When scanDist runs on "\pkg"
    Then it resolves to exactly one be/no-top-level-await finding, file "dist/nested/late.js", line 1
    And no path the file system was asked about holds a "/"
