const DataRetriever = require("./services/DataRetriever");
const MQTTClient = require("./mqtt/MQTTClient");
require("dotenv").config();

// Veri kaynağı: "json" veya "mongodb"
const DATA_SOURCE = process.env.DATA_SOURCE || "json";
const JSON_FILE_PATH =
  process.env.JSON_FILE_PATH || "src/scenarios/smema_data.json";
// Test modu: "true" ise smema/gateway/packet/test topiğine gönderir
const IS_TEST_MODE = (process.env.TEST_MODE || "false") === "true";

/**
 * Ana uygulama sınıfı
 * @class App
 */
class App {
  constructor() {
    this.dataRetriever = new DataRetriever();
    this.mqttClient = new MQTTClient();
  }

  /**
   * Uygulamayı başlatır
   * @async
   * @function start
   * @returns {Promise<void>}
   *
   * @example
   * const app = new App();
   * await app.start();
   */
  async start() {
    try {
      console.log("🚀 SMEMA Simulasyon uygulaması başlatılıyor...");
      console.log(`📦 Veri kaynağı: ${DATA_SOURCE}`);
      console.log(`🧪 Test modu: ${IS_TEST_MODE ? "AKTIF (smema/gateway/packet/test)" : "KAPALI (smema/gateway/packet)"}`);

      let result;

      if (DATA_SOURCE === "json") {
        result = await this.startFromJSON();
      } else {
        result = await this.startFromMongoDB();
      }

      if (!result) return;

      // C4DEE2AA79A8 gateway'i için kalan ilk 10 kaydı göster
      await this.showFirst10RecordsForGateway(result);

      // MQTT bağlantısını kur ve filtrelenmiş verileri gönder
      await this.sendDataToMQTT(result);
    } catch (error) {
      console.error("❌ Uygulama başlatma hatası:", error.message);
    }
  }

  /**
   * JSON dosyasından veri yükleyerek başlatır
   * @async
   * @function startFromJSON
   * @returns {Promise<Object>} Filtreleme sonucu
   */
  async startFromJSON() {
    console.log(`📂 JSON dosyasından yükleniyor: ${JSON_FILE_PATH}`);

    const data = this.dataRetriever.loadFromJSON(JSON_FILE_PATH);
    const result = this.dataRetriever.filterJSONData(data, 2);

    console.log(`📊 Orijinal: ${result.originalCount}, Filtrelenmiş: ${result.filteredCount}`);
    return result;
  }

  /**
   * MongoDB'den veri çekerek başlatır
   * @async
   * @function startFromMongoDB
   * @returns {Promise<Object>} Filtreleme sonucu
   */
  async startFromMongoDB() {
    const connectionString =
      process.env.DATABASE_MONGO_URL ||
      "mongodb://admin:admin@192.168.6.31:27017/iotrack?authSource=admin";
    const dbName = process.env.DB_NAME || "iotrack";

    const isConnected = await this.dataRetriever.initialize(
      connectionString,
      dbName
    );

    if (!isConnected) {
      console.error("❌ MongoDB bağlantısı kurulamadı!");
      process.exit(1);
    }

    await this.fetchSpecificGateways();
    return await this.performGatewayFiltering();
  }

  /**
   * SMEMA raw logs verilerini çeker
   * @async
   * @function fetchSMEMARawLogs
   * @returns {Promise<void>}
   *
   * @example
   * await this.fetchSMEMARawLogs();
   */
  async fetchSMEMARawLogs() {
    try {
      console.log("\n📊 SMEMA Raw Logs verileri çekiliyor...\n");

      // SMEMA raw logs verilerini getir
      console.log("📋 SMEMA Raw Logs getiriliyor...");
      const rawLogs = await this.dataRetriever.getSMEMARawLogs();
      console.log(`✅ ${rawLogs.length} raw log kaydı bulundu`);

      if (rawLogs.length > 0) {
        console.log("\n📄 İlk 3 kayıt:");
        rawLogs.slice(0, 3).forEach((log, index) => {
          console.log(`\n--- Kayıt ${index + 1} ---`);
          console.log(JSON.stringify(log, null, 2));
        });

        // Son kayıtları göster
        if (rawLogs.length > 3) {
          console.log(`\n... ve ${rawLogs.length - 3} kayıt daha`);
        }
      } else {
        console.log("⚠️  SMEMA raw logs koleksiyonunda veri bulunamadı");
      }

      // Sayfalama ile veri getir (son 10 kayıt)
      console.log("\n📄 Son 10 kayıt getiriliyor...");
      const recentLogs = await this.dataRetriever.getRecordsWithPagination(
        "smema_raw_logs",
        {},
        1,
        10
      );
      console.log(
        `✅ Son 10 kayıt getirildi, toplam ${recentLogs.pagination.totalCount} kayıt mevcut`
      );

      console.log("\n✅ SMEMA Raw Logs veri çekme işlemi tamamlandı!");
    } catch (error) {
      console.error("❌ SMEMA Raw Logs veri çekme hatası:", error.message);
    }
  }

