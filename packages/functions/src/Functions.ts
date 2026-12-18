/**
 * Deploys Functions, of any kind, as Cloud Functions for Firebase, which plain
 * `firebase deploy` deploys. {@link make} deploys a Function in no group under
 * its name, and {@link group} deploys each member of a Function Group as
 * `<group>-<name>`. Each dispatches on the Function's kind: a Document
 * Trigger is deployed with the `onDocument*` provider of its change, such as
 * `onDocumentCreated`. Callables are not deployed here: serve them with
 * `CallableServer` from `@visiolab/effect-firebase/functions`.
 *
 * Each export is built at once and synchronously, and builds nothing: the
 * Layer that implements it is built on the first event, so discovery and
 * deploy never run your setup. Every Layer is built through one memo map
 * per process, so a Layer shared by several exports is built once, and
 * concurrent first events share one build.
 *
 * Where it differs from a plain `firebase-functions` function:
 *
 * - Finalizers of the Layer don't run when the instance shuts down. Release
 *   what must be released within the event.
 * - `minInstances` keeps an instance alive, but its Layer is still built on the
 *   first event.
 * - Call `setGlobalOptions` before any function is defined, as Firebase
 *   requires.
 *
 * Every event logs through `CloudLogging.layer`, provided beneath the Layer
 * you serve: Effect logs land in Cloud Logging as structured entries tied to
 * the current span, so concurrent events on one instance each log under their
 * own trace. A `Logger.layer` in the Layer replaces it. Logs of a first
 * event's Layer build are written once the build is done, when the spans they
 * were logged under have their final ids. Entries carry no timestamp, so
 * Cloud Logging stamps them with the time the build finished.
 *
 * Its span's parent is the trace context Firebase reads from the event. With
 * none, as in the emulator, the span is a root span. The span is always on,
 * and is exported only when the Layer provides a `Tracer`.
 *
 * A Document Trigger listens to the `(default)` database, at the path
 * pattern of its collection. Each event runs in a `kind: "server"` span named
 * `DocumentTrigger.<deployed name>`. Firebase delivers each event at least
 * once, so make the handler idempotent, keyed on the event's `id`.
 *
 * @example Deploying a Document Trigger
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
 * import { DocumentTrigger } from "@visiolab/effect-firebase/functions";
 * import { Functions } from "@visiolab/effect-firebase-functions";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const OnPostCreated = DocumentTrigger.created("onPostCreated", Collection.make("posts", Post));
 *
 * const OnPostCreatedLive = DocumentTrigger.toLayer(OnPostCreated, (event) =>
 *   Effect.log(`New post: ${event.ref.id}`),
 * );
 *
 * export const { onPostCreated } = Functions.make(OnPostCreated, OnPostCreatedLive, {
 *   region: "europe-west1",
 * });
 * ```
 *
 * @stability unstable
 * @since 0.3.0
 */
import { type Layer, Record as Record_ } from "effect";
import type {
  DocumentTrigger,
  FirebaseFunction,
  FunctionGroup,
} from "@visiolab/effect-firebase/functions";
import type { CloudFunction } from "firebase-functions/v2";
import type * as Firestore from "firebase-functions/v2/firestore";
import * as kinds from "./internal/kinds.ts";

/**
 * The value an `onDocument*` provider returns for a Document Trigger, by the
 * change it runs on: what firebase-tools discovers and deploys.
 *
 * **Details**
 *
 * A `created` trigger is exported with `onDocumentCreated`, a `deleted` one
 * with `onDocumentDeleted`, an `updated` one with `onDocumentUpdated` and a
 * `written` one with `onDocumentWritten`. The type is the `CloudFunction` of
 * the event that provider hands over.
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
 * The export of a Function, by its kind: a {@link DocumentTriggerExport} for a
 * Document Trigger.
 *
 * @stability unstable
 * @category type-level
 * @since 0.3.0
 */
export type Export<F extends FirebaseFunction.Any> = F extends DocumentTrigger.Any
  ? DocumentTriggerExport<F>
  : never;

