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
import { Rpc, RpcClient, RpcClientError, RpcGroup, RpcMiddleware } from "effect/rpc";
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

const Users = RpcGroup.make(
  Rpc.make("get", { payload: { id: Schema.String }, success: User }),
  Rpc.make("crash", { payload: { id: Schema.String } }),
  Rpc.make("find", { payload: { id: Schema.String }, success: User, error: UserMissing }),
  Rpc.make("lock", { payload: { id: Schema.String }, error: UserLocked }),
  Rpc.make("delete", { payload: { id: Schema.String }, error: CallableError.PermissionDenied }),
  Rpc.make("audit", { payload: { id: Schema.String } }).middleware(Gate),
  Rpc.make("login", {
    payload: { id: Schema.String },
    error: Schema.Union([Suspended, Banned]).annotate({ callableErrorCode: "permission-denied" }),
  }),
).prefix("users-");

const UsersWithNumericIds = RpcGroup.make(
  Rpc.make("get", { payload: { id: Schema.Finite }, success: User }),
).prefix("users-");

class OverLimit extends Schema.TaggedError<OverLimit, { readonly brand: unique symbol }>()(
  "OverLimit",
  { limit: Schema.Finite },
) {}

const Counts = RpcGroup.make(Rpc.make("count", { success: Schema.Finite, error: OverLimit }));

const int64 = (value: string) => ({
  "@type": "type.googleapis.com/google.protobuf.Int64Value",
  value,
});

const UsersOfAnotherContract = RpcGroup.make(
  Rpc.make("find", { payload: { id: Schema.String }, success: User }),
).prefix("users-");

const UsersLive = Users.toLayer({
  "users-get": ({ id }) =>
    Effect.succeed({ name: `user ${id}`, createdAt: new Date("2026-11-06T12:00:00.000Z") }),
  "users-crash": () => Effect.die("boom"),
  "users-find": ({ id }) =>
    Effect.fail(new UserMissing({ id, since: new Date("2026-11-06T12:00:00.000Z") })),
  "users-lock": () => Effect.fail(new UserLocked({ reason: "too many attempts" })),
  "users-delete": ({ id }) =>
    Effect.fail(new CallableError.PermissionDenied({ message: `May not delete ${id}` })),
  "users-audit": () => Effect.void,
  "users-login": () => Effect.fail(new Banned({ reason: "spam" })),
});

const GateLive = Layer.succeed(Gate, () =>
  Effect.fail(new CallableError.Unauthenticated({ message: "Signed out" })),
);

