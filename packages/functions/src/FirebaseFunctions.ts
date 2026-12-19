/**
 * Deploys Functions as Cloud Functions for Firebase, the exports
 * `firebase deploy` discovers. Start from {@link empty} and pipe one step per
 * Function into it: {@link callable} for a Callable and
 * {@link documentTrigger} for a Document Trigger. The value is the module's
 * exports, keyed by the Functions' names, so destructure it into the entry
 * module's exports, or assign it to `module.exports` in CommonJS.
 *
 * A Function's name is its deployed name. firebase-tools deploys a nested
 * export as `<outer>-<inner>`, so a name with a dash is exported nested:
 * `users-create` lands at `users.create`, and destructuring `users` deploys
 * every Function whose name starts with `users-`. An ES module can't export
 * the value as `default`: firebase-tools would deploy its members as
 * `default-<name>`.
 *
 * Each export builds nothing when the module loads: the Layer that implements
 * it is built on the first call or event, so discovery and deploy never run
 * your setup, and an instance builds only what its own Function needs. Every
 * Layer is built through one memo map per process, so a Layer shared by
 * several exports is built once, and concurrent first calls share one build.
 *
 * Where it differs from a plain `firebase-functions` function:
 *
 * - Finalizers of the Layer don't run when the instance shuts down. Release
 *   what must be released within the call or event.
 * - `minInstances` keeps an instance alive, but its Layer is still built on
 *   the first call or event.
 * - Call `setGlobalOptions` before any step runs, as Firebase requires.
 *
 * Every call and event logs through `CloudLogging.layer`, provided beneath
 * the Layer you serve: Effect logs land in Cloud Logging as structured entries
 * tied to the current span. A `Logger.layer` in the Layer replaces it.
 *
 * @example Exporting a Callable and a Document Trigger
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
 * import { Callable, DocumentTrigger } from "@visiolab/effect-firebase/functions";
 * import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const CreatePost = Callable.make("posts-create", {
 *   payload: { title: Schema.String },
 *   success: Schema.String,
 * });
 *
 * const OnPostCreated = DocumentTrigger.created("onPostCreated", Collection.make("posts", Post));
 *
 * export const { posts, onPostCreated } = FirebaseFunctions.empty.pipe(
 *   FirebaseFunctions.callable(
 *     CreatePost,
 *     Callable.toLayer(CreatePost, ({ title }) => Effect.succeed(title)),
 *     { region: "europe-west1" },
 *   ),
 *   FirebaseFunctions.documentTrigger(
 *     OnPostCreated,
 *     DocumentTrigger.toLayer(OnPostCreated, (event) => Effect.log(event.ref.id)),
 *     { retry: true },
 *   ),
 * );
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
import {
  Array as Array_,
  type Layer,
  Pipeable,
  Predicate,
  String as String_,
  type Types,
} from "effect";
import type { Rpc } from "effect/rpc";
import type { Authenticated, DocumentTrigger } from "@visiolab/effect-firebase/functions";
import type { CloudFunction } from "firebase-functions/v2";
import type * as Firestore from "firebase-functions/v2/firestore";
import type { CallableFunction } from "firebase-functions/v2/https";
import * as callableInternal from "./internal/callable.ts";
import * as documentTriggerInternal from "./internal/documentTrigger.ts";

const TypeId = "~@visiolab/effect-firebase-functions/FirebaseFunctions";

type Nested<Flat> = {
  readonly [Head in Heads<keyof Flat & string>]: Head extends keyof Flat
    ? Flat[Head]
    : Nested<{ readonly [Name in keyof Flat & string as Tail<Name, Head>]: Flat[Name] }>;
};

type Heads<Name extends string> = Name extends `${infer Head}-${string}` ? Head : Name;

type Tail<Name extends string, Head extends string> = Name extends `${Head}-${infer Rest}`
  ? Rest
  : never;

/**
 * The exports of the Functions piped into {@link empty}, keyed by their
 * names, nested at each dash: what `firebase deploy` discovers.
 *
 * **Details**
 *
 * `Flat` maps each Function's full name to its export, such as
 * `{ "users-create": CallableExport }`, which the value holds at
 * `users.create`. Destructure the value, or assign it to `module.exports`;
 * its `pipe` is not one of its keys.
 *
 * @stability unstable
 * @category models
 * @since 0.4.0
 */
