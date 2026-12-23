/* Saqshy — офлайновое ядро правил + опциональное LLM-объяснение.
   Ядро детерминировано (видно почему), LLM только объясняет, никогда не меняет вердикт. */
"use strict";

/* ---------- справочники ---------- */

const OFFICIAL = ["kaspi.kz", "halykbank.kz", "bcs.kz", "fk.asia", "ofbank.kz",
  "egov.kz", "e-gov.kz", "gov.kz", "telecom.kz", "beeline.kz", "activ.kz",
  "youtu.be", "youtube.com", "google.com", "wikipedia.org", "github.com",
  "devpost.com", "ok.kz", "olx.kz", "krisha.kz", "sputniknews.kz", "pikabu.ru"];

const SHORTENERS = ["bit.ly", "tinyurl.com", "t.ly", "is.gd", "cutt.ly",
  "clck.ru", "vc.ru", "goo.su", "rb.gy", "shorturl.at", "s.id", "taplink.cc"];

const RISKY_TLD = [".xyz", ".top", ".icu", ".online", ".shop", ".click",
  ".live", ".buzz", ".rest", ".quest", ".loan", ".work", ".date", ".zip", ".mov"];

const BRANDS = ["kaspi", "halyk", "ofbank", "egov", "e-gov", "government", "police", "sbb", "bank"];

const HOMOGLYPH = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "к": "k", "т": "t", "в": "b" };

/* phrasebook: [regex, weight, RU текст, KZ текст] */
const RULES_MSG = [
  [/заблок|бұғаттал|card.{0,20}(frozen|blocked)/i, 20, "угроза блокировки карты/счёта", "карта бұғатталғаны туралы қорқыту"],
  [/перевед(и|ите|ылают)|аудар(?:ыңыз|ып)|send.{0,15}(money|usdt|coins)/i, 22, "просят перевести деньги", "ақша аудару сұралып тұр"],
  [/код.{0,25}(из|смс|продик|сообщени|назови)|продикт|sms.{0,15}code|кодты (айт|жаз)/i, 24, "просят назвать код из SMS (верификация — всегда секретна)", "SMS кодын айту сұралып тұр"],
  [/оплат(?:ить|ите|и)\S*.{0,30}(доставк|таможн|комисси|страхов|пожертв|за\s+(услугу|доступ))|оплати через/i, 18, "предоплата за «доставку/комиссию» — схема выманивания денег", "«жеткізу/комиссия» алдын ала төлеу — ақша шығару схемасы"],
  [/служб\S* безопасност|сотрудник (банка|полици|сиб)|(the )?security (service|department)|сібі|цифрлық құқық/i, 18, "представляются «службой безопасности»", "«қауіпсіздік қызметі» деп таныстыру"],
  [/срочно|тергей|24 сағат|в течение \d+ (минут|часов)|today only|не (говори|tell nobody)/i, 12, "искусственная срочность и секретность", "аспаптық асығыстық/құпиялық"],
  [/выиграл|розыгрыш|жеңімпоз|free (gift|prize)|win(n?)?er/i, 15, "обещание выигрыша/подарка", "жүлде уәдесі"],
  [/(доходност|гарантированн.{0,20}%|\d+\s?%\s*(в день|в месяц))/i, 20, "«гарантированная доходность» — схема разгона денег", "«кепілді табыс» — ақша айналдыру схемасы"],
  [/(инвест|invest|crash|пирамида|вложи|пополни|депозит)/i, 14, "инвестиционная приманка", "инвестициялық тұзақ"],
  [/получишь.{0,20}(утром|завтра|сегодня|обратно)|верну.{0,10}(утром|завтра)/i, 14, "обещание мгновенного возврата вложений", "салымды дереу қайтару уәдесі"],
  [/\b(\d{4}[ -]?){3}\d{4}\b/, 14, "полный номер карты в сообщении", "хабарламада карта нөмірі"],
  [/(cvv|cvv2|срок действия|обратную сторону)/i, 15, "просят CVV / данные оборота карты", "CVV сұралып тұр"],
  [/уважаем\w+ (клиент|уважаемый)|дорогой клиент|dear (customer|client)/i, 8, "обезличенное обращение «дорогой клиент»", "тұлғасыз жүгіну"],
  [/штраф|арест|протокол|жалобы|жалоба на|stolen funds/i, 12, "запугивание штрафом/арестом", "айыппұл/ұстау туралы қорқыту"],
  [/(перезвон|звоните (мне|сейчас)|call (me|back) now)/i, 6, "требуют немедленно позвонить", "бірден қоңырау шалу"],
];