  /**
   * Sadece belirli gateway'lerin verilerini çeker
   * @async
   * @function fetchSpecificGateways
   * @returns {Promise<void>}
   *
   * @example
   * await this.fetchSpecificGateways();
   */
  async fetchSpecificGateways() {
    try {
      console.log("\n🎯 Belirli Gateway'lerin verileri çekiliyor...\n");

      // İstenen gateway'ler
      const targetGateways = [
        "C4DEE2AA79A8", // gw0
        "3C8A1F563CA4", // gw1
        "3C8A1F173250", // gw2
        "3C8A1F17FBB8", // gw3
        "3C8A1F56856C", // gw4
      ];

      console.log("📡 Hedef Gateway'ler:");
      targetGateways.forEach((gw, index) => {
        console.log(`   ${index}: ${gw}`);
      });

      // 2025-10-09 tarihi için createdAt filtresi oluştur
      const targetDate = new Date("2025-10-09");
      const startDate = new Date(targetDate);
      startDate.setHours(0, 0, 0, 0); // Günün başlangıcı
      const endDate = new Date(targetDate);
      endDate.setDate(endDate.getDate() + 1); // Bir sonraki günün başlangıcı
      endDate.setHours(0, 0, 0, 0);

      console.log(
        `📅 Tarih filtresi: ${startDate.toISOString()} - ${endDate.toISOString()}`
      );

      // createdAt filtresi
      const createdAtFilter = {
        createdAt: {
          $gte: startDate,
          $lt: endDate,
        },
      };

      // Her gateway için veri sayısını kontrol et
      for (const gateway of targetGateways) {
        const filter = {
          gm: gateway,
          ...createdAtFilter,
        };
        const gatewayData = await this.dataRetriever.getSMEMARawLogs(filter);
        console.log(
          `📊 Gateway ${gateway}: ${gatewayData.length} kayıt (2025-10-09)`
        );
      }

      // Tüm hedef gateway'lerin toplam verisini çek
      const allTargetData = await this.dataRetriever.getSMEMARawLogs({
        gm: { $in: targetGateways },
        ...createdAtFilter,
      });

      console.log(
        `\n✅ Toplam hedef gateway verisi: ${allTargetData.length} kayıt (2025-10-09)`
      );
      console.log("🎯 Sadece bu gateway'lerin verileri ile çalışılacak");
    } catch (error) {
      console.error("❌ Belirli gateway verileri çekme hatası:", error.message);
    }
  }

