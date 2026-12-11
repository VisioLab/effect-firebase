# Comparisons follow Firestore

Every `Order` the library exports on a Firestore value sorts the way Firestore sorts that value, its **Firestore Order**, so that sorting in memory agrees with `orderBy` on the server. `DocumentPath.Order` therefore compares segment by segment, each segment by Unicode code point, and not as one string: a string compare puts `a-b/x` before `a/x` and characters beyond U+FFFF too early. `GeoPoint.Order` goes by latitude, then longitude, which is Firestore's order and not a geographic one. References order by their path.

A type's `Equivalence` holds exactly when its `Order` compares two values as 0. Where a value holds nothing beyond what it is compared by, as `Timestamp`, `GeoPoint` and `DocumentPath` do, `Equal` reuses that `Equivalence`, as `Duration` and `BigDecimal` do. A `DocumentReference.DocumentReference` or `CollectionReference.CollectionReference` also holds the collection definition it was built from, so its `Equal` compares the path and the definition, while its `Equivalence` compares the path alone: two references with one path address one document, whichever definition built them. This is the split `DateTime.Zoned` makes between its `Equal` (instant and zone) and `DateTime.Equivalence` (instant). `Hash` always follows `Equal`.

A reference's `Equal` compares its definition by reference, not structurally: a definition is written once and named, and `Equal.equals` would otherwise walk the whole schema behind it. `Collection.contains` compares the definition the same way. `Timestamp` and `GeoPoint` compare their numbers with `===`, which counts `-0` as `0`, as `Hash.number` hashes them alike.

The comparison laws in `tests/firestore/laws.ts` are checked on values drawn from a few choices per field (`clustered`), so that two values often tie on one field and differ on another; values drawn from the schema are spread too widely to catch an `Equivalence` or `Order` that ignores a field. Path ids share prefixes and include the characters around U+FFFF, so two paths often tie on a segment and differ on the next, and collection references come at two depths, so orders compare paths of different lengths.

## Considered Options

- **JavaScript's natural order**, comparing paths as strings. Simpler, but it disagrees with Firestore on the cases above, and the in-memory Firestore already has to sort paths Firestore's way.
- **A reference `Equivalence` that also compares the definition**, the same as `Equal`. It would not agree with an `Order` by path, and same path already means same document.

## Consequences

Each `Order` covers values of one type only. Sorting values of different types against each other, which a future in-memory `orderBy` needs, will be a separate `FirestoreValue.Order` built from these.
