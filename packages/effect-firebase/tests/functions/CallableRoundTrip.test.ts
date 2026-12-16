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
} from "effect/http";
import { Rpc, RpcClient, RpcGroup } from "effect/rpc";
import * as CallableClient from "../../src/functions/CallableClient.ts";
import * as CallableServer from "../../src/functions/CallableServer.ts";

const User = Schema.Struct({ name: Schema.String, createdAt: Schema.Date });

const Users = RpcGroup.make(
  Rpc.make("get", { payload: { id: Schema.String }, success: User }),
  Rpc.make("crash", { payload: { id: Schema.String } }),
).prefix("users-");

const UsersWithNumericIds = RpcGroup.make(
  Rpc.make("get", { payload: { id: Schema.Finite }, success: User }),
).prefix("users-");

const UsersLive = Users.toLayer({
  "users-get": ({ id }) =>
    Effect.succeed({ name: `user ${id}`, createdAt: new Date("2026-11-06T12:00:00.000Z") }),
  "users-crash": () => Effect.die("boom"),
});

const serve = (tag: "users-get" | "users-crash") =>
  Effect.gen(function* () {
    const httpEffect = yield* CallableServer.toHttpEffect(Users, tag);
    yield* HttpServer.serveEffect()(httpEffect);
    const { address } = yield* HttpServer.HttpServer;
    return "port" in address ? address.port : 0;
  }).pipe(Effect.provide(UsersLive));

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

  it.live("fails a call that dies on the server with a defect", () =>
    Effect.gen(function* () {
      const port = yield* serve("users-crash");
      const users = yield* RpcClient.make(Users).pipe(Effect.provide(clientLayer(port)));
      const exit = yield* Effect.exit(users["users-crash"]({ id: "ada" }));
      assert(Exit.isFailure(exit));
      expect(Cause.hasDies(exit.cause)).toBe(true);
    }).pipe(Effect.provide(ServerLive)),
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
            Layer.provide(Layer.succeed(HttpClient.HttpClient)(recordingClient)),
          ),
        ),
      );
      yield* users["users-get"]({ id: "ada" });
      expect(urls).toEqual(["https://europe-west1-my-project.cloudfunctions.net/users-get"]);
    }),
  );
});