const serve = (tag: Rpc.Tag<RpcGroup.Rpcs<typeof Users>>) =>
  Effect.gen(function* () {
    const httpEffect = yield* CallableServer.toHttpEffect(Users, tag);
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
      const port = yield* serve("users-get");
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
      expect(yield* users["users-get"]({ id: "ada" })).toEqual({
        name: "user ada",
        createdAt: new Date("2026-11-06T12:00:00.000Z"),
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers a Payload that doesn't decode with invalid-argument", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-get");
      expect(yield* post(port, "/", { data: { id: 1 } })).toEqual({
        status: 400,
        body: { error: { status: "INVALID_ARGUMENT", message: "The Payload didn't decode" } },
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("decodes the Payload once per call", () =>
    Effect.gen(function* () {
      const decoded: Array<string> = [];
      const Tickets = RpcGroup.make(
        Rpc.make("redeem", {
          payload: {
            ticket: Schema.String.check(
              Schema.makeFilter((ticket: string) => {
                decoded.push(ticket);
                return true;
              }),
            ),
          },
        }),
      );
      const httpEffect = yield* CallableServer.toHttpEffect(Tickets, "redeem").pipe(
        Effect.provide(Tickets.toLayer({ redeem: () => Effect.void })),
      );
      yield* HttpServer.serveEffect(httpEffect);
      const { address } = yield* HttpServer.HttpServer;
      const port = "port" in address ? address.port : 0;
      expect(yield* post(port, "/", { data: { ticket: "t1" } })).toEqual({
        status: 200,
        body: { result: null },
      });
      expect(decoded).toEqual(["t1"]);
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call whose Payload doesn't decode on the server with a defect", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-get");
      const users = yield* RpcClient.make(UsersWithNumericIds).pipe(
        Effect.provide(clientLayer(port)),
      );
      const exit = yield* Effect.exit(users["users-get"]({ id: 1 }));
      assert(Exit.isFailure(exit));
      expect(Cause.hasDies(exit.cause)).toBe(true);
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers a defect with internal and no details", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-crash");
      expect(yield* post(port, "/", { data: { id: "ada" } })).toEqual({
        status: 500,
        body: { error: { status: "INTERNAL", message: "INTERNAL" } },
      });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers an error annotated with callableErrorCode with its code and its encoding", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-find");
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
      const port = yield* serve("users-find");
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
      const error = yield* Effect.flip(users["users-find"]({ id: "ada" }));
      expect(error).toEqual(
        new UserMissing({ id: "ada", since: new Date("2026-11-06T12:00:00.000Z") }),
      );
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers an error without callableErrorCode with internal and its encoding", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-lock");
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
      const port = yield* serve("users-lock");
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
      const error = yield* Effect.flip(users["users-lock"]({ id: "ada" }));
      expect(error).toEqual(new UserLocked({ reason: "too many attempts" }));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers a built-in error with its code and its message", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-delete");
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
      const port = yield* serve("users-delete");
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
      const error = yield* Effect.flip(users["users-delete"]({ id: "ada" }));
      expect(error).toEqual(new CallableError.PermissionDenied({ message: "May not delete ada" }));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers an error of the Callable's middleware with its code", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-audit");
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
      const port = yield* serve("users-audit");
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
      const error = yield* Effect.flip(users["users-audit"]({ id: "ada" }));
      expect(error).toEqual(new CallableError.Unauthenticated({ message: "Signed out" }));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live(
    "fails a call answered with details its contract doesn't declare with their decode's SchemaError as a defect",
    () =>
      Effect.gen(function* () {
        const port = yield* serve("users-find");
        const users = yield* RpcClient.make(UsersOfAnotherContract).pipe(
          Effect.provide(clientLayer(port)),
        );
        const exit = yield* Effect.exit(users["users-find"]({ id: "ada" }));
        assert(Exit.isFailure(exit));
        expect(Schema.isSchemaError(Cause.squash(exit.cause))).toBe(true);
      }).pipe(Effect.provide(ServerLive)),
  );

  it.live(
    "fails a call answered without details with a ResponseError defect carrying the code and message",
    () =>
      Effect.gen(function* () {
        const port = yield* serve("users-crash");
        const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
        const exit = yield* Effect.exit(users["users-crash"]({ id: "ada" }));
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
        const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
        const exit = yield* Effect.exit(users["users-get"]({ id: "ada" }));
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
        const port = yield* serve("users-login");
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
        const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
        const exit = yield* Effect.exit(users["users-get"]({ id: "ada" }));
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
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
      const exit = yield* Effect.exit(users["users-get"]({ id: "ada" }));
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
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
      const exit = yield* Effect.exit(users["users-get"]({ id: "ada" }));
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
      const counts = yield* RpcClient.make(Counts).pipe(Effect.provide(clientLayer(port)));
      expect(yield* counts.count()).toBe(42);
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
      const counts = yield* RpcClient.make(Counts).pipe(Effect.provide(clientLayer(port)));
      expect(yield* Effect.flip(counts.count())).toEqual(new OverLimit({ limit: 10 }));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call answered with a value of an unknown @type with a defect", () =>
    Effect.gen(function* () {
      const port = yield* serveForeign(
        HttpServerResponse.jsonUnsafe({ result: { "@type": "unknown", value: "42" } }),
      );
      const counts = yield* RpcClient.make(Counts).pipe(Effect.provide(clientLayer(port)));
      const exit = yield* Effect.exit(counts.count());
      assert(Exit.isFailure(exit));
      const defect = Cause.squash(exit.cause);
      assert(defect instanceof Error);
      expect(defect.name).toBe("ResponseError");
      expect(defect.cause).toEqual({ code: "internal" });
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("fails a call no answer arrives for with an RpcClientError", () =>
    Effect.gen(function* () {
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(1)));
      const error = yield* Effect.flip(users["users-get"]({ id: "ada" }));
      expect(error).toBeInstanceOf(RpcClientError.RpcClientError);
    }),
  );

  it.live("fails a call whose Payload isn't JSON with an RpcClientError, without sending it", () =>
    Effect.gen(function* () {
      const Echo = RpcGroup.make(Rpc.make("echo", { payload: Schema.Any }));
      const circular: Record<string, unknown> = {};
      circular["self"] = circular;
      const echo = yield* RpcClient.make(Echo).pipe(Effect.provide(clientLayer(1)));
      const error = yield* Effect.flip(echo.echo(circular));
      assert(error instanceof RpcClientError.RpcClientError);
      expect(error.reason._tag).toBe("RpcClientDefect");
    }),
  );

  it.live("answers at the root and at any other path", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-get");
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
      const port = yield* serve("users-get").pipe(Effect.withTracer(tracer));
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
      const users = yield* RpcClient.make(Users).pipe(
        Effect.provide(
          CallableClient.layer({ projectId: "my-project", region: "europe-west1" }).pipe(
            Layer.provide(Layer.succeed(HttpClient.HttpClient, recordingClient)),
          ),
        ),
      );
      yield* users["users-get"]({ id: "ada" });
      expect(urls).toEqual(["https://europe-west1-my-project.cloudfunctions.net/users-get"]);
    }),
  );
});
