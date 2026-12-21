import test from "node:test";
import assert from "node:assert/strict";
import { events, tones, heckles } from "../data.js";
import * as E from "../engine.js";

const eventList = Object.values(events).flat();
const toneList = Object.values(tones).flat();
// Повторяемая случайность
const seeded = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const counter = (name) => { let n = 0; return () => `${name}${++n}`; };
const draws = () => ({ event: counter("e"), tone: counter("t"), heckle: counter("h") });
const play = (run, from, to, log = []) => {
  for (let t = from; t <= to + 1e-9; t += 0.2) for (const k of run.advance(t)) log.push([k, Math.round(t), run.now[k]]);
  return log;
};

test("списки большие, без повторов, без точки в конце и без длинного тире", () => {
  assert.ok(eventList.length >= 150, `обстоятельств ${eventList.length}`);
  assert.ok(toneList.length >= 70, `характеров ${toneList.length}`);
  const names = toneList.map(([name]) => name);
  for (const list of [eventList, names, heckles]) assert.equal(new Set(list.map((s) => s.toLowerCase())).size, list.length);
  for (const s of [...eventList, ...toneList.flat()]) {
    assert.ok(s === s.trim() && !/(^|[^.])\.$/.test(s), s);
    assert.ok(s.length <= 60, s);
  }
  for (const s of [...eventList, ...toneList.flat(), ...heckles]) assert.doesNotMatch(s, /[\u2013\u2014]/, s);
  assert.ok(toneList.every((t) => t.length === 2));
});

test("колода отдаёт всё по разу и не повторяет группу подряд", () => {
  for (const groups of [events, tones]) {
    const total = Object.values(groups).flat().length;
    const draw = E.makeDeck(groups, seeded(1));
    const first = Array.from({ length: total }, draw);
    assert.equal(new Set(first).size, total);
    const groupOf = (item) => Object.keys(groups).find((g) => groups[g].includes(item));
    // В хвосте колоды может остаться одна группа, поэтому проверяем первые две трети
    for (let i = 1; i < total * 0.66; i++) assert.notEqual(groupOf(first[i]), groupOf(first[i - 1]));
  }
});

test("на стыке колод карточка не выпадает дважды подряд", () => {
  for (let s = 0; s < 200; s++) {
    const draw = E.makeDeck({ all: ["a", "b", "c"] }, seeded(s));
    let prev = null;
    for (let i = 0; i < 30; i++) { const c = draw(); assert.notEqual(c, prev); prev = c; }
  }
});

test("обстоятельства приходят ровно каждые 10 секунд, первое через 10", () => {
  const log = play(E.createRun({ total: 60, every: { event: 10 } }, draws()), 0, 60);
  assert.deepEqual(log.map((x) => x[1]), [10, 20, 30, 40, 50]);
});

test("характер есть с первой секунды и меняется каждые 30", () => {
  const log = play(E.createRun({ total: 180, every: { tone: 30 } }, draws()), 0, 180);
  assert.deepEqual(log.map((x) => x[1]), [0, 30, 60, 90, 120, 150]);
});

test("оба упражнения идут вместе и не мешают друг другу", () => {
  const log = play(E.createRun({ total: 60, every: { event: 10, tone: 30 } }, draws()), 0, 60);
  assert.deepEqual(log.filter((x) => x[0] === "event").map((x) => x[1]), [10, 20, 30, 40, 50]);
  assert.deepEqual(log.filter((x) => x[0] === "tone").map((x) => x[1]), [0, 30]);
});

test("помеха ставит карточки на паузу, а закрытая раньше возвращает время", () => {
  const spec = { total: 60, every: { event: 10 }, heckleAt: [15] };
  assert.deepEqual(play(E.createRun(spec, draws()), 0, 45).map((x) => x.slice(0, 2)),
    [["event", 10], ["heckle", 15], ["event", 32], ["event", 42]]);
  const run = E.createRun(spec, draws());
  play(run, 0, 18);
  run.endHeckle(18);
  assert.equal(run.now.heckle, null);
  assert.deepEqual(play(run, 18.2, 34).map((x) => x[1]), [23, 33]);
});

test("ручная смена даёт карточке полный срок, сон телефона не вываливает пачку", () => {
  const run = E.createRun({ total: 300, every: { event: 10 } }, draws());
  play(run, 0, 14);
  run.swap("event", 14);
  assert.equal(run.now.event, "e2");
  assert.equal(run.left("event", 19), 0.5);
  assert.deepEqual(run.advance(100), ["event"]);
  assert.deepEqual(run.advance(101), []);
  assert.deepEqual(run.advance(110), ["event"]);
});

test("характер, сменённый во время помехи, получает полный срок после неё", () => {
  const run = E.createRun({ total: 300, every: { tone: 30 }, heckleAt: [10] }, draws());
  play(run, 0, 12);
  run.swap("tone", 12);
  assert.equal(run.left("tone", 12), 1);
  run.endHeckle(15);
  assert.equal(run.now.heckle, null);
  assert.ok(Math.abs(run.left("tone", 15) - 1) < 1e-9);
});

test("помехи попадают в середину рассказа при любом хронометраже", () => {
  for (let total = E.TIME.min; total <= E.TIME.max; total += E.TIME.step) {
    for (let s = 0; s < 50; s++) {
      const at = E.heckleTimes(total, seeded(s));
      assert.ok(at.every((t) => t >= total * 0.2 && t <= total * 0.8), `${total}: ${at}`);
      for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= E.HECKLE_SEC, `${total}: ${at}`);
    }
  }
  assert.equal(E.heckleTimes(180).length, 1);
  assert.equal(E.heckleTimes(300).length, 2);
});

test("настройки переживают ссылку, мусор и старые ссылки дают настройки по умолчанию", () => {
  for (const events of [true, false]) for (const tones of [true, false]) for (const heckles of [true, false]) for (const sound of [true, false]) {
    const s = { ...E.DEFAULTS, events, tones, heckles, sound, total: 420 };
    if (events) s.eventEvery = 20;
    if (tones) s.toneEvery = 45;
    assert.deepEqual(E.decode("#" + E.encode(s)), s);
  }
  for (const bad of ["", "#", "#m6-s40-k2-h1-b1-t2", "#%%%", "#o10", "#t"]) assert.deepEqual(E.decode(bad), E.DEFAULTS, bad);
  assert.equal(E.decode("#o7-t999999").eventEvery, 10);
  assert.equal(E.decode("#o7-t999999").total, E.TIME.max);
  assert.equal(E.decode("#o10-t0").total, E.TIME.min);
});

test("лампа и часы", () => {
  assert.deepEqual([60, 180, 300, 600].map(E.lampAt), [10, 30, 60, 60]);
  assert.equal(E.formatTime(605), "10:05");
});