/**
 * The deploy options of a Function, by its kind:
 * {@link DocumentTriggerOptions} for a Document Trigger.
 *
 * @stability unstable
 * @category type-level
 * @since 0.3.0
 */
export type Options<F extends FirebaseFunction.Any> = F extends DocumentTrigger.Any
  ? DocumentTriggerOptions
  : never;

/**
 * What serving a Function under the handler key `H` requires, by its kind.
 * For a Document Trigger: its handler.
 *
 * @stability unstable
 * @category type-level
 * @since 0.3.0
 */
export type Services<F extends FirebaseFunction.Any, H> = F extends DocumentTrigger.Any ? H : never;

/**
 * What serving every member of a {@link FunctionGroup.FunctionGroup}
 * requires: what each member requires, by its kind, under its handler key in
 * the group.
 *
 * @stability unstable
 * @category type-level
 * @since 0.3.0
 */
export type GroupServices<G extends FunctionGroup.Any> =
  FunctionGroup.Names<G> extends infer Name
    ? Name extends string
      ? Services<FunctionGroup.Member<G, Name>, FirebaseFunction.Handler<G["identifier"], Name>>
      : never
    : never;

/**
 * The exports of {@link make}: one export under the Function's name.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type Exports<F extends FirebaseFunction.Any> = { readonly [K in F["name"]]: Export<F> };

/**
 * The exports of {@link group}: one export per member, keyed by the member's
 * name, under the group's name.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type GroupExports<G extends FunctionGroup.Any> = {
  readonly [K in G["identifier"]]: {
    readonly [N in FunctionGroup.Names<G>]: Export<FunctionGroup.Member<G, N>>;
  };
};

/**
 * The options of {@link group}: each member's {@link Options}, typed by its
 * kind and keyed by its name. Members left out get none.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export type GroupOptions<G extends FunctionGroup.Any> = {
  readonly [N in FunctionGroup.Names<G>]?: Options<FunctionGroup.Member<G, N>>;
};

/**
 * Deploys a Function in no group, whatever its kind.
 *
 * **When to use**
 *
 * Use to export a Function in no group. Destructure the result into the
 * module's exports, so the export's name is the Function's.
 *
 * **Details**
 *
 * `live` must provide what the Function's kind needs and leave nothing
 * required. It may provide more. Give each export a Layer of its own where you
 * can: a cold instance then builds only what its own function needs.
 *
 * `options` are typed by the Function's kind (see {@link Options}).
 *
 * For a Document Trigger, `live` provides its handler, from
 * `DocumentTrigger.toLayer`. `options` are {@link DocumentTriggerOptions}:
 * the shared options plus `retry`. The export is what the provider of the
 * trigger's change (`onDocumentCreated`, `onDocumentUpdated`,
 * `onDocumentDeleted` or `onDocumentWritten`) returns for the `(default)`
 * database and the path pattern of the trigger's collection. Each event is
 * converted into the trigger's event, its data read into Firestore Values as
 * a read does, a side that doesn't exist as a `Missing` snapshot, and run
 * through `DocumentTrigger.serve`, in a `kind: "server"` span named
 * `DocumentTrigger.<deployed name>` with `faas.name` and
 * `faas.trigger: "datasource"`, logging through `CloudLogging.layer`. Any
 * failure, whether a typed error, a defect, an interrupt or a Layer that
 * fails to build, is logged at Error in that span and makes the function
 * throw, so Firebase delivers the event again when `retry` is set. A Layer
 * that failed to build is built again on the next event.
 *
 * @example Exporting a Document Trigger
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
 * import { DocumentTrigger } from "@visiolab/effect-firebase/functions";
 * import { Functions } from "@visiolab/effect-firebase-functions";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const OnPostCreated = DocumentTrigger.created("onPostCreated", Collection.make("posts", Post));
 *
 * export const { onPostCreated } = Functions.make(
 *   OnPostCreated,
 *   DocumentTrigger.toLayer(OnPostCreated, (event) =>
 *     Effect.flatMap(event.snapshot.data, (post) => Effect.log(`New post: ${post.title}`)),
 *   ),
 *   { retry: true },
 * );
 * ```
 *
 * @see {@link group} for deploying the members of a Function Group
 * @see {@link DocumentTrigger.serve} for running a Document Trigger's event in process
 *
 * @stability unstable
 * @category constructors
 * @since 0.3.0
 */