const RULES_URL = [
  [/(^|\.)\d{1,3}(\.\d{1,3}){3}(:|\/|$)/, 18, "ссылка — голый IP-адрес, так не делают банки", "сілтеме IP-мекенжай, банктер солай істемейді"],
  [/^http:\/\//i, 10, "сайт без шифрования (http://)", "шифрлаусыз сайт (http://)"],
];

/* ---------- движок ---------- */

function extractUrls(text) {
  return text.match(/https?:\/\/\S+|www\.\S+|\b[\w-]+(\.[\w-]+){1,3}\/\S+/gi) || [];
}

function translitLike(host) { // казахский домен латиницей без ошибок? грубая проверка гомоглифов
  let hits = 0;
  for (const ch of host) if (HOMOGLYPH[ch]) hits++;
  return hits;
}

function analyzeText(text) {
  const flags = [];
  let score = 0;
  for (const [re, w, ru, kz] of RULES_MSG) {
    if (re.test(text)) { score += w; flags.push({ w, ru, kz, kind: "msg" }); }
  }
  const urls = extractUrls(text);
  for (let uRaw of urls) {
    const u = uRaw.toLowerCase().replace(/[).,;'"]+$/, "");
    let host = u.replace(/^https?:\/\//, "").split(/[\/?#]/)[0];
    if (!host.includes(".")) host = u; // голый домен в тексте
    const cleanHost = host.replace(/^www\./, "");
    if (OFFICIAL.some(o => cleanHost === o || cleanHost.endsWith("." + o))) {
      flags.push({ w: -15, ru: "ссылка ведёт на известный официальный домен — плюс к доверию", kz: "сілтеме ресми доменге апаруы — сенімділік артады", kind: "url" });
      continue;
    }
    if (SHORTENERS.includes(cleanHost)) { score += 14; flags.push({ w: 14, ru: "сокращатель ссылок — настоящий адрес скрыт", kz: "сілтеме қысқартқыш — нақты мекенжай жасырын", kind: "url" }); }
    if (RISKY_TLD.some(t => cleanHost.endsWith(t))) { score += 10; flags.push({ w: 10, ru: "дешёвая «мусорная» доменная зона " + cleanHost.slice(cleanHost.lastIndexOf(".")), kz: "арзан домен аймағы " + cleanHost.slice(cleanHost.lastIndexOf(".")), kind: "url" }); }
    for (const b of BRANDS) {
      if (cleanHost.includes(b) && !OFFICIAL.some(o => cleanHost === o || cleanHost.endsWith("." + o))) {
        score += 20; flags.push({ w: 20, ru: `подделка под бренд «${b}» (домен ${cleanHost})`, kz: `"${b}" брендіне ұқсас жалған домен (${cleanHost})`, kind: "url" });
        break;
      }
    }
    if (translitLike(cleanHost) >= 2) { score += 12; flags.push({ w: 12, ru: "кириллические символы, похожие на латиницу, в домене", kz: "доменде латынға ұқсас кирилл таңбалары", kind: "url" }); }
    const sub = cleanHost.split(".").length;
    if (sub >= 4) { score += 8; flags.push({ w: 8, ru: "переусложнённый домен (" + cleanHost + ")", kz: "күрделі домен (" + cleanHost + ")", kind: "url" }); }
    for (const [re, w, ru, kz] of RULES_URL) {
      if (re.test(u) || re.test(host)) { score += w; flags.push({ w, ru, kz, kind: "url" }); }
    }
  }
  score = Math.max(0, Math.min(100, score));
  return { score, flags, urls };
}

function band(score) {
  if (score >= 70) return { key: "crit", ru: "КРИТИЧЕСКИ ВЫСОКИЙ", kz: "ӨТЕ КАУІПТІ", color: "#e5484d", advice: [
    ["Не переводи деньги и не называй коды — банк так никогда не просит.", "Ақша аударма, код айтпа — банк ешқашан сұрамайды."],
    ["Положи трубку и перезвони в банк по номеру с официальной карты.", "Тұтдықта қоюды қой, картаның арт жағындағы нөмірмен қайта қоңырау шал."],
    ["Предупреди родственников, которым могли отправить то же сообщение.", "Осы хабарлама келген туыстарды ескерт."],
  ]};
  if (score >= 40) return { key: "high", ru: "ВЫСОКИЙ РИСК", kz: "ЖОҒАРЫ КАУІП", color: "#ff8800", advice: [
    ["Не переходи по ссылке и не отвечай в этом чате.", "Сілтемеге кірме, чатта жауап берме."],
    ["Проверь организацию на официальном сайте, введя адрес вручную.", "Ресми сайтты мекенжайды өзің жазып тексер."],
    ["Если спрашивают код/CVV — это точно мошенники.", "Код немесе CVV сұраса — 100% алаяқтар."],
  ]};
  if (score >= 25) return { key: "mid", ru: "ПОДОЗРИТЕЛЬНО", kz: "КҮДІКТІ", color: "#ffcc00", advice: [
    ["Признаки риска есть, но полной картины нет — уточни у отправителя официальным каналом.", "Қауіп белгілері бар — ресми арна арқылы нақта."],
    ["Не торопись: любое давление со временем — красный флаг.", "Асықпа: уақытпен қысым — қызыл жалаңша."],
  ]};
  return { key: "low", ru: "МАЛОРИСКОВАННО", kz: "КАУІПТІ ЕМЕС", color: "#46a758", advice: [
    ["Похоже на обычное сообщение — но бдительность не помешает.", "Кәдімгі хабарламаға ұқсайды — бірақ абай бол."],
    ["Если сомневаешься — перешли сюда ещё раз с контекстом.", "Күмәндансаң — мазмұнымен қоса қайта жібер."],
  ]};
}

/* ---------- UI ---------- */

let lang = "ru";
const $ = (s) => document.querySelector(s);
const EXAMPLES = [
  { ru: "SMS: «Ваша карта Kaspi заблокирована. Для разблокировки переведите 1200 ₸ и назовите код из SMS: http://kaspi-kz.com/unblk»", tag: "🔴 классика" },
  { ru: "«Здравствуйте! У нас розыгрыш призов, Вы выиграли iPhone, для получения перейдите по ссылке и оплатите доставку 990₸»", tag: "🔴 розыгрыш" },
  { ru: "«Привет, это Айдос с работы. Скинь фотки с корпоратива, если не трудно 🙂»", tag: "🟢 норм" },
  { ru: "«Доход 22% в месяц, гарантированно. Бот в телеграм: @kaznfi_invest, первые 1000₸ верну утром»", tag: "🔴 доходность" },
];

function t(ru, kz) { return lang === "ru" ? ru : kz; }

function renderChips() {
  const wrap = $("#chips"); wrap.innerHTML = "";
  for (const ex of EXAMPLES) {
    const b = document.createElement("button");
    b.className = "chip"; b.textContent = ex.tag + " ";
    const s = document.createElement("span"); s.textContent = ex.ru.length > 64 ? ex.ru.slice(0, 64) + "…" : ex.ru;
    b.appendChild(s);
    b.onclick = () => { $("#payload").value = ex.ru; run(); };
    wrap.appendChild(b);
  }
}

function applyStatic() {
  document.querySelectorAll("[data-ru]").forEach(el => { el.textContent = t(el.dataset.ru, el.dataset.kz || el.dataset.ru); });
  $("#langBtn").textContent = lang.toUpperCase();
  $("#payload").setAttribute("placeholder", lang === "ru"
    ? "Вставьте СМС, сообщение из WhatsApp/Telegram или ссылку…"
    : "SMS, WhatsApp/Telegram хабарламасын немесе сілтемені қойыңыз…");
}

async function run() {
  const text = $("#payload").value.trim();
  if (!text) return;
  const { score, flags } = analyzeText(text);
  const b = band(score);
  $("#result").classList.remove("hidden");
  $("#gaugeFill").style.width = score + "%";
  $("#gaugeFill").style.background = b.color;
  $("#riskLabel").textContent = t(b.ru, b.kz);
  $("#riskLabel").style.color = b.color;
  $("#scoreNum").textContent = score + " / 100";

  const rs = $("#reasons"); rs.innerHTML = "";
  const sorted = [...flags].sort((x, y) => y.w - x.w);
  if (!sorted.length) {
    const li = document.createElement("li");
    li.textContent = t("Явных признаков обмана не найдено.", "Анық алдау белгілері табылмады.");
    rs.appendChild(li);
  }
  for (const f of sorted.slice(0, 8)) {
    const li = document.createElement("li");
    li.innerHTML = `<b>${f.w > 0 ? "+" + f.w : f.w}</b> — ${t(f.ru, f.kz)}`;
    rs.appendChild(li);
  }
  const ad = $("#advice"); ad.innerHTML = "";
  for (const [r, k] of b.advice) { const li = document.createElement("li"); li.textContent = t(r, k); ad.appendChild(li); }

  const llmOn = $("#useLLM").checked;
  $("#llmBox").classList.add("hidden");
  if (llmOn) {
    $("#llmText").textContent = t("Думаю…", "Ойлануда…");
    $("#llmBox").classList.remove("hidden");
    try {
      const res = await fetch("/api/explain", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, score, lang }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      $("#llmText").textContent = data.explanation || t("Сервер вернул пусто.", "Сервер бос қайтарды.");
    } catch (e) {
      $("#llmText").textContent = t("LLM недоступен (ключ не настроен). Офлайн-вердикт выше — полный и самодостаточный.",
        "ЖИ қолжетімсіз. Жоғарыдағы офлайн үкім — толық.");
    }
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    applyStatic(); renderChips();
    $("#checkBtn").addEventListener("click", run);
    $("#payload").addEventListener("input", () => $("#result").classList.add("hidden"));
    $("#langBtn").addEventListener("click", () => { lang = lang === "ru" ? "kz" : "ru"; applyStatic(); renderChips(); const r = $("#result"); if (!r.classList.contains("hidden")) run(); });
  });
}

if (typeof module !== "undefined") { module.exports = { analyzeText, band }; }