export type Exports<Flat extends object> = Nested<Flat> &
  Pipeable.Pipeable & { readonly [TypeId]: { readonly _Flat: Types.Covariant<Flat> } };

/**
 * The names already in `Flat` that `Name` would collide with: the same name,
 * a name nested under it, or a name it would be nested under.
 *
 * @stability unstable
 * @category type-level
 * @since 0.4.0
 */
export type Collisions<Flat extends object, Name extends string> = {
  readonly [Taken in keyof Flat & string]: Taken extends Name
    ? Taken
    : Taken extends `${Name}-${string}`
      ? Taken
      : Name extends `${Taken}-${string}`
        ? Taken
        : never;
}[keyof Flat & string];

type Unique<Flat extends object, Name extends string> = [Collisions<Flat, Name>] extends [never]
  ? unknown
  : `"${Name}" collides with the exported "${Collisions<Flat, Name>}"`;

type Added<Flat extends object, Name extends string, Export> = Exports<
  Flat & { readonly [K in Name]: Export }
>;

const Proto = {
  [TypeId]: TypeId,
  pipe() {
    return Pipeable.pipeArguments(this, arguments);
  },
};

const withExport = (
  node: Readonly<Record<string, unknown>>,
  path: Array_.NonEmptyReadonlyArray<string>,
  name: string,
  exported: unknown,
): Record<string, unknown> => {
  const head = Array_.headNonEmpty(path);
  const rest = Array_.tailNonEmpty(path);
  const existing = node[head];
  const collides = Array_.isReadonlyArrayNonEmpty(rest)
    ? Predicate.isFunction(existing)
    : existing !== undefined;
  if (collides)
    throw new Error(`FirebaseFunctions can't export "${name}": the name collides with an export`);
  return {
    ...node,
    [head]: Array_.isReadonlyArrayNonEmpty(rest)
      ? withExport((existing ?? {}) as Record<string, unknown>, rest, name, exported)
      : exported,
  };
};

const add =
  (name: string, exported: unknown) =>
  (self: object): never =>
    Object.assign(
      Object.create(Proto),
      withExport({ ...self }, String_.split(name, "-"), name, exported),
    ) as never;

/**
 * The exports of no Function, the start of the pipe every step adds a
 * Function to.
 *
 * @example Starting the exports
 * ```ts
 * import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";
 *
 * module.exports = FirebaseFunctions.empty;
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.4.0
 */
export const empty: Exports<{}> = Object.create(Proto) as Exports<{}>;

/**
 * What a Callable's export is: what `onCall` returns, so firebase-tools
 * deploys it as a callable function.
 *
 * @stability unstable
 * @category models
 * @since 0.4.0
 */
export type CallableExport = CallableFunction<unknown, Promise<unknown>>;

/**
 * The deploy options of a Callable: Firebase's `CallableOptions` without
 * `authPolicy` and `heartbeatSeconds`.
 *
 * **Details**
 *
 * That leaves the options every Function shares, such as `region`, `memory`
 * and `timeoutSeconds`, plus `cors`, `enforceAppCheck` and
 * `consumeAppCheckToken`, which `onCall` applies before the Callable runs.
 * `authPolicy` refuses a call with a `permission-denied` that carries no
 * error the client can decode: check permissions in the Callable Handler or a
 * Callable Middleware instead. `heartbeatSeconds` only applies to streaming,
 * which Callables don't do.
 *
 * @stability unstable
 * @category models
 * @since 0.4.0
 */
export type CallableOptions = callableInternal.Options;

