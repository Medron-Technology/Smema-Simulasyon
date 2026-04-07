/**
 * Gerçekçi SMEMA simülasyon verisi üreteci
 *
 * 9 makinelik seri SMT hattı için 35 board'un geçişini simüle eder.
 * Üretilen veri smema_data_realistic.json dosyasına yazılır.
 *
 * Pin geçiş mantığı:
 * - Shared pin'ler (M1 exit + M2 entry gibi) doğal olarak çiftlenir:
 *   M1 exit: pin 0→1, ardından M2 entry: pin 1→0
 * - Non-shared pin'ler (M1 entry, M9 exit) explicit recovery gerektirir
 */

const fs = require("fs");
const path = require("path");

// ─── Gateway Konfigürasyonu ───
const GATEWAYS = [
  { id: "gw932", mac: "C4DEE2AA79A8" },
  { id: "gw933", mac: "3C8A1F563CA4" },
  { id: "gw934", mac: "3C8A1F173250" },
  { id: "gw935", mac: "3C8A1F17FBB8" },
  { id: "gw936", mac: "3C8A1F56856C" },
];

// Makine konfigürasyonu (hat sırasına göre)
const MACHINES = [
  {
    name: "M1",
    id: 1,
    entry: { gwIdx: 0, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 0, pin: "smema_in2", first: 0, last: 1 },
    cycleMean: 450,
    cycleStd: 20,
  },
  {
    name: "M2",
    id: 19,
    entry: { gwIdx: 0, pin: "smema_in2", first: 1, last: 0 },
    exit: { gwIdx: 1, pin: "smema_in5", first: 0, last: 1 },
    cycleMean: 460,
    cycleStd: 18,
  },
  {
    name: "M3",
    id: 12,
    entry: { gwIdx: 1, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 1, pin: "smema_in2", first: 0, last: 1 },
    cycleMean: 440,
    cycleStd: 22,
  },
  {
    name: "M4",
    id: 20,
    entry: { gwIdx: 1, pin: "smema_in2", first: 1, last: 0 },
    exit: { gwIdx: 2, pin: "smema_in5", first: 0, last: 1 },
    cycleMean: 465,
    cycleStd: 15,
  },
  {
    name: "M5",
    id: 16,
    entry: { gwIdx: 2, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 2, pin: "smema_in2", first: 0, last: 1 },
    cycleMean: 455,
    cycleStd: 25,
  },
  {
    name: "M6",
    id: 21,
    entry: { gwIdx: 2, pin: "smema_in2", first: 1, last: 0 },
    exit: { gwIdx: 3, pin: "smema_in5", first: 0, last: 1 },
    cycleMean: 445,
    cycleStd: 20,
  },
  {
    name: "M7",
    id: 17,
    entry: { gwIdx: 3, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 3, pin: "smema_in2", first: 0, last: 1 },
    cycleMean: 470,
    cycleStd: 18,
  },
  {
    name: "M8",
    id: 22,
    entry: { gwIdx: 3, pin: "smema_in2", first: 1, last: 0 },
    exit: { gwIdx: 4, pin: "smema_in5", first: 0, last: 1 },
    cycleMean: 455,
    cycleStd: 15,
  },
  {
    name: "M9",
    id: 18,
    entry: { gwIdx: 4, pin: "smema_in5", first: 1, last: 0 },
    exit: { gwIdx: 4, pin: "smema_in2", first: 0, last: 1 },
    cycleMean: 460,
    cycleStd: 20,
  },
];

const TOTAL_BOARDS = 35;
const RECOVERY_DELAY = 30; // saniye - non-shared pin recovery süresi
const TRANSFER_TIME_MIN = 5; // saniye
const TRANSFER_TIME_MAX = 15;

// Board 10, 22, 30'dan sonra idle gap
const IDLE_GAPS = [
  { afterBoard: 10, minSec: 15 * 60, maxSec: 20 * 60 },
  { afterBoard: 22, minSec: 18 * 60, maxSec: 25 * 60 },
  { afterBoard: 30, minSec: 12 * 60, maxSec: 18 * 60 },
];

// ─── Yardımcı Fonksiyonlar ───

function normalRandom(mean, std) {
  let u1, u2;
  do {
    u1 = Math.random();
  } while (u1 === 0);
  u2 = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return Math.max(mean * 0.6, mean + z * std);
}

function randBetween(min, max) {
  return min + Math.random() * (max - min);
}

