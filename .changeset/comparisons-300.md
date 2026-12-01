---
"@visiolab/effect-firebase": minor
---

`FieldValue.arrayUnion(…)`, `FieldValue.arrayRemove(…)` and `Patch.replace(…)` now implement `Equal` and `Hash` over their contents, as `FieldValue.increment(…)` already did. Two `ArrayUnion`s (or `ArrayRemove`s) are equal when their elements are pairwise `Equal`, in the same order; two `Replace`s are equal when their values are `Equal`. An `ArrayUnion` never equals an `ArrayRemove` with the same elements. `FieldValue.serverTimestamp` and `FieldValue.deleteField` now compare by reference, so they are no longer `Equal` to each other.
