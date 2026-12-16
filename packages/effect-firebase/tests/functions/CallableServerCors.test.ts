import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { HttpEffect } from "effect/http";
import { Rpc, RpcGroup } from "effect/rpc";
import * as CallableServer from "../../src/functions/CallableServer.ts";

const Ping = RpcGroup.make(Rpc.make("ping", { success: Schema.String }));

const PingLive = Ping.toLayer({ ping: () => Effect.succeed("pong") });

const call = (options: CallableServer.Options, from: string, method = "POST") =>
  Effect.gen(function* () {
    const httpEffect = yield* CallableServer.toHttpEffect(Ping, "ping", options);
    const request = new Request("http://localhost/ping", {
      method,
      headers:
        method === "OPTIONS"
          ? {
              origin: from,
              "access-control-request-method": "POST",
              "access-control-request-headers": "content-type",
            }
          : { origin: from, "content-type": "application/json" },
      ...(method === "OPTIONS" ? {} : { body: JSON.stringify({ data: null }) }),
    });
    const response = yield* Effect.promise(() => HttpEffect.toWebHandler(httpEffect)(request));
    return {
      status: response.status,
      allowOrigin: response.headers.get("access-control-allow-origin"),
      vary: response.headers.get("vary"),
    };
  }).pipe(Effect.scoped, Effect.provide(PingLive));

describe("CallableServer.toHttpEffect's cors option", () => {
  it.effect("names the one origin a string allows, whatever origin calls", () =>
    Effect.gen(function* () {
      expect(yield* call({ cors: "https://app.example.com" }, "https://other.example.com")).toEqual(
        { status: 200, allowOrigin: "https://app.example.com", vary: "Origin" },
      );
    }),
  );

  it.effect("allows an origin a RegExp matches and no other", () =>
    Effect.gen(function* () {
      const options = { cors: /\.example\.com$/ };
      expect(yield* call(options, "https://app.example.com")).toEqual({
        status: 200,
        allowOrigin: "https://app.example.com",
        vary: "Origin",
      });
      expect(yield* call(options, "https://evil.test")).toEqual({
        status: 200,
        allowOrigin: null,
        vary: "Origin",
      });
    }),
  );

  it.effect("allows the origins any member of an array allows and no other", () =>
    Effect.gen(function* () {
      const options = { cors: ["https://app.example.com", /\.example\.org$/] };
      const answers = yield* Effect.forEach(
        ["https://app.example.com", "https://www.example.org", "https://evil.test"],
        (from) => Effect.map(call(options, from), ({ allowOrigin }) => allowOrigin),
      );
      expect(answers).toEqual(["https://app.example.com", "https://www.example.org", null]);
    }),
  );

  it.effect("refuses a preflight from an origin it doesn't allow", () =>
    Effect.gen(function* () {
      expect(yield* call({ cors: /\.example\.com$/ }, "https://evil.test", "OPTIONS")).toEqual({
        status: 204,
        allowOrigin: null,
        vary: "Origin, Access-Control-Request-Headers",
      });
    }),
  );

  it.effect("allows any origin with a wildcard, without varying on it", () =>
    Effect.gen(function* () {
      expect(yield* call({ cors: "*" }, "https://app.example.com")).toEqual({
        status: 200,
        allowOrigin: "*",
        vary: null,
      });
    }),
  );

  it.effect("answers a preflight but allows no origin with an empty array", () =>
    Effect.gen(function* () {
      expect(
        yield* Effect.all([
          call({ cors: [] }, "https://app.example.com"),
          call({ cors: [] }, "https://app.example.com", "OPTIONS"),
        ]),
      ).toEqual([
        { status: 200, allowOrigin: null, vary: "Origin" },
        { status: 204, allowOrigin: null, vary: "Origin, Access-Control-Request-Headers" },
      ]);
    }),
  );

  it.effect("turns CORS off with false or an empty string", () =>
    Effect.gen(function* () {
      const answers = yield* Effect.forEach([false, ""] as const, (cors) =>
        Effect.all([
          call({ cors }, "https://app.example.com"),
          call({ cors }, "https://app.example.com", "OPTIONS"),
        ]),
      );
      expect(answers).toEqual(
        Array.from({ length: 2 }, () => [
          { status: 200, allowOrigin: null, vary: null },
          { status: 400, allowOrigin: null, vary: null },
        ]),
      );
    }),
  );
});