// ─── Başlangıç Pin Durumları ───
// Shared pin'ler "first" (exit) değerinde başlar (0)
// Non-shared M1 entry pin: "first" (1)
// smema_in1 ve smema_in4 daima 0: "tüm pinler 1" filtresine takılmayı önler
// smema_in3 ve smema_in6 daima 1 (simülasyon override ediyor)
// smema_in2 ve smema_in5: makine entry/exit sinyalleri
function initGatewayStates() {
  return {
    [GATEWAYS[0].mac]: {
      smema_in1: 0,
      smema_in2: 0,
      smema_in3: 1,
      smema_in4: 0,
      smema_in5: 1,
      smema_in6: 1,
    },
    [GATEWAYS[1].mac]: {
      smema_in1: 0,
      smema_in2: 0,
      smema_in3: 1,
      smema_in4: 0,
      smema_in5: 0,
      smema_in6: 1,
    },
    [GATEWAYS[2].mac]: {
      smema_in1: 0,
      smema_in2: 0,
      smema_in3: 1,
      smema_in4: 0,
      smema_in5: 0,
      smema_in6: 1,
    },
    [GATEWAYS[3].mac]: {
      smema_in1: 0,
      smema_in2: 0,
      smema_in3: 1,
      smema_in4: 0,
      smema_in5: 0,
      smema_in6: 1,
    },
    [GATEWAYS[4].mac]: {
      smema_in1: 0,
      smema_in2: 0,
      smema_in3: 1,
      smema_in4: 0,
      smema_in5: 0,
      smema_in6: 1,
    },
  };
}

// ─── Timeline Hesaplama ───

function computeBoardTimeline() {
  // boardTimes[b][m] = { entryTime, exitTime } (ms cinsinden)
  const boardTimes = [];
  const startMs = Date.now() + 60000; // 1 dk sonra başla

  for (let b = 0; b < TOTAL_BOARDS; b++) {
    boardTimes[b] = [];

    for (let m = 0; m < MACHINES.length; m++) {
      const machine = MACHINES[m];
      const cycleMs = normalRandom(machine.cycleMean, machine.cycleStd) * 1000;
      const transferMs =
        randBetween(TRANSFER_TIME_MIN, TRANSFER_TIME_MAX) * 1000;

      let entryTime;

      if (m === 0) {
        if (b === 0) {
          entryTime = startMs;
        } else {
          // Önceki board M1'den çıktıktan sonra
          entryTime = boardTimes[b - 1][0].exitTime + transferMs;
          // Idle gap?
          for (const gap of IDLE_GAPS) {
            if (b === gap.afterBoard) {
              entryTime += randBetween(gap.minSec, gap.maxSec) * 1000;
            }
          }
        }
      } else {
        // Önceki makineden çıkış + transfer
        entryTime = boardTimes[b][m - 1].exitTime + transferMs;
        // Ayrıca bu makinede önceki board çıkmış olmalı
        if (b > 0) {
          const prevBoardExit =
            boardTimes[b - 1][m].exitTime +
            randBetween(TRANSFER_TIME_MIN, TRANSFER_TIME_MAX) * 1000;
          entryTime = Math.max(entryTime, prevBoardExit);
        }
      }

      boardTimes[b][m] = { entryTime, exitTime: entryTime + cycleMs };
    }
  }

  return boardTimes;
}

// ─── SMEMA Mesaj Üretimi ───

