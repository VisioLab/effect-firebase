import { createServer } from "node:http";
import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, expect, it } from "@effect/vitest";
import { Array, Effect, Formatter, Layer, Logger, Option, Schema, Tuple } from "effect";
import { Base64Url } from "effect/encoding";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpServer } from "effect/http";
import { Rpc, RpcClient, RpcGroup } from "effect/rpc";
import * as Authenticated from "../../src/functions/Authenticated.ts";
import * as CallableClient from "../../src/functions/CallableClient.ts";
import * as CallableError from "../../src/functions/CallableError.ts";
import * as CallableServer from "../../src/functions/CallableServer.ts";
import * as Caller from "../../src/functions/Caller.ts";
import * as IdToken from "../../src/functions/IdToken.ts";
import * as IdTokenVerifier from "../../src/functions/IdTokenVerifier.ts";

const projectId = "demo-effect-firebase";

const WhoAmI = Schema.Struct({
  uid: Schema.String,
  role: Schema.optional(Schema.String),
  rawToken: Schema.String,
});

const Users = RpcGroup.make(
  Rpc.make("whoAmI", { success: WhoAmI }).middleware(Authenticated.Authenticated),
).prefix("users-");

const UsersLive = Users.toLayer({
  "users-whoAmI": () =>
    Effect.map(Effect.service(Caller.Caller), ({ uid, token, rawToken }) => ({
      uid,
      role: typeof token["role"] === "string" ? token["role"] : undefined,
      rawToken,
    })),
});

const AuthenticatedLive = Authenticated.layer.pipe(
  Layer.provide(IdTokenVerifier.layerEmulator({ projectId })),
);

const serve = Effect.gen(function* () {
  const httpEffect = yield* CallableServer.toHttpEffect(Users, "users-whoAmI");
  yield* HttpServer.serveEffect()(httpEffect);
  const { address } = yield* HttpServer.HttpServer;
  return "port" in address ? address.port : 0;
}).pipe(Effect.provide([UsersLive, AuthenticatedLive]));

const clientLayer = (port: number, idToken: Layer.Layer<IdToken.IdToken>) =>
  Layer.merge(
    CallableClient.layerEmulator({
      projectId,
      region: "europe-west1",
      host: "127.0.0.1",
      port,
    }).pipe(Layer.provide(FetchHttpClient.layer)),
    Authenticated.layerClient.pipe(Layer.provide(idToken)),
  );

const mint = (options: { readonly projectId: string; readonly uid: string }) =>
  Effect.flatMap(Effect.service(IdToken.IdToken), ({ get }) => get).pipe(
    Effect.map(Option.getOrThrow),
    Effect.provide(IdToken.layerEmulator(options)),
  );

const post = (port: number, headers: Record<string, string>) =>
  HttpClient.execute(
    HttpClientRequest.post(`http://127.0.0.1:${port}/`).pipe(
      HttpClientRequest.setHeaders(headers),
      HttpClientRequest.bodyJsonUnsafe({ data: null }),
    ),
  ).pipe(
    Effect.flatMap((response) =>
      Effect.map(response.json, (json) => ({ status: response.status, body: json })),
    ),
    Effect.provide(FetchHttpClient.layer),
  );

const unauthenticatedAnswer = {
  status: 401,
  body: {
    error: {
      status: "UNAUTHENTICATED",
      message: "Unauthenticated",
      details: { _tag: "Unauthenticated", message: "Unauthenticated" },
    },
  },
};

const ServerLive = NodeHttpServer.layer(createServer, { port: 0, host: "127.0.0.1" });

