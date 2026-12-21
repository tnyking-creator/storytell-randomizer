// Анонимная статистика через GoatCounter: без cookie, имён и идентификаторов.
// Уходит только название события. Голос, адрес страницы и тексты историй не отправляются.

const ENDPOINT = "https://storytell-randomizer.goatcounter.com/count";
const HOST = "tnyking-creator.github.io"; // на локальной копии ничего не считаем

const on = location.hostname === HOST && !navigator.globalPrivacyControl && navigator.doNotTrack !== "1";

export function count(name) {
  if (!on) return;
  const query = new URLSearchParams({ p: name, e: "true", ns: "true", rnd: Math.random().toString(36).slice(2, 7) });
  try { navigator.sendBeacon(`${ENDPOINT}?${query}`); } catch {}
}

const DAY = 86400000;

// Возвращается ли человек. Дата первого захода лежит только в его браузере, наружу идёт готовый ответ.
export function returning(first, last, today) {
  if (!first) return "Заход: новый человек";
  if (last === today) return null; // сегодня уже посчитан
  const days = Math.round((Date.parse(today) - Date.parse(first)) / DAY);
  return days >= 28 ? "Заход: вернулся через месяц" : days >= 7 ? "Заход: вернулся через неделю" : "Заход: вернулся в первую неделю";
}

export function countVisit() {
  if (!on) return;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const name = returning(localStorage.first, localStorage.last, today);
    localStorage.first ??= today;
    localStorage.last = today;
    if (name) count(name);
  } catch {} // хранилище запрещено: заход не считаем
}
