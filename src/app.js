const DataRetriever = require('./services/DataRetriever');
const MQTTClient = require('./mqtt/MQTTClient');
require('dotenv').config();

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
            console.log('🚀 SMEMA Simulasyon uygulaması başlatılıyor...');
            
            // MongoDB bağlantısını başlat
            const connectionString = process.env.DATABASE_MONGO_URL || 'mongodb://admin:admin@192.168.6.31:27017/iotrack?authSource=admin';
            const dbName = process.env.DB_NAME || 'iotrack';
            
            const isConnected = await this.dataRetriever.initialize(connectionString, dbName);
            
            if (!isConnected) {
                console.error('❌ MongoDB bağlantısı kurulamadı!');
                process.exit(1);
            }

            // Sadece belirli gateway'lerin verilerini çek
            await this.fetchSpecificGateways();
            
            // Gateway bazında eleme işlemi (simülasyon)
            const result = await this.performGatewayFiltering();
            
            // C4DEE2AA79A8 gateway'i için kalan ilk 10 kaydı göster
            await this.showFirst10RecordsForGateway(result);
            
            // MQTT bağlantısını kur ve filtrelenmiş verileri gönder
            await this.sendDataToMQTT(result);
            
        } catch (error) {
            console.error('❌ Uygulama başlatma hatası:', error.message);
        }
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
            console.log('\n📊 SMEMA Raw Logs verileri çekiliyor...\n');

            // SMEMA raw logs verilerini getir
            console.log('📋 SMEMA Raw Logs getiriliyor...');
            const rawLogs = await this.dataRetriever.getSMEMARawLogs();
            console.log(`✅ ${rawLogs.length} raw log kaydı bulundu`);
            
            if (rawLogs.length > 0) {
                console.log('\n📄 İlk 3 kayıt:');
                rawLogs.slice(0, 3).forEach((log, index) => {
                    console.log(`\n--- Kayıt ${index + 1} ---`);
                    console.log(JSON.stringify(log, null, 2));
                });

                // Son kayıtları göster
                if (rawLogs.length > 3) {
                    console.log(`\n... ve ${rawLogs.length - 3} kayıt daha`);
                }
            } else {
                console.log('⚠️  SMEMA raw logs koleksiyonunda veri bulunamadı');
            }

            // Sayfalama ile veri getir (son 10 kayıt)
            console.log('\n📄 Son 10 kayıt getiriliyor...');
            const recentLogs = await this.dataRetriever.getRecordsWithPagination('smema_raw_logs', {}, 1, 10);
            console.log(`✅ Son 10 kayıt getirildi, toplam ${recentLogs.pagination.totalCount} kayıt mevcut`);

            console.log('\n✅ SMEMA Raw Logs veri çekme işlemi tamamlandı!');

        } catch (error) {
            console.error('❌ SMEMA Raw Logs veri çekme hatası:', error.message);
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
            console.log('\n🎯 Belirli Gateway\'lerin verileri çekiliyor...\n');

            // İstenen gateway'ler
            const targetGateways = [
                "C4DEE2AA79A8", // gw0
                "3C8A1F563CA4", // gw1
                "3C8A1F173250", // gw2
                "3C8A1F17FBB8", // gw3
                "3C8A1F56856C"  // gw4
            ];

            console.log('📡 Hedef Gateway\'ler:');
            targetGateways.forEach((gw, index) => {
                console.log(`   ${index}: ${gw}`);
            });

            // 2025-10-09 tarihi için createdAt filtresi oluştur
            const targetDate = new Date('2025-10-09');
            const startDate = new Date(targetDate);
            startDate.setHours(0, 0, 0, 0); // Günün başlangıcı
            const endDate = new Date(targetDate);
            endDate.setDate(endDate.getDate() + 1); // Bir sonraki günün başlangıcı
            endDate.setHours(0, 0, 0, 0);

            console.log(`📅 Tarih filtresi: ${startDate.toISOString()} - ${endDate.toISOString()}`);

            // createdAt filtresi
            const createdAtFilter = {
                createdAt: {
                    $gte: startDate,
                    $lt: endDate
                }
            };

            // Her gateway için veri sayısını kontrol et
            for (const gateway of targetGateways) {
                const filter = { 
                    gm: gateway,
                    ...createdAtFilter
                };
                const gatewayData = await this.dataRetriever.getSMEMARawLogs(filter);
                console.log(`📊 Gateway ${gateway}: ${gatewayData.length} kayıt (2025-10-09)`);
            }

            // Tüm hedef gateway'lerin toplam verisini çek
            const allTargetData = await this.dataRetriever.getSMEMARawLogs({ 
                gm: { $in: targetGateways },
                ...createdAtFilter
            });

            console.log(`\n✅ Toplam hedef gateway verisi: ${allTargetData.length} kayıt (2025-10-09)`);
            console.log('🎯 Sadece bu gateway\'lerin verileri ile çalışılacak');

        } catch (error) {
            console.error('❌ Belirli gateway verileri çekme hatası:', error.message);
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
            console.log('\n🔍 SMEMA değişiklik bazında eleme işlemi başlatılıyor...\n');

            // SMEMA değişiklik bazında eleme işlemini çalıştır (simülasyon modu - gerçekten silmez)
            const result = await this.dataRetriever.performGatewayFiltering(
                'gm',           // Gateway alanı
                2,              // Aynı değerli mesajlardan maksimum tutulacak sayı
                'timestamp',    // Sıralama alanı
                false           // Gerçekten silme (false = sadece simülasyon)
            );

            console.log('\n📊 Eleme İşlemi Sonuçları:');
            console.log(`📋 Orijinal kayıt sayısı: ${result.originalCount}`);
            console.log(`✅ Filtreleme sonrası: ${result.filteredCount}`);
            console.log(`🗑️  Silinecek kayıt sayısı: ${result.originalCount - result.filteredCount}`);
            console.log(`⚠️  Gerçekten silindi mi: ${result.actuallyDeleted ? 'Evet' : 'Hayır (Simülasyon)'}`);

            // Gateway bazında detaylı analiz
            console.log('\n📡 Gateway Bazında Analiz:');
            const gatewayStats = {};
            result.filteredData.forEach(record => {
                const gateway = record.gm;
                if (!gatewayStats[gateway]) {
                    gatewayStats[gateway] = 0;
                }
                gatewayStats[gateway]++;
            });

            Object.keys(gatewayStats).forEach(gateway => {
                console.log(`📡 Gateway ${gateway}: ${gatewayStats[gateway]} kayıt tutuldu`);
            });

            console.log('\n✅ Gateway eleme işlemi tamamlandı!');
            
            return result;

        } catch (error) {
            console.error('❌ Gateway eleme işlemi hatası:', error.message);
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
            console.log('\n📋 C4DEE2AA79A8 Gateway\'i için kalan ilk 10 kayıt:\n');

            // Filtrelenmiş verilerden C4DEE2AA79A8 gateway'ini filtrele
            const gatewayData = result.filteredData.filter(record => record.gm === "C4DEE2AA79A8");
            
            console.log(`📊 Toplam ${gatewayData.length} kayıt bulundu`);
            
            if (gatewayData.length > 0) {
                console.log('\n📄 İlk 10 kayıt:');
                gatewayData.slice(0, 10).forEach((record, index) => {
                    console.log(`\n--- Kayıt ${index + 1} ---`);
                    console.log(`ID: ${record._id}`);
                    console.log(`Timestamp: ${record.timestamp}`);
                    console.log(`SMEMA: in1=${record.smema_in1}, in2=${record.smema_in2}, in3=${record.smema_in3}, in4=${record.smema_in4}, in5=${record.smema_in5}, in6=${record.smema_in6}`);
                    console.log(`Machine Ready: ${record.machine_ready_signal}`);
                    console.log(`Client ID: ${record.clientId}`);
                });
                
                if (gatewayData.length > 10) {
                    console.log(`\n... ve ${gatewayData.length - 10} kayıt daha`);
                }
            } else {
                console.log('⚠️  Bu gateway için veri bulunamadı');
            }

        } catch (error) {
            console.error('❌ Gateway kayıtları gösterme hatası:', error.message);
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
            console.log('\n📤 MQTT ile veri gönderimi başlatılıyor...\n');

            // MQTT bağlantısını kur
            const mqttConnected = await this.mqttClient.connect();
            if (!mqttConnected) {
                console.error('❌ MQTT bağlantısı kurulamadı!');
                return;
            }

            // C4DEE2AA79A8 gateway'i için tüm filtrelenmiş kayıtları al
            const targetGateway = 'C4DEE2AA79A8';
            const gatewayRecords = result.filteredData.filter(record => record.gm === targetGateway);
            
            console.log(`📋 Toplam ${result.filteredData.length} filtrelenmiş kayıt var`);
            console.log(`📡 Gateway ${targetGateway} için ${gatewayRecords.length} kayıt bulundu`);
            console.log(`📤 Tüm ${gatewayRecords.length} kayıt MQTT'ye gönderilecek (1 sn arayla)`);
            
            if (gatewayRecords.length === 0) {
                console.log(`⚠️  Gateway ${targetGateway} için filtrelenmiş kayıt bulunamadı!`);
                await this.mqttClient.disconnect();
                return;
            }
            
            let successCount = 0;
            let errorCount = 0;
            const errorDetails = [];
            
            // Manuel olarak 1 sn arayla mesaj gönder
            for (let i = 0; i < gatewayRecords.length; i++) {
                const data = { ...gatewayRecords[i] }; // Veriyi kopyala
                // smema_in6 değerini 1 yap
                data.smema_in6 = 1;
                
                try {
                    console.log(`\n📤 Mesaj ${i + 1}/${gatewayRecords.length} gönderiliyor...`);
                    console.log(`   Gateway: ${data.gm}, Timestamp: ${data.timestamp}`);
                    console.log(`   SMEMA6 değeri 1 olarak ayarlandı (orijinal: ${gatewayRecords[i].smema_in6})`);
                    await this.mqttClient.publishSMEMAData(data, 'test/smema');
                    successCount++;
                    console.log(`   ✅ Başarılı`);
                } catch (error) {
                    errorCount++;
                    const errorMsg = `Mesaj ${i + 1} hatası: ${error.message}`;
                    errorDetails.push(errorMsg);
                    console.error(`   ❌ ${errorMsg}`);
                }
                
                if (i < gatewayRecords.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 1000)); // 1 saniye bekle
                }
            }
            
            const mqttResult = {
                total: gatewayRecords.length,
                success: successCount,
                errors: errorCount,
                errorDetails: errorDetails
            };

            console.log('\n📊 MQTT Gönderim Sonuçları:');
            console.log(`📤 Toplam: ${mqttResult.total} mesaj`);
            console.log(`✅ Başarılı: ${mqttResult.success} mesaj`);
            console.log(`❌ Hatalı: ${mqttResult.errors} mesaj`);
            
            if (mqttResult.errors > 0) {
                console.log('\n❌ Hata Detayları:');
                mqttResult.errorDetails.slice(0, 5).forEach(error => {
                    console.log(`   - ${error}`);
                });
                if (mqttResult.errorDetails.length > 5) {
                    console.log(`   ... ve ${mqttResult.errorDetails.length - 5} hata daha`);
                }
            }

            // MQTT bağlantısını kapat
            await this.mqttClient.disconnect();

            console.log('\n✅ MQTT veri gönderimi tamamlandı!');

        } catch (error) {
            console.error('❌ MQTT veri gönderme hatası:', error.message);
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
            console.log('👋 Uygulama kapatıldı');
        } catch (error) {
            console.error('❌ Uygulama kapatma hatası:', error.message);
        }
    }
}

// Uygulamayı başlat
const app = new App();

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('\n🛑 Uygulama kapatılıyor...');
    await app.shutdown();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    console.log('\n🛑 Uygulama kapatılıyor...');
    await app.shutdown();
    process.exit(0);
});

// Uygulamayı başlat
app.start().catch(error => {
    console.error('❌ Kritik hata:', error.message);
    process.exit(1);
});
