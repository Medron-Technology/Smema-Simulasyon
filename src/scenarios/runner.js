/**
 * CLI entry point for the parametric SMEMA scenario engine.
 *
 * Usage:
 *   node src/scenarios/runner.js -s <name> [--mode <m>] [--speed <n>] [--dry-run] [--out <path>] [--report <path>] [--force]
 *
 * Examples:
 *   node src/scenarios/runner.js                              # default: normal scenario, batch mode
 *   node src/scenarios/runner.js -s normal --dry-run
 *   node src/scenarios/runner.js -s normal --out ./preview.json
 *   node src/scenarios/runner.js -s normal --report ./report.json
 *   node src/scenarios/runner.js -s normal --mode batch
 *
 * Also exports `executeScenario(config, opts)` for use by wizard.js or tests.
 */
const fs = require("fs");
const path = require("path");
const minimist = require("minimist");

const ScenarioEngine = require("./engine/ScenarioEngine");
const Reporter = require("./engine/Reporter");
const ScenarioPublisher = require("./publisher/ScenarioPublisher");
const MQTTClient = require("../mqtt/MQTTClient");

require("dotenv").config();

// ─── Pretty printers ───

function printHeader(title) {
  console.log(`\n${title}`);
  console.log("─".repeat(110));
}

function printSummary(report) {
  printHeader("📋 Scenario Summary");
  const s = report.scenario;
  const g = report.generation;
  const t = report.timing;
  console.log(`   Name:           ${s.name}`);
  if (s.description) console.log(`   Description:    ${s.description}`);
  console.log(`   Mode:           ${s.mode}${s.speedMultiplier && s.speedMultiplier !== 1 ? " ×" + s.speedMultiplier : ""}`);
  console.log(`   Test mode:      ${s.testMode ? "ON (smema/gateway/packet/test)" : "OFF (smema/gateway/packet)"}`);
  console.log(`   Seed:           ${s.seed ?? "(unseeded)"}`);
  console.log(`   Events:         ${g.eventCount}`);
  console.log(`   Time range:     ${t.firstTimestamp} → ${t.lastTimestamp}`);
  console.log(`   Total span:     ${t.totalDurationMin.toFixed(1)} dk  /  PPT: ${t.pptMin.toFixed(1)} dk`);
  console.log("─".repeat(110));
}

function printGenerationStats(report) {
  printHeader("📦 Generation");
  const g = report.generation;
  const th = report.throughput;
  console.log(`   Total messages:        ${g.totalMessages}`);
  console.log(`     ├─ init:             ${g.initMessages}    (one per gateway, primes Redis)`);
  console.log(`     ├─ entry/exit:       ${g.transitionMessages}`);
  console.log(`     ├─ error pulses:     ${g.errorMessages}    (in3/in6 → 0, BOARD_FAILED triggers)`);
  console.log(`     └─ error recovery:   ${g.errorRecoveryMessages}    (in3/in6 → 1)`);
  console.log(`   Total boards:          ${th.totalBoards}`);
  console.log(`   Line throughput:       ${th.lineThroughputBoardsPerHour.toFixed(2)} board/saat`);
  console.log(`   Avg cycle/board:       ${th.avgCycleSecPerBoard.toFixed(1)} sn`);
  console.log("─".repeat(110));
}

function printVerification(report) {
  printHeader("🔍 Verification");
  for (const m of report.perMachine) {
    const status = m.verifierOk ? "✅" : "❌";
    console.log(
      `   ${status} ${m.name.padEnd(4)} (id:${String(m.id).padStart(2)})  entries=${m.entryCount}/${report.verification.expected}  exits=${m.exitCount}/${report.verification.expected}`
    );
  }
  if (report.verification.allOnesViolations > 0) {
    console.log(`   ⚠️  All-pins-1 violations: ${report.verification.allOnesViolations}`);
  }
  console.log(`   Overall: ${report.verification.ok ? "✅ PASS" : "❌ FAIL"}`);
  console.log("─".repeat(110));
}

