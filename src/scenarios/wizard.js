/**
 * Interactive scenario builder.
 *
 * Walks the user through scenario parameters and event configuration via
 * stdin prompts (Node built-in `readline`, no extra deps). On completion:
 *   1. Saves the result as configs/<name>.js (a real, requirable JS module)
 *   2. Optionally runs the scenario via runner.executeScenario()
 *
 * UX notes:
 * - All user-facing strings are in Turkish.
 * - Each prompt is preceded by a 💡 hint line explaining what the field
 *   means in 1-2 sentences. Field names (totalBoards, etc.) stay in English
 *   so they match the saved config file's JSON keys.
 * - Yes/no prompts accept e/h, evet/hayır, y/n, yes/no.
 * - Section headers show progress (1/5, 2/5, ...).
 *
 * Usage:
 *   node src/scenarios/wizard.js
 *   npm run scenario:new
 */
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const { executeScenario } = require("./runner");
const { serializeConfig } = require("./configSerializer");
const lineDef = require("./configs/_line");

const CONFIGS_DIR = path.join(__dirname, "configs");
const MACHINES = lineDef.machines;
const MACHINE_NAMES = MACHINES.map((m) => m.name);
const TOTAL_SECTIONS = 5;

// ─── readline ───

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const ask = (q) =>
  new Promise((resolve) => {
    rl.question(q, (answer) => resolve(answer.trim()));
  });

// ─── UI helpers ───

/** Print a 💡 hint line above the next prompt. Multi-line via \n. */
function hint(text) {
  for (const line of text.split("\n")) {
    console.log("  💡 " + line);
  }
}

/** Print a section header with progress (e.g. "── 2/5 — Çalıştırma ──") */
function section(num, title, intro) {
  console.log(`\n── ${num}/${TOTAL_SECTIONS} — ${title} ──`);
  if (intro) console.log(`  ${intro}`);
  console.log("");
}

// ─── Prompt primitives ───

/** Prompt with optional default. Returns the answer or the default. */
async function prompt(label, defaultValue) {
  const def = defaultValue !== undefined && defaultValue !== "" ? ` [${defaultValue}]` : "";
  const answer = await ask(`  ${label}${def}: `);
  if (answer === "") return defaultValue;
  return answer;
}

async function promptNumber(label, defaultValue, { min, max } = {}) {
  while (true) {
    const raw = await prompt(label, defaultValue);
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      console.log(`    ⚠ "${raw}" sayı değil, tekrar dene.`);
      continue;
    }
    if (min != null && n < min) {
      console.log(`    ⚠ değer ${min}'dan küçük olamaz.`);
      continue;
    }
    if (max != null && n > max) {
      console.log(`    ⚠ değer ${max}'dan büyük olamaz.`);
      continue;
    }
    return n;
  }
}

async function promptYesNo(label, defaultValue = true) {
  const def = defaultValue ? "e" : "h";
  const raw = (await prompt(`${label} (e/h)`, def)).toLowerCase();
  return raw === "e" || raw === "evet" || raw === "y" || raw === "yes";
}

async function promptChoice(label, choices, defaultValue) {
  while (true) {
    const raw = await prompt(`${label} (${choices.join("/")})`, defaultValue);
    if (choices.includes(raw)) return raw;
    console.log(`    ⚠ şu seçeneklerden biri olmalı: ${choices.join(", ")}`);
  }
}

async function promptMachine(label = "machine", defaultValue) {
  while (true) {
    const raw = await prompt(`${label} (${MACHINE_NAMES.join("/")})`, defaultValue);
    if (MACHINE_NAMES.includes(raw)) return raw;
    console.log(`    ⚠ geçerli makine: ${MACHINE_NAMES.join(", ")}`);
  }
}

async function promptIntList(label) {
  while (true) {
    const raw = await ask(`  ${label}: `);
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      console.log("    ⚠ en az bir sayı gir.");
      continue;
    }
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n < 1)) {
      console.log("    ⚠ tüm değerler pozitif tam sayı olmalı.");
      continue;
    }
    return nums;
  }
}

// ─── Event sub-prompts ───

/**
 * Build a single event by asking the user for its fields. Returns the event
 * config object that will be pushed into config.events[].
 */
