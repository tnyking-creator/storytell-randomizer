import test from "node:test";
import assert from "node:assert/strict";
import { AXES, PREFIX, roll, isValid, fitsPlace, encode, decode, toText, heckleTimes, lampAt, formatTime } from "../engine.js";
import { data, heckles } from "../data.js";

const all = AXES.flatMap((axis) => data[axis].map((item) => ({ axis, ...item })));

test("id уникальны и начинаются с буквы своей оси", () => {
  assert.equal(new Set(all.map((i) => i.id)).size, all.length);
  for (const i of all) assert.match(i.id, new RegExp(`^${PREFIX[i.axis]}\\d+$`));
});

test("тексты без повторов, тире и точек на конце, метки из словаря", () => {
  assert.equal(new Set(all.map((i) => i.text)).size, all.length);
  for (const i of all) {
    assert.doesNotMatch(i.text, /[—–]|\.$|\s{2}|^\s|\s$/, i.text);
    assert.match((i.tags || "") + (i.need || "") + (i.no || ""), /^[scfhwnmoq]*$/, i.id);
  }
  for (const h of heckles) assert.doesNotMatch(h, /[—–]/);
  assert.equal(new Set(heckles).size, heckles.length);
});

test("каждая карточка подходит хотя бы восьми местам", () => {
  for (const i of all.filter((i) => i.axis !== "place")) {
    const n = data.place.filter((p) => fitsPlace(i, p)).length;
    assert.ok(n >= 8, `${i.id} ${i.text}: ${n}`);
  }
});

test("в каждом месте хватает карточек на каждой оси", () => {
  for (const p of data.place) for (const axis of AXES.slice(1)) {
    const n = data[axis].filter((i) => fitsPlace(i, p)).length;
    assert.ok(n >= Math.min(20, data[axis].length), `${p.text} / ${axis}: ${n}`);
  }
});

test("50 000 случайных наборов складываются и переживают ссылку", () => {
  let set = {};
  for (let n = 0; n < 50000; n++) {
    set = roll(data, set, AXES);
    assert.ok(isValid(set));
    if (n % 50 === 0) assert.deepEqual(decode(data, "#" + encode(set)), set);
  }
});

test("закреплённые карточки не меняются, остальные меняются", () => {
  for (let n = 0; n < 3000; n++) {
    const set = roll(data, {}, AXES);
    const free = AXES.filter(() => Math.random() < 0.5);
    const next = roll(data, set, free);
    if (!next) continue;
    for (const axis of AXES) {
      if (free.includes(axis)) assert.notEqual(next[axis].id, set[axis].id);
      else assert.equal(next[axis].id, set[axis].id);
    }
  }
});

test("любую одну карточку почти всегда можно перекинуть", () => {
  let failed = 0;
  for (let n = 0; n < 2000; n++) {
    const set = roll(data, {}, AXES);
    for (const axis of AXES) if (!roll(data, set, [axis])) failed++;
  }
  assert.equal(failed, 0);
});

test("битая ссылка не ломает разбор", () => {
  for (const h of ["", "#", "#zzz", "#m999-k1", "#m1-m2-", "#<script>", "#%D0%B0"]) {
    const found = decode(data, h);
    for (const axis of Object.keys(found)) assert.ok(found[axis].id);
  }
  assert.deepEqual(Object.keys(decode(data, "#m999-k1")), ["person"]);
});

test("текст набора", () => {
  const set = decode(data, "#m1-s6-k31-h1-b1-t5");
  assert.equal(
    toText(set),
    "Ты в очереди в МФЦ.\nПри этом тебе очень нужно в туалет.\nРядом твоя мама.\n" +
      "Ты хочешь произвести впечатление взрослого, собранного человека.\n" +
      "Но у тебя начинается икота.\nРасскажи это как исповедь."
  );
});

test("помеха выпадает посреди рассказа, до лампы", () => {
  for (const total of [60, 180, 300]) for (let n = 0; n < 500; n++) {
    const times = heckleTimes(total);
    assert.equal(times.length, total === 300 ? 2 : 1);
    for (const t of times) assert.ok(t >= total * 0.19 && t < total - lampAt(total));
  }
});

test("время", () => {
  assert.equal(formatTime(300), "5:00");
  assert.equal(formatTime(61), "1:01");
  assert.equal(formatTime(0), "0:00");
});
