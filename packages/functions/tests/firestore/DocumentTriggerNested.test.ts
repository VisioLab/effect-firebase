import { describe, expect, it } from "@effect/vitest";
import { randomUUID } from "node:crypto";
import { Array, Effect, Option, pipe } from "effect";
import { getApps as getAdminApps, initializeApp as initializeAdminApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { triggersLog } from "@visiolab/functions-fixture/records";
import { waitForLine } from "../records.ts";

interface RecordedEvent {
  readonly trigger: string;
  readonly target: string;
  readonly path: string;
  readonly ancestors: ReadonlyArray<string>;
  readonly id: string;
  readonly data: unknown;
}

const firestore = () =>
  getFirestore(
    pipe(
      Array.findFirst(getAdminApps(), (app) => app.name === "document-trigger-nested"),
      Option.getOrElse(() =>
        initializeAdminApp({ projectId: "demo-effect-firebase" }, "document-trigger-nested"),
      ),
    ),
  );

describe("FirebaseFunctions.documentTrigger with a dashed name", () => {
  it.live(
    "exports the trigger nested, and runs it under its full name",
    () =>
      Effect.gen(function* () {
        const author = `author-${randomUUID()}`;
        const post = `post-${randomUUID()}`;
        const path = `authors/${author}/posts/${post}`;
        yield* Effect.promise(() =>
          firestore()
            .doc(path)
            .create({
              title: "Nested",
              publishedAt: Timestamp.fromDate(new Date("2026-11-07T12:00:00.000Z")),
            }),
        );
        const recorded = yield* waitForLine<RecordedEvent>(
          triggersLog,
          (line) => line.trigger === "posts-onCreated" && line.path === path,
        );
        expect(recorded).toMatchObject({
          target: "posts.onCreated",
          ancestors: [author],
          id: post,
          data: { title: "Nested", publishedAt: "2026-11-07T12:00:00.000Z" },
        });
      }),
    30_000,
  );
});
