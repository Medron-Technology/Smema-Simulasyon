/**
 * Smema-Simulasyon HTTP API server.
 *
 * Wraps the existing scenario engine (executeScenario) so the IoTrack
 * frontend (or any other internal tool) can drive the simulator over REST
 * instead of CLI/wizard.
 *
 * Design notes:
 * - Express + CORS, no other deps. Stateless except for an in-memory run map.
 * - Single concurrency: one run at a time. Second POST /runs → 409 Conflict.
 * - In-memory run history (~20 latest); lost on restart (acceptable for demo).
 * - Live MQTT publish guarded by SIMULATOR_ALLOW_LIVE_PUBLISH=true (default false).
 * - Run launched fire-and-forget via setImmediate after responding 202.
 *
 * Env vars:
 *   SIMULATOR_PORT                  default 7070
 *   SIMULATOR_CORS_ORIGIN           comma-separated, default localhost:3000+192.168.6.31:3000
 *   SIMULATOR_ALLOW_LIVE_PUBLISH    'true' to permit non-test MQTT publishes
 *
 * Usage: npm run server
 */
require("dotenv").config();

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");

const { executeScenario, listAvailableScenarios } = require("./scenarios/runner");
const { serializeConfig } = require("./scenarios/configSerializer");
const lineDef = require("./scenarios/configs/_line");

const CONFIGS_DIR = path.join(__dirname, "scenarios", "configs");
const PORT = Number(process.env.SIMULATOR_PORT) || 7070;
const ALLOW_LIVE = process.env.SIMULATOR_ALLOW_LIVE_PUBLISH === "true";
const CORS_ORIGINS = (process.env.SIMULATOR_CORS_ORIGIN ||
  "http://localhost:3000,http://192.168.6.31:3000")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const SERVER_VERSION = "1.0.0";
const STARTED_AT = Date.now();
const NAME_REGEX = /^[a-z0-9][a-z0-9-]*$/i;

// ─── Handler schemas (hardcoded — wizard hint text mirrored) ───
//
// Frontend wizard tab uses this to render dynamic event sub-forms.
// Field types: int | number | string | boolean | machine | intList
const HANDLER_SCHEMAS = [
  {
    type: "idleGap",
    label: "Hat boş kalsın (mola / ürün geçişi)",
    phase: "timeline",
    description: "Hat belirli bir board'dan sonra boş kalsın",
    fields: [
      { name: "afterBoard", type: "int", label: "afterBoard", hint: "Hangi board'dan SONRA hat boş kalsın? (1-tabanlı)", min: 1, default: 10 },
      { name: "minSec", type: "int", label: "minSec", hint: "Boş kalma süresinin alt sınırı (saniye).", min: 1, default: 600 },
      { name: "maxSec", type: "int", label: "maxSec", hint: "Boş kalma süresinin üst sınırı (saniye).", min: 1, default: 1200 },
      { name: "reason", type: "string", label: "reason", hint: "Bu boşluğun nedeni (etiket).", default: "break" },
    ],
  },
  {
    type: "bottleneck",
    label: "Bir makine yavaşlasın (darboğaz)",
    phase: "timeline",
    description: "Bir makine kasten yavaşlasın (kapasite testi, darboğaz)",
    fields: [
      { name: "machine", type: "machine", label: "machine", hint: "Hangi makine yavaşlasın?" },
      { name: "cycleMeanOverride", type: "int", label: "cycleMeanOverride (sec)", hint: "Yeni cycle ortalaması (saniye). Baseline ~455 sn, 700 = ~%50 yavaş.", min: 1, default: 700 },
      { name: "cycleStdOverride", type: "number", label: "cycleStdOverride (sec)", hint: "Yeni standart sapma (saniye). Boş bırak = makinenin default'u korunur.", optional: true },
      { name: "fromBoard", type: "int", label: "fromBoard", hint: "Yavaşlama hangi board'da başlasın? (1-tabanlı)", min: 1, default: 1 },
      { name: "toBoard", type: "int", label: "toBoard", hint: "Yavaşlama hangi board'a kadar sürsün? (dahil)", min: 1, default: 35 },
    ],
  },
  {
    type: "breakdown",
    label: "Bir makine arızalansın",
    phase: "timeline",
    description: "Bir makine bir süre arızalansın (plansız duruş)",
    fields: [
      { name: "machine", type: "machine", label: "machine", hint: "Hangi makine arızalansın?" },
      { name: "atBoard", type: "int", label: "atBoard", hint: "Hangi board'da arızalansın? (1-tabanlı)", min: 1, default: 17 },
      { name: "durationSec", type: "int", label: "durationSec", hint: "Arıza süresi (saniye). 600 = 10 dakika.", min: 1, default: 600 },
    ],
  },
  {
    type: "shiftChange",
    label: "Vardiya değişimi (tüm hat duraksın)",
    phase: "timeline",
    description: "Tüm hat duraksın (vardiya değişimi, planlı duruş)",
    fields: [
      { name: "atBoard", type: "int", label: "atBoard", hint: "Vardiya değişimi hangi board'da olsun? (1-tabanlı, tüm hat duraklar)", min: 1, default: 17 },
      { name: "durationMin", type: "int", label: "durationMin", hint: "Vardiya değişimi süresi (dakika).", min: 1, default: 15 },
      { name: "reason", type: "string", label: "reason", hint: "Bu duraksamanın nedeni (etiket).", default: "vardiya değişimi" },
    ],
  },
  {
    type: "errorInject",
    label: "BOARD_FAILED hatası tetikle",
    phase: "events",
    description: "Belirli board'larda BOARD_FAILED hatası tetiklensin",
    fields: [
      { name: "machine", type: "machine", label: "machine", hint: "Hangi makinede hata olsun?" },
      { name: "atBoards", type: "intList", label: "atBoards", hint: "Hangi board'larda hata olsun? Virgülle ayır (örn: 5,12,20)" },
      { name: "recoverySec", type: "int", label: "recoverySec", hint: "Hata pin'i kaç saniye 0'da kalsın? Bu süre sonunda pin tekrar 1'e çekilir. Default 5 sn yeterli.", min: 1, default: 5 },
    ],
  },
];

