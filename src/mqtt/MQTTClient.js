const mqtt = require('mqtt');
require('dotenv').config();

/**
 * MQTT Client sınıfı
 * @class MQTTClient
 */
class MQTTClient {
    constructor() {
        this.client = null;
        this.isConnected = false;
        this.connectionOptions = {
            host: process.env.MQTT_BROKER_HOST || '134.122.68.112',
            port: Number(process.env.MQTT_BROKER_PORT) || 1883,
            username: process.env.MQTT_BROKER_USERNAME || 'admin',
            password: process.env.MQTT_BROKER_PASSWORD || 'admin',
            clientId: process.env.MQTT_CLIENT_ID || 'smema-simulator',
            clean: true,
            reconnectPeriod: 5000,
            connectTimeout: 30 * 1000
        };
    }

    /**
     * MQTT broker'a bağlanır
     * @async
     * @function connect
     * @returns {Promise<boolean>} Bağlantı durumu
     * 
     * @example
     * const mqttClient = new MQTTClient();
     * await mqttClient.connect();
     */
    async connect() {
        try {
            console.log(`🔌 MQTT Broker'a bağlanılıyor: ${this.connectionOptions.host}:${this.connectionOptions.port}`);
            console.log(`📡 Kullanıcı: ${this.connectionOptions.username}`);
            
            this.client = mqtt.connect(this.connectionOptions);
            
            return new Promise((resolve, reject) => {
                this.client.on('connect', () => {
                    this.isConnected = true;
                    console.log('✅ MQTT Broker\'a başarıyla bağlandı');
                    resolve(true);
                });

                this.client.on('error', (error) => {
                    console.error('❌ MQTT bağlantı hatası:', error.message);
                    this.isConnected = false;
                    reject(error);
                });

                this.client.on('disconnect', () => {
                    console.log('🔌 MQTT bağlantısı kesildi');
                    this.isConnected = false;
                });

                this.client.on('reconnect', () => {
                    console.log('🔄 MQTT yeniden bağlanıyor...');
                });
            });
        } catch (error) {
            console.error('❌ MQTT bağlantı kurma hatası:', error.message);
            this.isConnected = false;
            return false;
        }
    }

    /**
     * MQTT broker'dan bağlantıyı keser
     * @async
     * @function disconnect
     * @returns {Promise<void>}
     * 
     * @example
     * await mqttClient.disconnect();
     */
    async disconnect() {
        if (this.client) {
            this.client.end();
            this.isConnected = false;
            console.log('🔌 MQTT bağlantısı kapatıldı');
        }
    }

    /**
     * Belirtilen topic'e mesaj gönderir
     * @async
     * @function publish
     * @param {string} topic - MQTT topic
     * @param {Object|string} message - Gönderilecek mesaj
     * @param {Object} options - MQTT publish seçenekleri
     * @returns {Promise<boolean>} Gönderim durumu
     * 
     * @example
     * await mqttClient.publish('smema/data', { smema_in1: 1, smema_in2: 0 });
     */
    async publish(topic, message, options = {}) {
        if (!this.isConnected) {
            console.error('❌ MQTT bağlantısı yok!');
            return false;
        }

        try {
            const messageStr = typeof message === 'string' ? message : JSON.stringify(message);
            
            this.client.publish(topic, messageStr, {
                qos: options.qos || 0,
                retain: options.retain || false,
                ...options
            }, (error) => {
                if (error) {
                    console.error(`❌ MQTT mesaj gönderme hatası (${topic}):`, error.message);
                } else {
                    console.log(`📤 MQTT mesaj gönderildi: ${topic}`);
                }
            });

            return true;
        } catch (error) {
            console.error('❌ MQTT publish hatası:', error.message);
            return false;
        }
    }

