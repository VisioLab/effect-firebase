# Modules import in one direction, and packages only through public modules

Each package is published unbundled, one file per module (ADR 0020), so an import cycle between two modules is a real cycle at runtime: while a bundle evaluates one of them, the other's exports are still unset. Public modules import their `internal/` implementation, so the implementation never imports its public module back except as a type. Where the two would otherwise need each other, the dependency is turned around:

- The key a transaction body finds its transaction under (`Firestore.Transaction`, `AdminFirestore.AdminTransaction`) is handed to the implementation in `internal/firestore.ts` by the public module that defines it, so the implementation imports it only as a type.
- The errors of the Firestore module live in `internal/firestoreError.ts`, apart from it, so the modules it builds on can raise them without importing it back.
- The `Timestamp` schema lives in `internal/timestampSchema.ts`, apart from the other Firestore schemas, so deriving `toCodecFirestore`, which writes instants as timestamps, need not import the schemas that derive it in turn.
- `fromPathUnchecked` in `internal/documentReference.ts` reads the ids out of a path already matched against a collection and hands them to the definition's own `doc`, so that module never builds a collection reference itself.

A package can only import another package's public modules. So what an SDK package needs from the core but is not API is exported from a public module and marked `@internal`, as not API: the walk the SDK packages map Firestore Values with, from `FirestoreValue.ts`, and how they match each document a group read finds to its collection, from `CollectionGroup.ts`.

A module that names another only in its documentation's `{@link}`s, such as `App.ts` in both SDK packages, `ClientFirestore.ts`, `ClientFunctions.ts` and `CallableMiddleware.ts`, still imports it as a type, with `no-unused-vars` disabled for that line, so the links resolve.