/**
 * What serving the Callable `R` requires: its handler, its middleware other
 * than `Authenticated`, and the services its schemas need on the server.
 *
 * @stability unstable
 * @category type-level
 * @since 0.4.0
 */
export type CallableServices<R extends Rpc.Any> = Exclude<
  Rpc.ToHandler<R> | Rpc.Middleware<R> | Rpc.ServicesServer<R>,
  Authenticated.Authenticated
>;

/**
 * Adds a Callable to the exports, served by `onCall` under its name.
 *
 * **When to use**
 *
 * Use to deploy a Callable with `firebase deploy`. Use `CallableServer` from
 * `@visiolab/effect-firebase/functions` to serve it from any other host, such
 * as Alchemy.
 *
 * **Details**
 *
 * `live` must provide the Callable's handler, from `Callable.toLayer`, and
 * the server halves of its middleware, and leave nothing required. It may
 * provide more. `Authenticated` is the exception: `onCall` verifies the ID
 * token, and the export gives the handler the `Caller` from it, so `live`
 * provides neither `Authenticated` nor an `IdTokenVerifier`.
 *
 * The export is `onCall` with `options`, so it deploys as a callable function
 * and keeps the URL of a callable already deployed under the name. Each call
 * runs the Callable through `CallableServer.toHttpEffect`, so it answers as
 * that server does, in a span named `http.server POST` with the attributes
 * `faas.name` and `faas.trigger: "http"`, around the span
 * `CallableFunction.<name>`. A Layer that fails to build is logged and
 * answered `internal`, and built again on the next call.
 *
 * `onCall` refuses a malformed `Authorization` header, a token that fails to
 * verify and, with `enforceAppCheck`, a missing or invalid App Check token
 * before the Callable runs. For a Callable with `Authenticated`, the export
 * adds the encoded `CallableError.Unauthenticated` to that refusal, so the
 * Callable Client fails with it as it does with `CallableServer`.
 *
 * @example Exporting an authenticated Callable
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Authenticated, Callable, Caller } from "@visiolab/effect-firebase/functions";
 * import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";
 *
 * const WhoAmI = Callable.make("whoAmI", { success: Schema.String }).middleware(
 *   Authenticated.Authenticated,
 * );
 *
 * export const { whoAmI } = FirebaseFunctions.empty.pipe(
 *   FirebaseFunctions.callable(
 *     WhoAmI,
 *     Callable.toLayer(WhoAmI, () => Effect.map(Effect.service(Caller.Caller), (caller) => caller.uid)),
 *   ),
 * );
 * ```
 *
 * @see {@link documentTrigger} for adding a Document Trigger
 *
 * @stability unstable
 * @category constructors
 * @since 0.4.0
 */
export const callable =
  <R extends Rpc.Any, E>(
    callable: R,
    live: Layer.Layer<CallableServices<R>, E>,
    options?: CallableOptions,
  ) =>
  <Flat extends object>(
    self: Exports<Flat> & Unique<Flat, Rpc.Tag<R>>,
  ): Added<Flat, Rpc.Tag<R>, CallableExport> =>
    add(
      (callable as unknown as Rpc.AnyWithProps)._tag,
      callableInternal.deploy(callable, live as Layer.Layer<unknown, E>, options),
    )(self);

/**
 * What a Document Trigger's export is, by the change it runs on: what the
 * `onDocument*` provider of that change returns.
 *
 * **Details**
 *
 * A `created` trigger is exported with `onDocumentCreated`, a `deleted` one
 * with `onDocumentDeleted`, an `updated` one with `onDocumentUpdated` and a
 * `written` one with `onDocumentWritten`.
 *
 * @stability unstable
 * @category type-level
 * @since 0.3.0
 */
export type DocumentTriggerExport<T extends DocumentTrigger.Any> = CloudFunction<
  Firestore.FirestoreEvent<DocumentTriggerEventData[T["event"]]>
>;

