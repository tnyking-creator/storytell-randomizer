import { data, heckles } from "./data.js";
import { AXES, LEAD, roll, encode, decode, toText, heckleTimes, lampAt, formatTime } from "./engine.js";

const $ = (sel) => document.querySelector(sel);
const NAMES = { place: "место", state: "состояние", person: "человека рядом", goal: "желание", trouble: "беду", type: "вид истории" };
const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l-1 7 4 4H5l4-4z"/><path d="M12 14v7"/></svg>';
const DICE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4L3 9.5M3 4v5.5h5.5M4 13a8 8 0 0 0 14.3 4l2.7-2.5M21 20v-5.5h-5.5"/></svg>';

let set = {};
const held = new Set();
const seen = []; // недавние карточки, чтобы не повторялись подряд

/* ---------- Набор ---------- */

const rows = {};
for (const axis of AXES) {
  const li = document.createElement("li");
  li.className = "row";
  li.innerHTML = `<div class="top"><span class="lead">${LEAD[axis]}</span>
    <button class="tool pin" type="button" aria-pressed="false" aria-label="Закрепить ${NAMES[axis]}" title="Закрепить">${PIN}</button>
    <button class="tool again" type="button" aria-label="Перекинуть ${NAMES[axis]}" title="Перекинуть">${DICE}</button></div>
    <p class="strip"><span></span></p>`;
  li.querySelector(".pin").onclick = () => toggleHold(axis);
  li.querySelector(".again").onclick = () => {
    if (held.has(axis)) return toast("Эта карточка закреплена. Сначала открепи её.");
    change([axis]);
  };
  $("#set").append(li);
  rows[axis] = li;
}

function toggleHold(axis, on = !held.has(axis)) {
  on ? held.add(axis) : held.delete(axis);
  rows[axis].classList.toggle("held", on);
  rows[axis].querySelector(".pin").setAttribute("aria-pressed", on);
  rows[axis].querySelector(".again").setAttribute("aria-disabled", on);
}

function change(axes) {
  if (!axes.length) return toast("Закреплено всё. Открепи хотя бы одну карточку.");
  const next = roll(data, set, axes, new Set(seen));
  if (!next) return toast("С закреплёнными карточками больше ничего не сочетается. Открепи одну.");
  show(next);
  $("#intro").textContent = "Вот обстоятельства, расскажи историю. Удачное закрепи, остальное перекинь.";
}

function show(next) {
  let order = 0;
  const first = !set.place; // первый набор виден сразу, без анимации
  for (const axis of AXES) {
    if (next[axis] === set[axis]) continue;
    const li = rows[axis];
    li.querySelector(".strip span").textContent = next[axis].text;
    li.style.setProperty("--delay", `${order++ * 60}ms`);
    li.classList.remove("fresh");
    void li.offsetWidth; // перезапуск анимации
    li.classList.toggle("fresh", !first);
    seen.push(next[axis].id);
  }
  seen.splice(0, Math.max(0, seen.length - 100));
  set = next;
  $("#hint").textContent = set.type.hint;
  // Safari бросает ошибку, если менять адрес слишком часто
  try { history.replaceState(null, "", "#" + encode(set)); } catch {}
}

function openFromAddress() {
  const found = decode(data, location.hash);
  const missing = AXES.filter((axis) => !found[axis]);
  for (const axis of AXES) toggleHold(axis, false);
  if (!missing.length) {
    show(found);
    $("#intro").textContent = "Набор по ссылке: он одинаковый у всех, кто её открыл. Расскажи свою версию.";
    return;
  }
  show(roll(data, found, missing) || roll(data, {}, AXES));
  if (missing.length < AXES.length) toast("Части карточек из ссылки уже нет, вместо них выпали новые.");
}

$("#roll").onclick = () => change(AXES.filter((axis) => !held.has(axis)));
addEventListener("hashchange", () => {
  closeStage();
  openFromAddress();
});

