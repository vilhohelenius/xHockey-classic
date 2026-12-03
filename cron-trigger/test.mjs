import assert from "node:assert/strict";
import { isNine } from "./index.js";

const at = (iso) => isNine(Date.parse(iso));
assert.deepEqual([at("2026-12-04T07:03Z"), at("2026-12-04T06:03Z"), at("2027-04-10T06:03Z"), at("2027-04-10T07:03Z")], [true, false, true, false]);
console.log("ok cron-trigger");