interface DocumentTriggerEventData {
  readonly created: Firestore.QueryDocumentSnapshot | undefined;
  readonly deleted: Firestore.QueryDocumentSnapshot | undefined;
  readonly updated: Firestore.Change<Firestore.QueryDocumentSnapshot> | undefined;
  readonly written: Firestore.Change<Firestore.DocumentSnapshot> | undefined;
}

/**
 * The deploy options of a Document Trigger: Firebase's `DocumentOptions`
 * without what the library derives from the trigger. That leaves the options
 * every Function shares, such as `region`, `memory` and `timeoutSeconds`,
 * plus `retry`.
 *
 * **Details**
 *
 * The `document` path pattern comes from the trigger's collection, and the
 * database is always `(default)`, the one `Firestore` reads and writes, so
 * `document`, `database` and `namespace` are left out, as are the event
 * filter options.
 *
 * With `retry: true`, Firebase delivers a failed event again until it
 * succeeds or its retry window ends. Without it, a failed event is dropped.
 * The library adds no retry of its own.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type DocumentTriggerOptions = Omit<
  Firestore.DocumentOptions,
  | "document"
  | "database"
  | "namespace"
  | "eventType"
  | "eventFilters"
  | "eventFilterPathPatterns"
  | "channel"
>;

/**
 * Adds a Document Trigger to the exports, exported under its name with the
 * `onDocument*` provider of its change.
 *
 * **When to use**
 *
 * Use to deploy a Document Trigger with `firebase deploy`. Use
 * `DocumentTrigger.serve` from `@visiolab/effect-firebase/functions` to run
 * its events in a test.
 *
 * **Details**
 *
 * `live` provides the trigger's handler, from `DocumentTrigger.toLayer`, and
 * leaves nothing required. It may provide more. Give each export a Layer of
 * its own where you can: a cold instance then builds only what its own
 * Function needs.
 *
 * The export listens to the `(default)` database at the path pattern of the
 * trigger's collection. Each event is converted into the trigger's event, its
 * data read into Firestore Values as a read does, a side that doesn't exist
 * as a `Missing` snapshot, and run through `DocumentTrigger.serve`, in a
 * `kind: "server"` span named `DocumentTrigger.<name>` with `faas.name` and
 * `faas.trigger: "datasource"`, parented on the trace context Firebase reads
 * from the event. Any failure, whether a typed error, a defect, an interrupt
 * or a Layer that fails to build, is logged at Error in that span and makes
 * the function throw, so Firebase delivers the event again when `retry` is
 * set. A Layer that failed to build is built again on the next event.
 * Firebase delivers each event at least once, so make the handler
 * idempotent, keyed on the event's `id`.
 *
 * @example Exporting a Document Trigger
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
 * import { DocumentTrigger } from "@visiolab/effect-firebase/functions";
 * import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const OnPostCreated = DocumentTrigger.created("onPostCreated", Collection.make("posts", Post));
 *
 * export const { onPostCreated } = FirebaseFunctions.empty.pipe(
 *   FirebaseFunctions.documentTrigger(
 *     OnPostCreated,
 *     DocumentTrigger.toLayer(OnPostCreated, (event) =>
 *       Effect.flatMap(event.snapshot.data, (post) => Effect.log(`New post: ${post.title}`)),
 *     ),
 *     { retry: true },
 *   ),
 * );
 * ```
 *
 * @see {@link callable} for adding a Callable
 *
 * @stability unstable
 * @category constructors
 * @since 0.4.0
 */
export const documentTrigger =
  <T extends DocumentTrigger.Any, E>(
    trigger: T,
    live: Layer.Layer<DocumentTrigger.HandlerFor<T>, E>,
    options?: DocumentTriggerOptions,
  ) =>
  <Flat extends object>(
    self: Exports<Flat> & Unique<Flat, T["name"]>,
  ): Added<Flat, T["name"], DocumentTriggerExport<T>> =>
    add(trigger.name, documentTriggerInternal.deploy(trigger, live, options))(self);