async function buildEvent(eventType, totalBoards) {
  switch (eventType) {
    case "idleGap": {
      hint("Hangi board'dan SONRA hat boş kalsın? (1-tabanlı)");
      const afterBoard = await promptNumber("afterBoard", 10, { min: 1, max: totalBoards });

      hint("Boş kalma süresinin alt sınırı (saniye). Engine bu aralıktan rastgele\nbir süre seçer.");
      const minSec = await promptNumber("minSec", 600, { min: 1 });

      hint("Boş kalma süresinin üst sınırı (saniye).");
      const maxSec = await promptNumber("maxSec", 1200, { min: minSec });

      hint("Bu boşluğun nedeni (sadece etiket, raporda görünür).");
      const reason = await prompt("reason", "break");
      return { type: "idleGap", afterBoard, minSec, maxSec, reason };
    }

    case "bottleneck": {
      hint("Hangi makine yavaşlasın?");
      const machine = await promptMachine();

      hint("Yeni cycle ortalaması (saniye). Baseline ~455 sn, 700 = ~%50 yavaş.");
      const cycleMeanOverride = await promptNumber("cycleMeanOverride (sec)", 700, { min: 1 });

      hint("Yeni standart sapma (saniye). Boş bırak = makinenin default'u korunur.");
      const stdRaw = await prompt("cycleStdOverride (sec, boş = default)", "");
      const cycleStdOverride = stdRaw === "" ? undefined : Number(stdRaw);

      hint("Yavaşlama hangi board'da başlasın? (1-tabanlı)");
      const fromBoard = await promptNumber("fromBoard", 1, { min: 1, max: totalBoards });

      hint("Yavaşlama hangi board'a kadar sürsün? (dahil)");
      const toBoard = await promptNumber("toBoard", totalBoards, { min: fromBoard, max: totalBoards });

      const evt = { type: "bottleneck", machine, cycleMeanOverride, fromBoard, toBoard };
      if (cycleStdOverride !== undefined && Number.isFinite(cycleStdOverride)) {
        evt.cycleStdOverride = cycleStdOverride;
      }
      return evt;
    }

    case "breakdown": {
      hint("Hangi makine arızalansın?");
      const machine = await promptMachine();

      hint("Hangi board'da arızalansın? (1-tabanlı)");
      const atBoard = await promptNumber("atBoard", Math.floor(totalBoards / 2), { min: 1, max: totalBoards });

      hint("Arıza süresi (saniye). 600 = 10 dakika.");
      const durationSec = await promptNumber("durationSec", 600, { min: 1 });

      return { type: "breakdown", machine, atBoard, durationSec, mode: "freeze" };
    }

    case "shiftChange": {
      hint("Vardiya değişimi hangi board'da olsun? (1-tabanlı, tüm hat duraklar)");
      const atBoard = await promptNumber("atBoard", Math.floor(totalBoards / 2), { min: 1, max: totalBoards });

      hint("Vardiya değişimi süresi (dakika).");
      const durationMin = await promptNumber("durationMin", 15, { min: 1 });

      hint("Bu duraksamanın nedeni (etiket).");
      const reason = await prompt("reason", "vardiya değişimi");
      return { type: "shiftChange", atBoard, durationMin, reason };
    }

    case "errorInject": {
      hint("Hangi makinede hata olsun?");
      const machine = await promptMachine();

      hint("Hangi board'larda hata olsun? Virgülle ayır (örn: 5,12,20)");
      const atBoards = await promptIntList("atBoards");
      if (atBoards.some((b) => b > totalBoards)) {
        console.log(`    ⚠ bazı board'lar totalBoards=${totalBoards}'ı aşıyor — runtime'da skip edilebilir.`);
      }

      hint("Hata pin'i kaç saniye 0'da kalsın? Bu süre sonunda pin tekrar 1'e\nçekilir. Default 5 sn yeterli.");
      const recoverySec = await promptNumber("recoverySec", 5, { min: 1 });

      return { type: "errorInject", machine, atBoards, recoverySec };
    }

    default:
      throw new Error(`Bilinmeyen olay tipi: ${eventType}`);
  }
}

// ─── Main ───

