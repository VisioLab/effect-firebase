# @visiolab/effect-firebase-functions

Deploys the Functions of [`@visiolab/effect-firebase`](https://github.com/VisioLab/effect-firebase/tree/main/packages/effect-firebase) as Cloud Functions for Firebase, with `firebase-functions`. A Function is a server function declared once by its name and what runs it. This package deploys Document Triggers. Callables are Effect RPC, served with `CallableServer` from `@visiolab/effect-firebase/functions`, and need no `firebase-functions`.

```sh
pnpm add effect @visiolab/effect-firebase @visiolab/effect-firebase-admin @visiolab/effect-firebase-functions firebase-admin firebase-functions
```

## Document Triggers

A Document Trigger runs when a document of a collection changes. Declare it from a name and a `Collection` definition, implement it with `DocumentTrigger.toLayer`, and deploy it with `Functions.make`:

```ts
import { Effect } from "effect";
import { DocumentTrigger } from "@visiolab/effect-firebase/functions";
import { Functions } from "@visiolab/effect-firebase-functions";
import { Posts } from "./collections.ts";

const OnPostCreated = DocumentTrigger.created("onPostCreated", Posts);

export const { onPostCreated } = Functions.make(
  OnPostCreated,
  DocumentTrigger.toLayer(OnPostCreated, (event) =>
    Effect.gen(function* () {
      const [authorId] = event.ref.ancestors;
      const post = yield* event.snapshot.data;
      yield* Effect.log(`${authorId} published ${post.title}`);
    }),
  ),
  { retry: true },
);
```

- There is one constructor per change: `created` and `deleted` hand over `event.snapshot` (on `deleted`, the document as it was just before), `updated` hands over `event.before` and `event.after`, both existing, and `written` runs on all three, with `before` missing on a create and `after` missing on a delete. Narrow a `written` side with `DocumentSnapshot.isExisting` or `isMissing`.
- The trigger listens to the `(default)` database, at a path pattern derived from the collection: one wildcard per parent document and one for the document. The ids are on `event.ref`, typed.
- `event.snapshot.data` decodes through the collection's model when it runs; `event.snapshot.raw` holds the stored Firestore Values. The same holds for each existing side of a change.
- The options are the shared `firebase-functions` options plus `retry`.
- Any failure fails the event: a typed error, a defect, an interrupt, or a Layer that fails to build. Its Cause is logged at Error in the event's span, and the function throws. Firebase then delivers the event again when `retry` is set, and drops it otherwise. The library adds no retry of its own. Events are delivered at least once: key idempotent work on `event.id`.
- A Layer that fails to build is built again on the next event.
- The Functions emulator never delivers a failed event again, even with `retry`, and replaces the worker whose function threw.
- Add a trigger to a Function Group to deploy it as `<group>-<name>` (see [Function Groups](#function-groups)).
- Test a handler in process with `DocumentTrigger.serve`, and an event built with `DocumentTrigger.createdEvent`, `updatedEvent`, `deletedEvent` or `writtenEvent` from `DocumentSnapshot.existing` and `DocumentSnapshot.missing`.
- The package takes `@visiolab/effect-firebase-admin` and `firebase-admin` as peer dependencies, to read event data as the Admin SDK reads do.

## Deploying

`Functions.make` dispatches on the Function's kind, and its export is exactly what the kind's `firebase-functions` provider returns, so plain `firebase deploy` deploys it.

- The Layer is built on the first event, not at deploy or when the module loads. Every Layer is built through one memo map per process, so concurrent first events share one build.
- `minInstances` keeps an instance alive, but its Layer is still built on the first event.
- Finalizers of the Layer don't run when the instance shuts down.
- Give each export a Layer of its own where you can, so a cold instance builds only what its function needs.
- Call `setGlobalOptions` before any function is defined, as Firebase requires.

## Function Groups

Collect related Functions into a Function Group. Each member deploys under the group's name as a prefix:

```ts
import { Effect, Layer, Schema } from "effect";
import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
import { DocumentTrigger, FunctionGroup } from "@visiolab/effect-firebase/functions";
import { Functions } from "@visiolab/effect-firebase-functions";

class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}

const PostsCollection = Collection.make("posts", Post);

const OnCreated = DocumentTrigger.created("onCreated", PostsCollection);
const OnDeleted = DocumentTrigger.deleted("onDeleted", PostsCollection);

class Posts extends FunctionGroup.make("posts").add(OnCreated, OnDeleted) {}

// Deploys `posts-onCreated` and `posts-onDeleted`.
export const { posts } = Functions.group(
  Posts,
  Layer.mergeAll(
    DocumentTrigger.toLayer(Posts, "onCreated", (event) => Effect.log(event.ref.id)),
    DocumentTrigger.toLayer(Posts, "onDeleted", (event) => Effect.log(event.ref.id)),
  ),
  { onCreated: { retry: true } },
);
```

- Implement a member with `DocumentTrigger.toLayer(Posts, "onCreated", handler)`. A Layer from the Function on its own doesn't serve it in the group.
- The options are a sparse map keyed by member name, each typed by the member's kind. The group has none of its own.
- A Function can be in more than one group. Each group serves and implements it separately.
- Names must be unique within a group. `.add` throws when a name is taken, so the clash fails when the module loads. The types don't catch it.

## Tracing

Every event of a Document Trigger runs in a `kind: "server"` span named `DocumentTrigger.<deployed name>`, such as `DocumentTrigger.onPostCreated`, with the attributes `faas.name` and `faas.trigger: "datasource"`. Spans are exported only when the Layer you export provides a `Tracer`, for example from `@effect/opentelemetry`:

```ts
export const { posts } = Functions.group(Posts, Layer.mergeAll(PostsLive, TracingLive));
```

- The span covers converting the event, the handler and, on the event that builds the Layer, the build. Spans opened during the build are its children.
- Its parent is the trace context Firebase reads from the event's `traceparent`.
- The span carries no uid. Add one where you want it with `Effect.annotateCurrentSpan("enduser.id", uid)`.

## Logging

Every Document Trigger event logs through `CloudLogging.layer`, which writes each Effect log as one Cloud Logging JSON line, in the format of Firebase's own `logger`:

- The trace, span id and sampled flag come from the current span, so concurrent events on one instance each log under their own trace.
- Trace and Debug are `DEBUG`, Info `INFO`, Warn `WARNING`, Error `ERROR` and Fatal `CRITICAL`. Error and Fatal go to `console.error`, the rest to `console.log`.
- Log annotations become fields of the entry, other logged values go under `args` and log spans under `spans`.
- A Cause is appended to `message` with its stacks, so defects and failed Layer builds reach Error Reporting.
- Entries carry no uid. Add one where you want it with `Effect.annotateLogs({ uid })`.
- The project comes from `GCLOUD_PROJECT`, else `GOOGLE_CLOUD_PROJECT`. With neither, entries carry no trace fields.
- Logs written while the first event builds the Layer are held until the build is done, so they get the spans' final ids. Entries carry no timestamp of their own, so Cloud Logging stamps them with the time the build finished.
- Provide a `Logger.layer` in the Layer you export to log differently.

To log the same way outside a deployed Function, provide the layer yourself:

```ts
import { Effect } from "effect";
import { CloudLogging } from "@visiolab/effect-firebase-functions/logger";

const job = Effect.log("Cleaning up").pipe(Effect.provide(CloudLogging.layer));
```
