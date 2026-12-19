import { describe, expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import { randomUUID } from "node:crypto";
import {
  Array,
  Data,
  type Duration,
  Effect,
  Option,
  Predicate,
  Schema,
  String as String_,
  pipe,
} from "effect";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { Collection, FirestoreModel } from "@visiolab/effect-firebase/firestore";
import { DocumentTrigger } from "@visiolab/effect-firebase/functions";
import { consoleLog, spansLog, triggersLog } from "@visiolab/functions-fixture/records";
import * as FirebaseFunctions from "../../src/FirebaseFunctions.ts";
import { readLines, waitForLine, waitForPick } from "../records.ts";

const project = "demo-effect-firebase";

interface TaskAttempt {
  readonly trigger: string;
  readonly id: string;
  readonly eventId: string;
  readonly attempt: number;
}

interface RecordedSpan {
  readonly name: string;
  readonly kind: string;
  readonly traceId: string;
  readonly spanId: string;
  readonly sampled: boolean;
  readonly attributes: Record<string, unknown>;
  readonly success: boolean;
}

interface ConsoleLine {
  readonly method: "log" | "error";
  readonly line: string;
}

const entryOf = ({ method, line }: ConsoleLine): Option.Option<Record<string, unknown>> => {
  try {
    const entry = JSON.parse(line) as unknown;
    return Predicate.hasProperty(entry, "severity")
      ? Option.some({ ...entry, method })
      : Option.none();
  } catch {
    return Option.none();
  }
};

const waitForEntry = (match: (entry: Record<string, unknown>) => boolean) =>
  waitForPick(consoleLog, (line: ConsoleLine) => Option.filter(entryOf(line), match));

const waitForTaskSpan = (taskId: string, timeout?: Duration.Input) =>
  waitForLine<RecordedSpan>(
    spansLog,
    (span) => span.name === "DocumentTrigger.onTaskCreated" && span.attributes["taskId"] === taskId,
    timeout,
  );

const firestore = () =>
  getFirestore(
    pipe(
      Array.findFirst(getApps(), (app) => app.name === "triggers"),
      Option.getOrElse(() => initializeApp({ projectId: project }, "triggers")),
    ),
  );

const create = (path: string, data: Record<string, unknown>) =>
  Effect.promise(() => firestore().doc(path).create(data));

const createTask = (firstAttempt: "succeed" | "fail" | "die" | "interrupt") =>
  Effect.gen(function* () {
    const id = `task-${randomUUID()}`;
    yield* create(`tasks/${id}`, { firstAttempt });
    return id;
  });

const runTask = (firstAttempt: "succeed" | "fail" | "die" | "interrupt") =>
  Effect.gen(function* () {
    const id = yield* createTask(firstAttempt);
    const span = yield* waitForTaskSpan(id, "8 seconds");
    return { id, span };
  }).pipe(Effect.retry({ times: 2 }));

class Thing extends FirestoreModel.Class<Thing>("Thing")({ name: Schema.String }) {}

const OnThingCreated = DocumentTrigger.created("onThingCreated", Collection.make("things", Thing));

class LayerBroke extends Data.TaggedError("LayerBroke")<{ readonly message: string }> {}

const thingCreated = (id: string) =>
  ({
    id: randomUUID(),
    time: new Date().toISOString(),
    document: `things/${id}`,
    data: { data: () => ({ name: id }) },
  }) as never;

const traceField = (traceId: string) => `projects/${project}/traces/${traceId}`;

describe("DocumentTrigger failures", () => {
  describe("logs a failed event as an ERROR in the event's span, with the pretty Cause", () => {
    for (const [firstAttempt, cause] of [
      ["fail", (id: string) => new RegExp(`TaskFailed: Task ${id} failed\\n\\s+at `)],
      ["die", (id: string) => new RegExp(`Error: Boom: task ${id} broke\\n\\s+at `)],
      ["interrupt", () => /interrupt/i],
    ] as const) {
      it.live(
        `when the handler ends with ${firstAttempt}`,
        () =>
          Effect.gen(function* () {
            const { id, span } = yield* runTask(firstAttempt);
            expect(span.success).toBe(false);
            const error = yield* waitForEntry(
              (entry) =>
                entry["logging.googleapis.com/spanId"] === span.spanId &&
                entry["severity"] === "ERROR",
            );
            expect(error).toMatchObject({
              method: "error",
              "logging.googleapis.com/trace": traceField(span.traceId),
              "logging.googleapis.com/trace_sampled": span.sampled,
            });
            expect(error["message"]).toMatch(/^A Document Trigger failed\n/);
            expect(error["message"]).toMatch(cause(id));
          }),
        60_000,
      );
    }
  });

  it.live(
    "adds no retry of its own: a failed event runs once unless Firebase delivers it again",
    () =>
      Effect.gen(function* () {
        const { id } = yield* runTask("fail");
        yield* Effect.sleep("2 seconds");
        const attempts = Array.filter(
          readLines<TaskAttempt>(triggersLog),
          (line) => line.trigger === "onTaskCreated" && line.id === id,
        );
        expect(Array.map(attempts, (line) => line.attempt)).toEqual([1]);
      }),
    60_000,
  );

  it.live("logs a Layer that failed to build, and builds it again on the next event", () =>
    Effect.gen(function* () {
      const errors = yield* Effect.acquireRelease(
        Effect.sync(() => vi.spyOn(console, "error").mockImplementation(() => {})),
        (spy) => Effect.sync(() => spy.mockRestore()),
      );
      let builds = 0;
      const handled: Array<{ readonly id: string; readonly builds: number }> = [];
      const { onThingCreated } = FirebaseFunctions.empty.pipe(
        FirebaseFunctions.documentTrigger(
          OnThingCreated,
          DocumentTrigger.toLayer(
            OnThingCreated,
            Effect.suspend(() => {
              builds += 1;
              const built = builds;
              return built === 1
                ? Effect.fail(new LayerBroke({ message: "The first build fails" }))
                : Effect.succeed((event: DocumentTrigger.Event<typeof OnThingCreated>) =>
                    Effect.sync(() => handled.push({ id: event.ref.id, builds: built })),
                  );
            }),
          ),
        ),
      );
      const failed = yield* Effect.promise(() =>
        Promise.resolve(onThingCreated.run(thingCreated("first"))).then(
          () => undefined,
          (error: unknown) => error,
        ),
      );
      expect(failed).toMatchObject({ _tag: "LayerBroke" });
      const logged = Array.map(errors.mock.calls, ([line]) => JSON.parse(String(line)) as unknown);
      const buildFailure: unknown = expect.stringMatching(
        /^The Layer of a Document Trigger failed to build\n[^]*LayerBroke: The first build fails/,
      );
      expect(logged).toContainEqual(
        expect.objectContaining({ severity: "ERROR", message: buildFailure }),
      );
      yield* Effect.promise(async () => {
        await onThingCreated.run(thingCreated("second"));
      });
      expect(handled).toEqual([{ id: "second", builds: 2 }]);
    }).pipe(Effect.scoped),
  );

  it("deploys on the (default) database at its collection's path pattern, whatever options an untyped caller passes", () => {
    const live = DocumentTrigger.toLayer(OnThingCreated, () => Effect.void);
    const options = { database: "other", namespace: "tenant", document: "elsewhere/{id}" };
    const { onThingCreated } = FirebaseFunctions.empty.pipe(
      FirebaseFunctions.documentTrigger(OnThingCreated, live, options as never),
    );
    expect(onThingCreated.__endpoint.eventTrigger).toMatchObject({
      eventFilters: { database: "(default)", namespace: "(default)" },
      eventFilterPathPatterns: { document: "things/{id0}" },
    });
  });

  it("deploys with Firebase's retry only when `retry` is set", () => {
    const live = DocumentTrigger.toLayer(OnThingCreated, () => Effect.void);
    const retried = FirebaseFunctions.empty.pipe(
      FirebaseFunctions.documentTrigger(OnThingCreated, live, { retry: true }),
    ).onThingCreated;
    const dropped = FirebaseFunctions.empty.pipe(
      FirebaseFunctions.documentTrigger(OnThingCreated, live),
    ).onThingCreated;
    const off = FirebaseFunctions.empty.pipe(
      FirebaseFunctions.documentTrigger(OnThingCreated, live, { retry: false }),
    ).onThingCreated;
    expect(retried.__endpoint.eventTrigger?.retry).toBe(true);
    expect(dropped.__endpoint.eventTrigger?.retry).toBe(false);
    expect(off.__endpoint.eventTrigger?.retry).toBe(false);
  });
});

describe("DocumentTrigger spans and logs", () => {
  it.live(
    "runs each event in a server span named after the deployed function",
    () =>
      Effect.gen(function* () {
        const { span: first } = yield* runTask("succeed");
        const { span: second } = yield* runTask("succeed");
        expect(second.spanId).not.toBe(first.spanId);
        for (const span of [first, second]) {
          expect(span).toMatchObject({
            name: "DocumentTrigger.onTaskCreated",
            kind: "server",
            success: true,
            attributes: { "faas.name": "onTaskCreated", "faas.trigger": "datasource" },
          });
        }
      }),
    60_000,
  );

  it.live(
    "names a group member's span after its deployed name, <group>-<name>",
    () =>
      Effect.gen(function* () {
        const path = `authors/author-${randomUUID()}/posts/post-${randomUUID()}`;
        yield* create(path, {
          title: "Hello",
          publishedAt: Timestamp.fromDate(new Date("2026-11-07T12:00:00.000Z")),
        });
        const span = yield* waitForLine<RecordedSpan>(
          spansLog,
          (span) =>
            pipe(span.name, String_.startsWith("DocumentTrigger.")) &&
            span.attributes["documentPath"] === path,
        );
        expect(span).toMatchObject({
          name: "DocumentTrigger.posts-onCreated",
          kind: "server",
          success: true,
          attributes: { "faas.name": "posts-onCreated", "faas.trigger": "datasource" },
        });
      }),
    30_000,
  );

  it.live(
    "logs from the handler through Cloud Logging with the trace of the event's span",
    () =>
      Effect.gen(function* () {
        const { id, span } = yield* runTask("succeed");
        const entry = yield* waitForEntry((entry) => entry["taskId"] === id);
        expect(entry).toMatchObject({
          method: "log",
          severity: "INFO",
          message: "Handling task",
          "logging.googleapis.com/trace": traceField(span.traceId),
          "logging.googleapis.com/spanId": span.spanId,
          "logging.googleapis.com/trace_sampled": span.sampled,
        });
      }),
    60_000,
  );
});
