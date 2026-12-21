// Запись голоса средствами браузера. Звук остаётся в памяти страницы и никуда не отправляется.

// Сначала то, что откроется на любом телефоне и в Telegram
const TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

let rec = null;
let result = null; // обещание готовой записи

// Просит микрофон и начинает писать. Возвращает текст ошибки или пустую строку.
export async function begin() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return "Здесь запись не работает. Открой сайт в Safari или Chrome, а не внутри другого приложения.";
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    if (e.name === "NotFoundError") return "Микрофон не нашёлся. Подключи его или сними галочку записи.";
    if (e.name === "NotReadableError") return "Микрофон занят другим приложением. Закрой его и попробуй ещё раз.";
    return "Нет доступа к микрофону. Разреши его в настройках браузера или сними галочку записи.";
  }
  try {
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
    const chunks = [];
    let broken = false;
    const [track] = stream.getTracks();
    // Звонок или свёрнутый браузер глушат микрофон
    track.onmute = track.onended = () => { broken = true; };
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const type = () => (rec.mimeType || mimeType || "audio/mp4").split(";")[0];
    result = new Promise((done) => {
      rec.onstop = () => {
        track.onmute = track.onended = null;
        track.stop(); // гасим значок микрофона
        done(chunks.length ? { blob: new Blob(chunks, { type: type() }), broken } : null);
      };
    });
    const started = new Promise((ok, fail) => { rec.onstart = ok; rec.onerror = fail; });
    rec.start();
    await started; // часы пойдут вместе с записью, тогда отметки совпадут со звуком
    return "";
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    return "Запись не началась. Попробуй ещё раз или сними галочку записи.";
  }
}

export const pause = () => { if (rec?.state === "recording") rec.pause(); };
export const resume = () => { if (rec?.state === "paused") rec.resume(); };

export function stop() {
  if (rec && rec.state !== "inactive") rec.stop();
  return result;
}

const EXT = { "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg" };

export function toFile(blob, date) {
  const two = (n) => String(n).padStart(2, "0");
  const stamp = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate()), two(date.getHours()) + two(date.getMinutes())];
  return new File([blob], `rasskaz-${stamp.join("-")}.${EXT[blob.type] || "m4a"}`, { type: blob.type });
}