describe("Authenticated", () => {
  it.live("gives the handler the Caller named by the client's ID token", () =>
    Effect.gen(function* () {
      const port = yield* serve;
      const users = yield* RpcClient.make(Users).pipe(
        Effect.provide(
          clientLayer(
            port,
            IdToken.layerEmulator({ projectId, uid: "ada", claims: { role: "admin" } }),
          ),
        ),
      );
      const caller = yield* users["users-whoAmI"]();
      expect(caller).toMatchObject({ uid: "ada", role: "admin" });
      expect(caller.rawToken).toMatch(/^[\w-]+\.[\w-]+\.$/);
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers a call without an Authorization header with unauthenticated", () =>
    Effect.gen(function* () {
      const port = yield* serve;
      expect(yield* post(port, {})).toEqual(unauthenticatedAnswer);
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers an Authorization header that isn't Bearer <token> with unauthenticated", () =>
    Effect.gen(function* () {
      const port = yield* serve;
      const answers = yield* Effect.forEach(
        ["Basic YWRhOnNlY3JldA==", "Bearer ", "Bearer   ", "Bearer", "Bearertoken"],
        (authorization) => post(port, { authorization }),
      );
      expect(answers).toEqual(Array.makeBy(5, () => unauthenticatedAnswer));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("answers an ID token that doesn't verify with unauthenticated", () =>
    Effect.gen(function* () {
      const port = yield* serve;
      const otherProject = yield* mint({ projectId: "another-project", uid: "ada" });
      const answers = yield* Effect.forEach([otherProject, "not-a-jwt"], (token) =>
        post(port, { authorization: `Bearer ${token}` }),
      );
      expect(answers).toEqual(Array.makeBy(2, () => unauthenticatedAnswer));
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("accepts Bearer in any case, followed by one or more spaces", () =>
    Effect.gen(function* () {
      const port = yield* serve;
      const token = yield* mint({ projectId, uid: "ada" });
      const answers = yield* Effect.forEach(
        [`bearer ${token}`, `bEaReR ${token}`, `Bearer   ${token}`],
        (authorization) => post(port, { authorization }),
      );
      expect(answers).toMatchObject(
        Array.makeBy(3, () => ({ status: 200, body: { result: { uid: "ada", rawToken: token } } })),
      );
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("logs why it rejected a token and keeps the reason out of the answer", () =>
    Effect.gen(function* () {
      const lines: Array<string> = [];
      const capture = Logger.make(({ logLevel, message }) => {
        lines.push(`${logLevel}: ${String(message)}`);
      });
      const port = yield* serve.pipe(Effect.provide(Logger.layer([capture])));
      const otherProject = yield* mint({ projectId: "another-project", uid: "ada" });
      const answer = yield* post(port, { authorization: `Bearer ${otherProject}` });
      expect(lines).toContainEqual(
        expect.stringMatching(/^Warn: .*Expected "demo-effect-firebase"\n {2}at \[1\]\["aud"\]/),
      );
      expect(answer).toEqual(unauthenticatedAnswer);
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("logs a malformed token's rejection without the token's content", () =>
    Effect.gen(function* () {
      const lines: Array<string> = [];
      const capture = Logger.map(Logger.formatJson, (line) => {
        lines.push(line);
      });
      const port = yield* serve.pipe(Effect.provide(Logger.layer([capture])));
      const header = Base64Url.encode(JSON.stringify({ alg: "none" }));
      const undecodable = "eyJzdWIiOiJhZGEifQ!";
      const notJson = Base64Url.encode("secret-payload-text");
      const answers = yield* Effect.forEach(
        [`${header}.${undecodable}.`, `${header}.${notJson}.`, `${undecodable}.${notJson}.`],
        (token) => post(port, { authorization: `Bearer ${token}` }),
      );
      expect(answers).toEqual(Array.makeBy(3, () => unauthenticatedAnswer));
      expect(lines).toHaveLength(3);
      const logged = Array.join(lines, "\n");
      expect(logged).toMatch(/Rejected an unauthenticated call/);
      expect(logged).not.toContain("eyJzdWIiOiJhZGEifQ");
      expect(logged).not.toContain(notJson);
      expect(logged).not.toContain("secret-payload-text");
    }).pipe(Effect.provide(ServerLive)),
  );

  it.effect("fails a signed-out call with unauthenticated without sending a request", () =>
    Effect.gen(function* () {
      const urls: Array<string> = [];
      const recordingClient = HttpClient.make((request) => {
        urls.push(request.url);
        return Effect.die("no request should be sent");
      });
      const users = yield* RpcClient.make(Users).pipe(
        Effect.provide(
          Layer.merge(
            CallableClient.layer({ projectId, region: "europe-west1" }).pipe(
              Layer.provide(Layer.succeed(HttpClient.HttpClient)(recordingClient)),
            ),
            Authenticated.layerClient.pipe(
              Layer.provide(Layer.succeed(IdToken.IdToken)({ get: Effect.succeedNone })),
            ),
          ),
        ),
      );
      const error = yield* Effect.flip(users["users-whoAmI"]());
      expect(error).toEqual(new CallableError.Unauthenticated({ message: "Unauthenticated" }));
      expect(urls).toEqual([]);
    }),
  );

  it.effect("sends the ID token in a header that renders redacted", () =>
    Effect.gen(function* () {
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];
      const recordingClient = HttpClient.make((request) => {
        requests.push(request);
        return Effect.die("the request is only recorded");
      });
      const token = yield* mint({ projectId, uid: "ada" });
      const users = yield* RpcClient.make(Users).pipe(
        Effect.provide(
          Layer.merge(
            CallableClient.layer({ projectId, region: "europe-west1" }).pipe(
              Layer.provide(Layer.succeed(HttpClient.HttpClient)(recordingClient)),
            ),
            Authenticated.layerClient.pipe(
              Layer.provide(Layer.succeed(IdToken.IdToken)({ get: Effect.succeedSome(token) })),
            ),
          ),
        ),
      );
      yield* Effect.exit(users["users-whoAmI"]());
      assert(Tuple.isTupleOf(requests, 1));
      const [request] = requests;
      expect(request.headers["authorization"]).toBe(`Bearer ${token}`);
      expect(JSON.stringify(request)).not.toContain(token);
      expect(Formatter.format(request.headers)).not.toContain(token);
    }),
  );

  it.live("calls with the ID token provided around the call over the layer's", () =>
    Effect.gen(function* () {
      const port = yield* serve;
      const users = yield* RpcClient.make(Users).pipe(
        Effect.provide(clientLayer(port, IdToken.layerEmulator({ projectId, uid: "ada" }))),
      );
      const caller = yield* users["users-whoAmI"]().pipe(
        Effect.provide(IdToken.layerEmulator({ projectId, uid: "grace" })),
      );
      expect(caller.uid).toBe("grace");
    }).pipe(Effect.provide(ServerLive)),
  );

  it.live("requires a signed-in Caller for every Callable of a group it is attached to", () =>
    Effect.gen(function* () {
      const Admins = RpcGroup.make(
        Rpc.make("whoAmI", { success: Schema.String }),
        Rpc.make("audit", { success: Schema.String }),
      )
        .prefix("admins-")
        .middleware(Authenticated.Authenticated);
      const AdminsLive = Admins.toLayer({
        "admins-whoAmI": () => Effect.map(Effect.service(Caller.Caller), ({ uid }) => uid),
        "admins-audit": () => Effect.succeed("audited"),
      });
      const httpEffect = yield* CallableServer.toHttpEffect(Admins, "admins-whoAmI").pipe(
        Effect.provide([AdminsLive, AuthenticatedLive]),
      );
      yield* HttpServer.serveEffect()(httpEffect);
      const { address } = yield* HttpServer.HttpServer;
      const port = "port" in address ? address.port : 0;
      const admins = yield* RpcClient.make(Admins).pipe(
        Effect.provide(clientLayer(port, IdToken.layerEmulator({ projectId, uid: "ada" }))),
      );
      expect(yield* admins["admins-whoAmI"]()).toBe("ada");
      expect(yield* post(port, {})).toEqual(unauthenticatedAnswer);
    }).pipe(Effect.provide(ServerLive)),
  );
});
