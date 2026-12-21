import { events, tones, heckles } from "./data.js";
import { EVERY, TIME, clampTime, encode, decode, makeDeck, heckleTimes, createRun, lampAt, formatTime } from "./engine.js";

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
  toastTimer = setTimeout(() => $("#toast").classList.remove("on"), 3500);
}

/* ---------- Рассказ ---------- */

// Колоды живут, пока открыта страница: во втором рассказе не повторится то, что было в первом
const draw = { event: makeDeck(events), tone: makeDeck(tones), heckle: makeDeck({ heckles }) };
const CARDS = { event: $("#event"), tone: $("#tone") };

let run = null; // ход рассказа из createRun
let clock = null; // { passed, since }: since пустой, когда пауза
let ticker, wakeLock, audio;

const passed = () => clock.passed + (clock.since ? (Date.now() - clock.since) / 1000 : 0);

$("#start").onclick = () => {
  if (!settings.events && !settings.tones) return toast("Отметь хотя бы одно упражнение.");
  // Звук разрешён только после нажатия, поэтому включаем его здесь
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch { audio = null; }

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
};

function tick() {
  if (!clock?.since) return;
  const t = passed();
  const left = Math.max(0, Math.ceil(settings.total - t));
  drawClock(left);

  const lamp = left <= lampAt(settings.total);
  document.documentElement.classList.toggle("lamp", lamp);
  note(left === 0 ? "Время! Последняя фраза, и уходи" : lamp ? "Лампа горит, веди к финалу" : "");
  if (left === 0) return finish();

  const changed = run.advance(t);
  for (const kind of changed) if (kind !== "heckle") drawCard(kind);
  drawHeckle();
  drawBars(t);
  if (changed.length) signal(changed);
}

function finish() {
  halt();
  signal(["end"]);
  $("#heckle").hidden = true;
  $("#cards").hidden = true;
  $("#pause").textContent = "Ещё раз";
  $("#stop").textContent = "К настройкам";
}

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
    run.swap(kind, passed());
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
  if ($("#cards").hidden) return $("#start").click(); // рассказ окончен, это «Ещё раз»
  if (clock.since) {
    clock = { passed: passed(), since: null };
    $("#pause").textContent = "Продолжить";
    note("Пауза");
    wakeLock?.release();
  } else {
    clock.since = Date.now();
    $("#pause").textContent = "Пауза";
    keepAwake();
    tick();
  }
};

// Останавливает часы и отпускает экран
function halt() {
  clearInterval(ticker);
  if (clock) clock.since = null;
  wakeLock?.release();
  wakeLock = null;
}

function closeStage() {
  halt();
  document.documentElement.classList.remove("lamp");
  $("#stage").hidden = true;
  $("#home").hidden = false;
  scrollTo(0, 0);
}
$("#stop").onclick = () => { closeStage(); $("#start").focus(); };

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
  if (!audio || !settings.sound) return;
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
