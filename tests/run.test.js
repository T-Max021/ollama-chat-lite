// Node runner: `node --test` (Node 20+). Runs the shared cases from cases.js.
import { test } from "node:test";
import { cases } from "./cases.js";

for (const [name, fn] of cases) test(name, fn);