  /**
   * Gateway bazında eleme işlemi yapar
   * @async
   * @function performGatewayFiltering
   * @returns {Promise<void>}
   *
   * @example
   * await this.performGatewayFiltering();
   */
  async performGatewayFiltering() {
    try {
      console.log(
        "\n🔍 SMEMA değişiklik bazında eleme işlemi başlatılıyor...\n"
      );

      // SMEMA değişiklik bazında eleme işlemini çalıştır (simülasyon modu - gerçekten silmez)
      const result = await this.dataRetriever.performGatewayFiltering(
        "gm", // Gateway alanı
        2, // Aynı değerli mesajlardan maksimum tutulacak sayı
        "timestamp", // Sıralama alanı
        false // Gerçekten silme (false = sadece simülasyon)
      );

      console.log("\n📊 Eleme İşlemi Sonuçları:");
      console.log(`📋 Orijinal kayıt sayısı: ${result.originalCount}`);
      console.log(`✅ Filtreleme sonrası: ${result.filteredCount}`);
      console.log(
        `🗑️  Silinecek kayıt sayısı: ${
          result.originalCount - result.filteredCount
        }`
      );
      console.log(
        `⚠️  Gerçekten silindi mi: ${
          result.actuallyDeleted ? "Evet" : "Hayır (Simülasyon)"
        }`
      );

      // Gateway bazında detaylı analiz
      console.log("\n📡 Gateway Bazında Analiz:");
      const gatewayStats = {};
      result.filteredData.forEach((record) => {
        const gateway = record.gm;
        if (!gatewayStats[gateway]) {
          gatewayStats[gateway] = 0;
        }
        gatewayStats[gateway]++;
      });

      Object.keys(gatewayStats).forEach((gateway) => {
        console.log(
          `📡 Gateway ${gateway}: ${gatewayStats[gateway]} kayıt tutuldu`
        );
      });

      console.log("\n✅ Gateway eleme işlemi tamamlandı!");

      return result;
    } catch (error) {
      console.error("❌ Gateway eleme işlemi hatası:", error.message);
      return null;
    }
  }

  /**
   * C4DEE2AA79A8 gateway'i için kalan ilk 10 kaydı gösterir
   * @async
   * @function showFirst10RecordsForGateway
   * @returns {Promise<void>}
   *
   * @example
   * await this.showFirst10RecordsForGateway();
   */
  async showFirst10RecordsForGateway(result) {
    try {
      console.log("\n📋 C4DEE2AA79A8 Gateway'i için kalan ilk 10 kayıt:\n");

      // Filtrelenmiş verilerden C4DEE2AA79A8 gateway'ini filtrele
      const gatewayData = result.filteredData.filter(
        (record) => record.gm === "C4DEE2AA79A8"
      );

      console.log(`📊 Toplam ${gatewayData.length} kayıt bulundu`);

      if (gatewayData.length > 0) {
        console.log("\n📄 İlk 10 kayıt:");
        gatewayData.slice(0, 10).forEach((record, index) => {
          console.log(`\n--- Kayıt ${index + 1} ---`);
          console.log(`ID: ${record._id}`);
          console.log(`Timestamp: ${record.timestamp}`);
          console.log(
            `SMEMA: in1=${record.smema_in1}, in2=${record.smema_in2}, in3=${record.smema_in3}, in4=${record.smema_in4}, in5=${record.smema_in5}, in6=${record.smema_in6}`
          );
          console.log(`Machine Ready: ${record.machine_ready_signal}`);
          console.log(`Client ID: ${record.clientId}`);
        });

        if (gatewayData.length > 10) {
          console.log(`\n... ve ${gatewayData.length - 10} kayıt daha`);
        }
      } else {
        console.log("⚠️  Bu gateway için veri bulunamadı");
      }
    } catch (error) {
      console.error("❌ Gateway kayıtları gösterme hatası:", error.message);
    }
  }

