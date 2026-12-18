import { createServer } from "node:http";
import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, expect, it } from "@effect/vitest";
import { Array, Cause, Effect, Exit, Layer, Option, Record, Schema, Tracer } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  HttpServer,
  HttpServerResponse,
} from "effect/http";
import { RpcClientError, RpcMiddleware } from "effect/rpc";
import * as Callable from "../../src/functions/Callable.ts";
import * as CallableClient from "../../src/functions/CallableClient.ts";
import * as CallableError from "../../src/functions/CallableError.ts";
import * as CallableServer from "../../src/functions/CallableServer.ts";

const User = Schema.Struct({ name: Schema.String, createdAt: Schema.Date });

class UserMissing extends Schema.TaggedError<UserMissing, { readonly brand: unique symbol }>()(
  "UserMissing",
  { id: Schema.String, since: Schema.Date },
  { callableErrorCode: "not-found" },
) {}

class UserLocked extends Schema.TaggedError<UserLocked, { readonly brand: unique symbol }>()(
  "UserLocked",
  {
    reason: Schema.String,
  },
) {}

class Suspended extends Schema.TaggedError<Suspended, { readonly brand: unique symbol }>()(
  "Suspended",
  { until: Schema.String },
) {}

class Banned extends Schema.TaggedError<Banned, { readonly brand: unique symbol }>()("Banned", {
  reason: Schema.String,
}) {}

class Gate extends RpcMiddleware.Service<Gate>()("Gate", {
  error: CallableError.Unauthenticated,
}) {}

const GetUser = Callable.make("users-get", { payload: { id: Schema.String }, success: User });

const CrashUser = Callable.make("users-crash", { payload: { id: Schema.String } });

const FindUser = Callable.make("users-find", {
  payload: { id: Schema.String },
  success: User,
  error: UserMissing,
});

const LockUser = Callable.make("users-lock", { payload: { id: Schema.String }, error: UserLocked });

const DeleteUser = Callable.make("users-delete", {
  payload: { id: Schema.String },
  error: CallableError.PermissionDenied,
});

const AuditUser = Callable.make("users-audit", { payload: { id: Schema.String } }).middleware(Gate);

const LoginUser = Callable.make("users-login", {
  payload: { id: Schema.String },
  error: Schema.Union([Suspended, Banned]).annotate({ callableErrorCode: "permission-denied" }),
});

const GetUserByNumericId = Callable.make("users-get", {
  payload: { id: Schema.Finite },
  success: User,
});

class OverLimit extends Schema.TaggedError<OverLimit, { readonly brand: unique symbol }>()(
  "OverLimit",
  { limit: Schema.Finite },
) {}

const Count = Callable.make("count", { success: Schema.Finite, error: OverLimit });

const int64 = (value: string) => ({
  "@type": "type.googleapis.com/google.protobuf.Int64Value",
  value,
});

const FindUserOfAnotherContract = Callable.make("users-find", {
  payload: { id: Schema.String },
  success: User,
});

const UsersLive = Layer.mergeAll(
  Callable.toLayer(GetUser, ({ id }) =>
    Effect.succeed({ name: `user ${id}`, createdAt: new Date("2026-11-06T12:00:00.000Z") }),
  ),
  Callable.toLayer(CrashUser, () => Effect.die("boom")),
  Callable.toLayer(FindUser, ({ id }) =>
    Effect.fail(new UserMissing({ id, since: new Date("2026-11-06T12:00:00.000Z") })),
  ),
  Callable.toLayer(LockUser, () => Effect.fail(new UserLocked({ reason: "too many attempts" }))),
  Callable.toLayer(DeleteUser, ({ id }) =>
    Effect.fail(new CallableError.PermissionDenied({ message: `May not delete ${id}` })),
  ),
  Callable.toLayer(AuditUser, () => Effect.void),
  Callable.toLayer(LoginUser, () => Effect.fail(new Banned({ reason: "spam" }))),
);

const GateLive = Layer.succeed(Gate, () =>
  Effect.fail(new CallableError.Unauthenticated({ message: "Signed out" })),
);

