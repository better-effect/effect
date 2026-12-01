Feature: compose root keeps a failed build (DV-34, SP-14)

  Scenario: [DV-34] the composed root keeps a failed build for good
    Given an entry that builds its wired app with wire over spread factory maps
    When compose runs
    Then the wire call that now takes the merged factories also carries the option retryFailedBuild set to false
    And a Lambda root built from the recipe carries the same option on its app
    And a second run still changes nothing and does not repeat the option

  Scenario: [SP-14] an options argument the author already wrote is left alone
    Given an entry whose wire call already passes its own options as a second argument
    When compose runs
    Then the merged factories replace only the first argument
    And the author's options text is kept as written and no second options argument is added
