import { describe, expect, it } from "@effect/vitest";
import { Array, Effect, Layer, Option, Record as Record_ } from "effect";
import { HttpEffect, HttpMiddleware } from "effect/http";
import {
  Authenticated,
  CallableServer,
  IdToken,
  IdTokenVerifier,
} from "@visiolab/effect-firebase/functions";
import { FailLive, GreetLive, SleepLive, WhoAmILive } from "@visiolab/functions-fixture/callables";
import { Fail, Greet, Sleep, WhoAmI } from "@visiolab/functions-fixture/contract";

const project = "demo-effect-firebase";

const Callables = { greet: Greet, fail: Fail, sleep: Sleep, whoAmI: WhoAmI };

const CallablesLive = Layer.mergeAll(
  GreetLive,
  FailLive,
  SleepLive,
  WhoAmILive,
  Authenticated.layer.pipe(Layer.provide(IdTokenVerifier.layerEmulator({ projectId: project }))),
);

const emulatorToken = Effect.runSync(
  Effect.flatMap(Effect.service(IdToken.IdToken), ({ get }) =>
    Effect.map(get, Option.getOrThrow),
  ).pipe(Effect.provide(IdToken.layerEmulator({ projectId: project, uid: "ada" }))),
);

type Tag = keyof typeof Callables;

const origin = "https://app.example.com";

const emulatorUrl = (tag: Tag) =>
  `http://${process.env["FUNCTIONS_EMULATOR_HOST"]}/${project}/us-central1/${tag}`;

const comparedHeaders = [
  "content-type",
  "access-control-allow-origin",
  "access-control-allow-methods",
  "access-control-allow-headers",
  "vary",
] as const;

const answerOf = (response: Response) =>
  Effect.promise(async () => {
    const text = await response.text();
    return {
      status: response.status,
      headers: Record_.fromEntries(
        Array.map(comparedHeaders, (name) => [name, response.headers.get(name)] as const),
      ),
      body: text === "" ? "" : (JSON.parse(text) as unknown),
    };
  });

const corsAsOnCallByDefault = HttpMiddleware.cors({
  allowedOrigins: () => true,
  allowedMethods: ["POST"],
});

const inProcess = (tag: Tag, init: RequestInit) =>
  Effect.gen(function* () {
    const httpEffect = yield* CallableServer.toHttpEffect(Callables[tag]);
    const handler = HttpEffect.toWebHandler(corsAsOnCallByDefault(httpEffect));
    const response = yield* Effect.promise(() =>
      handler(new Request(`http://localhost/${tag}`, init)),
    );
    return yield* answerOf(response);
  }).pipe(Effect.scoped, Effect.provide(CallablesLive));

const deployed = (tag: Tag, init: RequestInit) =>
  Effect.flatMap(
    Effect.promise(() => fetch(emulatorUrl(tag), init)),
    answerOf,
  );

const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", origin, ...headers },
  body: JSON.stringify(body),
});

interface Case {
  readonly name: string;
  readonly tag: Tag;
  readonly init: RequestInit;
  readonly status: number;
}

