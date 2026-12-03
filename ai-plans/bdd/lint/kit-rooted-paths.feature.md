Feature: lint/kit-rooted-paths (packages/lint, src/kit/edges.ts)

  Two readers of paths that are counted from the project root, for the rules that guard the border of a package
  (DL-196). "." and ".." are resolved first, and a file outside the root is below no folder and imports no module.
  A Windows drive letter is compared without case, on the file name and on the root; another drive is another place.

  Scenario: [RP-01] a pattern with a star names one folder segment below the root (valid)
    Given the pattern `packages/*/src/airlocks` and the root `/repo`
    When isUnderRootDir reads each path
    Then it is true for `packages/cache/src/airlocks/x.ts` and `/repo/packages/cache/src/airlocks/a/x.ts`
    And false for `packages/cache/test/airlocks/x.ts`, `packages/a/b/src/airlocks/x.ts` and
    `/other/packages/cache/src/airlocks/x.ts`, for the pattern `''` and for an empty pattern list

  Scenario: [RP-02] a relative import names a module by where it ends up (valid)
    Given the modules `packages/core/src/airlock` and `packages/core/src/index` and the root `/repo`
    When importsModule reads each import
    Then it is true for `../src/airlock.ts`, `../src/airlock.js` and `../src` written in `packages/core/test/a.spec.ts`
    And true for `../src/airlock.ts` written in `/repo/packages/core/test/a.spec.ts`
    And true, with the root `C:\repo`, for `../src/airlock.ts` written in `C:\repo\packages\core\test\a.spec.ts` and in
    `c:\repo\packages\core\test\a.spec.ts`
    And true, with the root `c:\repo`, for `../src/airlock.ts` written in `C:\repo\packages\core\test\a.spec.ts`
    And false, with the root `C:\repo`, for `../src/airlock.ts` written in `D:\repo\packages\core\test\a.spec.ts`
    And false for `@better-effect/core` and `packages/core/src/airlock` (no leading dot) written in
    `packages/core/test/a.spec.ts`
    And false for `./airlock.ts` written in `packages/cache/src/memo.ts`
    And false for `../src/airlock.ts` written in `/other/packages/core/test/a.spec.ts`
    And false for `../packages/core/src/airlock.ts` written in `a.spec.ts`
    And false for `../other/packages/core/src/airlock.ts` written in `/repo/a.spec.ts`, because the destination stays
    outside the root
    And true for `../repo/packages/core/src/airlock.ts` written in `/repo/a.spec.ts`, because the destination leaves
    the root and comes back in
    And true for `../packages/core/src/airlock.ts` written in `..checks/a.spec.ts`, because `..checks` is a folder
    below the root, not a parent step

  Scenario: [RP-03] a rooted path counts only inside the root, after "." and ".." (invalid)
    Given the pattern `src/airlocks` and the root `/repo`
    When isUnderRootDir reads each path
    Then it is false for `/src/airlocks/x.ts`, `/repository/src/airlocks/x.ts`, `/repo/src/airlocks/../x.ts`,
    `src/airlocks/../x.ts`, `../src/airlocks/x.ts` and `/repo/../src/airlocks/x.ts`
    And true for `..checks/../src/airlocks/x.ts`, `/repo/test/../src/airlocks/x.ts` and `/repo//src/./airlocks/x.ts`
    And with the root `/` it is true for `/src/airlocks/x.ts`

  Scenario: [RP-04] a Windows root counts on its own drive only (invalid)
    Given the pattern `src/airlocks` and the root `C:\repo`
    When isUnderRootDir reads each path
    Then it is true for `C:\repo\src\airlocks\x.ts` and `c:\repo\src\airlocks\x.ts`
    And false for `C:\src\airlocks\x.ts`, `D:\repo\src\airlocks\x.ts`, `d:\repo\src\airlocks\x.ts`,
    `C:\repo\src\airlocks\..\x.ts` and `C:\repo\..\..\src\airlocks\x.ts`
    And with the root `c:\repo` it is true for `C:\repo\src\airlocks\x.ts`
    And with the pattern `*/src/airlocks` it is false for `D:\src\airlocks\x.ts`
