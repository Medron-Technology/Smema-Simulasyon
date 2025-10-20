# SMEMA Simulasyon - MongoDB Bağlantı Projesi

Bu proje Node.js kullanarak MongoDB'ye bağlanıp veri çekme işlemlerini gerçekleştirir.

## Kurulum

1. **Bağımlılıkları yükleyin:**
```bash
npm install
```

2. **Environment dosyasını oluşturun:**
`.env` dosyası oluşturun ve aşağıdaki ayarları ekleyin:
```
# MongoDB Ayarları
DATABASE_MONGO_URL=mongodb://admin:admin@192.168.6.31:27017/iotrack?authSource=admin
DB_NAME=iotrack

# MQTT Ayarları
MQTT_BROKER_URL=mqtt://134.122.68.112:1883
MQTT_BROKER_USERNAME=admin
MQTT_BROKER_PASSWORD=admin
MQTT_CLIENT_ID=smema-simulator

# Uygulama Ayarları
NODE_ENV=development
PORT=3000
```

3. **MongoDB'yi başlatın:**
MongoDB servisinizin çalıştığından emin olun.

4. **MQTT Broker'ı başlatın (opsiyonel):**
MQTT veri gönderimi için MQTT broker gerekli. Mosquitto MQTT broker kullanabilirsiniz:
```bash
# Windows için
mosquitto -v

# Linux/Mac için
sudo systemctl start mosquitto
```

## Kullanım

### Uygulamayı başlatın:
```bash
npm start
```

### Geliştirme modunda çalıştırın:
```bash
npm run dev
```

## Proje Yapısı

```
src/
├── app.js                 # Ana uygulama dosyası
├── database/
│   └── mongodb.js         # MongoDB bağlantı sınıfı
└── services/
    └── DataRetriever.js   # Veri çekme servis sınıfı
```

## Özellikler

- ✅ MongoDB bağlantı yönetimi
- ✅ Veri çekme işlemleri
- ✅ Sayfalama desteği
- ✅ Hata yönetimi
- ✅ Detaylı loglama
- ✅ Graceful shutdown

## API Kullanımı

### DataRetriever Sınıfı

```javascript
const DataRetriever = require('./services/DataRetriever');

const retriever = new DataRetriever();

// Bağlantıyı başlat
await retriever.initialize('mongodb://localhost:27017', 'smema_db');

// Tüm kullanıcıları getir
const users = await retriever.getAllUsers();

// Filtreli veri getir
const activeUsers = await retriever.getAllUsers({ status: 'active' });

// Sayfalama ile veri getir
const result = await retriever.getRecordsWithPagination('users', {}, 1, 10);

// Bağlantıyı kapat
await retriever.close();
```

## Gereksinimler

- Node.js 14+
- MongoDB 4.4+
- npm veya yarn
