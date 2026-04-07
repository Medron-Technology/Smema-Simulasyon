const MongoDBConnection = require("../database/mongodb");
const fs = require("fs");
const path = require("path");

/**
 * Veri çekme servis sınıfı
 * @class DataRetriever
 */
class DataRetriever {
  constructor() {
    this.mongoConnection = new MongoDBConnection();
  }

  /**
   * MongoDB bağlantısını başlatır
   * @async
   * @function initialize
   * @param {string} connectionString - MongoDB bağlantı string'i
   * @param {string} dbName - Veritabanı adı
   * @returns {Promise<boolean>} Başlatma durumu
   *
   * @example
   * const retriever = new DataRetriever();
   * await retriever.initialize('mongodb://localhost:27017', 'smema_db');
   */
  async initialize(connectionString, dbName) {
    return await this.mongoConnection.connect(connectionString, dbName);
  }

  /**
   * Belirtilen koleksiyondan tüm kayıtları getirir
   * @async
   * @function getAllRecords
   * @param {string} collectionName - Koleksiyon adı
   * @param {Object} filter - Filtre objesi (opsiyonel)
   * @returns {Promise<Array>} Kayıt listesi
   *
   * @example
   * const records = await retriever.getAllRecords('smema_raw_logs');
   * const filteredRecords = await retriever.getAllRecords('users', { status: 'active' });
   */
  async getAllRecords(collectionName, filter = {}, sort = {}) {
    try {
      return await this.mongoConnection.getAllRecords(
        collectionName,
        filter,
        sort
      );
    } catch (error) {
      console.error(
        `${collectionName} koleksiyonundan veri çekilemedi:`,
        error.message
      );
      throw error;
    }
  }

  /**
   * Tüm kullanıcıları getirir
   * @async
   * @function getAllUsers
   * @param {Object} filter - Filtre objesi (opsiyonel)
   * @returns {Promise<Array>} Kullanıcı listesi
   *
   * @example
   * const users = await retriever.getAllUsers();
   * const activeUsers = await retriever.getAllUsers({ status: 'active' });
   */
  async getAllUsers(filter = {}) {
    try {
      return await this.mongoConnection.getAllRecords("users", filter);
    } catch (error) {
      console.error("Kullanıcı verileri çekilemedi:", error.message);
      throw error;
    }
  }

  /**
   * Tüm simülasyon verilerini getirir
   * @async
   * @function getAllSimulations
   * @param {Object} filter - Filtre objesi (opsiyonel)
   * @returns {Promise<Array>} Simülasyon listesi
   *
   * @example
   * const simulations = await retriever.getAllSimulations();
   * const completedSims = await retriever.getAllSimulations({ status: 'completed' });
   */
  async getAllSimulations(filter = {}) {
    try {
      return await this.mongoConnection.getAllRecords("simulations", filter);
    } catch (error) {
      console.error("Simülasyon verileri çekilemedi:", error.message);
      throw error;
    }
  }

  /**
   * Tüm makine verilerini getirir
   * @async
   * @function getAllMachines
   * @param {Object} filter - Filtre objesi (opsiyonel)
   * @returns {Promise<Array>} Makine listesi
   *
   * @example
   * const machines = await retriever.getAllMachines();
   * const activeMachines = await retriever.getAllMachines({ status: 'active' });
   */
  async getAllMachines(filter = {}) {
    try {
      return await this.mongoConnection.getAllRecords("machines", filter);
    } catch (error) {
      console.error("Makine verileri çekilemedi:", error.message);
      throw error;
    }
  }

  /**
   * Belirli bir ID'ye sahip kaydı getirir
   * @async
   * @function getRecordById
   * @param {string} collectionName - Koleksiyon adı
   * @param {string} id - Kayıt ID'si
   * @returns {Promise<Object|null>} Kayıt objesi veya null
   *
   * @example
   * const user = await retriever.getRecordById('users', '507f1f77bcf86cd799439011');
   */
  async getRecordById(collectionName, id) {
    try {
      const { ObjectId } = require("mongodb");
      return await this.mongoConnection.getOneRecord(collectionName, {
        _id: new ObjectId(id),
      });
    } catch (error) {
      console.error(
        `${collectionName} koleksiyonundan ID ile veri çekilemedi:`,
        error.message
      );
      throw error;
    }
  }

