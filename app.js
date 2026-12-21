import { events, tones, heckles } from "./data.js";
import { EVERY, TIME, clampTime, encode, decode, makeDeck, heckleTimes, createRun, lampAt, formatTime } from "./engine.js";
import * as recorder from "./recorder.js";
import { count, countVisit } from "./stats.js";

const $ = (sel) => document.querySelector(sel);

/* ---------- Настройки ---------- */

const CHECKS = { events: $("#events"), tones: $("#tones"), heckles: $("#heckles"), sound: $("#sound") };
const SELECTS = { eventEvery: $("#event-every"), toneEvery: $("#tone-every") };
let settings;

for (const select of Object.values(SELECTS)) {
  select.append(...EVERY.map((sec) => new Option(`${sec} секунд`, sec)));
}

function show(next) {
  settings = next;
  for (const [key, box] of Object.entries(CHECKS)) box.checked = next[key];
  for (const [key, select] of Object.entries(SELECTS)) select.value = next[key];
  $("#total").textContent = formatTime(next.total);
  $("#less").disabled = next.total <= TIME.min;
  $("#more").disabled = next.total >= TIME.max;
  for (const b of document.querySelectorAll("#presets button")) b.setAttribute("aria-pressed", +b.value === next.total);
}

function change(patch) {
  show({ ...settings, ...patch });
  // Настройки живут в адресе: переживают обновление страницы и уходят вместе со ссылкой
  try { history.replaceState(null, "", "#" + encode(settings)); } catch {}
}

for (const [key, box] of Object.entries(CHECKS)) box.onchange = () => change({ [key]: box.checked });
for (const [key, select] of Object.entries(SELECTS)) select.onchange = () => change({ [key]: +select.value });
$("#less").onclick = () => change({ total: clampTime(settings.total - TIME.step) });
$("#more").onclick = () => change({ total: clampTime(settings.total + TIME.step) });
for (const b of document.querySelectorAll("#presets button")) b.onclick = () => change({ total: +b.value });

addEventListener("hashchange", () => {
  closeStage();
  show(decode(location.hash));
});

$("#share").onclick = async () => {
  const text = "Тренажёр для сторителла: рассказываешь историю, а по ходу выпадают обстоятельства и характеры";
  const url = location.origin + location.pathname + "#" + encode(settings);
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      return await navigator.share({ text, url });
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Ссылка с твоими настройками скопирована.");
  } catch {
    toast("Скопировать не получилось. Возьми ссылку из адресной строки.");
  }
};