export const make = <F extends FirebaseFunction.Any, E>(
  fn: F,
  live: Layer.Layer<Services<F, FirebaseFunction.HandlerFor<F>>, E>,
  options?: Options<F>,
): Exports<F> =>
  ({
    [fn.name]: kinds.deploy(undefined, fn, live, options),
  }) as Exports<F>;

/**
 * Deploys the members of a Function Group, each as a function of its own,
 * whatever their kinds.
 *
 * **When to use**
 *
 * Use to export a Function Group. Destructure the result into the module's
 * exports, so `export const { posts } = Functions.group(Posts, Live)` deploys
 * `posts-onCreated`, `posts-onDeleted` and so on.
 *
 * **Details**
 *
 * `live` must provide what every member needs, by its kind, and leave nothing
 * required. For a Document Trigger member, that is its handler, from
 * `DocumentTrigger.toLayer(Posts, name, handler)`. A handler from
 * `DocumentTrigger.toLayer` of the trigger on its own doesn't serve it in the
 * group. `live` may provide more, such as the handlers of other groups.
 *
 * Each member is its own function, with a worker of its own. A worker builds
 * `live` on the first event of its own function, and never for another
 * member's. One `live` per group is fine. Split it when members need very
 * different services, so a cold instance builds only what its function needs.
 *
 * `options` holds each member's {@link Options}, keyed by the member's name
 * and typed by its kind. A Document Trigger member's are
 * {@link DocumentTriggerOptions}: the shared options plus `retry`. The group
 * has no options of its own: set those once with `setGlobalOptions`.
 *
 * Each export is what the member's kind deploys, and fails as one from
 * {@link make} does.
 *
 * @example Exporting a Function Group
 * ```ts
 * import { Effect, Layer, Schema } from "effect";
 * import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
 * import { DocumentTrigger, FunctionGroup } from "@visiolab/effect-firebase/functions";
 * import { Functions } from "@visiolab/effect-firebase-functions";
 *
 * class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
 *
 * const AllPosts = Collection.make("posts", Post);
 * const OnCreated = DocumentTrigger.created("onCreated", AllPosts);
 * const OnDeleted = DocumentTrigger.deleted("onDeleted", AllPosts);
 *
 * class Posts extends FunctionGroup.make("posts").add(OnCreated, OnDeleted) {}
 *
 * // Deploys `posts-onCreated` and `posts-onDeleted`.
 * export const { posts } = Functions.group(
 *   Posts,
 *   Layer.mergeAll(
 *     DocumentTrigger.toLayer(Posts, "onCreated", (event) => Effect.log(event.ref.id)),
 *     DocumentTrigger.toLayer(Posts, "onDeleted", (event) => Effect.log(event.ref.id)),
 *   ),
 *   { onCreated: { retry: true } },
 * );
 * ```
 *
 * @see {@link make} for deploying a Function in no group
 * @see {@link FunctionGroup.make} for declaring the group
 *
 * @stability unstable
 * @category constructors
 * @since 0.3.0
 */
export const group = <G extends FunctionGroup.Any, E>(
  group: G,
  live: Layer.Layer<GroupServices<G>, E>,
  options?: GroupOptions<G>,
): GroupExports<G> => {
  const exports = Record_.map(group.functions, (fn, name) =>
    kinds.deploy(
      group,
      fn,
      live,
      (options as Record<string, object | undefined> | undefined)?.[name],
    ),
  );
  return { [group.identifier]: exports } as GroupExports<G>;
};
