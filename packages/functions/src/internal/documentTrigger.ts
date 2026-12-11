/** @internal */
import { Cause, Effect, Exit, type Layer, Option } from "effect";
import { AdminFirestoreValue } from "@visiolab/effect-firebase-admin/firestore";
import {
  Collection,
  DocumentReference,
  DocumentSnapshot,
} from "@visiolab/effect-firebase/firestore";
import { DocumentTrigger } from "@visiolab/effect-firebase/functions";
import type { FunctionGroup } from "@visiolab/effect-firebase/functions";
import * as Firestore from "firebase-functions/v2/firestore";
import * as Member from "./member.ts";
import * as Runtime from "./runtime.ts";

const refOf = (trigger: DocumentTrigger.Any, path: string) =>
  Option.match(DocumentReference.fromPath(trigger.collection, path), {
    onNone: () =>
      Effect.die(
        new Error(
          `The document "${path}" is not in the collection of the trigger "${trigger.name}"`,
        ),
      ),
    onSome: Effect.succeed,
  });

const existingOf = (
  ref: DocumentReference.DocumentReference<Collection.Any>,
  snapshot: Firestore.DocumentSnapshot | undefined,
): Effect.Effect<DocumentSnapshot.Existing<Collection.Any>> =>
  snapshot === undefined
    ? Effect.die(new Error(`The event of "${ref.path}" carries no document`))
    : Effect.map(
        Effect.orDie(Effect.fromResult(AdminFirestoreValue.fromAdmin(snapshot.data()))),
        (raw) => DocumentSnapshot.existing(ref, raw),
      );

const snapshotOf = (
  ref: DocumentReference.DocumentReference<Collection.Any>,
  snapshot: Firestore.QueryDocumentSnapshot | undefined,
) => Effect.map(existingOf(ref, snapshot), (snapshot) => ({ snapshot }));

const sideOf = (
  ref: DocumentReference.DocumentReference<Collection.Any>,
  snapshot: Firestore.DocumentSnapshot,
): Effect.Effect<DocumentSnapshot.DocumentSnapshot<Collection.Any>> =>
  snapshot.exists ? existingOf(ref, snapshot) : Effect.succeed(DocumentSnapshot.missing(ref));

const changeOf =
  <S, A>(
    side: (
      ref: DocumentReference.DocumentReference<Collection.Any>,
      snapshot: S,
    ) => Effect.Effect<A>,
  ) =>
  (
    ref: DocumentReference.DocumentReference<Collection.Any>,
    change: Firestore.Change<S> | undefined,
  ) =>
    change === undefined
      ? Effect.die(new Error(`The event of "${ref.path}" carries no change`))
      : Effect.all({ before: side(ref, change.before), after: side(ref, change.after) });

const conversion =
  <Data, Fields>(
    read: (
      ref: DocumentReference.DocumentReference<Collection.Any>,
      data: Data,
    ) => Effect.Effect<Fields>,
    make: (input: Fields & { readonly id: string; readonly time: string }) => unknown,
  ) =>
  (trigger: DocumentTrigger.Any, event: Firestore.FirestoreEvent<Data>) =>
    Effect.flatMap(refOf(trigger, event.document), (ref) =>
      Effect.map(read(ref, event.data), (fields) =>
        make({ ...fields, id: event.id, time: event.time }),
      ),
    );

const createdEvent = conversion(snapshotOf, DocumentTrigger.createdEvent);
const deletedEvent = conversion(snapshotOf, DocumentTrigger.deletedEvent);
const updatedEvent = conversion(changeOf(existingOf), DocumentTrigger.updatedEvent);
const writtenEvent = conversion(changeOf(sideOf), DocumentTrigger.writtenEvent);

const logFailure = (message: string) => (cause: Cause.Cause<unknown>) =>
  Effect.logError(message, cause);

type Serve = (event: unknown) => Effect.Effect<void, unknown>;

/** @internal */
export type Export =
  | ReturnType<typeof Firestore.onDocumentCreated>
  | ReturnType<typeof Firestore.onDocumentUpdated>
  | ReturnType<typeof Firestore.onDocumentWritten>;

/** @internal */
export const deploy = <R, E>(
  group: FunctionGroup.Any | undefined,
  trigger: DocumentTrigger.Any,
  live: Layer.Layer<R, E>,
  options: object = {},
): Export => {
  const deployment = Member.call(group, trigger, DocumentTrigger.deployment);
  const serve = Member.serve<Serve, R>(group, trigger, DocumentTrigger.serve);
  const run = Runtime.make(live, {
    span: `DocumentTrigger.${deployment.name}`,
    attributes: { "faas.name": deployment.name, "faas.trigger": "datasource" },
    onBuildFailure: logFailure("The Layer of a Document Trigger failed to build"),
  });
  const handler =
    <Data>(
      convert: (
        trigger: DocumentTrigger.Any,
        event: Firestore.FirestoreEvent<Data>,
      ) => Effect.Effect<unknown>,
    ) =>
    async (event: Firestore.FirestoreEvent<Data>) => {
      const exit = await run(
        serve.pipe(
          Effect.flatMap((handle) =>
            Effect.flatMap(convert(trigger, event), (input) => handle(input)),
          ),
          Effect.onError(logFailure("A Document Trigger failed")),
        ),
      );
      if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);
    };
  const providerOptions = {
    ...options,
    document: deployment.document,
    database: "(default)",
    namespace: "(default)",
  };
  switch (trigger.event) {
    case "created":
      return Firestore.onDocumentCreated(providerOptions, handler(createdEvent));
    case "deleted":
      return Firestore.onDocumentDeleted(providerOptions, handler(deletedEvent));
    case "updated":
      return Firestore.onDocumentUpdated(providerOptions, handler(updatedEvent));
    case "written":
      return Firestore.onDocumentWritten(providerOptions, handler(writtenEvent));
  }
};
