# Classifying a comment

Read each comment against its code, and against `docs/adr/` (a comment that restates an ADR is a Tautology). Check a claim with grep or `git log -S` before calling it Stale.

## What the `comments/no-comments` rule leaves alone

These are not comments for this purpose; leave them as they are:

- JSDoc on exported declarations of public modules (`packages/*/src/**` outside `internal/`), on members of exported interfaces and classes, on `export * as` re-exports, inside `declare module` augmentations, and the file header. The website's API reference is generated from it.
- Tool directives: `// @ts-expect-error <fragment>`, `// @effect-diagnostics…`, `// oxlint-disable…`, `/// <reference …>`, `/* @__PURE__ */`, and exactly `/** @internal */`. The `@internal` tag is load-bearing for `effecttsgo/api-stability-leak`: when a block holds `@internal` plus prose, cut it to `/** @internal */`.

## Categories

| Category        | The comment…                                                                                                                                                                   | Action                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| Tautology       | repeats what the code, its names, its types or a test's name already say. Section dividers count.                                                                              | Delete.                               |
| Stale           | refers to code, behaviour, versions or files that no longer exist or no longer hold.                                                                                           | Delete.                               |
| Excuse          | justifies a cast, workaround, `TODO` or known bug that ought to be fixed ("the compiler cannot check this, so…", "Known issue: …").                                            | Delete and file an issue.             |
| Decision Record | records a decision that meets the bar in [`ADR-FORMAT.md`](../domain-modeling/ADR-FORMAT.md): hard to reverse, surprising without context, and the result of a real trade-off. | Delete and move the text into an ADR. |

A workaround for an external limitation that is the right fix is not an Excuse. A local fact, such as why a test waits, mocks or picks a fixture, or an SDK or emulator quirk a test works around, is not a Decision Record either: put it in a name or test name when that says it, add it to [`docs/testing.md`](../../../docs/testing.md) when it is test knowledge, and otherwise delete it. An ADR names modules and functions, never single statements, helpers or fixtures that a rename would leave stale.

Two further cases, used sparingly:

- **Encode**: a small, local, behaviour-preserving change makes the code say it: rename a test, variable or helper. Still record the category.
- **Ask**: you cannot classify it with confidence. Quote it to the user with your best guess and act on their answer.

## Recording

- **Excuse**: an issue per [`docs/agents/issue-tracker.md`](../../../docs/agents/issue-tracker.md), labelled `needs-triage` (plus `bug` or `enhancement`). Title in the imperative. Body: the problem, a suggested fix, the original comment quoted, and a permalink to it on `main` (`https://github.com/VisioLab/effect-firebase/blob/<sha>/<path>#L<line>`, the sha from before the deletion). Search open issues first; when one already tracks it, comment there instead.
- **Decision Record**: fold it into the ADR of its theme in `docs/adr/`, or start a new one per [`domain-modeling/ADR-FORMAT.md`](../domain-modeling/ADR-FORMAT.md). Name the module, function or test it applies to (not a line number), so a reader of that code can find the why.
