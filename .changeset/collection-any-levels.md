---
"@visiolab/effect-firebase": patch
---

`Collection.Any` is now `Collection<Levels>` instead of `Collection<any>`, and `Collection.Levels` is `Array.NonEmptyReadonlyArray<Level>`. The `path` of any collection now types as non-empty (`readonly [string, ...string[]]`) instead of `readonly any[]`, and its `segment` and `schema` as those of some `Level` instead of `any`. `contains` narrows a reference or snapshot of `Collection.Any` as before.