    /**
     * SMEMA verisini MQTT ile gönderir
     * @async
     * @function publishSMEMAData
     * @param {Object} smemaData - SMEMA veri objesi
     * @param {string} topicPrefix - Topic öneki (varsayılan: 'smema')
     * @returns {Promise<boolean>} Gönderim durumu
     * 
     * @example
     * await mqttClient.publishSMEMAData(record, 'smema');
     */
    async publishSMEMAData(smemaData, topicPrefix = 'smema', isTest = false) {
        try {
            const topic = isTest ? `${topicPrefix}/gateway/packet/test` : `${topicPrefix}/gateway/packet`;
            
            // SMEMA verisini temizle ve sadece gerekli alanları gönder
            const cleanData = {
                gm: smemaData.gm,
                smema_in1: smemaData.smema_in1,
                smema_in2: smemaData.smema_in2,
                smema_in3: smemaData.smema_in3,
                smema_in4: smemaData.smema_in4,
                smema_in5: smemaData.smema_in5,
                smema_in6: smemaData.smema_in6,
                MACHINE_READY_SIGNAL: Boolean(smemaData.machine_ready_signal),
                timestamp: smemaData.timestamp
            };

            return await this.publish(topic, cleanData, { qos: 1 });
        } catch (error) {
            console.error('❌ SMEMA veri gönderme hatası:', error.message);
            return false;
        }
    }

    /**
     * Toplu SMEMA verilerini MQTT ile gönderir
     * @async
     * @function publishBulkSMEMAData
     * @param {Array} smemaDataList - SMEMA veri listesi
     * @param {string} topicPrefix - Topic öneki
     * @param {number} delayMs - Mesajlar arası gecikme (ms)
     * @returns {Promise<Object>} Gönderim sonucu
     * 
     * @example
     * const result = await mqttClient.publishBulkSMEMAData(filteredData, 'smema', 100);
     */
    async publishBulkSMEMAData(smemaDataList, topicPrefix = 'smema', delayMs = 100, isTest = false) {
        try {
            console.log(`📤 ${smemaDataList.length} SMEMA verisi MQTT ile gönderiliyor...`);
            
            let successCount = 0;
            let errorCount = 0;
            const errors = [];

            for (let i = 0; i < smemaDataList.length; i++) {
                const smemaData = smemaDataList[i];
                
                try {
                    const success = await this.publishSMEMAData(smemaData, topicPrefix, isTest);
                    
                    if (success) {
                        successCount++;
                    } else {
                        errorCount++;
                        errors.push(`Kayıt ${i + 1}: Gönderim başarısız`);
                    }
                } catch (error) {
                    errorCount++;
                    errors.push(`Kayıt ${i + 1}: ${error.message}`);
                }

                // Mesajlar arası gecikme
                if (i < smemaDataList.length - 1 && delayMs > 0) {
                    await new Promise(resolve => setTimeout(resolve, delayMs));
                }

                // İlerleme göster
                if ((i + 1) % 10 === 0 || i === smemaDataList.length - 1) {
                    console.log(`📊 İlerleme: ${i + 1}/${smemaDataList.length} (${Math.round(((i + 1) / smemaDataList.length) * 100)}%)`);
                }
            }

            console.log(`✅ MQTT gönderim tamamlandı: ${successCount} başarılı, ${errorCount} hata`);
            
            return {
                total: smemaDataList.length,
                success: successCount,
                errors: errorCount,
                errorDetails: errors
            };

        } catch (error) {
            console.error('❌ Toplu SMEMA veri gönderme hatası:', error.message);
            return {
                total: smemaDataList.length,
                success: 0,
                errors: smemaDataList.length,
                errorDetails: [error.message]
            };
        }
    }

    /**
     * Bağlantı durumunu kontrol eder
     * @function isConnectionActive
     * @returns {boolean} Bağlantı durumu
     * 
     * @example
     * if (mqttClient.isConnectionActive()) {
     *     console.log('MQTT bağlantısı aktif');
     * }
     */
    isConnectionActive() {
        return this.isConnected;
    }
}

module.exports = MQTTClient;
