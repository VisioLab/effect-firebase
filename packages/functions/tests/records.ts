import { existsSync, readFileSync } from "node:fs";
import { Array, Data, type Duration, Effect, Option, Schedule, String, pipe } from "effect";

export class NoMatchingLine extends Data.TaggedError("NoMatchingLine")<{
  readonly path: string;
}> {}

export const readLines = <A>(path: string): ReadonlyArray<A> =>
  existsSync(path)
    ? pipe(
        readFileSync(path, "utf8"),
        String.split("\n"),
        Array.filter(String.isNonEmpty),
        Array.map((line) => JSON.parse(line) as A),
      )
    : [];

export const waitForLine = <A>(
  path: string,
  match: (line: A) => boolean,
  timeout: Duration.Input = "20 seconds",
): Effect.Effect<A, NoMatchingLine> => waitForPick(path, Option.liftPredicate(match), timeout);

export const waitForPick = <A, B>(
  path: string,
  pick: (line: A) => Option.Option<B>,
  timeout: Duration.Input = "20 seconds",
): Effect.Effect<B, NoMatchingLine> =>
  Effect.suspend(() =>
    Effect.fromOption(
      Array.findFirst(readLines<A>(path), pick),
      () => new NoMatchingLine({ path }),
    ),
  ).pipe(
    Effect.retry({ schedule: Schedule.spaced("100 millis") }),
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () => Effect.fail(new NoMatchingLine({ path })),
    }),
  );
