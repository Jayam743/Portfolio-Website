import test from "node:test";
import assert from "node:assert/strict";
import { isStr, strLen } from "../scripts/helpers.mjs";
import { insertOrdered } from "../src/lib/insertOrdered.ts";

test("strLen counts code points", () => {
  assert.equal(strLen("a😀"), 2);
  assert.ok(isStr("😀".repeat(40), 1, 40));
  assert.ok(!isStr("😀".repeat(41), 1, 40));
  assert.ok(!isStr(5, 1, 40));
});

test("insertOrdered is stable for equal order", () => {
  const items = [
    { id: "a", order: 1 },
    { id: "b", order: 1 },
    { id: "c", order: 0 },
  ];
  const out = insertOrdered(["x", "y", "z"], items, (i) => i.id);
  assert.deepEqual(out, ["c", "a", "b", "x", "y", "z"]);
});