  /**
   * Filtrelenmiş verileri MQTT ile gönderir
   * @async
   * @function sendDataToMQTT
   * @param {Object} result - Filtreleme sonucu
   * @returns {Promise<void>}
   *
   * @example
   * await this.sendDataToMQTT(result);
   */
  async sendDataToMQTT(result) {
    try {
      console.log("\n📤 MQTT ile veri gönderimi başlatılıyor...\n");

      if (!result || !Array.isArray(result.filteredData)) {
        console.error(
          "❌ Geçersiz filtreleme sonucu, MQTT gönderimi yapılamıyor"
        );
        return;
      }

      // MQTT bağlantısını kur
      const mqttConnected = await this.mqttClient.connect();
      if (!mqttConnected) {
        console.error("❌ MQTT bağlantısı kurulamadı!");
        return;
      }

      const gatewayRecords = result.filteredData;
      console.log(
        `📋 Toplam ${gatewayRecords.length} filtrelenmiş kayıt var (createdAt=2025-10-09)`
      );

      if (gatewayRecords.length === 0) {
        console.log("⚠️  Filtrelenmiş kayıt bulunamadı!");
        await this.mqttClient.disconnect();
        return;
      }

      const gatewayStats = gatewayRecords.reduce((acc, record) => {
        acc[record.gm] = (acc[record.gm] || 0) + 1;
        return acc;
      }, {});

      console.log("\n📡 Gateway dağılımı:");
      Object.entries(gatewayStats).forEach(([gateway, count]) => {
        console.log(`   ${gateway}: ${count} kayıt`);
      });

      // Tüm bitleri 1 olan kayıtları gönderme
      const recordsToSend = gatewayRecords.filter((r) => {
        const allOnes =
          r.smema_in1 === 1 &&
          r.smema_in2 === 1 &&
          r.smema_in3 === 1 &&
          r.smema_in4 === 1 &&
          r.smema_in5 === 1 &&
          r.smema_in6 === 1;
        return !allOnes;
      });

      console.log(
        `\n📤 Gönderilecek kayıt sayısı: ${recordsToSend.length} (tüm bitleri 1 olanlar hariç)`
      );

      let successCount = 0;
      let errorCount = 0;
      const errorDetails = [];

      // Manuel olarak 1 sn arayla mesaj gönder (orijinal sıralama korunur)
      for (let i = 0; i < recordsToSend.length; i++) {
        const original = recordsToSend[i];
        const data = { ...original }; // Veriyi kopyala

        // smema_in3 ve smema_in6 değerlerini 1 yap
        const originalIn3 = data.smema_in3;
        const originalIn6 = data.smema_in6;
        data.smema_in3 = 1;
        data.smema_in6 = 1;

        try {
          console.log(
            `\n📤 Mesaj ${i + 1}/${recordsToSend.length} gönderiliyor...`
          );
          console.log(`   Gateway: ${data.gm}, Timestamp: ${data.timestamp}`);
          console.log(
            `   SMEMA3 değeri 1 olarak ayarlandı (orijinal: ${originalIn3}), SMEMA6 değeri 1 olarak ayarlandı (orijinal: ${originalIn6})`
          );
          // Test modunda smema/gateway/packet/test, normal modda smema/gateway/packet topiğine gönderim
          await this.mqttClient.publishSMEMAData(data, "smema", IS_TEST_MODE);
          successCount++;
          console.log(`   ✅ Başarılı`);
        } catch (error) {
          errorCount++;
          const errorMsg = `Mesaj ${i + 1} hatası: ${error.message}`;
          errorDetails.push(errorMsg);
          console.error(`   ❌ ${errorMsg}`);
        }

        if (i < recordsToSend.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1000)); // 1 saniye bekle
        }
      }

      const mqttResult = {
        total: recordsToSend.length,
        success: successCount,
        errors: errorCount,
        errorDetails: errorDetails,
      };

      console.log("\n📊 MQTT Gönderim Sonuçları:");
      console.log(`📤 Toplam: ${mqttResult.total} mesaj`);
      console.log(`✅ Başarılı: ${mqttResult.success} mesaj`);
      console.log(`❌ Hatalı: ${mqttResult.errors} mesaj`);

      if (mqttResult.errors > 0) {
        console.log("\n❌ Hata Detayları:");
        mqttResult.errorDetails.slice(0, 5).forEach((error) => {
          console.log(`   - ${error}`);
        });
        if (mqttResult.errorDetails.length > 5) {
          console.log(
            `   ... ve ${mqttResult.errorDetails.length - 5} hata daha`
          );
        }
      }

      // MQTT bağlantısını kapat
      await this.mqttClient.disconnect();

      console.log("\n✅ MQTT veri gönderimi tamamlandı!");
    } catch (error) {
      console.error("❌ MQTT veri gönderme hatası:", error.message);
    }
  }

  /**
   * Uygulamayı kapatır
   * @async
   * @function shutdown
   * @returns {Promise<void>}
   *
   * @example
   * await app.shutdown();
   */
  async shutdown() {
    try {
      await this.dataRetriever.close();
      await this.mqttClient.disconnect();
      console.log("👋 Uygulama kapatıldı");
    } catch (error) {
      console.error("❌ Uygulama kapatma hatası:", error.message);
    }
  }
}

// Uygulamayı başlat
const app = new App();

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\n🛑 Uygulama kapatılıyor...");
  await app.shutdown();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("\n🛑 Uygulama kapatılıyor...");
  await app.shutdown();
  process.exit(0);
});

// Uygulamayı başlat
app.start().catch((error) => {
  console.error("❌ Kritik hata:", error.message);
  process.exit(1);
});
