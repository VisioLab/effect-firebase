import { appendFileSync } from "node:fs";
import {
  Array as Array_,
  Cause,
  Data,
  DateTime,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Record,
  Schema,
  SchemaAST,
  Tracer,
  pipe,
} from "effect";
import { CallableError, DocumentTrigger } from "@visiolab/effect-firebase/functions";
import { DocumentSnapshot } from "@visiolab/effect-firebase/firestore";
import { Functions } from "@visiolab/effect-firebase-functions";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  Banned,
  Fail,
  Greet,
  NameTaken,
  OnPostCreated,
  OnPostDeleted,
  OnPostUpdated,
  OnPostWritten,
  OnTaskCreated,
  Post,
  PostFunctions,
  Posts,
  Sleep,
  TooSlow,
  Unexplained,
} from "./contract.ts";
import { consoleLog, spansLog, triggersLog } from "./records.ts";

export const echo = onCall<{ readonly message: string }>((request) => ({
  echoed: request.data.message,
}));

const messageOf = (error: unknown): string =>
  Predicate.hasProperty(error, "message") &&
  Predicate.isString(error.message) &&
  error.message !== ""
    ? error.message
    : Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag)
      ? error._tag
      : "INTERNAL";

const codeOf = (schema: Schema.Top, error: unknown): CallableError.ErrorCode =>
  pipe(
    SchemaAST.isUnion(schema.ast) ? schema.ast.types : [schema.ast],
    Array_.findFirst((ast) => Schema.is(Schema.make(ast))(error)),
    Option.flatMap((ast) => Option.fromUndefinedOr(SchemaAST.resolve(ast)?.callableErrorCode)),
    Option.getOrElse((): CallableError.ErrorCode => "internal"),
  );

type JsonCodec = Schema.Top & {
  readonly DecodingServices: never;
  readonly EncodingServices: never;
};

const servedByOnCall = <P extends JsonCodec, S extends JsonCodec, E extends JsonCodec>(
  rpc: { readonly payloadSchema: P; readonly successSchema: S; readonly errorSchema: E },
  handler: (payload: P["Type"]) => Effect.Effect<S["Type"], E["Type"]>,
) => {
  const decodePayload = Schema.decodeUnknownExit(Schema.toCodecJson(rpc.payloadSchema));
  const encodeSuccess = Schema.encodeUnknownSync(Schema.toCodecJson(rpc.successSchema));
  const encodeError = Schema.encodeUnknownSync(Schema.toCodecJson(rpc.errorSchema));
  return onCall<unknown>(async (request) => {
    const payload = decodePayload(request.data);
    if (Exit.isFailure(payload))
      throw new HttpsError("invalid-argument", "The Payload didn't decode");
    const exit = await Effect.runPromiseExit(handler(payload.value));
    if (Exit.isSuccess(exit)) return encodeSuccess(exit.value);
    const failure = Array_.findFirst(exit.cause.reasons, Cause.isFailReason);
    if (Option.isSome(failure)) {
      const { error } = failure.value;
      throw new HttpsError(codeOf(rpc.errorSchema, error), messageOf(error), encodeError(error));
    }
    if (Cause.hasInterruptsOnly(exit.cause)) throw new HttpsError("unavailable", "UNAVAILABLE");
    throw new HttpsError("internal", "INTERNAL");
  });
};

export const greet = servedByOnCall(Greet, ({ name, at }) =>
  Effect.succeed({
    message: `Hello, ${name}!`,
    nextDay: new Date(at.getTime() + 24 * 60 * 60 * 1000),
  }),
);

export const fail = servedByOnCall(Fail, ({ with: failure }) => {
  switch (failure) {
    case "NameTaken":
      return Effect.fail(
        new NameTaken({ username: "Ada", since: new Date("2026-01-01T12:00:00.000Z") }),
      );
    case "Banned":
      return Effect.fail(new Banned({ message: "Ada is banned" }));
    case "Unexplained":
      return Effect.fail(new Unexplained());
    case "NotFound":
      return Effect.fail(new CallableError.NotFound({ message: "No such user" }));
    case "TooSlow":
      return Effect.fail(new TooSlow());
    case "defect":
      return Effect.die(new Error("Boom: the handler broke"));
    case "interrupt":
      return Effect.interrupt;
  }
});

export const sleep = servedByOnCall(Sleep, ({ millis }) => Effect.sleep(millis));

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

export const { onPostCreated } = Functions.make(
  OnPostCreated,
  DocumentTrigger.toLayer(OnPostCreated, recordPostCreated(OnPostCreated.name)),
);

export const { posts } = Functions.group(
  PostFunctions,
  Layer.mergeAll(
    DocumentTrigger.toLayer(PostFunctions, "onCreated", recordPostCreated("posts-onCreated")),
    SpanRecorder,
  ),
);

export const { onPostDeleted } = Functions.make(
  OnPostDeleted,
  DocumentTrigger.toLayer(OnPostDeleted, (event) =>
    Effect.flatMap(event.snapshot.data, (post) =>
      recordEvent(OnPostDeleted.name, event, { data: recordedPost(post) }),
    ),
  ),
);

export const { onPostUpdated } = Functions.make(
  OnPostUpdated,
  DocumentTrigger.toLayer(OnPostUpdated, (event) =>
    Effect.gen(function* () {
      const before = recordedPost(yield* event.before.data);
      const after = recordedPost(yield* event.after.data);
      yield* recordEvent(OnPostUpdated.name, event, { before, after });
    }),
  ),
);

export const { onPostWritten } = Functions.make(
  OnPostWritten,
  DocumentTrigger.toLayer(OnPostWritten, (event) =>
    Effect.gen(function* () {
      const before = yield* recordedSide(event.before);
      const after = yield* recordedSide(event.after);
      yield* recordEvent(OnPostWritten.name, event, { before, after });
    }),
  ),
);

class TaskFailed extends Data.TaggedError("TaskFailed")<{ readonly message: string }> {}

const taskAttempts = new Map<string, number>();

export const { onTaskCreated } = Functions.make(
  OnTaskCreated,
  Layer.mergeAll(
    DocumentTrigger.toLayer(OnTaskCreated, (event) =>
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
    ),
    SpanRecorder,
  ),
  { retry: true },
);
