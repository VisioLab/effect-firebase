import { NodeRuntime, NodeServices } from "@effect/platform-node";
import {
  Array,
  Console,
  Effect,
  FileSystem,
  Number,
  Order,
  Path,
  pipe,
  Record,
  Result,
  Schema,
  String,
} from "effect";
import { ChildProcess } from "effect/process";
import { baselineFile, baselineOutEnv } from "./index.ts";
import type { Baseline } from "./index.ts";

const BaselineEntry = Schema.fromJsonString(
  Schema.Struct({ file: Schema.String, ids: Schema.Array(Schema.String) }),
);

const BaselineJson = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Int)),
);

const count = (ids: ReadonlyArray<string>): Record<string, number> =>
  Array.reduce(ids, Record.empty<string, number>(), (counts, id) =>
    Record.set(counts, id, (counts[id] ?? 0) + 1),
  );

const sortKeys = <A>(record: Record<string, A>): Record<string, A> =>
  pipe(
    Record.toEntries(record),
    Array.sortWith(([key]) => key, String.Order),
    Record.fromEntries,
  );

const total = (baseline: Baseline): number =>
  pipe(Record.values(baseline), Array.flatMap(Record.values), Number.sumAll);

const shrink = (previous: Baseline, current: Baseline): Baseline =>
  Record.filterMap(current, (counts, file) => {
    const allowed = Record.filterMap(counts, (n, id) => {
      const kept = Order.min(Number.Order)(n, previous[file]?.[id] ?? 0);
      return kept > 0 ? Result.succeed(kept) : Result.failVoid;
    });
    return Record.isEmptyRecord(allowed) ? Result.failVoid : Result.succeed(allowed);
  });

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const init = Array.contains(process.argv, "--init");
  const out = yield* fs.makeTempDirectoryScoped({ prefix: "comments-baseline-" });

  yield* ChildProcess.make("vp", ["lint"], {
    env: { [baselineOutEnv]: out },
    extendEnv: true,
    stdout: "ignore",
    stderr: "ignore",
  }).pipe(Effect.flatMap((handle) => handle.exitCode));

  const entries = yield* Effect.forEach(yield* fs.readDirectory(out), (name) =>
    fs
      .readFileString(path.join(out, name))
      .pipe(Effect.flatMap(Schema.decodeEffect(BaselineEntry))),
  );
  const current: Baseline = pipe(
    entries,
    Array.filter((entry) => Array.isReadonlyArrayNonEmpty(entry.ids)),
    Array.map((entry) => [entry.file, count(entry.ids)] as const),
    Record.fromEntries,
  );

  const target = path.join(process.cwd(), baselineFile);
  const previous: Baseline = init
    ? current
    : yield* fs.readFileString(target).pipe(
        Effect.flatMap(Schema.decodeEffect(BaselineJson)),
        Effect.orElseSucceed(() => Record.empty<string, Record<string, number>>()),
      );
  const next = pipe(shrink(previous, current), sortKeys, Record.map(sortKeys));

  yield* fs.writeFileString(target, `${JSON.stringify(next, null, 2)}\n`);
  yield* Console.log(`${total(next)} comments in ${Record.size(next)} files left in the baseline.`);
  const refused = total(current) - total(next);
  if (refused > 0) {
    yield* Console.log(
      `${refused} comments are not in the baseline and stay reported. Delete them.`,
    );
  }
});

program.pipe(Effect.scoped, Effect.provide(NodeServices.layer), NodeRuntime.runMain);
