import { Effect } from "effect";
import { Callable, CallableError, Caller } from "@visiolab/effect-firebase/functions";
import { Banned, Fail, Greet, NameTaken, Sleep, TooSlow, Unexplained, WhoAmI } from "./contract.ts";

export const GreetLive = Callable.toLayer(Greet, ({ name, at }) =>
  Effect.succeed({
    message: `Hello, ${name}!`,
    nextDay: new Date(at.getTime() + 24 * 60 * 60 * 1000),
  }),
);

export const FailLive = Callable.toLayer(Fail, ({ with: failure }) => {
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

export const SleepLive = Callable.toLayer(Sleep, ({ millis }) => Effect.sleep(millis));

export const WhoAmILive = Callable.toLayer(WhoAmI, () =>
  Effect.map(Effect.service(Caller.Caller), ({ uid, token, rawToken }) => ({
    uid,
    token,
    rawToken,
  })),
);
