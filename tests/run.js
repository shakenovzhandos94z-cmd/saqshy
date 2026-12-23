/* node tests/run.js — офлайн-ядро Saqshy: детерминированные ожидания */
const { analyzeText, band } = require("../app.js");
let pass = 0, fail = 0;
const cases = [
  ["Ваша карта Kaspi заблокирована, переведите 1200 тенге и назовите код из SMS: http://kaspi-kz.com/unblk", "crit", "classic card-block + lookalike domain"],
  ["Поздравляем! Вы выиграли iPhone, оплатите доставку 990с и продиктуйте CVV 123, карта 4021 1234 5678 9012", "crit", "prize scam + cvv + PAN"],
  ["Доход 22% в месяц гарантированно, телеграм бот @kaznfi_invest, вложи 10000 и получишь утром", "high", "returns scheme"],
  ["Қартыңыз бұғатталды, кодты айтыңыз, аударыңыз", "high", "KZ-language scam"],
  ["Привет! Скинь фотки с корпоратива 🙂", "low", "normal message"],
  ["Расписание занятий: https://kaspi.kz/promo/event", "low", "official domain, benign"],
  ["Оплати через http://185.220.101.5/pay.html срочно, это служба безопасности", "crit", "IP url + http + SBB"],
];
for (const [text, wantBand, label] of cases) {
  const { score, flags } = analyzeText(text);
  const got = band(score).key;
  const ok = got === wantBand;
  console.log(`${ok ? "PASS" : "FAIL"}  [${score}] want=${wantBand} got=${got} — ${label}`);
  ok ? pass++ : fail++;
}
// структура: флагов много не бывает, скор в 0..100
const a = analyzeText(cases[0][0]);
if (a.score >= 0 && a.score <= 100 && a.flags.length > 0) { pass++; } else { fail++; console.log("FAIL score/flags sanity"); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
