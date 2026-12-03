# core/is-transient

Source: #740 (owner decision Q89.3, DL-169). `isTransient` is the default test of an airlock: a failure is tried again only when it says so itself.

```gherkin
@core @airlock @DL-169
Feature: core/is-transient
  As an author of failure classes
  I want one test that reads the transient flag of a failure
  so that the airlock and my own code agree on what is safe to repeat.

  Scenario Outline: [IT-01] a failure whose transient property reads true is transient
    Then isTransient returns true for <value>
    Examples: an instance of a flagged class, an object { transient: true }, an object whose prototype getter returns true

  Scenario Outline: [IT-02] anything else is not transient
    Then isTransient returns false for <value>
    Examples: a class flagged false, a class without a flag, { transient: 'true' }, { transient: 1 }, null, undefined, the text 'transient', 42, a function with transient true

  Scenario: [IT-03] a getter that throws is not swallowed
    Given an object whose transient getter throws k
    Then isTransient throws k
```

Unit tests are generated from this BDD description.
