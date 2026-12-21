// Логика рандомайзера: подбор совместимых карточек и чтение/запись набора в адрес.
// Здесь нет ничего про страницу, поэтому файл проверяется тестами в node.

export const AXES = ["place", "state", "person", "goal", "trouble", "type"];

// Первая буква id карточки. По ней набор собирается обратно из ссылки.
export const PREFIX = { place: "m", state: "s", person: "k", goal: "h", trouble: "b", type: "t" };

const hasAll = (tags, need = "") => [...need].every((t) => tags.includes(t));
const hasNone = (tags, no = "") => [...no].every((t) => !tags.includes(t));

// Подходит ли карточка месту: нужные метки есть, запрещённых нет.
export function fitsPlace(item, place) {
  const tags = place.tags || "";
  return hasAll(tags, item.need) && hasNone(tags, item.no);
}

// Набор складывается, если каждая карточка подходит месту
// и ни одна тема (поле x) не встречается дважды.
export function isValid(set) {
  const themes = new Set();
  for (const axis of AXES) {
    const item = set[axis];
    if (!item) return false;
    if (axis !== "place" && !fitsPlace(item, set.place)) return false;
    for (const theme of (item.x || "").split(" ").filter(Boolean)) {
      if (themes.has(theme)) return false;
      themes.add(theme);
    }
  }
  return true;
}

const pick = (list, rnd) => list[Math.floor(rnd() * list.length)];

// Меняет карточки на осях axes, остальные оставляет. recent - id, которых лучше избегать.
export function roll(data, current, axes, recent = new Set(), rnd = Math.random) {
  if (!axes.length) return current;
  for (const avoid of [recent, new Set()]) {
    const pools = {};
    for (const axis of axes) {
      const fresh = data[axis].filter((i) => i.id !== current?.[axis]?.id);
      const unseen = fresh.filter((i) => !avoid.has(i.id));
      pools[axis] = unseen.length ? unseen : fresh;
    }
    for (let n = 0; n < 3000; n++) {
      const next = { ...current };
      for (const axis of axes) next[axis] = pick(pools[axis], rnd);
      if (isValid(next)) return next;
    }
  }
  return null;
}

export const encode = (set) => AXES.map((axis) => set[axis].id).join("-");

// Возвращает карточки, которые удалось узнать. Незнакомые id пропускаются.
export function decode(data, hash) {
  const found = {};
  for (const id of hash.replace(/^#/, "").split("-")) {
    const axis = AXES.find((a) => PREFIX[a] === id[0]);
    const item = axis && data[axis].find((i) => i.id === id);
    if (item) found[axis] = item;
  }
  return found;
}

export const LEAD = {
  place: "Ты",
  state: "При этом",
  person: "Рядом",
  goal: "Ты хочешь",
  trouble: "Но",
  type: "Расскажи это как",
};

export const toText = (set) =>
  AXES.map((axis) => `${LEAD[axis]} ${set[axis].text}`).join(".\n") + ".";

// Когда выпадает помеха: в средней части рассказа, на пять минут две штуки.
export function heckleTimes(totalSec, rnd = Math.random) {
  const slots = totalSec >= 300 ? [[0.2, 0.4], [0.55, 0.75]] : [[0.3, 0.65]];
  return slots.map(([a, b]) => Math.round(totalSec * (a + (b - a) * rnd())));
}

// За сколько секунд до конца загорается лампа.
export const lampAt = (totalSec) => (totalSec >= 300 ? 60 : totalSec >= 180 ? 30 : 10);

export const formatTime = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
