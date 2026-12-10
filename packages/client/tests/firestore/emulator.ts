import { Array, Effect, Layer, Queue, Stream, String, pipe } from "effect";
import { disableNetwork, enableNetwork } from "firebase/firestore";
import * as App from "../../src/app/App.ts";
import * as ClientFirestore from "../../src/firestore/ClientFirestore.ts";

const host = process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080";
const parts = String.split(host, ":");

export const emulator = {
  host: pipe(parts, Array.initNonEmpty, Array.join(":")),
  port: Number(Array.lastNonEmpty(parts)),
} satisfies ClientFirestore.Emulator;

export const clear = (projectId: string) =>
  Effect.promise(() =>
    fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, {
      method: "DELETE",
    }),
  ).pipe(
    Effect.flatMap((response) =>
      response.ok
        ? Effect.void
        : Effect.die(new Error(`Failed to clear ${projectId}: ${response.status}`)),
    ),
  );

export const fresh = (projectId: string) =>
  clear(projectId).pipe(Effect.andThen(ClientFirestore.ClientFirestore));

export const otherClient = (projectId: string, name: string) =>
  ClientFirestore.layer({ emulator }).pipe(Layer.provide(App.layer({ projectId }, name)));

export const listening = <A, E>(stream: Stream.Stream<A, E>) =>
  Stream.toQueue(stream, { capacity: "unbounded" });

export const holding = <A, E>(stream: Stream.Stream<A, E>) =>
  listening(stream).pipe(Effect.flatMap(Queue.take));

export const offline = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const { instance } = yield* ClientFirestore.ClientFirestore;
    yield* Effect.promise(() => disableNetwork(instance));
    return yield* effect.pipe(Effect.ensuring(Effect.promise(() => enableNetwork(instance))));
  });
