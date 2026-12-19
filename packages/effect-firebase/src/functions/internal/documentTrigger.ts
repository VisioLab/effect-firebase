/** @internal */
import { Array, Context, Effect, Layer, Pipeable, pipe, type Types } from "effect";
import type * as Collection from "../../firestore/Collection.ts";
import type * as DocumentSnapshot from "../../firestore/DocumentSnapshot.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/functions/DocumentTrigger";

/** @internal */
export const HandlerTypeId = "~@visiolab/effect-firebase/functions/DocumentTrigger/Handler";

/** @internal */
export type EventKind = "created" | "deleted" | "updated" | "written";

/** @internal */
export interface Fields {
  readonly name: string;
  readonly event: EventKind;
  readonly collection: Collection.Any;
}

const Proto = {
  [TypeId]: TypeId,
  pipe() {
    return Pipeable.pipeArguments(this, arguments);
  },
};

/** @internal */
export const make = (fields: Fields): Fields =>
  Object.assign(Object.create(Proto) as typeof Proto, fields);

/** @internal */
export const isDocumentTrigger = (u: unknown): u is Fields =>
  typeof u === "object" && u !== null && TypeId in u;

/** @internal */
export type HandlerService = (event: unknown) => Effect.Effect<void, Types.unhandled>;

/** @internal */
export type HandlerInput = HandlerService | Effect.Effect<HandlerService>;

/** @internal */
export const handlerKey = (name: string) =>
  Context.Service<never, HandlerService>(`@visiolab/effect-firebase/functions/Handler/${name}`);

/** @internal */
export const toLayer = (name: string, handler: HandlerInput) =>
  Layer.effect(
    handlerKey(name),
    Effect.gen(function* () {
      const run = Effect.isEffect(handler) ? yield* handler : handler;
      const built = yield* Effect.context<never>();
      return (event: unknown) =>
        Effect.updateContext(run(event), (call: Context.Context<never>) =>
          Context.merge(built, call),
        );
    }),
  );

/** @internal */
export const serve = (trigger: Fields) => Effect.service(handlerKey(trigger.name));

/** @internal */
export const documentPattern = (collection: Collection.Any): string =>
  pipe(
    collection.path,
    Array.map((segment, i) => `${segment}/{id${i}}`),
    Array.join("/"),
  );

/** @internal */
export const deployment = (trigger: Fields) => ({
  name: trigger.name,
  document: documentPattern(trigger.collection),
});

/** @internal */
export const createdEvent = <C extends Collection.Any>(input: {
  readonly id: string;
  readonly time: string;
  readonly snapshot: DocumentSnapshot.Existing<C>;
}) => ({
  id: input.id,
  time: input.time,
  ref: input.snapshot.ref,
  snapshot: input.snapshot,
});

/** @internal */
export const deletedEvent = createdEvent;

/** @internal */
export const changeEvent = <
  C extends Collection.Any,
  S extends DocumentSnapshot.DocumentSnapshot<C>,
>(input: {
  readonly id: string;
  readonly time: string;
  readonly before: S;
  readonly after: S;
}) => ({
  id: input.id,
  time: input.time,
  ref: input.after.ref,
  before: input.before,
  after: input.after,
});