  /**
   * Sayfalama ile veri getirir
   * @async
   * @function getRecordsWithPagination
   * @param {string} collectionName - Koleksiyon adı
   * @param {Object} filter - Filtre objesi
   * @param {number} page - Sayfa numarası (1'den başlar)
   * @param {number} limit - Sayfa başına kayıt sayısı
   * @returns {Promise<Object>} Sayfalama bilgileri ile veri
   *
   * @example
   * const result = await retriever.getRecordsWithPagination('users', {}, 1, 10);
   * console.log(result.data); // Veriler
   * console.log(result.totalPages); // Toplam sayfa sayısı
   */
  async getRecordsWithPagination(
    collectionName,
    filter = {},
    page = 1,
    limit = 10
  ) {
    try {
      const collection = this.mongoConnection.db.collection(collectionName);
      const skip = (page - 1) * limit;

      const [data, totalCount] = await Promise.all([
        collection.find(filter).skip(skip).limit(limit).toArray(),
        collection.countDocuments(filter),
      ]);

      const totalPages = Math.ceil(totalCount / limit);

      return {
        data,
        pagination: {
          currentPage: page,
          totalPages,
          totalCount,
          limit,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      };
    } catch (error) {
      console.error(
        `${collectionName} koleksiyonundan sayfalama ile veri çekilemedi:`,
        error.message
      );
      throw error;
    }
  }

  /**
   * Bağlantıyı kapatır
   * @async
   * @function close
   * @returns {Promise<void>}
   *
   * @example
   * await retriever.close();
   */
  async close() {
    await this.mongoConnection.disconnect();
  }

  /**
   * SMEMA raw logs verilerini getirir
   * @async
   * @function getSMEMARawLogs
   * @param {Object} filter - Filtre objesi (opsiyonel)
   * @returns {Promise<Array>} SMEMA raw logs listesi
   *
   * @example
   * const rawLogs = await retriever.getSMEMARawLogs();
   * const filteredLogs = await retriever.getSMEMARawLogs({ status: 'active' });
   */
  async getSMEMARawLogs(filter = {}) {
    try {
      return await this.mongoConnection.getAllRecords("smema_raw_logs", filter);
    } catch (error) {
      console.error("SMEMA raw logs verileri çekilemedi:", error.message);
      throw error;
    }
  }

  /**
   * SMEMA raw logs verilerini tarih aralığına göre getirir
   * @async
   * @function getSMEMARawLogsByDateRange
   * @param {Date} startDate - Başlangıç tarihi
   * @param {Date} endDate - Bitiş tarihi
   * @param {string} dateField - Tarih alanı adı (varsayılan: 'timestamp')
   * @returns {Promise<Array>} Filtrelenmiş SMEMA raw logs listesi
   *
   * @example
   * const logs = await retriever.getSMEMARawLogsByDateRange(
   *     new Date('2024-01-01'),
   *     new Date('2024-01-31')
   * );
   */
  async getSMEMARawLogsByDateRange(
    startDate,
    endDate,
    dateField = "timestamp"
  ) {
    try {
      const filter = {
        [dateField]: {
          $gte: startDate,
          $lte: endDate,
        },
      };
      return await this.mongoConnection.getAllRecords("smema_raw_logs", filter);
    } catch (error) {
      console.error(
        "SMEMA raw logs tarih aralığı verileri çekilemedi:",
        error.message
      );
      throw error;
    }
  }

  /**
   * SMEMA raw logs verilerini sayfalama ile getirir
   * @async
   * @function getSMEMARawLogsWithPagination
   * @param {Object} filter - Filtre objesi
   * @param {number} page - Sayfa numarası (1'den başlar)
   * @param {number} limit - Sayfa başına kayıt sayısı
   * @returns {Promise<Object>} Sayfalama bilgileri ile SMEMA raw logs
   *
   * @example
   * const result = await retriever.getSMEMARawLogsWithPagination({}, 1, 20);
   */
  async getSMEMARawLogsWithPagination(filter = {}, page = 1, limit = 10) {
    try {
      return await this.getRecordsWithPagination(
        "smema_raw_logs",
        filter,
        page,
        limit
      );
    } catch (error) {
      console.error(
        "SMEMA raw logs sayfalama verileri çekilemedi:",
        error.message
      );
      throw error;
    }
  }

  /**
   * SMEMA değerlerinde değişiklik bazında veri eleme işlemi yapar
   * SMEMA değerlerinde değişiklik varsa kayıt tutulur, yoksa arka arkaya gelen aynı değerli mesajlardan sadece 2 tanesi tutulur
   * @async
   * @function filterBySMEMAChanges
   * @param {string} gatewayField - Gateway alanı adı (varsayılan: 'gm')
   * @param {number} maxSameValues - Aynı değerli mesajlardan maksimum tutulacak sayı (varsayılan: 2)
   * @param {string} sortField - Sıralama alanı (varsayılan: 'timestamp')
   * @param {string} targetDateStr - createdAt filtresi için hedef tarih (YYYY-MM-DD)
   * @returns {Promise<Array>} Filtrelenmiş veri listesi
   *
   * @example
   * const filteredData = await retriever.filterBySMEMAChanges('gm', 2, 'timestamp', '2025-10-09');
   */
  async filterBySMEMAChanges(
    gatewayField = "gm",
    maxSameValues = 2,
    sortField = "createdAt",
    targetDateStr = "2025-10-09"
  ) {
    try {
      console.log(
        `🔍 SMEMA değişiklik bazında veri eleme işlemi başlatılıyor...`
      );
      console.log(
        `📊 Gateway alanı: ${gatewayField}, Maksimum aynı değerli mesaj: ${maxSameValues}`
      );

      const targetDate = new Date(targetDateStr);
      const startDate = new Date(targetDate);
      startDate.setHours(0, 0, 0, 0); // Günün başlangıcı
      const endDate = new Date(targetDate);
      endDate.setDate(endDate.getDate() + 1); // Bir sonraki günün başlangıcı
      endDate.setHours(0, 0, 0, 0);

      const createdAtFilter = {
        createdAt: {
          $gte: startDate,
          $lt: endDate,
        },
      };

      const allData = await this.mongoConnection.getAllRecords(
        "smema_raw_logs",
        createdAtFilter,
        { [sortField]: 1 }
      );
      console.log(
        `📋 ${targetDateStr} tarihli toplam ${allData.length} kayıt getirildi (createdAt filtresi)`
      );

      // Gateway bazında grupla
      const gatewayGroups = {};
      allData.forEach((record) => {
        const gateway = record[gatewayField];
        if (!gatewayGroups[gateway]) {
          gatewayGroups[gateway] = [];
        }
        gatewayGroups[gateway].push(record);
      });

      console.log(
        `🏭 ${Object.keys(gatewayGroups).length} farklı gateway bulundu`
      );

      const filteredData = [];
      let totalKept = 0;
      let totalRemoved = 0;

      // Her gateway için SMEMA değişiklik analizi yap
      Object.keys(gatewayGroups).forEach((gateway) => {
        const gatewayData = gatewayGroups[gateway];
        const gatewayFiltered = this.filterGatewayBySMEMAChanges(
          gatewayData,
          maxSameValues
        );

        filteredData.push(...gatewayFiltered.kept);
        totalKept += gatewayFiltered.kept.length;
        totalRemoved += gatewayFiltered.removed.length;

        console.log(
          `📡 Gateway ${gateway}: ${gatewayData.length} mesaj → ${gatewayFiltered.kept.length} tutuldu, ${gatewayFiltered.removed.length} silindi`
        );
        console.log(
          `   🔄 Değişiklik olan: ${gatewayFiltered.changedCount}, Aynı değerli: ${gatewayFiltered.sameCount}`
        );
      });

      console.log(
        `✅ Filtreleme tamamlandı: ${allData.length} → ${filteredData.length} kayıt`
      );
      console.log(`🗑️  Toplam ${totalRemoved} kayıt silindi`);

      // Orijinal veri sırasına göre (timestamp) sırala
      filteredData.sort((a, b) => {
        const timeA = new Date(a[sortField]).getTime();
        const timeB = new Date(b[sortField]).getTime();
        return timeA - timeB;
      });

      console.log(`📅 Filtrelenmiş veriler timestamp sırasına göre sıralandı`);

      return filteredData;
    } catch (error) {
      console.error(
        "SMEMA değişiklik bazında veri eleme hatası:",
        error.message
      );
      throw error;
    }
  }

  /**
   * Tek gateway için SMEMA değişiklik analizi yapar
   * @function filterGatewayBySMEMAChanges
   * @param {Array} gatewayData - Gateway verileri
   * @param {number} maxSameValues - Maksimum aynı değerli mesaj sayısı
   * @returns {Object} Filtreleme sonucu
   */
  filterGatewayBySMEMAChanges(gatewayData, maxSameValues) {
    const kept = [];
    const removed = [];
    let changedCount = 0;
    let sameCount = 0;

    let previousSMEMA = null;
    let sameValueCount = 0;

    gatewayData.forEach((record, index) => {
      // SMEMA değerlerini al
      const currentSMEMA = {
        smema_in1: record.smema_in1,
        smema_in2: record.smema_in2,
        smema_in3: record.smema_in3,
        smema_in4: record.smema_in4,
        smema_in5: record.smema_in5,
        smema_in6: record.smema_in6,
      };

      // İlk kayıt veya SMEMA değerlerinde değişiklik var
      if (index === 0 || this.hasSMEMAChanges(previousSMEMA, currentSMEMA)) {
        // Değişiklik var, kesinlikle tut
        kept.push(record);
        changedCount++;
        sameValueCount = 1; // Yeni değer serisi başladı
      } else {
        // Aynı değer, sayacı artır
        sameValueCount++;

        if (sameValueCount <= maxSameValues) {
          // Hala izin verilen sınır içinde, tut
          kept.push(record);
          sameCount++;
        } else {
          // Sınır aşıldı, sil
          removed.push(record);
        }
      }

      previousSMEMA = currentSMEMA;
    });

    return {
      kept,
      removed,
      changedCount,
      sameCount,
    };
  }

  /**
   * İki SMEMA değer seti arasında değişiklik olup olmadığını kontrol eder
   * @function hasSMEMAChanges
   * @param {Object} previous - Önceki SMEMA değerleri
   * @param {Object} current - Mevcut SMEMA değerleri
   * @returns {boolean} Değişiklik var mı
   */
  hasSMEMAChanges(previous, current) {
    if (!previous) return true; // İlk kayıt

    return (
      previous.smema_in1 !== current.smema_in1 ||
      previous.smema_in2 !== current.smema_in2 ||
      previous.smema_in3 !== current.smema_in3 ||
      previous.smema_in4 !== current.smema_in4 ||
      previous.smema_in5 !== current.smema_in5 ||
      previous.smema_in6 !== current.smema_in6
    );
  }

  /**
   * Filtrelenmiş verileri veritabanından siler
   * @async
   * @function removeFilteredData
   * @param {Array} dataToKeep - Tutulacak veri listesi
   * @returns {Promise<Object>} Silme işlemi sonucu
   *
   * @example
   * const result = await retriever.removeFilteredData(filteredData);
   */
  async removeFilteredData(dataToKeep) {
    try {
      console.log(`🗑️  Veritabanından gereksiz veriler siliniyor...`);

      // Tutulacak verilerin ID'lerini al
      const keepIds = dataToKeep.map((record) => record._id);

      // Tutulacak ID'ler dışındaki tüm kayıtları sil
      const result = await this.mongoConnection.db
        .collection("smema_raw_logs")
        .deleteMany({
          _id: { $nin: keepIds },
        });

      console.log(`✅ ${result.deletedCount} kayıt veritabanından silindi`);
      console.log(`📊 ${dataToKeep.length} kayıt korundu`);

      return result;
    } catch (error) {
      console.error("Veri silme hatası:", error.message);
      throw error;
    }
  }

  /**
   * SMEMA değişiklik bazında eleme işlemini tamamlar (filtrele + sil)
   * @async
   * @function performGatewayFiltering
   * @param {string} gatewayField - Gateway alanı adı
   * @param {number} maxSameValues - Aynı değerli mesajlardan maksimum tutulacak sayı
   * @param {string} sortField - Sıralama alanı
   * @param {boolean} actuallyDelete - Gerçekten silinsin mi (varsayılan: false)
   * @returns {Promise<Object>} İşlem sonucu
   *
   * @example
   * const result = await retriever.performGatewayFiltering('gm', 2, 'timestamp', false);
   */
  async performGatewayFiltering(
    gatewayField = "gm",
    maxSameValues = 2,
    sortField = "createdAt",
    actuallyDelete = false,
    targetDateStr = "2025-10-09"
  ) {
    try {
      console.log(`🚀 SMEMA değişiklik bazında eleme işlemi başlatılıyor...`);

      // Önce SMEMA değişiklik bazında filtrele
      console.log(`🔧 SMEMA değişiklik bazında filtreleme başlatılıyor...`);
      const filteredData = await this.filterBySMEMAChanges(
        gatewayField,
        maxSameValues,
        sortField,
        targetDateStr
      );

      let deleteResult = null;
      if (actuallyDelete) {
        // Gerçekten sil
        deleteResult = await this.removeFilteredData(filteredData);
      } else {
        console.log(
          `⚠️  Sadece simülasyon - veriler silinmedi (actuallyDelete=false)`
        );
      }

      return {
        originalCount: await this.mongoConnection.db
          .collection("smema_raw_logs")
          .countDocuments(),
        filteredCount: filteredData.length,
        deletedCount: deleteResult ? deleteResult.deletedCount : 0,
        actuallyDeleted: actuallyDelete,
        filteredData: filteredData,
      };
    } catch (error) {
      console.error(
        "SMEMA değişiklik bazında eleme işlemi hatası:",
        error.message
      );
      throw error;
    }
  }

  /**
   * JSON dosyasından SMEMA verilerini yükler
   * @function loadFromJSON
   * @param {string} filePath - JSON dosyasının yolu
   * @returns {Array} SMEMA veri listesi
   *
   * @example
   * const data = retriever.loadFromJSON('src/scenarios/smema_data.json');
   */
  loadFromJSON(filePath) {
    try {
      const absolutePath = path.isAbsolute(filePath)
        ? filePath
        : path.join(process.cwd(), filePath);

      console.log(`📂 JSON dosyasından veri yükleniyor: ${absolutePath}`);

      const raw = fs.readFileSync(absolutePath, "utf-8");
      const data = JSON.parse(raw);

      console.log(`✅ ${data.length} kayıt JSON dosyasından yüklendi`);
      return data;
    } catch (error) {
      console.error("❌ JSON dosyasından veri yükleme hatası:", error.message);
      throw error;
    }
  }

  /**
   * JSON dosyasından yüklenen verilere filtreleme uygular (performGatewayFiltering ile aynı mantık)
   * @function filterJSONData
   * @param {Array} data - JSON'dan yüklenen veri listesi
   * @param {number} maxSameValues - Aynı değerli mesajlardan maksimum tutulacak sayı
   * @returns {Object} Filtreleme sonucu
   *
   * @example
   * const data = retriever.loadFromJSON('src/scenarios/smema_data.json');
   * const result = retriever.filterJSONData(data, 2);
   */
  filterJSONData(data, maxSameValues = 2) {
    console.log(`🔍 JSON verileri üzerinde SMEMA filtreleme başlatılıyor...`);

    // Gateway bazında grupla
    const gatewayGroups = {};
    data.forEach((record) => {
      const gateway = record.gm;
      if (!gatewayGroups[gateway]) {
        gatewayGroups[gateway] = [];
      }
      gatewayGroups[gateway].push(record);
    });

    const filteredData = [];

    Object.keys(gatewayGroups).forEach((gateway) => {
      const gatewayData = gatewayGroups[gateway];
      const result = this.filterGatewayBySMEMAChanges(
        gatewayData,
        maxSameValues
      );
      filteredData.push(...result.kept);

      console.log(
        `📡 Gateway ${gateway}: ${gatewayData.length} → ${result.kept.length} kayıt`
      );
    });

    // Timestamp sırasına göre sırala
    filteredData.sort(
      (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
    );

    console.log(
      `✅ Filtreleme tamamlandı: ${data.length} → ${filteredData.length} kayıt`
    );

    return {
      originalCount: data.length,
      filteredCount: filteredData.length,
      filteredData,
    };
  }

  /**
   * Bağlantı durumunu kontrol eder
   * @function isConnected
   * @returns {boolean} Bağlantı durumu
   *
   * @example
   * if (retriever.isConnected()) {
   *     console.log('Veritabanı bağlantısı aktif');
   * }
   */
  isConnected() {
    return this.mongoConnection.isConnectionActive();
  }
}

module.exports = DataRetriever;
