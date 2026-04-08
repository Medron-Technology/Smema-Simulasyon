/**
 * Serializes a wizard/server scenario config into a requirable JS module.
 *
 * Extracted from wizard.js so that both the interactive wizard AND the HTTP
 * server (src/server.js) can write configs/<name>.js files using the exact
 * same format. Pure function — no side effects.
 *
 * The output is a real JS module: starts with `const line = require("./_line")`
 * so the saved file is human-readable and editable, and the engine can
 * require() it back unchanged.
 */
function serializeConfig(cfg) {
  const stringify = (obj) => JSON.stringify(obj, null, 2).replace(/\n/g, "\n  ");
  return `/**
 * ${new Date().toISOString()} tarihinde oluşturuldu.
 *
 * Bu dosyayı elle düzenleyebilirsin — gerçek bir JS modülüdür ve
 * ScenarioEngine tarafından require edilerek yüklenir.
 */
const line = require("./_line");

module.exports = {
  name: ${JSON.stringify(cfg.name)},
  description: ${JSON.stringify(cfg.description)},

  line,

  run: ${stringify(cfg.run)},

  output: ${stringify(cfg.output)},

  mqtt: ${stringify(cfg.mqtt)},

  noise: ${stringify(cfg.noise)},

  events: ${stringify(cfg.events)},
};
`;
}

module.exports = { serializeConfig };
