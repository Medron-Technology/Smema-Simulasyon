const { MongoClient } = require('mongodb');
require('dotenv').config();

/**
 * MongoDB bağlantı sınıfı
 * @class MongoDBConnection
 */
class MongoDBConnection {
    constructor() {
        this.client = null;
        this.db = null;
        this.isConnected = false;
    }

    /**
     * MongoDB'ye bağlantı kurar
     * @async
     * @function connect
     * @param {string} connectionString - MongoDB bağlantı string'i
     * @param {string} dbName - Veritabanı adı
     * @returns {Promise<boolean>} Bağlantı durumu
     * 
     * @example
     * const mongo = new MongoDBConnection();
     * await mongo.connect('mongodb://localhost:27017', 'smema_db');
     */
    async connect(connectionString = process.env.DATABASE_MONGO_URL || 'mongodb://admin:admin@192.168.6.31:27017/iotrack?authSource=admin', dbName = process.env.DB_NAME || 'iotrack') {
        try {
            this.client = new MongoClient(connectionString);
            await this.client.connect();
            this.db = this.client.db(dbName);
            this.isConnected = true;
            console.log(`✅ MongoDB'ye başarıyla bağlandı: ${dbName}`);
            return true;
        } catch (error) {
            console.error('❌ MongoDB bağlantı hatası:', error.message);
            this.isConnected = false;
            return false;
        }
    }

    /**
     * MongoDB bağlantısını kapatır
     * @async
     * @function disconnect
     * @returns {Promise<void>}
     * 
     * @example
     * await mongo.disconnect();
     */
    async disconnect() {
        if (this.client) {
            await this.client.close();
            this.isConnected = false;
            console.log('🔌 MongoDB bağlantısı kapatıldı');
        }
    }

    /**
     * Belirtilen koleksiyondan tüm kayıtları getirir
     * @async
     * @function getAllRecords
     * @param {string} collectionName - Koleksiyon adı
     * @param {Object} filter - Filtre objesi (opsiyonel)
     * @param {Object} sort - Sıralama objesi (opsiyonel)
     * @returns {Promise<Array>} Kayıt listesi
     * 
     * @example
     * const records = await mongo.getAllRecords('users');
     * const filteredRecords = await mongo.getAllRecords('users', { status: 'active' });
     * const sortedRecords = await mongo.getAllRecords('users', {}, { timestamp: 1 });
     */
    async getAllRecords(collectionName, filter = {}, sort = {}) {
        if (!this.isConnected) {
            throw new Error('MongoDB bağlantısı kurulmamış!');
        }

        try {
            const collection = this.db.collection(collectionName);
            let query = collection.find(filter);
            
            // Sıralama varsa uygula
            if (Object.keys(sort).length > 0) {
                query = query.sort(sort);
            }
            
            const records = await query.toArray();
            console.log(`📊 ${collectionName} koleksiyonundan ${records.length} kayıt getirildi`);
            return records;
        } catch (error) {
            console.error(`❌ ${collectionName} koleksiyonundan veri çekme hatası:`, error.message);
            throw error;
        }
    }

    /**
     * Belirtilen koleksiyondan tek bir kayıt getirir
     * @async
     * @function getOneRecord
     * @param {string} collectionName - Koleksiyon adı
     * @param {Object} filter - Filtre objesi
     * @returns {Promise<Object|null>} Kayıt objesi veya null
     * 
     * @example
     * const user = await mongo.getOneRecord('users', { email: 'user@example.com' });
     */
    async getOneRecord(collectionName, filter) {
        if (!this.isConnected) {
            throw new Error('MongoDB bağlantısı kurulmamış!');
        }

        try {
            const collection = this.db.collection(collectionName);
            const record = await collection.findOne(filter);
            console.log(`📄 ${collectionName} koleksiyonundan kayıt getirildi`);
            return record;
        } catch (error) {
            console.error(`❌ ${collectionName} koleksiyonundan veri çekme hatası:`, error.message);
            throw error;
        }
    }

    /**
     * Belirtilen koleksiyona yeni kayıt ekler
     * @async
     * @function insertRecord
     * @param {string} collectionName - Koleksiyon adı
     * @param {Object} data - Eklenecek veri
     * @returns {Promise<Object>} Eklenen kayıt ID'si
     * 
     * @example
     * const result = await mongo.insertRecord('users', { name: 'John', email: 'john@example.com' });
     */
    async insertRecord(collectionName, data) {
        if (!this.isConnected) {
            throw new Error('MongoDB bağlantısı kurulmamış!');
        }

        try {
            const collection = this.db.collection(collectionName);
            const result = await collection.insertOne(data);
            console.log(`✅ ${collectionName} koleksiyonuna yeni kayıt eklendi: ${result.insertedId}`);
            return result;
        } catch (error) {
            console.error(`❌ ${collectionName} koleksiyonuna veri ekleme hatası:`, error.message);
            throw error;
        }
    }

    /**
     * Bağlantı durumunu kontrol eder
     * @function isConnectionActive
     * @returns {boolean} Bağlantı durumu
     * 
     * @example
     * if (mongo.isConnectionActive()) {
     *     console.log('MongoDB bağlantısı aktif');
     * }
     */
    isConnectionActive() {
        return this.isConnected;
    }
}

module.exports = MongoDBConnection;
