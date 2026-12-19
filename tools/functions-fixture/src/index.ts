import { appendFileSync } from "node:fs";
import {
  Array as Array_,
  Data,
  DateTime,
  Effect,
  Exit,
  Layer,
  Option,
  Record,
  Tracer,
  pipe,
} from "effect";
import { DocumentTrigger } from "@visiolab/effect-firebase/functions";
import { DocumentSnapshot } from "@visiolab/effect-firebase/firestore";
import { FirebaseFunctions } from "@visiolab/effect-firebase-functions";
import { onCall } from "firebase-functions/v2/https";
import { FailLive, GreetLive, SleepLive, WhoAmILive } from "./callables.ts";
import {
  Fail,
  Greet,
  OnNestedPostCreated,
  OnPostCreated,
  OnPostDeleted,
  OnPostUpdated,
  OnPostWritten,
  OnTaskCreated,
  Post,
  Posts,
  Sleep,
  WhoAmI,
} from "./contract.ts";
import { consoleLog, spansLog, triggersLog } from "./records.ts";

export const echo = onCall<{ readonly message: string }>((request) => ({
  echoed: request.data.message,
}));

class RecordedSpan extends Tracer.NativeSpan {
  override end(endTime: bigint, exit: Exit.Exit<unknown, unknown>) {
    super.end(endTime, exit);
    const parent = Option.getOrUndefined(this.parent);
    const line = {
      name: this.name,
      kind: this.kind,
      traceId: this.traceId,
      spanId: this.spanId,
      sampled: this.sampled,
      attributes: Record.fromEntries(this.attributes),
      parent:
        parent === undefined
          ? null
          : { traceId: parent.traceId, spanId: parent.spanId, sampled: parent.sampled },
      startTime: String(this.startTime),
      endTime: String(endTime),
      success: Exit.isSuccess(exit),
    };
    appendFileSync(spansLog, `${JSON.stringify(line)}\n`);
  }
}

const SpanRecorder = Layer.succeed(
  Tracer.Tracer,
  Tracer.make({ span: (options) => new RecordedSpan(options) }),
);

for (const method of ["log", "error"] as const) {
  const write = console[method].bind(console);
  console[method] = (...args: Array<unknown>) => {
    appendFileSync(
      consoleLog,
      `${JSON.stringify({ method, line: pipe(args, Array_.map(String), Array_.join(" ")) })}\n`,
    );
    write(...args);
  };
}

const recordedPost = (post: Post) => ({
  title: post.title,
  publishedAt: DateTime.formatIso(post.publishedAt),
});

const recordedSide = (snapshot: DocumentSnapshot.DocumentSnapshot<typeof Posts>) =>
  DocumentSnapshot.isExisting(snapshot)
    ? Effect.map(snapshot.data, recordedPost)
    : Effect.succeed(null);

const recordEvent = (
  trigger: string,
  event: DocumentTrigger.BaseEvent<typeof Posts>,
  fields: object,
) =>
  Effect.andThen(
    Effect.annotateCurrentSpan("documentPath", event.ref.path),
    Effect.sync(() => {
      const line = {
        trigger,
        target: process.env["FUNCTION_TARGET"] ?? "",
        eventId: event.id,
        time: event.time,
        path: event.ref.path,
        ancestors: event.ref.ancestors,
        id: event.ref.id,
        ...fields,
      };
      appendFileSync(triggersLog, `${JSON.stringify(line)}\n`);
    }),
  );

const recordPostCreated =
  (trigger: string) => (event: DocumentTrigger.Event<typeof OnPostCreated>) =>
    Effect.flatMap(event.snapshot.data, (post) =>
      recordEvent(trigger, event, { data: recordedPost(post) }),
    );

class TaskFailed extends Data.TaggedError("TaskFailed")<{ readonly message: string }> {}

const taskAttempts = new Map<string, number>();

const OnTaskCreatedLive = DocumentTrigger.toLayer(OnTaskCreated, (event) =>
  Effect.gen(function* () {
    const taskId = event.ref.id;
    const attempt = (taskAttempts.get(taskId) ?? 0) + 1;
    taskAttempts.set(taskId, attempt);
    yield* Effect.annotateCurrentSpan("taskId", taskId);
    yield* Effect.log("Handling task");
    const line = { trigger: OnTaskCreated.name, id: taskId, eventId: event.id, attempt };
    appendFileSync(triggersLog, `${JSON.stringify(line)}\n`);
    if (attempt > 1) return;
    const { firstAttempt } = yield* event.snapshot.data;
    switch (firstAttempt) {
      case "succeed":
        return;
      case "fail":
        return yield* new TaskFailed({ message: `Task ${taskId} failed` });
      case "die":
        return yield* Effect.die(new Error(`Boom: task ${taskId} broke`));
      case "interrupt":
        return yield* Effect.interrupt;
    }
  }).pipe(Effect.annotateLogs({ taskId: event.ref.id })),
);

export const {
  greet,
  fail,
  sleep,
  whoAmI,
  onPostCreated,
  posts,
  onPostDeleted,
  onPostUpdated,
  onPostWritten,
  onTaskCreated,
} = FirebaseFunctions.empty.pipe(
  FirebaseFunctions.callable(Greet, GreetLive),
  FirebaseFunctions.callable(Fail, FailLive),
  FirebaseFunctions.callable(Sleep, SleepLive),
  FirebaseFunctions.callable(WhoAmI, Layer.merge(WhoAmILive, SpanRecorder)),
  FirebaseFunctions.documentTrigger(
    OnPostCreated,
    DocumentTrigger.toLayer(OnPostCreated, recordPostCreated(OnPostCreated.name)),
  ),
  FirebaseFunctions.documentTrigger(
    OnNestedPostCreated,
    Layer.merge(
      DocumentTrigger.toLayer(OnNestedPostCreated, recordPostCreated(OnNestedPostCreated.name)),
      SpanRecorder,
    ),
  ),
  FirebaseFunctions.documentTrigger(
    OnPostDeleted,
    DocumentTrigger.toLayer(OnPostDeleted, (event) =>
      Effect.flatMap(event.snapshot.data, (post) =>
        recordEvent(OnPostDeleted.name, event, { data: recordedPost(post) }),
      ),
    ),
  ),
  FirebaseFunctions.documentTrigger(
    OnPostUpdated,
    DocumentTrigger.toLayer(OnPostUpdated, (event) =>
      Effect.gen(function* () {
        const before = recordedPost(yield* event.before.data);
        const after = recordedPost(yield* event.after.data);
        yield* recordEvent(OnPostUpdated.name, event, { before, after });
      }),
    ),
  ),
  FirebaseFunctions.documentTrigger(
    OnPostWritten,
    DocumentTrigger.toLayer(OnPostWritten, (event) =>
      Effect.gen(function* () {
        const before = yield* recordedSide(event.before);
        const after = yield* recordedSide(event.after);
        yield* recordEvent(OnPostWritten.name, event, { before, after });
      }),
    ),
  ),
  FirebaseFunctions.documentTrigger(OnTaskCreated, Layer.merge(OnTaskCreatedLive, SpanRecorder), {
    retry: true,
  }),
);
