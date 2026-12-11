import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface Package {
  readonly dir: string;
  readonly name: string;
}

export const packages: ReadonlyArray<Package> = [
  { dir: "effect-firebase", name: "@visiolab/effect-firebase" },
  { dir: "admin", name: "@visiolab/effect-firebase-admin" },
  { dir: "client", name: "@visiolab/effect-firebase-client" },
  { dir: "functions", name: "@visiolab/effect-firebase-functions" },
];

export const packageRoot = (dir: string): string => resolve("../../packages", dir);

interface Manifest {
  readonly version: string;
  readonly exports: Record<string, string>;
}

const manifest = (dir: string): Manifest =>
  JSON.parse(readFileSync(resolve(packageRoot(dir), "package.json"), "utf8")) as Manifest;

export const packageVersion = (dir: string): string => manifest(dir).version;

export const publicModules = (dir: string): ReadonlyArray<string> => {
  return Object.entries(manifest(dir).exports)
    .filter(([, source]) => source.endsWith(".ts") && !source.endsWith("/index.ts"))
    .map(([subpath]) => subpath.slice("./".length));
};