// ─── In-memory run state ───

const runs = new Map(); // runId → { runId, status, startedAt, completedAt?, scenarioName, mode, report?, error?, durationMs? }
const runOrder = []; // newest-first
const MAX_HISTORY = 20;
let activeRunId = null;

function recordRun(entry) {
  runs.set(entry.runId, entry);
  runOrder.unshift(entry.runId);
  while (runOrder.length > MAX_HISTORY) {
    const dropId = runOrder.pop();
    runs.delete(dropId);
  }
}

// ─── Express app setup ───

const app = express();
app.use(cors({ origin: CORS_ORIGINS, credentials: false }));
app.use(express.json({ limit: "1mb" }));

// ─── Helpers ───

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

function loadScenarioFresh(name) {
  if (!NAME_REGEX.test(name)) {
    throw new HttpError(400, "Invalid scenario name", { name });
  }
  const filePath = path.join(CONFIGS_DIR, `${name}.js`);
  if (!fs.existsSync(filePath)) {
    throw new HttpError(404, "Scenario not found", { name });
  }
  // Bust require cache so saved edits are picked up
  delete require.cache[require.resolve(filePath)];
  // eslint-disable-next-line global-require
  return require(filePath);
}

// ─── Routes ───

app.get(
  "/health",
  asyncHandler(async (req, res) => {
    res.json({
      ok: true,
      version: SERVER_VERSION,
      uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
      activeRunId,
      allowLivePublish: ALLOW_LIVE,
    });
  })
);

app.get(
  "/scenarios",
  asyncHandler(async (req, res) => {
    res.json({ scenarios: listAvailableScenarios() });
  })
);

app.get(
  "/scenarios/:name",
  asyncHandler(async (req, res) => {
    const config = loadScenarioFresh(req.params.name);
    // Strip the line ref because it's a circular shared object — frontend
    // gets the line via /line endpoint instead
    const { line, ...rest } = config;
    res.json({ config: rest });
  })
);

app.post(
  "/scenarios",
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const { name, overwrite, ...rest } = body;
    if (!name || typeof name !== "string" || !NAME_REGEX.test(name)) {
      throw new HttpError(400, "Invalid scenario name", { name });
    }
    if (name.startsWith("_")) {
      throw new HttpError(400, "Reserved name", { name });
    }
    const filePath = path.join(CONFIGS_DIR, `${name}.js`);
    if (fs.existsSync(filePath) && !overwrite) {
      throw new HttpError(409, "Scenario already exists", { name, hint: "Set overwrite=true to replace" });
    }
    // Validate minimum required fields
    if (!rest.run || typeof rest.run.totalBoards !== "number") {
      throw new HttpError(400, "Missing run.totalBoards", { rest });
    }
    if (!rest.output || !rest.output.mode) {
      throw new HttpError(400, "Missing output.mode", { rest });
    }
    // Compose config object passed to serializer (line is added by template)
    const cfg = {
      name,
      description: rest.description || "",
      run: rest.run,
      output: rest.output,
      mqtt: rest.mqtt || { topicPrefix: "smema", testMode: true, publish: true },
      noise: rest.noise || { cycleJitterFactor: 1.0, transferJitterFactor: 1.0 },
      events: Array.isArray(rest.events) ? rest.events : [],
    };
    fs.writeFileSync(filePath, serializeConfig(cfg), "utf-8");
    res.status(201).json({ saved: true, name, path: filePath });
  })
);

app.get(
  "/handlers",
  asyncHandler(async (req, res) => {
    res.json({ handlers: HANDLER_SCHEMAS });
  })
);

app.get(
  "/line",
  asyncHandler(async (req, res) => {
    res.json({
      gateways: lineDef.gateways,
      machines: lineDef.machines,
      initialPinStates: lineDef.initialPinStates,
    });
  })
);

