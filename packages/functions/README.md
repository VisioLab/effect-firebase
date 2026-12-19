# @visiolab/effect-firebase-functions

Deploys the Functions of [`@visiolab/effect-firebase`](https://github.com/VisioLab/effect-firebase/tree/main/packages/effect-firebase) as Cloud Functions for Firebase, with `firebase-functions`, so plain `firebase deploy` deploys them. A Function is a server function declared once by its name and what runs it. This package deploys Callables and Document Triggers. To serve a Callable from another host, such as Alchemy, use `CallableServer` from `@visiolab/effect-firebase/functions` instead; it needs no `firebase-functions`.

```sh
pnpm add effect @visiolab/effect-firebase @visiolab/effect-firebase-admin @visiolab/effect-firebase-functions firebase-admin firebase-functions
```

## Exports

Start from `FirebaseFunctions.empty` and pipe one step per Function into it. The value is the entry module's exports, keyed by the Functions' names:

```ts
import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";
import { CreateUser, DeleteUser, OnPostCreated } from "./contract.ts";
import { CreateUserLive, DeleteUserLive, OnPostCreatedLive } from "./live.ts";

export const { users, onPostCreated } = FirebaseFunctions.empty.pipe(
  FirebaseFunctions.callable(CreateUser, CreateUserLive, { region: "europe-west1" }),
  FirebaseFunctions.callable(DeleteUser, DeleteUserLive, { region: "europe-west1" }),
  FirebaseFunctions.documentTrigger(OnPostCreated, OnPostCreatedLive, { retry: true }),
);
```

- A Function's name is its deployed name. firebase-tools deploys a nested export as `<outer>-<inner>`, so `users-create` and `users-delete` are exported at `users.create` and `users.delete`, and destructuring `users` deploys both.
- In CommonJS, assign the value instead: `module.exports = FirebaseFunctions.empty.pipe(...)`. An ES module can't export it as `default`: firebase-tools would deploy `default-users-create`.
- A Function left out of the destructuring is not deployed, as with any export you forget.
- Adding a name twice, or a name another is nested under (`users` next to `users-create`), doesn't compile, and throws when the module loads.
- Each step takes the options of its kind's `firebase-functions` provider and passes them on, so `setGlobalOptions`, params and secrets behave as in `firebase-functions`. Call `setGlobalOptions` before any step runs.
- A feature module can contribute several steps at once with `flow(FirebaseFunctions.callable(...), FirebaseFunctions.callable(...))`. `pipe` takes up to 20 steps; chain another `.pipe(...)` for more.

## Callables

`FirebaseFunctions.callable` exports a Callable as `onCall`, so it deploys as a callable function and keeps the URL of a callable already deployed under its name. Each call runs through `CallableServer.toHttpEffect`, so it answers exactly as that server does on any other host.

```ts
import { Effect, Schema } from "effect";
import { Authenticated, Callable, Caller } from "@visiolab/effect-firebase/functions";
import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";

const WhoAmI = Callable.make("whoAmI", { success: Schema.String }).middleware(
  Authenticated.Authenticated,
);

export const { whoAmI } = FirebaseFunctions.empty.pipe(
  FirebaseFunctions.callable(
    WhoAmI,
    Callable.toLayer(WhoAmI, () =>
      Effect.map(Effect.service(Caller.Caller), (caller) => caller.uid),
    ),
  ),
);
```

- The Layer provides the handler, from `Callable.toLayer`, and the server halves of the Callable's middleware.
- `onCall` verifies the ID token, so the Layer provides neither `Authenticated` nor an `IdTokenVerifier`: the export gives the handler the `Caller` `onCall` verified. Its `token` holds the token's claims without the `uid` firebase-admin adds, as on `CallableServer`.
- `onCall` refuses a malformed `Authorization` header, a token that fails to verify and, with `enforceAppCheck`, a missing or invalid App Check token before the Callable runs. On a Callable with `Authenticated`, the export adds the encoded `CallableError.Unauthenticated` to that refusal, so `CallableClient` fails with `Unauthenticated` as it does against `CallableServer`.
- The options are `onCall`'s `CallableOptions` without `authPolicy`, which refuses with an error the client can't decode (check permissions in the handler or a middleware), and `heartbeatSeconds`, which only streaming uses. `cors` and the App Check options apply before the Callable runs.

## Document Triggers

A Document Trigger runs when a document of a collection changes. Declare it from a name and a `Collection` definition, implement it with `DocumentTrigger.toLayer`, and add it with `FirebaseFunctions.documentTrigger`:

```ts
import { Effect } from "effect";
import { DocumentTrigger } from "@visiolab/effect-firebase/functions";
import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";
import { Posts } from "./collections.ts";

const OnPostCreated = DocumentTrigger.created("onPostCreated", Posts);

export const { onPostCreated } = FirebaseFunctions.empty.pipe(
  FirebaseFunctions.documentTrigger(
    OnPostCreated,
    DocumentTrigger.toLayer(OnPostCreated, (event) =>
      Effect.gen(function* () {
        const [authorId] = event.ref.ancestors;
        const post = yield* event.snapshot.data;
        yield* Effect.log(`${authorId} published ${post.title}`);
      }),
    ),
    { retry: true },
  ),
);
```

- There is one constructor per change: `created` and `deleted` hand over `event.snapshot` (on `deleted`, the document as it was just before), `updated` hands over `event.before` and `event.after`, both existing, and `written` runs on all three, with `before` missing on a create and `after` missing on a delete. Narrow a `written` side with `DocumentSnapshot.isExisting` or `isMissing`.
- The trigger listens to the `(default)` database, at a path pattern derived from the collection: one wildcard per parent document and one for the document. The ids are on `event.ref`, typed.
- `event.snapshot.data` decodes through the collection's model when it runs; `event.snapshot.raw` holds the stored Firestore Values. The same holds for each existing side of a change.
- The options are the shared `firebase-functions` options plus `retry`.
- Any failure fails the event: a typed error, a defect, an interrupt, or a Layer that fails to build. Its Cause is logged at Error in the event's span, and the function throws. Firebase then delivers the event again when `retry` is set, and drops it otherwise. The library adds no retry of its own. Events are delivered at least once: key idempotent work on `event.id`.
- The Functions emulator never delivers a failed event again, even with `retry`, and replaces the worker whose function threw.
- Test a handler in process with `DocumentTrigger.serve`, and an event built with `DocumentTrigger.createdEvent`, `updatedEvent`, `deletedEvent` or `writtenEvent` from `DocumentSnapshot.existing` and `DocumentSnapshot.missing`.
- The package takes `@visiolab/effect-firebase-admin` and `firebase-admin` as peer dependencies, to read event data as the Admin SDK reads do.

## Layers

- An export builds its Layer on its first call or event, not at deploy or when the module loads, so discovery never runs your setup and an instance builds only what its own Function needs. Every Layer is built through one memo map per process, so a Layer several exports share is built once, and concurrent first calls share one build.
- A Layer that fails to build is logged, fails that call or event, and is built again on the next one.
- `minInstances` keeps an instance alive, but its Layer is still built on the first call or event.
- Finalizers of the Layer don't run when the instance shuts down.
- Give each export a Layer of its own where you can, so a cold instance builds only what its Function needs.

## Tracing

Every event of a Document Trigger runs in a `kind: "server"` span named `DocumentTrigger.<name>`, such as `DocumentTrigger.onPostCreated`, with the attributes `faas.name` and `faas.trigger: "datasource"`. Every call of a Callable runs in a `kind: "server"` span named `http.server POST`, with `faas.name` and `faas.trigger: "http"`, around the span `CallableFunction.<name>` that `CallableServer` opens. Spans are exported only when the Layer you export provides a `Tracer`, for example from `@effect/opentelemetry`:

```ts
FirebaseFunctions.documentTrigger(OnPostCreated, Layer.merge(OnPostCreatedLive, TracingLive));
```

- The span covers converting the event or call, the handler and, on the first call, the Layer's build. Spans opened during the build are its children.
- Its parent is the trace context Firebase reads from the event or request.
- The span carries no uid. Add one where you want it with `Effect.annotateCurrentSpan("enduser.id", uid)`.

## Logging

Every call and event logs through `CloudLogging.layer`, which writes each Effect log as one Cloud Logging JSON line, in the format of Firebase's own `logger`:

- The trace, span id and sampled flag come from the current span, so concurrent events on one instance each log under their own trace.
- Trace and Debug are `DEBUG`, Info `INFO`, Warn `WARNING`, Error `ERROR` and Fatal `CRITICAL`. Error and Fatal go to `console.error`, the rest to `console.log`.
- Log annotations become fields of the entry, other logged values go under `args` and log spans under `spans`.
- A Cause is appended to `message` with its stacks, so defects and failed Layer builds reach Error Reporting.
- Entries carry no uid. Add one where you want it with `Effect.annotateLogs({ uid })`.
- The project comes from `GCLOUD_PROJECT`, else `GOOGLE_CLOUD_PROJECT`. With neither, entries carry no trace fields.
- Logs written while the first call builds the Layer are held until the build is done, so they get the spans' final ids. Entries carry no timestamp of their own, so Cloud Logging stamps them with the time the build finished.
- Provide a `Logger.layer` in the Layer you export to log differently.

To log the same way outside a deployed Function, provide the layer yourself:

```ts
import { Effect } from "effect";
import { CloudLogging } from "@visiolab/effect-firebase-functions/logger";

const job = Effect.log("Cleaning up").pipe(Effect.provide(CloudLogging.layer));
```
