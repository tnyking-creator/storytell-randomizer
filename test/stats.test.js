import test from "node:test";
import assert from "node:assert/strict";
globalThis.location = { hostname: "localhost" };
const { returning } = await import("../stats.js");

test("возвращение считается по дням от первого захода и не чаще раза в день", () => {
  assert.equal(returning(undefined, undefined, "2026-12-21"), "Заход: новый человек");
  assert.equal(returning("2026-12-21", "2026-12-21", "2026-12-21"), null);
  assert.equal(returning("2026-12-21", "2026-12-21", "2026-12-22"), "Заход: вернулся в первую неделю");
  assert.equal(returning("2026-12-21", "2026-12-22", "2026-12-28"), "Заход: вернулся через неделю");
  assert.equal(returning("2026-12-21", "2026-12-28", "2027-01-18"), "Заход: вернулся через месяц");
});