function printPerMachine(report) {
  printHeader("📊 Per-Machine Metrics");
  console.log(
    "   Machine     | Runtime | Avail   | ICT  | AvgCycle | Perf    | OEE     | bph    | Errors"
  );
  console.log("─".repeat(110));
  const pad = (s, n) => String(s).padEnd(n);
  for (const m of report.perMachine) {
    console.log(
      `   ${pad(m.name + " (id:" + m.id + ")", 12)}| ` +
        `${pad((m.runtimeMs / 60000).toFixed(0) + " dk", 8)}| ` +
        `${pad((m.availability * 100).toFixed(1) + "%", 8)}| ` +
        `${pad((m.idealCycleMs / 1000).toFixed(0) + "s", 5)}| ` +
        `${pad((m.avgCycleMs / 1000).toFixed(0) + "s", 9)}| ` +
        `${pad((m.performance * 100).toFixed(1) + "%", 8)}| ` +
        `${pad((m.oee * 100).toFixed(1) + "%", 8)}| ` +
        `${pad(m.throughputBoardsPerHour.toFixed(1), 7)}| ` +
        `${m.errorCount > 0 ? "⚠ " + m.errorCount : "0"}`
    );
  }
  console.log("─".repeat(110));
  if (report.bottleneck) {
    console.log(
      `   🐌 Bottleneck: ${report.bottleneck.name} (OEE ${(report.bottleneck.oee * 100).toFixed(1)}%, avail ${(report.bottleneck.availability * 100).toFixed(1)}%, perf ${(report.bottleneck.performance * 100).toFixed(1)}%)`
    );
  }
}

function printGatewayDistribution(report) {
  printHeader("📡 Gateway Distribution");
  for (const [id, gw] of Object.entries(report.perGateway)) {
    const errFlag = gw.errorCount > 0 ? `   ⚠ ${gw.errorCount} error msgs` : "";
    console.log(
      `   ${id.padEnd(8)} (${gw.mac})  ${String(gw.messageCount).padStart(4)} messages${errFlag}`
    );
  }
  console.log("─".repeat(110));
}

function printReport(report) {
  printSummary(report);
  printGenerationStats(report);
  printVerification(report);
  printPerMachine(report);
  printGatewayDistribution(report);
}

// ─── executeScenario: shared by runner CLI and wizard ───

/**
 * Generate, verify, optionally publish a scenario. Returns the report.
 *
 * @param {Object} config - scenario config (will be normalized by ScenarioEngine)
 * @param {Object} [opts]
 * @param {boolean} [opts.dryRun]    - if true, skip MQTT publish
 * @param {boolean} [opts.force]     - publish even if Verifier fails
 * @param {string}  [opts.outPath]   - write generated messages to JSON
 * @param {string}  [opts.reportPath] - write report to JSON
 * @param {boolean} [opts.silent]    - suppress pretty-print to stdout
 * @returns {Promise<Object>} the structured report
 */
async function executeScenario(config, opts = {}) {
  // Shallow-clone nested sections so caller's config object isn't mutated
  config.output = { ...config.output };
  config.mqtt = { ...config.mqtt };

  const engine = new ScenarioEngine(config);
  const messages = engine.generate();
  const verification = engine.verify();
  const oee = engine.expectedOEE();

  const reporter = new Reporter(engine.config);
  const report = reporter.build({
    boardTimes: engine.boardTimes,
    messages,
    verification,
    oee,
  });

  if (!opts.silent) printReport(report);

  // Optional artifact dumps
  if (opts.outPath) {
    const outPath = path.resolve(opts.outPath);
    fs.writeFileSync(outPath, JSON.stringify(messages, null, 2), "utf-8");
    const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
    console.log(`\n💾 Messages: ${outPath} (${sizeKb} KB, ${messages.length} msgs)`);
  }
  if (opts.reportPath) {
    const reportPath = path.resolve(opts.reportPath);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf-8");
    console.log(`💾 Report:   ${reportPath}`);
  }

  // Dry-run short-circuit
  if (opts.dryRun || !config.mqtt.publish) {
    console.log("\n🧪 Dry-run — not publishing to MQTT.");
    return report;
  }

  if (!verification.ok && !opts.force) {
    console.error("\n❌ Verification failed. Use --force to publish anyway.");
    const err = new Error("Verification failed");
    err.code = "VERIFICATION_FAILED";
    throw err;
  }

  // Validate publisher mode BEFORE connecting to MQTT (fail-fast)
  const publisher = ScenarioPublisher.create(config, null);

  const mqtt = new MQTTClient();
  await mqtt.connect();
  publisher.mqtt = mqtt;

  const cancelToken = { cancelled: false };
  const sigintHandler = () => {
    console.log("\n🛑 Cancellation requested...");
    cancelToken.cancelled = true;
  };
  process.on("SIGINT", sigintHandler);

  try {
    const result = await publisher.publish(messages, cancelToken);
    printHeader("📤 MQTT Publish Result");
    console.log(`   Total:   ${result.total}`);
    console.log(`   Success: ${result.success}`);
    console.log(`   Errors:  ${result.errors}`);
    if (result.errors > 0 && result.errorDetails?.length) {
      console.log("   First errors:");
      for (const e of result.errorDetails.slice(0, 5)) console.log(`     - ${e}`);
    }
    console.log("─".repeat(110));
  } finally {
    process.off("SIGINT", sigintHandler);
    await mqtt.disconnect();
  }

  console.log("\n✅ Done.");
  return report;
}

