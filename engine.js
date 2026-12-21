// Логика тренажёра: колоды, расписание рассказа, настройки в ссылке.
// Здесь нет ничего про страницу, поэтому файл проверяется тестами в node.

export const EVERY = [5, 10, 15, 20, 30, 45, 60, 90]; // как часто меняются карточки, секунды
export const TIME = { min: 30, max: 1800, step: 30 }; // хронометраж, секунды
export const HECKLE_SEC = 12; // сколько помеха висит на экране

export const DEFAULTS = {
  events: true, eventEvery: 10,
  tones: false, toneEvery: 30,
  heckles: true, sound: true,
  total: 180,
};

export const clampTime = (sec) =>
  Math.min(TIME.max, Math.max(TIME.min, Math.round(sec / TIME.step) * TIME.step));

// Настройки в адресе: o10-i30-p-z-t180. Есть буква - включено:
// o обстоятельства, i интонации, p помеха, z звук, t хронометраж.
export const encode = (s) => [
  s.events && "o" + s.eventEvery,
  s.tones && "i" + s.toneEvery,
  s.heckles && "p",
  s.sound && "z",
  "t" + s.total,
].filter(Boolean).join("-");

// Всё непонятное (в том числе ссылки старой версии) даёт настройки по умолчанию.
export function decode(hash) {
  const text = hash.replace(/^#/, "");
  const m = /^(?:o(\d+)-)?(?:i(\d+)-)?(p-)?(z-)?t(\d+)$/.exec(text);
  if (!m) return { ...DEFAULTS };
  const every = (value, fallback) => (EVERY.includes(+value) ? +value : fallback);
  return {
    events: Boolean(m[1]), eventEvery: every(m[1], DEFAULTS.eventEvery),
    tones: Boolean(m[2]), toneEvery: every(m[2], DEFAULTS.toneEvery),
    heckles: Boolean(m[3]), sound: Boolean(m[4]),
    total: clampTime(+m[5]),
  };
}

// Колода: карточки не повторяются, пока не выйдут все, и группа не выпадает дважды подряд.
export function makeDeck(groups, rnd = Math.random) {
  const all = Object.entries(groups).flatMap(([group, items]) => items.map((item) => ({ group, item })));
  let rest = [];
  let last = null;
  return () => {
    if (!rest.length) rest = all.filter((c) => c !== last);
    const other = rest.filter((c) => c.group !== last?.group);
    const pool = other.length ? other : rest;
    last = pool[Math.floor(rnd() * pool.length)];
    rest.splice(rest.indexOf(last), 1);
    return last.item;
  };
}

// Когда выпадают помехи: примерно одна на две с половиной минуты, не в начале и не в финале.
export function heckleTimes(total, rnd = Math.random) {
  const count = Math.max(1, Math.round(total / 150));
  const slot = (total * 0.6) / count;
  return Array.from({ length: count }, (_, i) => Math.round(total * 0.2 + slot * (i + 0.1 + rnd() * 0.7)));
}

// Ход рассказа. every = { event, tone } в секундах, выключенного упражнения там нет.
// draw = { event, tone, heckle } - функции, которые дают следующую карточку.
// advance(t) вызывается много раз в секунду и возвращает, что сменилось.
export function createRun({ total, every, heckleAt = [] }, draw) {
  const now = { event: null, tone: null, heckle: null };
  const next = {};
  const queue = [...heckleAt];
  const kinds = ["event", "tone"].filter((k) => every[k]);
  let heckleEnd = 0;
  // Характер нужен с первого слова, а первое обстоятельство приходит, когда история уже началась
  for (const kind of kinds) next[kind] = kind === "tone" ? 0 : every[kind];

  const shift = (sec) => kinds.forEach((kind) => { next[kind] += sec; });

  function deal(kind, t) {
    now[kind] = draw[kind]();
    next[kind] = t + every[kind];
  }

  function endHeckle(t) {
    if (!now.heckle) return;
    now.heckle = null;
    shift(Math.min(0, t - heckleEnd)); // закрыли раньше срока: карточки не ждут остаток
  }

  return {
    now,
    endHeckle,
    // Во время помехи отсчёт карточек стоит, поэтому срок новой начинается после неё
    swap: (kind, t) => deal(kind, now.heckle ? heckleEnd : t),
    // Доля времени до следующей смены. Пока идёт помеха, отсчёт карточек стоит.
    left: (kind, t) => Math.min(1, Math.max(0, (next[kind] - (now.heckle ? heckleEnd : t)) / every[kind])),
    advance(t) {
      const changed = [];
      if (now.heckle && t >= heckleEnd) endHeckle(t);
      if (!now.heckle && queue.length && t >= queue[0]) {
        queue.shift();
        now.heckle = draw.heckle();
        heckleEnd = t + HECKLE_SEC;
        shift(HECKLE_SEC);
        changed.push("heckle");
      }
      if (now.heckle) return changed;
      for (const kind of kinds) {
        if (t < next[kind]) continue;
        // Под самый конец новое уже не успеть отыграть
        if (total - next[kind] < Math.min(5, every[kind])) continue;
        // Обычно держим ровный шаг, а после сна телефона считаем от текущей секунды
        deal(kind, t - next[kind] < 1 ? next[kind] : t);
        changed.push(kind);
      }
      return changed;
    },
  };
}

// За сколько секунд до конца загорается лампа.
export const lampAt = (total) => (total >= 300 ? 60 : total >= 180 ? 30 : 10);

export const formatTime = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
