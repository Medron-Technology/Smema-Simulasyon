# SMEMA Simülasyon

Parametrik SMT (Surface-Mount Technology) hattı SMEMA trafiği üreteci. IoTrack
`new_smt_analysis` consumer'ı için MQTT üzerinden gerçekçi gateway mesajları
yayınlar — demo, MES/OEE testi ve regresyon doğrulama için.

Üç entry point sunar:

- **`runner.js`** — config dosyalarından parametrik senaryo üretimi + MQTT publish (CLI)
- **`server.js`** — REST HTTP API (frontend / başka iç araçlar için, [HTTP Server](#http-server) bölümüne bak)
- **`app.js`** — legacy JSON playback (`smema_data.json` veya MongoDB raw logs)

---

## İçindekiler

1. [Hızlı başlangıç](#hızlı-başlangıç)
2. [Mimari özet](#mimari-özet)
3. [Senaryo motoru kullanımı](#senaryo-motoru-kullanımı)
   - [Var olan senaryoyu çalıştırma](#var-olan-senaryoyu-çalıştırma)
   - [Wizard ile yeni senaryo (interactive)](#wizard-ile-yeni-senaryo-interactive)
   - [Config dosyası elle yazma](#config-dosyası-elle-yazma)
   - [Programatik kullanım](#programatik-kullanım)
4. [Output modları](#output-modları)
5. [Event handler kataloğu](#event-handler-kataloğu)
6. [Hat topolojisi (`_line.js`)](#hat-topolojisi-_linejs)
7. [Reporter (rapor altyapısı)](#reporter-rapor-altyapısı)
8. [Mevcut senaryolar](#mevcut-senaryolar)
9. [Legacy playback (`app.js`)](#legacy-playback-appjs)
10. [HTTP Server](#http-server)
11. [Proje yapısı](#proje-yapısı)
12. [Terimler sözlüğü (Türkçe)](#terimler-sözlüğü-türkçe)
13. [Sorun giderme](#sorun-giderme)

---

## Hızlı başlangıç

```bash
# 1. Bağımlılıkları yükle
npm install

# 2. (Opsiyonel) .env oluştur — varsayılanlar için aşağıdaki Environment bölümüne bak

# 3. Mevcut bir senaryoyu dry-run et (MQTT'ye yayın yapmaz, sadece üretip raporlar)
npm run scenario:dry

# 4. Wizard ile yeni senaryo oluştur
npm run scenario:new

# 5. Belirli bir senaryoyu canlı yayınla
node src/scenarios/runner.js -s normal
```

### Environment

`.env` dosyası opsiyoneldir; tüm değerlerin makul defaultları var.

```env
# MongoDB (sadece app.js DATA_SOURCE=mongodb için gerekli)
DATABASE_MONGO_URL=mongodb://admin:admin@192.168.6.31:27017/iotrack?authSource=admin
DB_NAME=iotrack

# Legacy app.js davranışı
DATA_SOURCE=json                                     # json | mongodb
JSON_FILE_PATH=src/scenarios/smema_data_realistic.json
TEST_MODE=true                                       # true → smema/gateway/packet/test topiğine yayın
```

> **Not:** MQTT broker bilgileri `src/mqtt/MQTTClient.js` içinde hardcoded
> (`134.122.68.112:1883`, admin/admin). Değiştirmek isterseniz orayı düzenleyin.

---

## Mimari özet

```
┌────────────────┐    ┌─────────────────┐    ┌──────────────────┐
│  configs/*.js  │───▶│  ScenarioEngine │───▶│ ScenarioPublisher│
│  (DSL)         │    │  (generate +    │    │ (batch/realtime/ │
│                │    │   verify + OEE) │    │  accelerated)    │
└────────────────┘    └────────┬────────┘    └────────┬─────────┘
                               │                      │
                               ▼                      ▼
                       ┌──────────────┐      ┌─────────────────┐
                       │  Reporter    │      │  MQTTClient     │
                       │ (metrics)    │      │ (smema/gateway/ │
                       └──────────────┘      │  packet[/test]) │
                                             └─────────────────┘
```

### İki fazlı üretim

`ScenarioEngine.generate()` iki aşamada çalışır:

1. **Timeline phase** — `Timeline` board×machine zamanlamasını hesaplar.
   `idleGap`, `bottleneck`, `breakdown`, `shiftChange` handler'ları bu fazda
   `Timeline`'ı mutate eder (`overrideCycle`, `insertGap`, `delayBoardEntry`,
   `globalPause`).

2. **Events phase** — `MessageBuilder` timeline'dan pin event'leri çıkarır
   (entry/exit/recovery), `errorInject` (ve gelecek `sensorStuck` vb.)
   handler'ları bu event akışına müdahale eder, sonra `MessageBuilder` final
   SMEMA mesajlarını üretir.

Bu ayrım sayesinde **timing** event'leri ile **sinyal** event'leri çakışmaz.

### Wire format (consumer ile uyumluluk)

Her mesaj şu alanları içerir:

```json
{
  "gm": "C4DEE2AA79A8",
  "smema_in1": 0,
  "smema_in2": 0,
  "smema_in3": 1,
  "smema_in4": 0,
  "smema_in5": 1,
  "smema_in6": 1,
  "machine_ready_signal": true,
  "timestamp": "2026-04-08T10:30:00.000Z"
}
```

Sabit invariant'lar:

- `smema_in1` ve `smema_in4` daima `0`
- `smema_in3` ve `smema_in6` **active-low error pinleri**: normalde `1`,
  `0`'a düştüğünde IoTrack `BOARD_FAILED` event'i kaydeder
- `smema_in2` ve `smema_in5`: makine entry/exit sinyalleri
- Her gateway için 1 init mesajı (ilk gerçek event'ten 10 sn önce, Redis'i prime eder)
- Tüm pin'leri 1 olan mesajlar atlanır (defensive filter)
- M1 entry ve M9 exit pinleri non-shared olduğu için explicit recovery (+30 sn) emit edilir

---

## Senaryo motoru kullanımı

### Var olan senaryoyu çalıştırma

```bash
# Default (normal scenario, batch mode, MQTT publish)
node src/scenarios/runner.js

# Specific scenario, dry-run
node src/scenarios/runner.js -s bottleneck-m5 --dry-run

# Mode override + JSON dump
node src/scenarios/runner.js -s breakdown-m3 --mode accelerated --speed 30 --out ./preview.json --report ./report.json
```

#### CLI bayrakları

| Flag | Kısa | Açıklama |
|---|---|---|
| `--scenario <name>` | `-s` | `configs/<name>.js` yükler. Default: `normal` |
| `--mode <m>` | `-m` | Output mode override: `batch` / `realtime` / `accelerated` |
| `--speed <n>` | | Accelerated mode'a zorlar, çarpan `n` |
| `--dry-run` | | Üret + verify + raporla; **MQTT'ye yayın yapma** |
| `--out <path>` | `-o` | Üretilen mesajları JSON dosyasına yaz |
| `--report <path>` | | Yapılandırılmış raporu JSON dosyasına yaz |
| `--force` | | Verifier başarısız olsa bile yayın yap |
| `--help` | `-h` | Yardım ekranı |

#### npm shortcut'ları

```bash
npm run scenario              # = node src/scenarios/runner.js
npm run scenario:normal       # = ... -s normal
npm run scenario:dry          # = ... --dry-run
npm run scenario:new          # = node src/scenarios/wizard.js
```

### Wizard ile yeni senaryo (interactive)

`npm run scenario:new` çalıştırınca terminal sana adım adım sorular sorar.
**Boş bırakıp Enter** demek = `[default]` değer kullanılır.

```bash
$ npm run scenario:new

╔══════════════════════════════════════════════════╗
║       SMEMA Scenario Wizard                      ║
╚══════════════════════════════════════════════════╝

Press Enter to accept the [default] for any field.

── Identity ──
  Scenario name (file: configs/<name>.js) [my-scenario]: demo-2026-04
  Description []: Müşteri demosu

── Run parameters ──
  totalBoards [35]: 50
  startOffsetSec [60]:
  transferTimeMin (sec) [5]:
  transferTimeMax (sec) [15]:
  recoveryDelaySec [30]:
  seed (blank = unseeded) []: 1234

── Output ──
  mode (batch/realtime/accelerated) [batch]: accelerated
  speedMultiplier [10]: 60
  batchDelayMs [1000]:

── MQTT ──
  topicPrefix [smema]:
  testMode (publishes to /test topic) [y]:

── Events (optional) ──
Available types: idleGap, bottleneck, breakdown, shiftChange, errorInject
  Add an event? [y]: y
    type [errorInject]: bottleneck
    machine: M5
    cycleMeanOverride (sec) [700]:
    cycleStdOverride (sec, blank=keep default) []:
    fromBoard [1]:
    toBoard [50]:
    ✓ added bottleneck (1 total)
  Add another event? [y]: y
    type [errorInject]: errorInject
    machine: M3
    atBoards (comma-separated, e.g. 5,12,20): 5,12,20,30
    recoverySec [5]:
    ✓ added errorInject (2 total)
  Add another event? [y]: n

── Summary ──
  Name:        demo-2026-04
  Boards:      50
  Mode:        accelerated ×60
  Test mode:   ON
  Seed:        1234
  Events:      2
    - bottleneck: ...
    - errorInject: ...

Save this scenario? [y]: y
💾 Saved: src/scenarios/configs/demo-2026-04.js

Run now? [y]: y
Dry-run (skip MQTT publish)? [y]: y
[full report prints]
```

#### Wizard ipuçları

- **Boş + Enter** → default değer
- **`Ctrl+C`** → her an iptal, hiçbir şey yazılmaz
- **Var olan isim** → "üstüne yazılsın mı?" sorulur, `n` dersen tekrar isim ister
- **İsim formatı:** `^[a-z0-9][a-z0-9-]*$` — sadece harf/rakam/tire, `_` ile başlayamaz
- **Validation:** sayısal alanlar parse edilemezse veya range dışındaysa tekrar sorulur
- **Save'den sonra `n` Run now** dersen sadece dosya kalır, `runner -s <name>` ile sonra çalıştırırsın
- **Kaydetmek istemezsen** Save adımında `n` de — hiçbir kalıntı kalmaz

#### İlk denemen için 10 saniyelik test

```
name: wizard-deneme
totalBoards: 5
[diğer hepsi default]
1 errorInject ekle: M3, atBoards: 2,4, recoverySec: 5
Save: y, Run: y, Dry-run: y
```

Beklenen: 9 makinede 5/5 verification PASS, M3'te 2 error sayılır.

### Config dosyası elle yazma

Wizard yerine doğrudan `src/scenarios/configs/<name>.js` oluşturabilirsin.
Bir mevcut senaryoyu kopyala, içini değiştir.

```js
// src/scenarios/configs/my-scenario.js
const line = require("./_line");

module.exports = {
  name: "my-scenario",
  description: "Bottleneck + 2 hata + accelerated demo",

  line,

  run: {
    totalBoards: 50,
    startOffsetSec: 60,        // run start = now + 60s
    transferTimeMin: 5,         // sn — board'lar arası transfer
    transferTimeMax: 15,
    recoveryDelaySec: 30,       // M1 entry / M9 exit recovery delay
    seed: 4242,                 // null = unseeded; sayı = reproducible
  },

  output: {
    mode: "accelerated",        // "batch" | "realtime" | "accelerated"
    speedMultiplier: 60,        // sadece accelerated
    batchDelayMs: 1000,         // sadece batch
  },

  mqtt: {
    topicPrefix: "smema",
    testMode: true,             // true → smema/gateway/packet/test
    publish: true,
  },

  noise: {
    cycleJitterFactor: 1.0,
    transferJitterFactor: 1.0,
  },

  events: [
    { type: "bottleneck", machine: "M5", cycleMeanOverride: 700, fromBoard: 1, toBoard: 50 },
    { type: "errorInject", machine: "M3", atBoards: [10, 25, 40], recoverySec: 5 },
    { type: "idleGap", afterBoard: 25, minSec: 600, maxSec: 900, reason: "lunch" },
  ],
};
```

Sonra: `node src/scenarios/runner.js -s my-scenario --dry-run`

### Programatik kullanım

`runner.js` `executeScenario()`'yu export ediyor — başka script'ten import
edip kullanabilirsin:

```js
const { executeScenario } = require("./src/scenarios/runner");
const config = require("./src/scenarios/configs/normal");

(async () => {
  // Override config in JS
  config.run = { ...config.run, totalBoards: 100, seed: 9999 };
  config.output = { ...config.output, mode: "batch" };

  const report = await executeScenario(config, {
    dryRun: true,
    reportPath: "./report.json",
    silent: false,    // false = pretty-print, true = sadece dosya yaz
  });

  console.log("OEE bottleneck:", report.bottleneck);
})();
```

`executeScenario(config, opts)` parametreleri:

| Field | Default | Açıklama |
|---|---|---|
| `dryRun` | `false` | Üret + raporla, MQTT'ye yayın yapma |
| `force` | `false` | Verifier başarısız olsa bile yayın yap |
| `outPath` | `null` | Mesajları JSON dosyasına yaz |
| `reportPath` | `null` | Raporu JSON dosyasına yaz |
| `silent` | `false` | Konsola pretty-print yapma |

Return: structured `report` (yapı için [Reporter bölümü](#reporter-rapor-altyapısı))

---

## Output modları

| Mode | Timestamp davranışı | Pacing | Use case |
|---|---|---|---|
| `batch` | Veri-relative (değişmez) | `batchDelayMs` (default 1000) | Backfill, hızlı staging |
| `realtime` | `now + dataDelta` ile yeniden yazılır | Gerçek wall-clock aralıklarıyla | Canlı demo, consumer integration |
| `accelerated` | `now + dataDelta/multiplier` | `setTimeout(gap/multiplier)` | Sıkıştırılmış demo |

### Örnekler

```bash
# Batch: 705 mesaj, ~12 dk (1 sn × 705)
node src/scenarios/runner.js -s normal

# Realtime: 705 mesaj, ~6.5 saat (gerçek hat hızında!)
node src/scenarios/runner.js -s normal --mode realtime

# Accelerated 60×: 705 mesaj, ~6.5 dk (1 saat veri = 1 dk wall)
node src/scenarios/runner.js -s normal --mode accelerated --speed 60
```

### Realtime/accelerated notu

- Uzun idle gap'lerde publisher "💤 sleeping Xs until next event" loglar — donmadı.
- `Ctrl+C` her zaman iletmeli — sleep'i de keser, MQTT bağlantısını düzgün kapatır.
- `multiplier > 100` teknik olarak çalışır ama setTimeout coalescing nedeniyle
  doğruluk düşebilir — 1-100 önerilen aralık.
- **Init mesajı**: realtime modda init'in timestamp'i `now - 10000/multiplier`
  olarak ayarlanır, böylece consumer'ın Redis prime'ı doğru çalışır.

---

## Event handler kataloğu

Tüm event'ler scenario config'in `events: [...]` array'ine eklenir.

### `idleGap` — boş bekleme süresi

Bir board'dan sonra hat boş kalır (mola, ürün geçişi).

```js
{ type: "idleGap", afterBoard: 10, minSec: 600, maxSec: 900, reason: "lunch" }
```

| Field | Tip | Açıklama |
|---|---|---|
| `afterBoard` | int | 1-tabanlı board numarası — bu board'dan sonra gap |
| `minSec` / `maxSec` | sec | Random aralık |
| `reason` | string | Opsiyonel etiket (rapor için) |

**Etki:** M1 entry'sini geciktirir → tüm hat shift olur. OEE estimator gap > 60s
olduğu için runtime period'unu böler ve availability'yi düşürür.

### `bottleneck` — yavaş makine

Bir makinenin cycle mean'ini board aralığında zorla artırır.

```js
{ type: "bottleneck", machine: "M5", cycleMeanOverride: 700, cycleStdOverride: 35, fromBoard: 1, toBoard: 35 }
```

| Field | Tip | Açıklama |
|---|---|---|
| `machine` | string/int | "M5" (name), 16 (id), veya 4 (index) |
| `cycleMeanOverride` | sec | Yeni cycle mean (default ~455 sn baseline) |
| `cycleStdOverride` | sec | Opsiyonel — verilmezse machine default'u korunur |
| `fromBoard`, `toBoard` | int | 1-tabanlı, inclusive |

**Etki:** Hedef makine yavaş → upstream queue (M4 idle bekler), downstream
starvation (M6 board bekler). M5 OEE düşer, neighbour avg cycle artar.

### `breakdown` — anlık makine arızası

Belirli bir board'da makine offline kalır.

```js
{ type: "breakdown", machine: "M3", atBoard: 15, durationSec: 600, mode: "freeze" }
```

| Field | Tip | Açıklama |
|---|---|---|
| `machine` | string/int | Hedef makine |
| `atBoard` | int | 1-tabanlı — bu board'un entry'si geciktirilir |
| `durationSec` | sec | Offline süresi |
| `mode` | string | Şu an sadece `"freeze"` desteklenir |

**Etki:** Hedef makinenin `atBoard` entry'si `durationSec` saniye gecikir →
between-board gap > 60s → OEE estimator runtime period'unu böler, availability
hedefte düşer. Upstream queue, downstream starvation.

> **Not:** PR3 sonrası `mode` field'ı genişletilebilir (örn. `stuck-low`,
> `stuck-high` — pin tabanlı). Şu an sadece `freeze`.

### `shiftChange` — vardiya değişimi (tüm hat duraklar)

```js
{ type: "shiftChange", atBoard: 25, durationMin: 15, reason: "vardiya değişimi" }
```

| Field | Tip | Açıklama |
|---|---|---|
| `atBoard` | int | 1-tabanlı — bu board'un başlangıcında pause |
| `durationMin` | min | Pause süresi |

**Etki:** `idleGap`'e benzer ama deterministik (random aralık değil) ve
"planlı" semantikte. Tüm makineler uniform availability dip yaşar. PPT
artar. MES'te planlı duruş olarak işaretlenmesi beklenir.

### `errorInject` — BOARD_FAILED tetikleme

Belirli board'larda makinenin error pin'ini (in3 veya in6) `1→0→1` pulse eder.
Consumer pin değeri 0 görünce `BOARD_FAILED` event'i kaydeder.

```js
{ type: "errorInject", machine: "M3", atBoards: [5, 12, 20], recoverySec: 5 }
```

| Field | Tip | Açıklama |
|---|---|---|
| `machine` | string/int | Hedef makine |
| `atBoards` | int[] | 1-tabanlı board listesi — her biri için 1 hata |
| `recoverySec` | sec | Pulse genişliği — pin 0'da kalma süresi (default 5) |

**Algoritma:** Her board için ilgili makinenin cycle'ı içinde error pin'in
gateway'inde **temiz aralık** arar (entry/exit transition'larıyla çakışmayacak
şekilde). Pulse'u o aralığa yerleştirir. Aralık bulunamazsa warning loglar +
o board için skip eder.

**Niye böyle:** Consumer kodunda `new_smt_analysis.ts:174-178` failed pin
event'i tespit edince **early return** yapıyor — aynı mesajda entry/exit
transition'ı varsa kaybolur. Handler bunu önler.

**Mapping** ([_line.js](src/scenarios/configs/_line.js)):

| Makine | Gateway | Error pin | IoTrack ekran |
|---|---|---|---|
| M1 | gw0 (C4DEE2AA79A8) | smema_in3 | Smema_Test_GW0 / smema_in3 |
| M2 | gw1 (3C8A1F563CA4) | smema_in6 | Smema_Test_GW1 / smema_in6 |
| M3 | gw1 (3C8A1F563CA4) | smema_in3 | Smema_Test_GW1 / smema_in3 |
| M4 | gw2 (3C8A1F173250) | smema_in6 | Smema_Test_GW2 / smema_in6 |
| M5 | gw2 (3C8A1F173250) | smema_in3 | Smema_Test_GW2 / smema_in3 |
| M6 | gw3 (3C8A1F17FBB8) | smema_in6 | Smema_Test_GW3 / smema_in6 |
| M7 | gw3 (3C8A1F17FBB8) | smema_in3 | Smema_Test_GW3 / smema_in3 |
| M8 | gw4 (3C8A1F56856C) | smema_in6 | Smema_Test_GW4 / smema_in6 |
| M9 | gw4 (3C8A1F56856C) | smema_in3 | Smema_Test_GW4 / smema_in3 |

### Event'leri birleştirme

Bir senaryoda istediğin kadar event yan yana kullanabilirsin:

```js
events: [
  { type: "bottleneck", machine: "M5", cycleMeanOverride: 700, fromBoard: 1, toBoard: 35 },
  { type: "breakdown", machine: "M3", atBoard: 15, durationSec: 600 },
  { type: "errorInject", machine: "M3", atBoards: [5, 12, 20], recoverySec: 5 },
  { type: "errorInject", machine: "M5", atBoards: [8, 22], recoverySec: 5 },
  { type: "idleGap", afterBoard: 18, minSec: 6 * 60, maxSec: 9 * 60, reason: "break" },
  { type: "shiftChange", atBoard: 30, durationMin: 15 },
],
```

Timeline-phase event'leri (`bottleneck`, `breakdown`, `idleGap`, `shiftChange`)
önce uygulanır → board×machine zamanlama hesaplanır → sonra events-phase
(`errorInject`) pin event akışına müdahale eder.

---

## Hat topolojisi (`_line.js`)

[src/scenarios/configs/_line.js](src/scenarios/configs/_line.js) tüm
senaryolar için **paylaşılan hat tanımıdır**: 5 gateway + 9 makine.

```js
const line = require("./_line");
// → { gateways: [...], machines: [...], initialPinStates: {...} }
```

### Makine objesi

```js
{
  name: "M5",
  id: 16,                                          // IoTrack DB machine_id
  entry: { gwIdx: 2, pin: "smema_in5", first: 1, last: 0 },
  exit:  { gwIdx: 2, pin: "smema_in2", first: 0, last: 1 },
  errorPin: { gwIdx: 2, pin: "smema_in3" },        // BOARD_FAILED için
  cycleMean: 455,                                  // sn — normal cycle
  cycleStd: 25,                                    // sn — std deviation
}
```

`first` / `last`: consumer'ın transition rule'u
`prev[pin] === first AND curr[pin] === last`. Yani M5 entry için
"önceden 1 idi, şimdi 0 oldu" → BOARD_ENTERED.

### Initial pin states

Her gateway'in ilk mesajı (init mesajı) şu state ile gönderilir:

```js
gw0: in2=0, in3=1, in5=1, in6=1
gw1: in2=0, in3=1, in5=0, in6=1
gw2: in2=0, in3=1, in5=0, in6=1
gw3: in2=0, in3=1, in5=0, in6=1
gw4: in2=0, in3=1, in5=0, in6=1
```

`in3=in6=1` → error pinleri aktif-low'da sağlıklı seviyede.
`gw0.in5=1` → M1 entry pin'i first değerinde başlıyor.

---

## Reporter (rapor altyapısı)

Her `runner.js` çağrısı 5 bölümlü bir rapor yazdırır:

```
📋 Scenario Summary       — name, mode, seed, time range
📦 Generation             — total/init/transition/error/recovery msg counts + throughput
🔍 Verification           — entry/exit per machine + overall PASS/FAIL
📊 Per-Machine Metrics    — Runtime, Avail, ICT, AvgCycle, Perf, OEE, bph, Errors
                           + 🐌 bottleneck identification
📡 Gateway Distribution   — message + error count per gateway
```

### `--report` JSON dump

```bash
node src/scenarios/runner.js -s error-demo --dry-run --report ./report.json
```

JSON yapısı:

```js
{
  scenario:    { name, description, seed, mode, speedMultiplier, testMode },
  generation:  { totalMessages, initMessages, errorMessages, errorRecoveryMessages, transitionMessages, eventCount },
  timing:      { firstTimestamp, lastTimestamp, totalDurationMs, totalDurationMin, pptMs, pptMin },
  throughput:  { totalBoards, lineThroughputBoardsPerHour, avgCycleSecPerBoard },
  perMachine:  [{
    name, id,
    runtimeMs, idealCycleMs, avgCycleMs,
    availability, performance, quality, oee,
    entryCount, exitCount, verifierOk,
    errorCount, errorPin: { gwIdx, pin },
    throughputBoardsPerHour
  }],
  perGateway:  { gw932: { mac, messageCount, errorCount }, ... },
  bottleneck:  { name, id, oee, availability, performance },
  verification: { ok, expected, allOnesViolations }
}
```

JS'ten okuma:

```js
const report = require("./report.json");
console.log(`Bottleneck: ${report.bottleneck.name} @ ${(report.bottleneck.oee * 100).toFixed(1)}% OEE`);
console.log(`M3 errors: ${report.perMachine.find(m => m.name === "M3").errorCount}`);
```

---

## Mevcut senaryolar

| Senaryo | Açıklama | Test eder |
|---|---|---|
| [`normal`](src/scenarios/configs/normal.js) | Baseline 35 board, 3 idle gap | OEE motoru baseline davranışı |
| [`bottleneck-m5`](src/scenarios/configs/bottleneck-m5.js) | M5 cycle 700s | Lokalize performans dip detection |
| [`breakdown-m3`](src/scenarios/configs/breakdown-m3.js) | M3 board 15'te 10 dk down | Plansız duruş tespiti |
| [`shift-change`](src/scenarios/configs/shift-change.js) | Board 25'te 15 dk pause | Planlı duruş sınıflandırma |
| [`error-demo`](src/scenarios/configs/error-demo.js) | M3/M5/M7'de toplam 6 BOARD_FAILED | Failed pin → makine eşleme |

```bash
# Hepsini sırayla dry-run
for s in normal bottleneck-m5 breakdown-m3 shift-change error-demo; do
  node src/scenarios/runner.js -s "$s" --dry-run | grep -E "(Overall|Bottleneck)"
done
```

---

## Legacy playback (`app.js`)

Yeni motor parametrik üretim için. Eğer **statik bir JSON dosyasını** veya
**MongoDB raw logs'unu** olduğu gibi yayınlamak istiyorsan eski `app.js`
hala çalışır:

```bash
# JSON dosyasından (DATA_SOURCE=json, JSON_FILE_PATH=...)
npm start

# MongoDB raw logs'tan (DATA_SOURCE=mongodb)
DATA_SOURCE=mongodb npm start
```

### Yeni motor → eski oynatıcı köprüsü

Engine ile üret, JSON'a yaz, sonra `app.js` ile oynat:

```bash
# 1. Üret
node src/scenarios/runner.js -s bottleneck-m5 --dry-run --out src/scenarios/smema_data.json

# 2. Oynat (DATA_SOURCE=json, JSON_FILE_PATH=src/scenarios/smema_data.json)
npm start
```

> **Not:** `app.js` ek olarak `DataRetriever.filterJSONData(data, 2)` ile
> "max 2 same-value" dedup uygular. Engine zaten dedup yaptığı için bu
> filtre sonuçta no-op olur (705→705) ama eski MongoDB export'larda gerekli.

---

## HTTP Server

`runner.js` ve `wizard.js` CLI/terminal odaklı. Eğer simülatörü **frontend'den** veya **başka bir iç araçtan** REST üzerinden kullanmak istersen `src/server.js` Express HTTP API'si var.

### Başlatma

```bash
npm run server          # production
npm run server:dev      # nodemon ile auto-reload
```

Default port `7070`. Çıktı:

```
[simulator] listening on http://localhost:7070
[simulator] CORS origins: http://localhost:3000, http://192.168.6.31:3000
[simulator] live publish: disabled (set SIMULATOR_ALLOW_LIVE_PUBLISH=true to enable)
```

### Environment variables

| Değişken | Default | Açıklama |
|---|---|---|
| `SIMULATOR_PORT` | `7070` | HTTP dinleme portu |
| `SIMULATOR_CORS_ORIGIN` | `http://localhost:3000,http://192.168.6.31:3000` | Comma-separated CORS allowed origins |
| `SIMULATOR_ALLOW_LIVE_PUBLISH` | `false` | `true` olmadıkça canlı (test mode olmayan) MQTT publish 403 döndürür |

### Endpoint'ler

| Method | Path | Açıklama |
|---|---|---|
| `GET` | `/health` | `{ ok, version, uptimeSec, activeRunId, allowLivePublish }` |
| `GET` | `/scenarios` | `{ scenarios: string[] }` — mevcut config dosyalarının adları |
| `GET` | `/scenarios/:name` | `{ config }` — belirli bir senaryonun tam config'i (line hariç) |
| `POST` | `/scenarios` | Yeni config kaydet. Body: `{ name, description?, run, output, mqtt, noise, events, overwrite? }` |
| `GET` | `/handlers` | `{ handlers: HandlerSchema[] }` — event tipleri + field tanımları (frontend wizard için) |
| `GET` | `/line` | `{ gateways, machines, initialPinStates }` — hat topolojisi |
| `POST` | `/runs` | Yeni run başlat. Body: `{ scenario?, config?, dryRun, force, modeOverride, speedOverride, testMode }`. 202 + `{ runId }` döner |
| `GET` | `/runs` | `?limit=20` — son N run özeti |
| `GET` | `/runs/:runId` | Run status + (tamamlandıysa) tam Reporter raporu |

### POST /runs body örneği

```bash
# Mevcut senaryoyu dry-run et
curl -X POST http://localhost:7070/runs \
  -H "Content-Type: application/json" \
  -d '{"scenario":"normal","dryRun":true}'

# Test mode'da gerçekten yayınla
curl -X POST http://localhost:7070/runs \
  -H "Content-Type: application/json" \
  -d '{"scenario":"bottleneck-m5","dryRun":false,"testMode":true}'

# Override mode + speed
curl -X POST http://localhost:7070/runs \
  -H "Content-Type: application/json" \
  -d '{"scenario":"normal","dryRun":true,"modeOverride":"accelerated","speedOverride":60}'
```

### Concurrency

**1 run at a time.** İkinci `POST /runs` aktif run varken `409 Conflict` döner. Sebep: realtime modda runlar saatlerce sürebilir, paralel runlar MQTT timing'ini bozar. Frontend bu durumu polling ile yakalar ve butonu disable eder.

### Live publish guard

`SIMULATOR_ALLOW_LIVE_PUBLISH` env değeri `true` olmadıkça, server `dryRun=false` + `testMode=false` kombinasyonunu **403 ile reddeder**:

```json
{
  "error": "Live MQTT publish is disabled",
  "details": { "hint": "Set SIMULATOR_ALLOW_LIVE_PUBLISH=true on the simulator to enable" }
}
```

Bu çift katmanlı koruma için: server-side hard stop + frontend'de PublishDialog 2-tıklama. Production verisini yanlışlıkla bozma riskini sıfırlar. Demo veya kontrollü test ortamında env flag'ini açarak canlı yayını etkinleştir.

### Run history

In-memory, son 20 run. Server restart'ta kaybolur (demo için kabul edilebilir). Persistent disk yazımı follow-up PR.

### Limitations

- MQTT broker hardcoded (`134.122.68.112:1883`) — `src/mqtt/MQTTClient.js`
- Authentication yok — sadece güvenli (trusted) network'lerde çalıştır
- 1 concurrent run

---

## Proje yapısı

```
src/
├── app.js                              # Legacy entry point (JSON/MongoDB playback)
├── database/
│   └── mongodb.js                      # MongoDB connection wrapper
├── mqtt/
│   └── MQTTClient.js                   # MQTT client (broker hardcoded)
├── services/
│   └── DataRetriever.js                # JSON load + dedup filter
├── scripts/
│   └── convertMongoExport.js           # MongoDB export → SMEMA JSON converter
└── scenarios/                          # ◆ Parametric scenario engine
    ├── runner.js                       # CLI entry + executeScenario() export
    ├── wizard.js                       # Interactive scenario builder
    ├── engine/
    │   ├── ScenarioEngine.js           # Orchestrator (timeline + events + messages)
    │   ├── Timeline.js                 # Board×machine timing computation
    │   ├── MessageBuilder.js           # Pin events → SMEMA messages
    │   ├── Verifier.js                 # Replay transitions, count entry/exit
    │   ├── OEEEstimator.js             # Per-machine OEE calculation
    │   ├── Reporter.js                 # Structured report builder
    │   ├── Rng.js                      # Mulberry32 seedable PRNG
    │   └── constants.js                # Pin constants, defaults
    ├── handlers/                       # Event handlers (Strategy pattern)
    │   ├── BaseHandler.js
    │   ├── IdleGapHandler.js           # phase: timeline
    │   ├── BottleneckHandler.js        # phase: timeline
    │   ├── BreakdownHandler.js         # phase: timeline
    │   ├── ShiftChangeHandler.js       # phase: timeline
    │   ├── ErrorInjectHandler.js       # phase: events
    │   └── index.js                    # Registry
    ├── publisher/
    │   ├── ScenarioPublisher.js        # Facade (mode → publisher)
    │   ├── BatchPublisher.js           # 1 sec spacing, data-relative ts
    │   ├── RealtimePublisher.js        # Wall-clock pacing, now-rewritten ts
    │   └── AcceleratedPublisher.js     # RealtimePublisher / multiplier
    ├── configs/                        # Scenario DSL instances
    │   ├── _line.js                    # Shared topology (5 gw, 9 machines)
    │   ├── normal.js
    │   ├── bottleneck-m5.js
    │   ├── breakdown-m3.js
    │   ├── shift-change.js
    │   └── error-demo.js
    ├── smema_data.json                 # Legacy MongoDB export snapshot
    ├── smema_data_realistic.json       # Engine-generated snapshot (regenerable)
    └── smema_change_events.json        # Legacy snapshot
```

### Snapshot dosyası nasıl yenilenir

```bash
node src/scenarios/runner.js -s normal --dry-run --out src/scenarios/smema_data_realistic.json
```

---

## Terimler sözlüğü (Türkçe)

Bu bölüm README ve config dosyalarında geçen tüm teknik terimlerin Türkçe karşılıklarını listeler. Hangi alan altında geçtiğini görmek için başlıklara bak.

### Genel kavramlar

| Terim | Açıklama |
|---|---|
| **Board** (panel) | SMT hattında işlenen elektronik baskılı devre kartı (PCB). Hattın bir ucundan girer, sırayla 9 makineden geçer, diğer ucundan çıkar. "Toplam 35 board üret" demek "35 PCB üretim simülasyonu yap" demektir. |
| **SMT** (Surface-Mount Technology) | Yüzey montaj teknolojisi — PCB üzerine elektronik bileşen yerleştirme süreci. |
| **SMEMA** | SMT makinelerinin board geçişlerini bildirmek için kullandığı bir handshake protokolü (standart). 6 dijital pin kullanır. |
| **Gateway** | SMEMA pin sinyallerini okuyup MQTT'ye çeviren IoT cihazı. Hattımızda 5 gateway var, her biri en fazla 2 makineye bakıyor. |
| **MAC** | Gateway'in donanımsal kimliği. MQTT mesajlarında `gm` alanında gönderilir. Ör: `C4DEE2AA79A8`. |
| **Pin** (smema_in1..in6) | SMEMA gateway'in 6 dijital giriş hattından her biri. Değer her zaman `0` veya `1`. Bizim simülasyonda in1/in4 kullanılmaz, in2/in5 entry/exit, in3/in6 hata sinyali. |
| **Transition** | Pin değerinin değişmesi (örn. `0→1` veya `1→0`). Consumer transition'ları izleyerek board geçişlerini ve hataları algılar. |
| **Cycle** | Bir board'un tek bir makine içinde geçirdiği işlem süresi. Ör: M5'in cycle mean'i 455 sn → ortalama 7.5 dakikada bir board işliyor. |
| **Recovery** | Pin'in tetiklendikten sonra normal seviyesine geri dönmesi. M1 entry pin'i ve M9 exit pin'i "non-shared" olduğu için engine açık recovery event'leri yayar. |
| **Init mesajı** | Engine'in gerçek üretim başlamadan **10 sn önce** her gateway için yayınladığı bir başlangıç mesajı. Consumer'ın Redis cache'ini "prime" eder, böylece ilk gerçek transition doğru algılanır. |
| **Active-low** | Pin'in normal durumda `1` olduğu, `0`'a düştüğünde anlam ifade ettiği elektriksel kuraldır. Hatamız bu modeldedir: in3/in6 normalde 1, BOARD_FAILED için 0'a düşer. |

### `config.run` — Çalıştırma parametreleri

| Terim | Birim | Default | Açıklama |
|---|---|---|---|
| **`totalBoards`** | adet | 35 | Senaryoda toplam üretilecek board sayısı. Verifier her makinede tam bu sayı kadar entry+exit görmesini ister. |
| **`startOffsetSec`** | sn | 60 | İlk board entry'sinin **şimdi**den kaç saniye sonra olacağı. 60 = "şu andan 1 dakika sonra hat akmaya başlasın". Wizard'da default. |
| **`transferTimeMin`** | sn | 5 | İki makine arası board taşıma süresinin alt sınırı. RNG bu aralıktan random çeker. |
| **`transferTimeMax`** | sn | 15 | Üst sınır. M3'ten çıkan board, 5-15 sn arası bir sürede M4'e girer. |
| **`recoveryDelaySec`** | sn | 30 | M1 entry ve M9 exit pinleri non-shared olduğu için ne kadar sonra eski değerine geri çekileceği. |
| **`seed`** | int veya `null` | `null` | Rastgele sayı üreteci için **başlangıç noktası**. Sayının kendisi hiçbir şey ifade etmez (42, 1234, 9001 — hepsi geçerli, hepsi farklı bir "başlangıç sayfası"). Aynı seed ile çalıştırınca engine her seferinde **bit-perfect aynı** output üretir: aynı cycle süreleri, aynı timestamp deltaları, aynı OEE rakamları. **Ne zaman kullan:** demo göstereceksen (her seferinde aynı çıksın), test yazıyorsan, bir bug'ı tekrarlamak istiyorsan → bir sayı seç (örn. `42`) ve değiştirme. **Ne zaman `null` bırak:** "ortalama davranış nasıl, varyans var mı" görmek istiyorsan, gerçek hayata daha yakın çeşitlilik istiyorsan → her run farklı çıkar. **Önemli:** her senaryoya farklı seed ver, yoksa farklı senaryolar aynı RNG sırasını paylaşır (aynı sayfadan başlarlar) ve cycle pattern'leri özdeş çıkar. |

### `config.output` — Yayın modu parametreleri

| Terim | Birim | Default | Açıklama |
|---|---|---|---|
| **`mode`** | string | `"batch"` | Yayın modu: `batch` (1 sn aralıklı), `realtime` (gerçek hat hızında), `accelerated` (gerçek × hız çarpanı). |
| **`speedMultiplier`** | int | 1 | Sadece `accelerated` modda anlamlı. 60 = 60× hızlı (1 saatlik veri 1 dakikada akar). |
| **`batchDelayMs`** | ms | 1000 | Sadece `batch` modda anlamlı. Mesajlar arası gecikme. 0 = bekleme yok, anında gönder. |
| **`rewriteTimestampsToNow`** | bool | `false` | Realtime/accelerated mode otomatik olarak `true`'ya çevirir. Batch'te değişmez. |

### `config.mqtt` — MQTT parametreleri

| Terim | Default | Açıklama |
|---|---|---|
| **`topicPrefix`** | `"smema"` | MQTT topic prefix'i. Tam topic: `<prefix>/gateway/packet[/test]`. |
| **`testMode`** | varies | `true` ise `smema/gateway/packet/test` topiğine yayınlanır (production'a karışmaz). `false` ise canlı topic. |
| **`publish`** | `true` | `false` ise üretim yapılır ama MQTT'ye gönderilmez. `--dry-run` bu alanı `false` yapar. |

### `config.noise` — Gürültü çarpanları

| Terim | Default | Açıklama |
|---|---|---|
| **`cycleJitterFactor`** | 1.0 | Cycle std deviation çarpanı. 2.0 = makineler 2 kat daha "kararsız" davranır. |
| **`transferJitterFactor`** | 1.0 | Transfer süresi varyans çarpanı (şu an pasif, ileride aktif olacak). |

### Event field'ları

#### Tüm event'ler için ortak

| Terim | Açıklama |
|---|---|
| **`type`** | Event tipi: `idleGap` / `bottleneck` / `breakdown` / `shiftChange` / `errorInject` |
| **`reason`** | Opsiyonel insan-okur etiket. Rapor ve loglarda gösterilir. |

#### Board referansı

| Terim | Tip | Açıklama |
|---|---|---|
| **`afterBoard`** | int (1-tabanlı) | "Şu board bittikten sonra" — `idleGap`'te kullanılır. `afterBoard: 10` = 10. board'dan sonra gap. |
| **`atBoard`** | int (1-tabanlı) | "Şu board sırasında" — `breakdown` ve `shiftChange`'de kullanılır. |
| **`atBoards`** | int[] (1-tabanlı) | "Şu board listesinde" — `errorInject`'te kullanılır. `[5, 12, 20]` = 3 ayrı hata. |
| **`fromBoard`** | int (1-tabanlı, inclusive) | Aralık başlangıcı. `bottleneck`'te kullanılır. |
| **`toBoard`** | int (1-tabanlı, inclusive) | Aralık sonu. |

#### Süre

| Terim | Birim | Açıklama |
|---|---|---|
| **`minSec` / `maxSec`** | sn | Random aralık. `idleGap` için. Engine her kez bu aralıktan rastgele bir sayı çeker. |
| **`durationSec`** | sn | Sabit süre. `breakdown` için (örn. 600 = 10 dk). |
| **`durationMin`** | dk | Sabit süre. `shiftChange` için (örn. 15 = 15 dk). |
| **`recoverySec`** | sn | Error pulse genişliği. `errorInject` için (default 5). Pin bu kadar süre 0'da kalır, sonra 1'e döner. |

#### Makine referansı

| Terim | Tip | Açıklama |
|---|---|---|
| **`machine`** | string veya int | Hedef makine. Üç farklı şekilde verebilirsin: `"M5"` (name), `16` (id), `4` (index). |

#### Cycle override (sadece `bottleneck`)

| Terim | Birim | Açıklama |
|---|---|---|
| **`cycleMeanOverride`** | sn | Yeni ortalama cycle süresi. Baseline ~455 sn ise 700 yaparsan makine yavaşlar. |
| **`cycleStdOverride`** | sn | Opsiyonel — yeni standard deviation. Verilmezse makine default'u korunur. |

### Hat topolojisi (`_line.js`)

| Terim | Açıklama |
|---|---|
| **`gateways`** | 5 gateway'in listesi. Her biri `{ id, mac }`. |
| **`id`** | Gateway'in kısa kodu (örn. `gw932`). |
| **`mac`** | Gateway'in MAC adresi, MQTT mesajlarında `gm` alanında. |
| **`machines`** | 9 makinenin listesi. |
| **`name`** (machine) | İnsan-okur ad (M1-M9). |
| **`id`** (machine) | IoTrack DB'deki `machine_id` — config'te makine atıfı için kullanılabilir. |
| **`entry` / `exit`** (machine) | Makinenin entry/exit pin tanımı. `{ gwIdx, pin, first, last }`. |
| **`gwIdx`** | Gateway dizinindeki sıra (0-4). `gwIdx: 2` = `gateways[2]` = gw934. |
| **`pin`** | Pin adı: `"smema_in2"` / `"smema_in5"` (entry/exit) veya `"smema_in3"` / `"smema_in6"` (error). |
| **`first`** | Pin'in **transition öncesi** olması beklenen değer. Consumer rule: `prev[pin] === first`. |
| **`last`** | Pin'in **transition sonrası** olması beklenen değer. Consumer rule: `curr[pin] === last`. |
| **`cycleMean`** | Makinenin ortalama cycle süresi (sn). |
| **`cycleStd`** | Cycle süresi standard deviation (sn) — ne kadar değişkenlik. |
| **`errorPin`** | `{ gwIdx, pin }` — bu makinenin hangi gateway'in hangi pin'ine fail sinyali bağladığı. `errorInject` handler bunu kullanır. |
| **`initialPinStates`** | Her gateway'in init mesajındaki pin değerleri. in3/in6 = 1 (sağlıklı). |

### OEE ve performans metrikleri

| Terim | Açıklama |
|---|---|
| **OEE** (Overall Equipment Effectiveness) | Toplam ekipman etkinliği. `Availability × Performance × Quality`. 0-100% arasında, fabrika dünyasında 85% "world class" sayılır. |
| **PPT** (Production Planned Time) | Planlanmış üretim süresi. Hattın ilk board entry'sinden son board exit'ine kadar geçen toplam süre (dakika cinsinden raporda gösterilir). |
| **Runtime** | Makinenin **gerçekten çalıştığı** süre. Boş geçen 60 saniyeden fazla aralıklar bölünür → ayrı period sayılır. Dakika cinsinden. |
| **Availability** (Avail) | `Runtime / PPT`. Makinenin çalışmaya hazır olduğu süre yüzdesi. Breakdown → düşer. |
| **ICT** (Ideal Cycle Time) | İdeal cycle süresi. Cycle delta'larının 25. percentile'i (en hızlı %25'in tepe değeri). Saniye. |
| **AvgCycle** | Tüm cycle delta'larının ortalaması. ICT'den her zaman ≥ olmalı. Bottleneck → AvgCycle ICT'den uzaklaşır. |
| **Performance** (Perf) | `(ICT × totalBoards) / Runtime`. Makinenin ideal hıza göre ne kadar hızlı çalıştığı. Bottleneck → düşer. |
| **Quality** | Kaliteli board oranı. Engine şu an her zaman 1.0 (synthetic) — gerçekte reject/scrap simülasyonuyla değişir. |
| **bph** (boards per hour) | Saatte kaç board geçtiği. `totalBoards / (Runtime / 3600)`. |
| **Bottleneck** (darboğaz) | Hattın en yavaş halkası. Reporter en düşük OEE'li makineyi otomatik bottleneck olarak işaretler (🐌). |
| **Queue** (kuyruk) | Bottleneck'in upstream'inde biriken board'lar. M5 yavaşsa M4 çıkışı bekler → kuyruk. |
| **Starvation** (açlık) | Bottleneck'in downstream'inin board beklerken boşta kalması. M5 yavaşsa M6 board bekler → açlık. |

### Wire format alanları (MQTT mesajı)

| Alan | Tip | Açıklama |
|---|---|---|
| **`gm`** | string | Gateway MAC adresi. Hangi gateway'den geldiğini belirtir. |
| **`smema_in1`** | 0/1 | Daima 0 (legacy unused pin). |
| **`smema_in2`** | 0/1 | Entry/exit sinyali (machine'e göre değişir). |
| **`smema_in3`** | 0/1 | Hata pin'i (active-low). Normalde 1, BOARD_FAILED için 0. |
| **`smema_in4`** | 0/1 | Daima 0 (legacy unused pin). |
| **`smema_in5`** | 0/1 | Entry/exit sinyali. |
| **`smema_in6`** | 0/1 | Hata pin'i (active-low). |
| **`machine_ready_signal`** | bool | Daima `true` (engine bu alanı sabit gönderir). |
| **`timestamp`** | ISO string | Mesajın oluşturulma zamanı (örn. `"2026-04-08T10:30:00.000Z"`). Batch'te veriden, realtime'da `now+offset`. |

### Consumer event türleri (IoTrack tarafı)

| Terim | Tetikleyici | Anlam |
|---|---|---|
| **BOARD_ENTERED** | Entry pin transition (`first → last`) | Bir board makineye girdi |
| **BOARD_EXITED** | Exit pin transition | Bir board makineden çıktı |
| **BOARD_FAILED** | Error pin değeri 0 olarak okundu | Bir board ezildi/hatalı / makinede arıza |

### Mimari ve teknik terimler

| Terim | Açıklama |
|---|---|
| **`ScenarioEngine`** | Ana orkestratör sınıfı. Config alır, timeline + mesajlar üretir. |
| **`Timeline`** | Board×machine zamanlama matrisi. `boardTimes[b][m] = { entryTime, exitTime }`. |
| **`MessageBuilder`** | Timeline'dan pin event'leri çıkarır, sonra SMEMA mesajlarına çevirir. |
| **`Verifier`** | Üretilen mesajları consumer'ın transition rule'una göre replay eder, her makinede tam `totalBoards` entry+exit olduğunu doğrular. |
| **`Reporter`** | Yapılandırılmış rapor objesi üretir (yukarıdaki tüm metrikleri içerir). |
| **`Rng`** (Mulberry32) | Seedable random number generator. Aynı seed = aynı output. |
| **Timeline phase** | Event'lerin board×machine zamanlamayı mutate ettiği aşama. `idleGap`, `bottleneck`, `breakdown`, `shiftChange` burada çalışır. |
| **Events phase** | Event'lerin pin event akışını mutate ettiği aşama. `errorInject` burada çalışır (gelecek `sensorStuck` vb. de burada olacak). |
| **Pin event** | Düşük seviyeli `{ timeMs, gwMac, pin, value, label }` objesi. `MessageBuilder` bunlardan SMEMA mesajları üretir. |
| **Dedup** | Mesaj akışında aynı state'i tekrarlayan satırların atlanması. Engine zaten sağlar; legacy `app.js` ek olarak `filterJSONData(data, 2)` uygular. |
| **Dry-run** | "Üret + verify + raporla, ama MQTT'ye yayın yapma" modu. `--dry-run` flag'i veya `mqtt.publish: false` ile aktif olur. |
| **Force** | Verifier başarısız olsa bile yayını zorla başlat. `--force` flag'i. Önerilmez. |
| **Cancel token** | Realtime/accelerated publisher'ların `Ctrl+C` ile düzgün kapanmasını sağlayan basit bir `{ cancelled: false }` objesi. |
| **All-pins-1 filter** | Defensive bir filtre: 6 pin'in hepsi 1 olan mesajlar atlanır. Engine zaten üretmez ama her ihtimale karşı `MessageBuilder.toMessages()` kontrol eder. |
| **Gap-finding** | `errorInject` handler'ının pulse yerleştirme algoritması. Cycle içinde çakışma olmayacak temiz bir aralık arar. |
| **Early return** | Consumer kodunda failed pin tespit edildiğinde entry/exit bloklarını atlama davranışı (`new_smt_analysis.ts:174-178`). Bu yüzden hata pulse'u entry/exit transition'ı ile çakışamaz. |
| **Wire compat** (wire compatibility) | Engine output'unun consumer için anlamlı kalması. Pin değerleri, mesaj şekli, init mesajı sırası vs. değişmemeli. |

---

## Sorun giderme

### "Verification failed"

`runner` Verifier'ın hata bulduğunu söylüyor. Sebepler:

- **Bottleneck cycle çok yüksek** + downstream makine cycle'ı çok düşük →
  pin çakışması. Çözüm: `cycleStdOverride` koy veya `toBoard` aralığını daralt.
- **Breakdown durationSec çok büyük** ve birden çok board'a yayılıyor → çoklu
  gap. Çözüm: tek board'da kal, küçük tut.
- **Birden fazla event aynı board'a binmiş** → handler'lar çakışıyor.
  Dry-run et, OEE tablosuna bak, anormallik göründüğünde event'leri tek tek
  yorum satırına al.

`--force` kullanarak yine de yayınlanabilir, ama önerilmez.

### "errorInject: no clear gap"

Handler error pulse için temiz aralık bulamadı. Sebep: makinenin cycle'ı çok
kısa veya o gateway'de çok yoğun trafik. Çözümler:

- `recoverySec`'i azalt (default 5 → 2)
- `cycleMean` daha yüksek bir senaryoda dene
- Başka bir board'a kaydır

### "Mode 'realtime' MQTT'ye bağlanamadan fail-fast"

Bu **bug değil, feature**. Publisher mode validation MQTT.connect()'ten
önce yapılır, yanlış mode değeri verilirse boşuna bağlanmaz.

### Wizard windows'ta donmuş gibi görünüyor

`Ctrl+C` ile çık. Eğer terminal renderer buffering yapıyorsa dosyayı
elle yaz (yukarıda [Config dosyası elle yazma](#config-dosyası-elle-yazma)
bölümü) — wizard sadece bir kolaylık katmanı, zorunlu değil.

### Tek mesaj ile spot-check

```bash
# Üret + JSON'a dump et
node src/scenarios/runner.js -s normal --dry-run --out /tmp/preview.json

# İlk error mesajını bul
node -e "
const m = require('/tmp/preview.json');
const err = m.find(x => x.smema_in3 === 0 || x.smema_in6 === 0);
console.log(err || 'No error messages');
console.log('Total:', m.length);
"
```

---

## Gereksinimler

- Node.js 18+
- MongoDB 4.4+ (sadece `app.js` `DATA_SOURCE=mongodb` için)
- MQTT broker erişimi (default: `134.122.68.112:1883` — `MQTTClient.js`'te hardcoded)
