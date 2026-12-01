Feature: Failure tag recogniser
  As a rule author of the tag-family and boundary rules
  I want one recogniser for tagged failure classes and tag reads
  So that the core rename from _tag to name (DL-58) is a one-constant change

  @DL-58 @D-H7-04
  Scenario: tag keys constant
    Given the H7 core discriminant name and not yet migrated code that still uses _tag
    Then FAILURE_TAG_KEYS is ['name', '_tag'], the H7 key first

  Scenario: class declaration
    Given class NotFound extends NamedError('NotFound')<{ id: string }>() {}
    Then taggedClasses returns one class with className NotFound, tag NotFound, the class node and the tag literal node

  Scenario: class expression bound to a const
    Given const Gone = class extends NamedError('Gone')() {}
    Then the class is found with className Gone and tag Gone

  Scenario: aliased import
    Given import { NamedError as T } from '@better-effect/core' and class A extends T('A')() {}
    Then the class is found

  Scenario: kit subpath and namespace member
    Given import { NamedError } from '@better-effect/kit/core' or be.NamedError('X') through a namespace import
    Then the class is found

  Scenario: tag is not a string literal
    Given class A extends NamedError(name)() {} and class B extends NamedError(`x${y}`)() {}
    Then both classes are found with tag undefined and a tagNode

  @DL-123
  Scenario: the old export name is still read for one release
    Given import { Tagged } from '@better-effect/core' and class A extends Tagged('A')() {}
    Then the class is found with tag A, exactly as with NamedError (readers accept both names until the rename has shipped)

  Scenario: another library's NamedError
    Given NamedError imported from 'other-lib'
    Then no class is returned

  Scenario: not a tagged class
    Given class A {} and class B extends Base {} and a file without imports
    Then no class is returned

  Scenario: several classes in file order
    Given two tagged classes
    Then both are returned in source order

  Scenario: no-call form
    Given class X extends NamedError('T')<F> {} with no call after the type arguments, as in the canonical core form
    Then the class is found with tag T and the tag literal node, in the declaration, const class expression, aliased and namespace forms

  Scenario: no-call form with a dynamic tag
    Given class X extends NamedError(name)<F> {}
    Then the class is found with tag undefined

  Scenario: both forms side by side
    Given one class per form
    Then both are returned in source order

  @DL-58 @D-H7-04
  Scenario: tag reads of the H7 key
    Given e.name, e['name'] and a switch discriminant switch (e.name) { ... }
    Then isTagRead is true for the member read in each

  @DL-58 @D-H7-04
  Scenario: tag reads of the legacy key
    Given e._tag, e['_tag'] and switch (e._tag) { ... } in not yet migrated code
    Then isTagRead is still true for the member read in each

  @DL-58
  Scenario: reads that are not a tag key
    Given e.tag, e[key], e[`name`] and a computed numeric e[0]
    Then isTagRead is false for each, and a non-member node is false too

  @DL-58 @D-H7-04
  Scenario: name on a value without failure evidence
    Given a plain object read such as config.name with no NamedError class or failure type behind it
    Then the kit only answers whether the member spells a tag key; deciding that the receiver is a failure stays with the rule (type or NamedError evidence), so the kit makes no claim about the receiver