$("#share").onclick = async () => {
  const text = toText(set);
  const url = location.origin + location.pathname + "#" + encode(set);
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      return await navigator.share({ text, url });
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n\n${url}`);
    toast("Набор и ссылка скопированы. Вставь в чат.");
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

let run = null; // { total, passed, since, heckles, heckleEnd }
let ticker, wakeLock, audio;

// Помехи идут из перемешанной колоды: повтор только когда выпали все
let deck = [];
function nextHeckle() {
  if (!deck.length) deck = [...heckles];
  return deck.splice(Math.floor(Math.random() * deck.length), 1)[0];
}

const passed = () => run.passed + (run.since ? (Date.now() - run.since) / 1000 : 0);

$("#go").onclick = () => {
  $("#board").hidden = true;
  $("#stage").hidden = false;
  $("#setup").hidden = false;
  $("#run").hidden = true;
  scrollTo(0, 0);
  $("#setup h2").focus();
};

function closeStage() {
  finish();
  run = null;
  document.documentElement.classList.remove("lamp");
  $("#stage").hidden = true;
  $("#board").hidden = false;
  scrollTo(0, 0);
}
$("#back").onclick = () => { closeStage(); $("#go").focus(); };

$("#start").onclick = () => {
  const total = 60 * document.querySelector("[name=min]:checked").value;
  run = {
    total,
    passed: 0,
    since: Date.now(),
    heckles: $("#heckle-on").checked ? heckleTimes(total).map((at) => ({ at, text: nextHeckle() })) : [],
  };
  // Звук разрешён только после нажатия, поэтому включаем его здесь
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch { audio = null; }

  $("#crib").replaceChildren(...AXES.map((axis) => {
    const li = document.createElement("li");
    const b = document.createElement("b");
    b.textContent = set[axis].text;
    li.append(LEAD[axis] + " ", b);
    return li;
  }));
  document.documentElement.classList.remove("lamp");
  $("#heckle").hidden = true;
  $("#setup").hidden = true;
  $("#run").hidden = false;
  $("#pause").textContent = "Пауза";
  $("#stop").textContent = "Закончить";
  scrollTo(0, 0);
  $("#clock").focus();
  keepAwake();
  clearInterval(ticker);
  ticker = setInterval(tick, 200);
  tick();
};

let drawn;
function tick() {
  if (!run?.since) return;
  const t = passed();
  const left = Math.max(0, Math.ceil(run.total - t));
  drawClock(left);

  if (run.heckles.length && t >= run.heckles[0].at) {
    $("#heckle p").textContent = run.heckles.shift().text;
    $("#heckle").hidden = false;
    run.heckleEnd = t + 25;
    beep([880, 660, 880]);
    navigator.vibrate?.([120, 60, 120]);
    scrollTo(0, 0);
  } else if (run.heckleEnd && t >= run.heckleEnd) hideHeckle();

  const lamp = left <= lampAt(run.total);
  document.documentElement.classList.toggle("lamp", lamp);
  note(left === 0 ? "Время! Последняя фраза, и уходи." : lamp ? "Лампа горит, веди к финалу" : "");

  if (left === 0) {
    beep([330, 330]);
    navigator.vibrate?.([400]);
    finish();
    run.done = true;
    $("#pause").textContent = "Ещё раз";
    $("#stop").textContent = "К набору";
  }
}

function note(text) {
  if ($("#note").textContent !== text) $("#note").textContent = text;
}

function drawClock(left) {
  const text = formatTime(left);
  if (text === drawn && $("#clock").childElementCount) return;
  drawn = text;
  $("#clock").replaceChildren(...[...text].map((ch) => {
    const span = document.createElement("span");
    if (ch === ":") span.className = "colon";
    span.textContent = ch;
    return span;
  }));
}

function hideHeckle() {
  $("#heckle").hidden = true;
  if (run) run.heckleEnd = null;
}
$("#heckle button").onclick = hideHeckle;

$("#pause").onclick = () => {
  if (run.done) return $("#start").click();
  if (run.since) {
    run.passed = passed();
    run.since = null;
    $("#pause").textContent = "Продолжить";
    note("Пауза");
    wakeLock?.release();
  } else {
    run.since = Date.now();
    $("#pause").textContent = "Пауза";
    keepAwake();
    tick();
  }
};
$("#stop").onclick = () => { closeStage(); $("#go").focus(); };

// Останавливает часы и отпускает экран
function finish() {
  clearInterval(ticker);
  if (run) run.since = null;
  $("#heckle").hidden = true;
  wakeLock?.release();
  wakeLock = null;
}

// Не даём телефону погасить экран посреди истории. Где не поддерживается, просто работаем без этого.
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch { wakeLock = null; }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && run?.since) { keepAwake(); tick(); }
});

function beep(notes) {
  if (!audio) return;
  notes.forEach((freq, i) => {
    const at = audio.currentTime + i * 0.18;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.17);
  });
}

openFromAddress();
