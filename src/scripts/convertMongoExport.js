const fs = require("fs");
const path = require("path");

/**
 * MongoDB export JSON dosyasını MQTT'ye uygun formata dönüştürür
 *
 * Kullanım: node src/scripts/convertMongoExport.js <girdi_dosyası> [çıktı_dosyası]
 */

const inputFile = process.argv[2];
const outputFile =
  process.argv[3] ||
  path.join(__dirname, "../scenarios/smema_data.json");

if (!inputFile) {
  console.error("Kullanım: node src/scripts/convertMongoExport.js <girdi_dosyası> [çıktı_dosyası]");
  process.exit(1);
}

console.log(`📂 Girdi dosyası: ${inputFile}`);
console.log(`📂 Çıktı dosyası: ${outputFile}`);

const raw = fs.readFileSync(inputFile, "utf-8");
const mongoData = JSON.parse(raw);

console.log(`📊 ${mongoData.length} kayıt okundu`);

// MongoDB export formatını MQTT-ready formata dönüştür
const mqttData = mongoData.map((record) => ({
  gm: record.gm,
  smema_in1: record.smema_in1,
  smema_in2: record.smema_in2,
  smema_in3: record.smema_in3,
  smema_in4: record.smema_in4,
  smema_in5: record.smema_in5,
  smema_in6: record.smema_in6,
  machine_ready_signal: record.machine_ready_signal,
  timestamp: record.timestamp?.$date || record.timestamp,
}));

// Timestamp'e göre sırala
mqttData.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

// Çıktı klasörünü oluştur
fs.mkdirSync(path.dirname(outputFile), { recursive: true });

fs.writeFileSync(outputFile, JSON.stringify(mqttData, null, 2), "utf-8");

console.log(`✅ ${mqttData.length} kayıt dönüştürüldü ve kaydedildi: ${outputFile}`);
console.log(`📄 Örnek kayıt:`);
console.log(JSON.stringify(mqttData[0], null, 2));