const serve = (
  callable:
    | typeof GetUser
    | typeof CrashUser
    | typeof FindUser
    | typeof LockUser
    | typeof DeleteUser
    | typeof AuditUser
    | typeof LoginUser,
) =>
  Effect.gen(function* () {
    const httpEffect = yield* CallableServer.toHttpEffect(callable);
    yield* HttpServer.serveEffect(httpEffect);
    const { address } = yield* HttpServer.HttpServer;
    return "port" in address ? address.port : 0;
  }).pipe(Effect.provide([UsersLive, GateLive]));

const serveForeign = (response: HttpServerResponse.HttpServerResponse) =>
  Effect.gen(function* () {
    yield* HttpServer.serveEffect(Effect.succeed(response));
    const { address } = yield* HttpServer.HttpServer;
    return "port" in address ? address.port : 0;
  });

const clientLayer = (port: number) =>
  CallableClient.layerEmulator({
    projectId: "demo-effect-firebase",
    region: "europe-west1",
    host: "127.0.0.1",
    port,
  }).pipe(Layer.provide(FetchHttpClient.layer));

const post = (port: number, path: string, body: unknown) =>
  HttpClient.execute(
    HttpClientRequest.post(`http://127.0.0.1:${port}${path}`).pipe(
      HttpClientRequest.bodyJsonUnsafe(body),
    ),
  ).pipe(
    Effect.flatMap((response) =>
      Effect.map(response.json, (json) => ({ status: response.status, body: json })),
    ),
    Effect.provide(FetchHttpClient.layer),
  );

const ServerLive = NodeHttpServer.layer(createServer, { port: 0, host: "127.0.0.1" });