function generateMessages(boardTimes) {
  const gwStates = initGatewayStates();
  const events = []; // { timeMs, gwMac, pin, value, label }

  for (let b = 0; b < TOTAL_BOARDS; b++) {
    for (let m = 0; m < MACHINES.length; m++) {
      const machine = MACHINES[m];
      const { entryTime, exitTime } = boardTimes[b][m];
      const entryGwMac = GATEWAYS[machine.entry.gwIdx].mac;
      const exitGwMac = GATEWAYS[machine.exit.gwIdx].mac;

      // ── ENTRY trigger: pin → "last" ──
      events.push({
        timeMs: entryTime,
        gwMac: entryGwMac,
        pin: machine.entry.pin,
        value: machine.entry.last,
        label: `B${b + 1} ${machine.name} entry`,
      });

      // ── M1 entry recovery (non-shared): pin → "first" ──
      if (m === 0) {
        events.push({
          timeMs: entryTime + RECOVERY_DELAY * 1000,
          gwMac: entryGwMac,
          pin: machine.entry.pin,
          value: machine.entry.first,
          label: `B${b + 1} ${machine.name} entry-recovery`,
        });
      }

      // ── EXIT trigger: pin → "last" ──
      events.push({
        timeMs: exitTime,
        gwMac: exitGwMac,
        pin: machine.exit.pin,
        value: machine.exit.last,
        label: `B${b + 1} ${machine.name} exit`,
      });

      // ── M9 exit recovery (non-shared): pin → "first" ──
      if (m === MACHINES.length - 1) {
        events.push({
          timeMs: exitTime + RECOVERY_DELAY * 1000,
          gwMac: exitGwMac,
          pin: machine.exit.pin,
          value: machine.exit.first,
          label: `B${b + 1} ${machine.name} exit-recovery`,
        });
      }
    }
  }

  // Zamana göre sırala
  events.sort((a, b) => a.timeMs - b.timeMs);

  // Event'leri SMEMA mesajlarına çevir
  const messages = [];

  // Her gateway için init mesajı gönder (previous state oluşturma)
  // Bu mesajlar new_smt_analysis'te Redis'e yazılır ve ilk gerçek geçişin algılanmasını sağlar
  const initTimeMs = events.length > 0 ? events[0].timeMs - 10000 : Date.now();
  for (const gw of GATEWAYS) {
    const s = gwStates[gw.mac];
    messages.push({
      gm: gw.mac,
      smema_in1: 0,
      smema_in2: s.smema_in2,
      smema_in3: 1,
      smema_in4: 0,
      smema_in5: s.smema_in5,
      smema_in6: 1,
      machine_ready_signal: true,
      timestamp: new Date(initTimeMs).toISOString(),
    });
  }

  for (const evt of events) {
    const oldVal = gwStates[evt.gwMac][evt.pin];
    if (oldVal === evt.value) continue; // Değişiklik yok, skip

    gwStates[evt.gwMac][evt.pin] = evt.value;

    const s = gwStates[evt.gwMac];
    const msg = {
      gm: evt.gwMac,
      smema_in1: 0, // kullanılmıyor, sabit 0
      smema_in2: s.smema_in2,
      smema_in3: 1,
      smema_in4: 0, // kullanılmıyor, sabit 0
      smema_in5: s.smema_in5,
      smema_in6: 1,
      machine_ready_signal: true,
      timestamp: new Date(evt.timeMs).toISOString(),
    };

    // Tüm pinler 1 ise gönderme
    if (
      msg.smema_in1 === 1 &&
      msg.smema_in2 === 1 &&
      msg.smema_in3 === 1 &&
      msg.smema_in4 === 1 &&
      msg.smema_in5 === 1 &&
      msg.smema_in6 === 1
    )
      continue;

    messages.push(msg);
  }

  return messages;
}

// ─── Pin Geçişi Doğrulama ───

function verifyTransitions(messages) {
  console.log("\n🔍 Pin geçişi doğrulama (new_smt_analysis mantığıyla):");
  let allOk = true;

  for (const machine of MACHINES) {
    const entryGwMac = GATEWAYS[machine.entry.gwIdx].mac;
    const exitGwMac = GATEWAYS[machine.exit.gwIdx].mac;
    let entryCount = 0;
    let exitCount = 0;
    const prevByGw = {};

    for (const msg of messages) {
      const prev = prevByGw[msg.gm];
      if (prev) {
        // Entry: previous[pin] == first AND current[pin] == last
        if (
          msg.gm === entryGwMac &&
          prev[machine.entry.pin] === machine.entry.first &&
          msg[machine.entry.pin] === machine.entry.last
        ) {
          entryCount++;
        }
        // Exit: previous[pin] == first AND current[pin] == last
        if (
          msg.gm === exitGwMac &&
          prev[machine.exit.pin] === machine.exit.first &&
          msg[machine.exit.pin] === machine.exit.last
        ) {
          exitCount++;
        }
      }
      prevByGw[msg.gm] = { ...msg };
    }

    const ok = entryCount === TOTAL_BOARDS && exitCount === TOTAL_BOARDS;
    if (!ok) allOk = false;
    const status = ok ? "✅" : "❌";
    console.log(
      `   ${status} ${machine.name} (id:${machine.id}): entered=${entryCount}, exited=${exitCount} (expected ${TOTAL_BOARDS})`,
    );
  }

  return allOk;
}

// ─── Beklenen OEE ───