app.post(
  "/runs",
  asyncHandler(async (req, res) => {
    if (activeRunId) {
      throw new HttpError(409, "A run is already in progress", { activeRunId });
    }

    const body = req.body || {};
    const {
      scenario,
      config: inlineConfig,
      dryRun = true,
      force = false,
      modeOverride,
      speedOverride,
      testMode,
    } = body;

    if (!scenario && !inlineConfig) {
      throw new HttpError(400, "Either `scenario` or `config` must be provided");
    }
    if (scenario && inlineConfig) {
      throw new HttpError(400, "Provide only one of `scenario` or `config`");
    }

    // Resolve config
    let resolvedConfig;
    let scenarioName;
    if (scenario) {
      resolvedConfig = loadScenarioFresh(scenario);
      scenarioName = scenario;
    } else {
      // Inline config — must include the shared line definition
      resolvedConfig = { ...inlineConfig, line: lineDef };
      scenarioName = inlineConfig.name || "(inline)";
    }

    // Apply overrides (shallow-clone nested objects so we don't mutate the cached require)
    resolvedConfig = {
      ...resolvedConfig,
      output: { ...resolvedConfig.output },
      mqtt: { ...resolvedConfig.mqtt },
    };
    if (modeOverride) resolvedConfig.output.mode = modeOverride;
    if (speedOverride != null) {
      resolvedConfig.output.mode = "accelerated";
      resolvedConfig.output.speedMultiplier = Number(speedOverride);
    }
    if (typeof testMode === "boolean") resolvedConfig.mqtt.testMode = testMode;

    // Live publish guard — server-side hard stop
    if (!dryRun && resolvedConfig.mqtt.testMode === false && !ALLOW_LIVE) {
      throw new HttpError(403, "Live MQTT publish is disabled", {
        hint: "Set SIMULATOR_ALLOW_LIVE_PUBLISH=true on the simulator to enable",
      });
    }

    // Register run
    const runId = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    const runEntry = {
      runId,
      status: "pending",
      startedAt,
      scenarioName,
      mode: resolvedConfig.output.mode,
      dryRun,
      testMode: resolvedConfig.mqtt.testMode,
    };
    recordRun(runEntry);
    activeRunId = runId;

    // Respond immediately
    res.status(202).json({ runId, status: "pending" });

    // Fire-and-forget execution
    setImmediate(async () => {
      runEntry.status = "running";
      try {
        const report = await executeScenario(resolvedConfig, {
          dryRun,
          force,
          silent: true,
        });
        runEntry.status = "completed";
        runEntry.completedAt = new Date().toISOString();
        runEntry.durationMs = Date.parse(runEntry.completedAt) - Date.parse(runEntry.startedAt);
        runEntry.report = report;
      } catch (err) {
        runEntry.status = "failed";
        runEntry.completedAt = new Date().toISOString();
        runEntry.durationMs = Date.parse(runEntry.completedAt) - Date.parse(runEntry.startedAt);
        runEntry.error = {
          message: err.message || String(err),
          code: err.code,
        };
        // Log to stderr so operators can debug
        console.error(`[run ${runId}] failed:`, err);
      } finally {
        activeRunId = null;
      }
    });
  })
);

app.get(
  "/runs",
  asyncHandler(async (req, res) => {
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 20));
    const list = runOrder.slice(0, limit).map((id) => {
      const r = runs.get(id);
      return {
        runId: r.runId,
        status: r.status,
        startedAt: r.startedAt,
        completedAt: r.completedAt,
        durationMs: r.durationMs,
        scenarioName: r.scenarioName,
        mode: r.mode,
        dryRun: r.dryRun,
        testMode: r.testMode,
        totalMessages: r.report?.generation?.totalMessages,
        verificationOk: r.report?.verification?.ok,
        bottleneck: r.report?.bottleneck?.name,
        error: r.error?.message,
      };
    });
    res.json({ runs: list, activeRunId });
  })
);

app.get(
  "/runs/:runId",
  asyncHandler(async (req, res) => {
    const r = runs.get(req.params.runId);
    if (!r) throw new HttpError(404, "Run not found", { runId: req.params.runId });
    res.json(r);
  })
);

// ─── 404 handler ───
app.use((req, res) => {
  res.status(404).json({ error: "Not found", path: req.path });
});

// ─── Global error handler ───
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  const payload = { error: err.message || "Internal server error" };
  if (err.code) payload.code = err.code;
  if (err.details) payload.details = err.details;
  if (status >= 500) console.error("[server]", err);
  res.status(status).json(payload);
});

// ─── Start ───
app.listen(PORT, () => {
  console.log(`[simulator] listening on http://localhost:${PORT}`);
  console.log(`[simulator] CORS origins: ${CORS_ORIGINS.join(", ")}`);
  console.log(`[simulator] live publish: ${ALLOW_LIVE ? "ENABLED" : "disabled (set SIMULATOR_ALLOW_LIVE_PUBLISH=true to enable)"}`);
});