describe("Callables over Effect RPC", () => {
  it.live("answers a call with the handler's value, Dates included", () =>
    Effect.gen(function* () {
      const port = yield* serve(GetUser);
      const getUser = yield* CallableClient.make(GetUser).pipe(Effect.provide(clientLayer(port)));
      expect(yield* getUser({ id: "ada" })).toEqual({
        name: "user ada",
        createdAt: new Date("2026-11-06T12:00:00.000Z"),
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers a Payload that doesn't decode with invalid-argument", () =>
    Effect.gen(function* () {
      const port = yield* serve(GetUser);
      expect(yield* post(port, "/", { data: { id: 1 } })).toEqual({
        status: 400,
        body: { error: { status: "INVALID_ARGUMENT", message: "The Payload didn't decode" } },
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call whose Payload doesn't decode on the server with a defect", () =>
    Effect.gen(function* () {
      const port = yield* serve(GetUser);
      const getUser = yield* CallableClient.make(GetUserByNumericId).pipe(
        Effect.provide(clientLayer(port)),
      );
      const exit = yield* Effect.exit(getUser({ id: 1 }));
      assert(Exit.isFailure(exit));
      expect(Cause.hasDies(exit.cause)).toBe(true);
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers a defect with internal and no details", () =>
    Effect.gen(function* () {
      const port = yield* serve(CrashUser);
      expect(yield* post(port, "/", { data: { id: "ada" } })).toEqual({
        status: 500,
        body: { error: { status: "INTERNAL", message: "INTERNAL" } },
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers an error annotated with callableErrorCode with its code and its encoding", () =>
    Effect.gen(function* () {
      const port = yield* serve(FindUser);
      expect(yield* post(port, "/", { data: { id: "ada" } })).toEqual({
        status: 404,
        body: {
          error: {
            status: "NOT_FOUND",
            message: "UserMissing",
            details: { _tag: "UserMissing", id: "ada", since: "2026-11-06T12:00:00.000Z" },
          },
        },
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call with the annotated error's own class", () =>
    Effect.gen(function* () {
      const port = yield* serve(FindUser);
      const findUser = yield* CallableClient.make(FindUser).pipe(Effect.provide(clientLayer(port)));
      const error = yield* Effect.flip(findUser({ id: "ada" }));
      expect(error).toEqual(
        new UserMissing({ id: "ada", since: new Date("2026-11-06T12:00:00.000Z") }),
      );
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers an error without callableErrorCode with internal and its encoding", () =>
    Effect.gen(function* () {
      const port = yield* serve(LockUser);
      expect(yield* post(port, "/", { data: { id: "ada" } })).toEqual({
        status: 500,
        body: {
          error: {
            status: "INTERNAL",
            message: "UserLocked",
            details: { _tag: "UserLocked", reason: "too many attempts" },
          },
        },
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call with an error without callableErrorCode in its own class", () =>
    Effect.gen(function* () {
      const port = yield* serve(LockUser);
      const lockUser = yield* CallableClient.make(LockUser).pipe(Effect.provide(clientLayer(port)));
      const error = yield* Effect.flip(lockUser({ id: "ada" }));
      expect(error).toEqual(new UserLocked({ reason: "too many attempts" }));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers a built-in error with its code and its message", () =>
    Effect.gen(function* () {
      const port = yield* serve(DeleteUser);
      expect(yield* post(port, "/", { data: { id: "ada" } })).toEqual({
        status: 403,
        body: {
          error: {
            status: "PERMISSION_DENIED",
            message: "May not delete ada",
            details: { _tag: "PermissionDenied", message: "May not delete ada" },
          },
        },
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call with the built-in error's class", () =>
    Effect.gen(function* () {
      const port = yield* serve(DeleteUser);
      const deleteUser = yield* CallableClient.make(DeleteUser).pipe(
        Effect.provide(clientLayer(port)),
      );
      const error = yield* Effect.flip(deleteUser({ id: "ada" }));
      expect(error).toEqual(new CallableError.PermissionDenied({ message: "May not delete ada" }));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers an error of the Callable's middleware with its code", () =>
    Effect.gen(function* () {
      const port = yield* serve(AuditUser);
      expect(yield* post(port, "/", { data: { id: "ada" } })).toEqual({
        status: 401,
        body: {
          error: {
            status: "UNAUTHENTICATED",
            message: "Signed out",
            details: { _tag: "Unauthenticated", message: "Signed out" },
          },
        },
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call with the middleware error's class", () =>
    Effect.gen(function* () {
      const port = yield* serve(AuditUser);
      const auditUser = yield* CallableClient.make(AuditUser).pipe(
        Effect.provide(clientLayer(port)),
      );
      const error = yield* Effect.flip(auditUser({ id: "ada" }));
      expect(error).toEqual(new CallableError.Unauthenticated({ message: "Signed out" }));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live(
    "fails a call answered with details its contract doesn't declare with their decode's SchemaError as a defect",
    () =>
      Effect.gen(function* () {
        const port = yield* serve(FindUser);
        const findUser = yield* CallableClient.make(FindUserOfAnotherContract).pipe(
          Effect.provide(clientLayer(port)),
        );
        const exit = yield* Effect.exit(findUser({ id: "ada" }));
        assert(Exit.isFailure(exit));
        expect(Schema.isSchemaError(Cause.squash(exit.cause))).toBe(true);
      }).pipe(Effect.provide(ServerLive)),
  );

  it.live(
    "fails a call answered without details with a ResponseError defect carrying the code and message",
    () =>
      Effect.gen(function* () {
        const port = yield* serve(CrashUser);
        const crashUser = yield* CallableClient.make(CrashUser).pipe(
          Effect.provide(clientLayer(port)),
        );
        const exit = yield* Effect.exit(crashUser({ id: "ada" }));
        assert(Exit.isFailure(exit));
        const defect = Cause.squash(exit.cause);
        assert(defect instanceof Error);
        expect(defect.name).toBe("ResponseError");
        expect(defect.message).toBe("INTERNAL");
        expect(defect.cause).toEqual({ code: "internal" });
      }).pipe(Effect.provide(ServerLive)),
  );

  it.live(
    "takes a ResponseError defect's code from the error's status and message from its message",
    () =>
      Effect.gen(function* () {
        const port = yield* serveForeign(
          HttpServerResponse.jsonUnsafe(
            { error: { status: "NOT_FOUND", message: "No user ada" } },
            { status: 404 },
          ),
        );
        const getUser = yield* CallableClient.make(GetUser).pipe(Effect.provide(clientLayer(port)));
        const exit = yield* Effect.exit(getUser({ id: "ada" }));
        assert(Exit.isFailure(exit));
        const defect = Cause.squash(exit.cause);
        assert(defect instanceof Error);
        expect(defect.name).toBe("ResponseError");
        expect(defect.message).toBe("No user ada");
        expect(defect.cause).toEqual({ code: "not-found" });
      }).pipe(Effect.provide(ServerLive)),
  );

  it.live(
    "answers an error of a union annotated with callableErrorCode with the union's code",
    () =>
      Effect.gen(function* () {
        const port = yield* serve(LoginUser);
        expect(yield* post(port, "/", { data: { id: "ada" } })).toEqual({
          status: 403,
          body: {
            error: {
              status: "PERMISSION_DENIED",
              message: "Banned",
              details: { _tag: "Banned", reason: "spam" },
            },
          },
        });
      }).pipe(Effect.provide(ServerLive)),
  );

  it.live(
    "fails a call answered with a page that isn't JSON, as at a wrong URL, with a defect",
    () =>
      Effect.gen(function* () {
        const port = yield* serveForeign(HttpServerResponse.text("Not Found", { status: 404 }));
        const getUser = yield* CallableClient.make(GetUser).pipe(Effect.provide(clientLayer(port)));
        const exit = yield* Effect.exit(getUser({ id: "ada" }));
        assert(Exit.isFailure(exit));
        const defect = Cause.squash(exit.cause);
        assert(defect instanceof Error);
        expect(defect.name).toBe("ResponseError");
        expect(defect.message).toBe(
          "The server answered 404 with neither a result nor an error; check the Callable's URL",
        );
        expect(defect.cause).toEqual({ code: "not-found" });
      }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call answered with JSON holding neither result nor error with a defect", () =>
    Effect.gen(function* () {
      const port = yield* serveForeign(HttpServerResponse.jsonUnsafe({ data: "hello" }));
      const getUser = yield* CallableClient.make(GetUser).pipe(Effect.provide(clientLayer(port)));
      const exit = yield* Effect.exit(getUser({ id: "ada" }));
      assert(Exit.isFailure(exit));
      const defect = Cause.squash(exit.cause);
      assert(defect instanceof Error);
      expect(defect.name).toBe("ResponseError");
      expect(defect.cause).toEqual({ code: "internal" });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call answered with both an error and a result with the error", () =>
    Effect.gen(function* () {
      const port = yield* serveForeign(
        HttpServerResponse.jsonUnsafe({
          result: { name: "ada", createdAt: "2026-11-06T12:00:00.000Z" },
          error: { status: "PERMISSION_DENIED", message: "denied" },
        }),
      );
      const getUser = yield* CallableClient.make(GetUser).pipe(Effect.provide(clientLayer(port)));
      const exit = yield* Effect.exit(getUser({ id: "ada" }));
      assert(Exit.isFailure(exit));
      const defect = Cause.squash(exit.cause);
      assert(defect instanceof Error);
      expect(defect.message).toBe("denied");
      expect(defect.cause).toEqual({ code: "permission-denied" });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("decodes numbers a server sent as Int64Value in the result", () =>
    Effect.gen(function* () {
      const port = yield* serveForeign(HttpServerResponse.jsonUnsafe({ result: int64("42") }));
      const count = yield* CallableClient.make(Count).pipe(Effect.provide(clientLayer(port)));
      expect(yield* count()).toBe(42);
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("decodes numbers a server sent as Int64Value in the error's details", () =>
    Effect.gen(function* () {
      const port = yield* serveForeign(
        HttpServerResponse.jsonUnsafe(
          {
            error: {
              status: "RESOURCE_EXHAUSTED",
              message: "OverLimit",
              details: { _tag: "OverLimit", limit: int64("10") },
            },
          },
          { status: 429 },
        ),
      );
      const count = yield* CallableClient.make(Count).pipe(Effect.provide(clientLayer(port)));
      expect(yield* Effect.flip(count())).toEqual(new OverLimit({ limit: 10 }));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call answered with a value of an unknown @type with a defect", () =>
    Effect.gen(function* () {
      const port = yield* serveForeign(
        HttpServerResponse.jsonUnsafe({ result: { "@type": "unknown", value: "42" } }),
      );
      const count = yield* CallableClient.make(Count).pipe(Effect.provide(clientLayer(port)));
      const exit = yield* Effect.exit(count());
      assert(Exit.isFailure(exit));
      const defect = Cause.squash(exit.cause);
      assert(defect instanceof Error);
      expect(defect.name).toBe("ResponseError");
      expect(defect.cause).toEqual({ code: "internal" });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call no answer arrives for with an RpcClientError", () =>
    Effect.gen(function* () {
      const getUser = yield* CallableClient.make(GetUser).pipe(Effect.provide(clientLayer(1)));
      const error = yield* Effect.flip(getUser({ id: "ada" }));
      expect(error).toBeInstanceOf(RpcClientError.RpcClientError);
    }),
  );

  it.live("fails a call whose Payload isn't JSON with an RpcClientError, without sending it", () =>
    Effect.gen(function* () {
      const Echo = Callable.make("echo", { payload: Schema.Any });
      const circular: Record<string, unknown> = {};
      circular["self"] = circular;
      const echo = yield* CallableClient.make(Echo).pipe(Effect.provide(clientLayer(1)));
      const error = yield* Effect.flip(echo(circular));
      assert(error instanceof RpcClientError.RpcClientError);
      expect(error.reason._tag).toBe("RpcClientDefect");
    }),
  );

  it.live("answers at the root and at any other path", () =>
    Effect.gen(function* () {
      const port = yield* serve(GetUser);
      const answers = yield* Effect.forEach(["/", "/users-get", "/any/other/path"], (path) =>
        post(port, path, { data: { id: "ada" } }),
      );
      expect(answers).toEqual(
        Array.makeBy(3, () => ({
          status: 200,
          body: { result: { name: "user ada", createdAt: "2026-11-06T12:00:00.000Z" } },
        })),
      );
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("runs each call in a CallableFunction span under the HTTP server span", () =>
    Effect.gen(function* () {
      const spans: Array<Tracer.NativeSpan> = [];
      const tracer = Tracer.make({
        span(options) {
          const span = new Tracer.NativeSpan(options);
          spans.push(span);
          return span;
        },
      });
      const port = yield* serve(GetUser).pipe(Effect.withTracer(tracer));
      yield* post(port, "/", { data: { id: "ada" } });
      const callable = Array.findFirst(spans, (span) => span.name === "CallableFunction.users-get");
      assert(Option.isSome(callable));
      expect(callable.value.kind).toBe("server");
      expect(Record.fromEntries(callable.value.attributes)).toMatchObject({
        "rpc.system": "firebase_callable",
        "rpc.method": "users-get",
      });
      const parent = Option.flatMap(callable.value.parent, (parent) =>
        Array.findFirst(spans, (span) => span.spanId === parent.spanId),
      );
      assert(Option.isSome(parent));
      expect(parent.value.kind).toBe("server");
      expect(Record.fromEntries(parent.value.attributes)).toMatchObject({
        "http.request.method": "POST",
      });
    }).pipe(Effect.provide(ServerLive)),
  );
});

describe("CallableClient.layer", () => {
  it.effect("calls the Callable at its cloudfunctions.net URL", () =>
    Effect.gen(function* () {
      const urls: Array<string> = [];
      const recordingClient = HttpClient.make((request) => {
        urls.push(request.url);
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            Response.json({ result: { name: "user ada", createdAt: "2026-11-06T12:00:00.000Z" } }),
          ),
        );
      });
      const getUser = yield* CallableClient.make(GetUser).pipe(
        Effect.provide(
          CallableClient.layer({ projectId: "my-project", region: "europe-west1" }).pipe(
            Layer.provide(Layer.succeed(HttpClient.HttpClient, recordingClient)),
          ),
        ),
      );
      yield* getUser({ id: "ada" });
      expect(urls).toEqual(["https://europe-west1-my-project.cloudfunctions.net/users-get"]);
    }),
  );
});