function printExpectedOEE(boardTimes) {
  const firstEntry = boardTimes[0][0].entryTime;
  const lastExit = boardTimes[TOTAL_BOARDS - 1][MACHINES.length - 1].exitTime;
  const pptMs = lastExit - firstEntry;

  console.log("\n📊 Beklenen OEE Metrikleri:");
  console.log(
    `   PPT (toplam üretim süresi): ${(pptMs / 60000).toFixed(1)} dakika`,
  );
  console.log("─".repeat(110));
  console.log(
    "Makine     | Runtime(dk) | PPT(dk) | Avail   | ICT(sn) | AvgCycle(sn) | Perf    | Quality | OEE",
  );
  console.log("─".repeat(110));

  for (let m = 0; m < MACHINES.length; m++) {
    const machine = MACHINES[m];
    const exits = [];

    // Runtime: operating time mantığı (gap > 60sn ise ayrı period)
    let runtimeMs = 0;
    let opStart = boardTimes[0][m].entryTime;

    for (let b = 0; b < TOTAL_BOARDS; b++) {
      exits.push(boardTimes[b][m].exitTime);
      if (b > 0) {
        const gap = boardTimes[b][m].entryTime - boardTimes[b - 1][m].exitTime;
        if (gap > 60000) {
          runtimeMs += boardTimes[b - 1][m].exitTime - opStart;
          opStart = boardTimes[b][m].entryTime;
        }
      }
    }
    runtimeMs += boardTimes[TOTAL_BOARDS - 1][m].exitTime - opStart;

    // Cycle diffs
    const diffs = [];
    for (let i = 1; i < exits.length; i++) {
      diffs.push(exits[i] - exits[i - 1]);
    }
    diffs.sort((a, b) => a - b);

    const q1Idx = Math.floor(diffs.length * 0.25);
    const idealCycleMs = diffs[q1Idx];
    const avgCycleMs = diffs.reduce((a, b) => a + b, 0) / diffs.length;

    const avail = runtimeMs / pptMs;
    const perf = (idealCycleMs * TOTAL_BOARDS) / runtimeMs;
    const qual = 1.0;
    const oee = avail * perf * qual;

    const pad = (s, n) => s.padEnd(n);
    console.log(
      `${pad(machine.name + " (id:" + machine.id + ")", 11)}| ` +
        `${pad((runtimeMs / 60000).toFixed(1), 12)}| ` +
        `${pad((pptMs / 60000).toFixed(1), 8)}| ` +
        `${pad((avail * 100).toFixed(1) + "%", 8)}| ` +
        `${pad((idealCycleMs / 1000).toFixed(0), 8)}| ` +
        `${pad((avgCycleMs / 1000).toFixed(0), 13)}| ` +
        `${pad((perf * 100).toFixed(1) + "%", 8)}| ` +
        `${pad((qual * 100).toFixed(0) + "%", 8)}| ` +
        `${(oee * 100).toFixed(1)}%`,
    );
  }
  console.log("─".repeat(110));
}

// ─── Ana ───

function main() {
  console.log("🚀 Gerçekçi SMEMA simülasyon verisi üretiliyor...");
  console.log(
    `📋 ${TOTAL_BOARDS} board, ${MACHINES.length} makine, ${GATEWAYS.length} gateway\n`,
  );

  const boardTimes = computeBoardTimeline();
  const messages = generateMessages(boardTimes);

  console.log(`✅ ${messages.length} mesaj üretildi`);

  // Gateway dağılımı
  const gwCounts = {};
  for (const msg of messages) gwCounts[msg.gm] = (gwCounts[msg.gm] || 0) + 1;
  console.log("\n📡 Gateway dağılımı:");
  for (const [gw, count] of Object.entries(gwCounts))
    console.log(`   ${gw}: ${count} mesaj`);

  // Zaman aralığı
  const first = new Date(messages[0].timestamp);
  const last = new Date(messages[messages.length - 1].timestamp);
  console.log(
    `\n⏱️  ${first.toISOString()} → ${last.toISOString()} (${((last - first) / 60000).toFixed(1)} dk)`,
  );

  // Doğrulama
  const ok = verifyTransitions(messages);

  // Beklenen OEE
  printExpectedOEE(boardTimes);

  if (!ok) {
    console.log("\n⚠️  UYARI: Bazı makinelerde entry/exit sayıları uyuşmuyor!");
  }

  // Kaydet
  const outPath = path.join(__dirname, "smema_data_realistic.json");
  fs.writeFileSync(outPath, JSON.stringify(messages, null, 2), "utf-8");
  console.log(`\n💾 ${outPath}`);
  console.log(
    `   ${(fs.statSync(outPath).size / 1024).toFixed(1)} KB, ${messages.length} mesaj`,
  );
}

main();
