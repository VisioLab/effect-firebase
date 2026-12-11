# Types are shaped for what the compiler can check and infer

The public types of the core package carry a lot: a collection's whole chain of paths and models, the paths an update may write, what a guard narrows to. A few of them are written in a form that looks roundabout because the plain form makes the compiler give up, infer nothing, or check nothing. Each would break if "simplified":

- **`Collection.AncestorsOf`** matches the parent chain inline rather than through an alias, so the recursion stays deferred until the chain is concrete. Through an alias it is eager, and the compiler gives up on the depth.
- **`FirestoreModel.Update` and `FirestoreModel.Record`** declare their variance (`in out`) rather than let the compiler measure it, which recursing through every struct, or through a Record's value, makes too deep.
- **`Collection`'s `~levels` member** is a phantom: without it, `C extends Collection<infer L>` has nothing to infer `L` from.
- **`Collection.contains`** narrows each member of the input to the input type or an intersection with it, so the compiler can see the result is assignable to the input, as a type predicate must be. It is an own closure, not a prototype method, so it can be passed unbound, as in `docs.filter(Posts.contains)`.
- **`CollectionGroup`** refuses two members at the same path in the types. A segment known only as `string` could be any path, so the types never take it for another, and `CollectionGroup.make` checks every member at runtime as well.
- **Branded ids.** A document id is branded with the path that addresses it, which is only known at runtime, while `Schema.brand` rejects an open `string` key. `brandId` narrows the key to a placeholder literal and keeps the real path on the annotation; the public id types are built above it.

A cyclic reference adds one interface of indirection on top of ADR 0004 (see there).