// ─── CLI ───

function printHelp() {
  console.log(`
SMEMA Scenario Runner

Usage:
  node src/scenarios/runner.js [options]

Options:
  -s, --scenario <name>     Scenario config name (loads configs/<name>.js). Default: normal
  -m, --mode <mode>         Override output mode: batch | realtime | accelerated
      --speed <multiplier>  Force accelerated mode with this multiplier
      --dry-run             Generate + verify + print report; do NOT publish
  -o, --out <path>          Write generated messages to JSON
      --report <path>       Write structured report to JSON
      --force               Publish even if Verifier reports failures
  -h, --help                Show this message

Examples:
  node src/scenarios/runner.js -s normal --dry-run
  node src/scenarios/runner.js -s bottleneck-m5 --mode accelerated --speed 50
  node src/scenarios/runner.js -s error-demo --report ./report.json
`);
}

function listAvailableScenarios() {
  const dir = path.join(__dirname, "configs");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".js") && !f.startsWith("_"))
    .map((f) => f.replace(/\.js$/, ""));
}

async function main() {
  const argv = minimist(process.argv.slice(2), {
    string: ["scenario", "mode", "out", "report"],
    boolean: ["dry-run", "force", "help"],
    alias: { s: "scenario", m: "mode", o: "out", h: "help" },
    default: {
      scenario: "normal",
      "dry-run": false,
      force: false,
    },
  });

  if (argv.help) {
    printHelp();
    return;
  }

  const configPath = path.join(__dirname, "configs", `${argv.scenario}.js`);
  if (!fs.existsSync(configPath)) {
    console.error(`❌ Scenario config not found: ${configPath}`);
    console.error(`   Available: ${listAvailableScenarios().join(", ")}`);
    process.exit(1);
  }
  const config = require(configPath);

  // CLI overrides
  config.output = { ...config.output };
  config.mqtt = { ...config.mqtt };
  if (argv.mode) config.output.mode = argv.mode;
  if (argv.speed != null) {
    config.output.mode = "accelerated";
    config.output.speedMultiplier = Number(argv.speed);
  }
  if (argv["dry-run"]) config.mqtt.publish = false;

  console.log(`🚀 SMEMA Scenario Runner`);
  console.log(`📦 Loading: ${configPath}`);

  try {
    await executeScenario(config, {
      dryRun: argv["dry-run"],
      force: argv.force,
      outPath: argv.out,
      reportPath: argv.report,
    });
  } catch (err) {
    if (err.code === "VERIFICATION_FAILED") process.exit(2);
    throw err;
  }
}

// Export for wizard.js / tests
module.exports = { executeScenario, printReport, listAvailableScenarios };

// Run as CLI only when invoked directly
if (require.main === module) {
  main().catch((err) => {
    console.error("❌ Fatal:", err);
    process.exit(1);
  });
}
