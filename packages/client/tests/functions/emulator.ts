import { Array, String, pipe } from "effect";
import type * as ClientFunctions from "../../src/functions/ClientFunctions.ts";

const host = process.env["FUNCTIONS_EMULATOR_HOST"] ?? "127.0.0.1:5001";
const parts = String.split(host, ":");

export const emulator = {
  host: pipe(parts, Array.initNonEmpty, Array.join(":")),
  port: Number(Array.lastNonEmpty(parts)),
} satisfies ClientFunctions.Emulator;