async function main() {
  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║           SMEMA Senaryo Sihirbazı                        ║");
  console.log("╚══════════════════════════════════════════════════════════╝");
  console.log("\n  Bu sihirbaz seni adım adım yeni bir senaryo oluştururken yönlendirir.");
  console.log("  • Boş bırakıp Enter'a basarsan köşeli parantezdeki [varsayılan] kullanılır.");
  console.log("  • İptal etmek için Ctrl+C bas.");
  console.log("  • 💡 işaretli satırlar her alanın ne işe yaradığını anlatır.");

  // ─── 1/5 — Identity ───
  section(1, "Kimlik", "Senaryona bir isim ve kısa açıklama ver.");

  let name;
  while (true) {
    hint("Senaryonun adı. Dosya 'configs/<ad>.js' olarak kaydedilir.\nSadece harf, rakam ve tire kullan. Boşluk ve Türkçe karakter olmaz.\nÖrnek: demo-2026, m5-test, kalite-kontrol");
    name = await prompt("name", "my-scenario");
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(name)) {
      console.log("    ⚠ ad yalnızca harf, rakam ve tire içerebilir; tire/altçizgi ile başlayamaz.");
      continue;
    }
    if (name.startsWith("_")) {
      console.log("    ⚠ ad alt çizgi ile başlayamaz (rezerve isim).");
      continue;
    }
    const targetPath = path.join(CONFIGS_DIR, `${name}.js`);
    if (fs.existsSync(targetPath)) {
      const overwrite = await promptYesNo(`    "${name}.js" zaten var. Üzerine yazılsın mı?`, false);
      if (!overwrite) continue;
    }
    break;
  }

  hint("Kısa açıklama. Sadece raporda görünür, davranışı etkilemez.");
  const description = await prompt("description", "");

  // ─── 2/5 — Run parameters ───
  section(2, "Çalıştırma Parametreleri", "Senaryonun fiziksel boyutu: kaç board, ne hızda transfer, vs.");

  hint("Kaç PCB üretilsin? Hızlı test için 5, normal vardiya için 30-50,\nuzun gün için 100+.");
  const totalBoards = await promptNumber("totalBoards", 35, { min: 1 });

  hint("İlk board kaç saniye sonra hatta girsin? Default 60 = dashboard'u\naçmaya zaman bırakır. Demo için hızlı başlasın istersen 5-10 yaz.");
  const startOffsetSec = await promptNumber("startOffsetSec", 60, { min: 0 });

  hint("İki makine arası en hızlı transfer süresi (saniye). 5-15 normal hat.");
  const transferTimeMin = await promptNumber("transferTimeMin", 5, { min: 0 });

  hint("İki makine arası en yavaş transfer süresi (saniye).");
  const transferTimeMax = await promptNumber("transferTimeMax", 15, { min: transferTimeMin });

  hint("M1 ve M9 sensör reset süresi. Default 30 yeterli — değiştirme.");
  const recoveryDelaySec = await promptNumber("recoveryDelaySec", 30, { min: 1 });

  hint("Rastgele sayı üreteci tohumu. Boş = her run farklı sonuç,\nbir sayı (örn: 42) = her run aynı sonuç (demo için).");
  const seedRaw = await prompt("seed (boş = unseeded)", "");
  const seed = seedRaw === "" ? null : Number(seedRaw);

  // ─── 3/5 — Output ───
  section(3, "Yayın Modu", "Mesajların MQTT'ye nasıl gönderileceği.");

  hint("batch       → 1 sn aralıkla pat pat (en hızlı, ~12 dk)\nrealtime    → gerçek hat hızı (yavaş, ~6 saat)\naccelerated → realtime'ın hızlandırılmış hali (orta)");
  const mode = await promptChoice("mode", ["batch", "realtime", "accelerated"], "batch");

  let speedMultiplier = 1;
  if (mode === "accelerated") {
    hint("Hızlandırma çarpanı. 60 = 1 saatlik veri 1 dakikada akar.\n10-60 önerilen aralık, 100+ artifact riski.");
    speedMultiplier = await promptNumber("speedMultiplier", 10, { min: 1 });
  }

  let batchDelayMs = 1000;
  if (mode === "batch") {
    hint("Batch modda mesajlar arası bekleme (milisaniye).\n1000=1sn, 100=hızlı, 0=mümkün olduğunca hızlı.");
    batchDelayMs = await promptNumber("batchDelayMs", 1000, { min: 0 });
  }

  // ─── 4/5 — MQTT ───
  section(4, "MQTT Ayarları", "Mesajların hangi topic'e gideceği.");

  hint("MQTT topic ön eki. Default 'smema' — değiştirme, IoTrack bunu dinliyor.");
  const topicPrefix = await prompt("topicPrefix", "smema");

  hint("e = TEST topic'e yayın (smema/gateway/packet/test) — güvenli\nh = CANLI topic'e yayın — DİKKAT, production verisini etkiler!");
  const testMode = await promptYesNo("testMode", true);

  // ─── 5/5 — Events ───
  section(
    5,
    "Olaylar (Opsiyonel)",
    "Senaryoya olay ekleyebilirsin. Her olay senaryoda bir durumu simüle eder.\n  Olay yoksa baseline (normal) akış olur."
  );

  const events = [];
  const eventTypeMenu = [
    ["idleGap",     "Hat belirli bir board'dan sonra boş kalsın (mola, ürün geçişi)"],
    ["bottleneck",  "Bir makine kasten yavaşlasın (kapasite testi, darboğaz)"],
    ["breakdown",   "Bir makine bir süre arızalansın (plansız duruş)"],
    ["shiftChange", "Tüm hat duraksın (vardiya değişimi, planlı duruş)"],
    ["errorInject", "Belirli board'larda BOARD_FAILED hatası tetiklensin"],
  ];

  while (true) {
    const isFirst = events.length === 0;
    const addMore = await promptYesNo(
      isFirst ? "Olay eklemek ister misin?" : "Başka olay eklemek ister misin?",
      isFirst
    );
    if (!addMore) break;

    console.log(`\n  ── Olay #${events.length + 1} ──`);
    console.log("  Olay tipleri:");
    for (const [t, desc] of eventTypeMenu) {
      console.log(`    ${t.padEnd(12)}— ${desc}`);
    }
    console.log("");
    hint("Yukarıdaki listeden bir tip seç.");
    const eventType = await promptChoice(
      "type",
      eventTypeMenu.map(([t]) => t),
      "errorInject"
    );

    try {
      const evt = await buildEvent(eventType, totalBoards);
      events.push(evt);
      console.log(`    ✓ ${eventType} eklendi (toplam: ${events.length})`);
    } catch (err) {
      console.log(`    ⚠ olay eklenemedi: ${err.message}`);
    }
  }

  // ─── Build config object ───
  const config = {
    name,
    description,
    run: {
      totalBoards,
      startOffsetSec,
      transferTimeMin,
      transferTimeMax,
      recoveryDelaySec,
      seed,
    },
    output: {
      mode,
      speedMultiplier,
      batchDelayMs,
    },
    mqtt: {
      topicPrefix,
      testMode,
      publish: true,
    },
    noise: {
      cycleJitterFactor: 1.0,
      transferJitterFactor: 1.0,
    },
    events,
  };

  // ─── Summary ───
  console.log("\n── Özet ──");
  console.log(`  Ad:           ${name}`);
  if (description) console.log(`  Açıklama:     ${description}`);
  console.log(`  Board sayısı: ${totalBoards}`);
  console.log(`  Yayın modu:   ${mode}${mode === "accelerated" ? " ×" + speedMultiplier : ""}`);
  console.log(`  Test modu:    ${testMode ? "AÇIK (smema/gateway/packet/test)" : "KAPALI (smema/gateway/packet)"}`);
  console.log(`  Seed:         ${seed ?? "(unseeded — her run farklı)"}`);
  console.log(`  Olay sayısı:  ${events.length}`);
  for (let i = 0; i < events.length; i++) {
    console.log(`    ${i + 1}. ${events[i].type} — ${JSON.stringify(events[i]).slice(0, 100)}`);
  }
  console.log("");

  // ─── Save ───
  hint(`Bu senaryo "configs/${name}.js" olarak kaydedilecek.`);
  const confirm = await promptYesNo("Kaydedilsin mi?", true);
  if (!confirm) {
    console.log("\n  İptal edildi, hiçbir şey kaydedilmedi.");
    rl.close();
    return;
  }

  const targetPath = path.join(CONFIGS_DIR, `${name}.js`);
  fs.writeFileSync(targetPath, serializeConfig(config), "utf-8");
  console.log(`\n  💾 Kaydedildi: ${targetPath}`);

  // ─── Optional run ───
  hint("Hayır dersen daha sonra şu komutla çalıştırırsın:\n   node src/scenarios/runner.js -s " + name);
  const runNow = await promptYesNo("Şimdi çalıştır?", true);
  if (!runNow) {
    rl.close();
    return;
  }

  hint("Dry-run AÇIK = MQTT'ye yayın YAPMAZ, sadece üretir + raporlar (güvenli)\nDry-run KAPALI = MQTT'ye gerçekten yayınlar (testMode AÇIK ise /test topiğine)");
  const dryRun = await promptYesNo("Dry-run modunda mı çalışsın?", true);
  rl.close();

  // Re-require freshly written config (bust require cache in case of overwrite)
  delete require.cache[require.resolve(targetPath)];
  const loadedConfig = require(targetPath);

  console.log("");
  await executeScenario(loadedConfig, { dryRun });
}

main().catch((err) => {
  console.error("❌ Sihirbaz hata verdi:", err);
  rl.close();
  process.exit(1);
});