const cases: ReadonlyArray<Case> = [
  {
    name: "a success",
    tag: "greet",
    init: post({ data: { name: "Ada", at: "2026-01-01T12:00:00.000Z" } }),
    status: 200,
  },
  {
    name: "a success with no value",
    tag: "sleep",
    init: post({ data: { millis: 1 } }),
    status: 200,
  },
  {
    name: "an error annotated with callableErrorCode",
    tag: "fail",
    init: post({ data: { with: "NameTaken" } }),
    status: 409,
  },
  {
    name: "an error given its code by Callable.errorCode",
    tag: "fail",
    init: post({ data: { with: "Banned" } }),
    status: 403,
  },
  {
    name: "an error without a code",
    tag: "fail",
    init: post({ data: { with: "Unexplained" } }),
    status: 500,
  },
  {
    name: "a defect",
    tag: "fail",
    init: post({ data: { with: "defect" } }),
    status: 500,
  },
  {
    name: "a Payload that doesn't decode",
    tag: "greet",
    init: post({ data: { name: "Ada", at: "not a date" } }),
    status: 400,
  },
  {
    name: "a request with the wrong method",
    tag: "greet",
    init: { ...post({ data: { name: "Ada", at: "2026-01-01T12:00:00.000Z" } }), method: "PUT" },
    status: 400,
  },
  {
    name: "a GET request",
    tag: "greet",
    init: { method: "GET", headers: { origin } },
    status: 400,
  },
  {
    name: "a request with the wrong content type",
    tag: "greet",
    init: post(
      { data: { name: "Ada", at: "2026-01-01T12:00:00.000Z" } },
      { "content-type": "text/plain" },
    ),
    status: 400,
  },
  {
    name: "a request whose JSON content type carries a charset",
    tag: "greet",
    init: post(
      { data: { name: "Ada", at: "2026-01-01T12:00:00.000Z" } },
      { "content-type": "Application/JSON; charset=utf-8" },
    ),
    status: 200,
  },
  {
    name: "a body with keys besides data",
    tag: "greet",
    init: post({ data: { name: "Ada", at: "2026-01-01T12:00:00.000Z" }, extra: true }),
    status: 400,
  },
  {
    name: "a body without data",
    tag: "greet",
    init: post({}),
    status: 400,
  },
  {
    name: "a body that isn't an object",
    tag: "greet",
    init: post([{ data: { name: "Ada", at: "2026-01-01T12:00:00.000Z" } }]),
    status: 400,
  },
  {
    name: "a preflight request",
    tag: "greet",
    init: {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type",
      },
    },
    status: 204,
  },
  {
    name: "a request without an Origin",
    tag: "greet",
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: { name: "Ada", at: "2026-01-01T12:00:00.000Z" } }),
    },
    status: 200,
  },
  {
    name: "a Payload holding an Int64Value",
    tag: "sleep",
    init: post({
      data: { millis: { "@type": "type.googleapis.com/google.protobuf.Int64Value", value: "1" } },
    }),
    status: 200,
  },
  {
    name: "a Payload holding a UInt64Value",
    tag: "sleep",
    init: post({
      data: { millis: { "@type": "type.googleapis.com/google.protobuf.UInt64Value", value: "1" } },
    }),
    status: 200,
  },
  {
    name: "a Payload holding an Int64Value that isn't a number",
    tag: "sleep",
    init: post({
      data: { millis: { "@type": "type.googleapis.com/google.protobuf.Int64Value", value: "x" } },
    }),
    status: 500,
  },
  {
    name: "a Payload holding an object of an unknown @type",
    tag: "sleep",
    init: post({ data: { millis: { "@type": "type.googleapis.com/Other", value: "1" } } }),
    status: 500,
  },
  {
    name: "an authenticated call",
    tag: "whoAmI",
    init: post({ data: null }, { authorization: `Bearer ${emulatorToken}` }),
    status: 200,
  },
  {
    name: "a call without an Authorization header to a Callable with Authenticated",
    tag: "whoAmI",
    init: post({ data: null }),
    status: 401,
  },
  {
    name: "a call whose Authorization header isn't Bearer, to a Callable with Authenticated",
    tag: "whoAmI",
    init: post({ data: null }, { authorization: `Basic ${emulatorToken}` }),
    status: 401,
  },
];

describe("CallableServer.toHttpEffect under HttpMiddleware.cors, against FirebaseFunctions.callable in the Functions emulator", () => {
  for (const { name, tag, init, status } of cases) {
    it.live(`answers ${name} as the onCall export does`, () =>
      Effect.gen(function* () {
        const expected = yield* deployed(tag, init);
        expect(expected.status).toBe(status);
        expect(yield* inProcess(tag, init)).toEqual(expected);
      }),
    );
  }
});