let toastTimer;
function toast(text) {
  $("#toast").textContent = text;
  $("#toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("on"), Math.max(3500, text.length * 70));
}

/* ---------- Рассказ ---------- */

// Колоды живут, пока открыта страница: во втором рассказе не повторится то, что было в первом
const draw = { event: makeDeck(events), tone: makeDeck(tones), heckle: makeDeck({ heckles }) };
const CARDS = { event: $("#event"), tone: $("#tone") };

let run = null; // ход рассказа из createRun
let clock = null; // { passed, since }: since пустой, когда пауза
let ticker, wakeLock, audio;
let marks = []; // что и когда выпало: { at, text }
let recording = false;
let over = false; // рассказ окончен, на экране разбор
let take = null; // последняя запись: { blob, url, broken, marks, length, date, saved }

const passed = () => clock.passed + (clock.since ? (Date.now() - clock.since) / 1000 : 0);

$("#start").onclick = start;

async function start() {
  if (!settings.events && !settings.tones) return toast("Отметь хотя бы одно упражнение.");
  // Звук разрешён только после нажатия, поэтому включаем его здесь
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch { audio = null; }

  if ($("#record").checked) {
    if (take && !take.saved && !confirm("Прошлая запись не сохранена и сотрётся. Начать новую?")) return;
    $("#start").disabled = $("#pause").disabled = true; // пока телефон спрашивает про микрофон
    const problem = await recorder.begin();
    $("#start").disabled = $("#pause").disabled = false;
    if (problem) return toast(problem);
    recording = true;
    dropTake();
  }

  marks = [];
  over = false;
  $("#review").hidden = true;
  $("#player").pause();
  run = createRun({
    total: settings.total,
    every: { event: settings.events && settings.eventEvery, tone: settings.tones && settings.toneEvery },
    heckleAt: settings.heckles ? heckleTimes(settings.total) : [],
  }, draw);
  clock = { passed: 0, since: Date.now() };

  CARDS.event.hidden = !settings.events;
  CARDS.tone.hidden = !settings.tones;
  CARDS.event.classList.add("waiting");
  $("#event .text").textContent = "Начинай свою историю";
  $("#heckle").hidden = true;
  $("#cards").hidden = false;
  $("#pause").textContent = "Пауза";
  $("#stop").textContent = "Закончить";
  document.documentElement.classList.remove("lamp");
  $("#home").hidden = true;
  $("#stage").hidden = false;
  scrollTo(0, 0);
  $("#clock").focus();
  keepAwake();
  clearInterval(ticker);
  ticker = setInterval(tick, 100);
  tick();
  count("Старт: " + [settings.events && "обстоятельства", settings.tones && "интонации", settings.heckles && "помеха", recording && "запись"].filter(Boolean).join(" + "));
  count("Хронометраж: " + formatTime(settings.total));
}

function tick() {
  if (!clock?.since) return;
  const t = passed();
  const left = Math.max(0, Math.ceil(settings.total - t));
  drawClock(left);

  const lamp = left <= lampAt(settings.total);
  document.documentElement.classList.toggle("lamp", lamp);
  note(left === 0 ? "Время! Последняя фраза, и уходи" : lamp ? "Лампа горит, веди к финалу" : recording ? "Идёт запись" : "");
  if (left === 0) return finish();

  const changed = run.advance(t);
  for (const kind of changed) {
    mark(kind, t);
    if (kind !== "heckle") drawCard(kind);
  }
  drawHeckle();
  drawBars(t);
  if (changed.length) signal(changed);
}

const MARK = {
  event: (value) => value,
  tone: ([name]) => `Характер: ${name.toLowerCase()}`,
  heckle: (value) => `Помеха: ${value}`,
};
const mark = (kind, at) => marks.push({ at, text: MARK[kind](run.now[kind]) });

async function finish() {
  over = true;
  if (passed() >= settings.total) count("Финиш: до конца");
  signal(["end"]);
  $("#pause").disabled = $("#stop").disabled = true; // запись дописывается
  await halt();
  $("#pause").disabled = $("#stop").disabled = false;
  drawReview(marks);
}

// Разбор: что выпадало, а если шла запись, то ещё и плеер с переходом к каждой карточке
function drawReview(list, sound = take?.marks === list ? take : null) {
  $("#heckle").hidden = true;
  $("#cards").hidden = true;
  $("#pause").textContent = "Ещё раз";
  $("#stop").textContent = "Настройки";
  $("#player").hidden = $("#save").hidden = !sound;
  $("#broken").hidden = !sound?.broken;
  if (sound && $("#player").src !== sound.url) $("#player").src = sound.url;
  $("#marks").replaceChildren(...list.map(({ at, text }) => {
    const li = document.createElement("li");
    const row = document.createElement(sound ? "button" : "p");
    const time = document.createElement("time");
    time.textContent = formatTime(Math.floor(at));
    row.append(time, text);
    if (sound) {
      row.type = "button";
      row.onclick = () => {
        $("#player").currentTime = Math.max(0, at - 1); // чуть раньше, чтобы слышать переход
        $("#player").play();
      };
    }
    li.append(row);
    return li;
  }));
  $("#review").hidden = false;
}

// Chrome не знает длину свежей записи, пока не дойдёт до конца, и без этого не работает перемотка
$("#player").onloadedmetadata = () => {
  const player = $("#player");
  if (player.duration !== Infinity) return;
  player.ondurationchange = () => {
    if (player.duration === Infinity) return;
    player.ondurationchange = null;
    player.currentTime = 0;
  };
  player.currentTime = 1e7;
};

$("#player").ontimeupdate = () => {
  const now = $("#player").currentTime + 1.05;
  const current = take ? take.marks.findLastIndex((m) => m.at <= now) : -1;
  [...$("#marks").children].forEach((li, i) => li.classList.toggle("current", i === current));
};

$("#save").onclick = async () => {
  const file = recorder.toFile(take.blob, take.date);
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      take.saved = true;
      count("Запись сохранена");
      return;
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  const link = document.createElement("a");
  link.href = take.url;
  link.download = file.name;
  link.click();
  take.saved = true;
  count("Запись сохранена");
};

$("#last").onclick = () => {
  over = true;
  $("#home").hidden = true;
  $("#stage").hidden = false;
  drawClock(Math.round(take.length));
  note("Последняя запись");
  drawReview(take.marks);
  scrollTo(0, 0);
};

function dropTake() {
  if (!take) return;
  $("#player").removeAttribute("src");
  URL.revokeObjectURL(take.url);
  take = null;
  $("#last").hidden = true;
}

addEventListener("beforeunload", (e) => {
  if (recording || (take && !take.saved)) e.preventDefault();
});

function drawCard(kind) {
  const card = CARDS[kind];
  const value = run.now[kind];
  if (kind === "tone") {
    card.querySelector(".text").textContent = value[0];
    card.querySelector(".how").textContent = value[1];
  } else {
    card.querySelector(".text").textContent = value;
    card.classList.remove("waiting");
  }
  card.classList.remove("fresh");
  void card.offsetWidth; // перезапуск анимации
  card.classList.add("fresh");
}

// Помеха встаёт на место обстоятельства, характер остаётся: отвечать залу надо в нём
function drawHeckle() {
  const text = run.now.heckle;
  $("#heckle").hidden = !text;
  CARDS.event.hidden = !settings.events || Boolean(text);
  if (text) $("#heckle .text").textContent = text;
}

function drawBars(t) {
  for (const [kind, card] of Object.entries(CARDS)) {
    if (!card.hidden) card.querySelector(".left").style.transform = `scaleX(${run.left(kind, t)})`;
  }
}

for (const [kind, card] of Object.entries(CARDS)) {
  card.querySelector(".swap").onclick = () => {
    if (run.now[kind]) count("Пропуск: " + [run.now[kind]].flat()[0]);
    run.swap(kind, passed());
    mark(kind, passed());
    drawCard(kind);
    drawBars(passed());
  };
}

$("#heckle button").onclick = () => {
  run.endHeckle(passed());
  drawHeckle();
  drawBars(passed());
};

function note(text) {
  if ($("#note").textContent !== text) $("#note").textContent = text;
}

let drawn;
function drawClock(left) {
  const text = formatTime(left);
  if (text === drawn) return;
  drawn = text;
  $("#clock").replaceChildren(...[...text].map((ch) => {
    const span = document.createElement("span");
    if (ch === ":") span.className = "colon";
    span.textContent = ch;
    return span;
  }));
}

$("#pause").onclick = () => {
  if (over) return start(); // это «Ещё раз»
  if (clock.since) {
    clock = { passed: passed(), since: null };
    $("#pause").textContent = "Продолжить";
    note("Пауза");
    wakeLock?.release();
    recorder.pause();
  } else {
    clock.since = Date.now();
    $("#pause").textContent = "Пауза";
    keepAwake();
    if (recording) recorder.resume();
    tick();
  }
};

// Останавливает часы, отпускает экран и дописывает запись
async function halt() {
  clearInterval(ticker);
  if (clock) clock = { passed: passed(), since: null };
  wakeLock?.release();
  wakeLock = null;
  if (!recording) return;
  recording = false;
  const list = marks;
  const length = clock.passed;
  const made = await recorder.stop();
  if (!made) return toast("Запись не сохранилась: микрофон ничего не отдал.");
  take = { ...made, url: URL.createObjectURL(made.blob), marks: list, length, date: new Date(), saved: false };
  $("#last").hidden = false;
}

function closeStage() {
  halt();
  $("#player").pause();
  document.documentElement.classList.remove("lamp");
  $("#stage").hidden = true;
  $("#home").hidden = false;
  scrollTo(0, 0);
}
$("#stop").onclick = () => {
  if (recording) {
    document.documentElement.classList.remove("lamp");
    note("Готово");
    return finish();
  }
  closeStage();
  $("#start").focus();
};

// Не даём телефону погасить экран посреди истории. Где не поддерживается, просто работаем без этого.
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch { wakeLock = null; }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && clock?.since) { keepAwake(); tick(); }
});

/* ---------- Звук и вибрация: у каждой смены свои, чтобы не смотреть в экран ---------- */

const SIGNALS = {
  event: { notes: [660], buzz: [60] },
  tone: { notes: [440, 587], buzz: [60, 60, 60] },
  heckle: { notes: [880, 660, 880], buzz: [120, 60, 120] },
  end: { notes: [330, 330], buzz: [400] },
};

function signal(changed) {
  const kind = ["end", "heckle", "tone", "event"].find((k) => changed.includes(k));
  navigator.vibrate?.(SIGNALS[kind].buzz);
  if (!audio || !settings.sound || recording) return; // во время записи сигналы попали бы в неё
  SIGNALS[kind].notes.forEach((freq, i) => {
    const at = audio.currentTime + i * 0.18;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(kind === "event" ? 0.12 : 0.22, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.17);
  });
}

show(decode(location.hash));
countVisit();
