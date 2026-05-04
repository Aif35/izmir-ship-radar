const WebSocket = require('ws');
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors({origin: '*'}));
app.use(express.json());

const API_KEY = process.env.AIS_API_KEY || '';

const PORTS = [
  { name: 'Aliağa / Nemrut', keywords: [
    'ALIAGA','ALIAĞA','NEMRUT','NEMRUT BAY','NEMRUT ANCH',
    'IZMIR ALIAGA','TR ALI','TRAL','ALIAG','NEMRUT B',
    'NEMRUT BAY TUR','TR ALIAGA','PETKIM','PETRAS',
    'TUPRAS','TÜPRAŞ','TUPRAS ALIAGA'
  ]},
  { name: 'İzmir', keywords: [
    'IZMIR','İZMIR','ALSANCAK','IZMIR PORT','IZMIR ALSANCAK',
    'TR IZM','TRIZM','IZMIR TURKEY','IZMIR CONTAINER',
    'IZMIR ANCH','IZMIR TUR'
  ]},
];

// Sadece Aliağa ve İzmir civarı — dar bounding box
const AEGEAN_BBOX = [[37.5, 26.0], [39.5, 28.0]];

let vessels = {};

function isRelevantVessel(dest) {
  if (!dest) return false;
  const d = dest.toUpperCase().trim();
  // Yat ve tekne filtresi — bunları atla
  const skipWords = ['MARINA','YACHT','BODRUM','MARMARIS','CESME PORT MARINA',
    'CESME MARINA','KUSADASI MARINA','ANTALYA','FETHIYE','GOCEK','KAS '];
  if (skipWords.some(w => d.includes(w))) return false;
  return PORTS.some(p => p.keywords.some(k => d.includes(k)));
}

function startAISStream() {
  const ws = new WebSocket('wss://stream.aisstream.io/v0/stream');

  ws.on('open', () => {
    console.log('AISstream bağlandı');
    ws.send(JSON.stringify({
      APIKey: API_KEY,
      BoundingBoxes: [AEGEAN_BBOX],
      FilterMessageTypes: ['PositionReport', 'ShipStaticData']
    }));
  });

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      const meta = msg.MetaData || {};
      const mmsi = meta.MMSI_String || String(meta.MMSI || '');
      if (!mmsi) return;

      if (msg.MessageType === 'ShipStaticData') {
        const s = msg.Message?.ShipStaticData || {};
        const dest = (s.Destination || '').toUpperCase().trim();
        const shipType = s.Type || 0;

        // Yat filtresi — tip 36 ve 37 pleasure craft, 30 fishing
        if ([36, 37, 30].includes(shipType)) return;

        const matchedPort = PORTS.find(p => p.keywords.some(k => dest.includes(k)));

        if (matchedPort && isRelevantVessel(dest)) {
          vessels[mmsi] = {
            mmsi,
            name: meta.ShipName || s.Name || '—',
            imo: s.ImoNumber || '—',
            destination: dest,
            matchedPort: matchedPort.name,
            eta: s.Eta ? `${s.Eta.Month}/${s.Eta.Day} ${s.Eta.Hour}:${String(s.Eta.Minute).padStart(2,'0')}` : '—',
            type: s.Type || '—',
            callsign: s.CallSign || '—',
            draught: s.MaximumStaticDraught || '—',
            lat: meta.latitude || '—',
            lon: meta.longitude || '—',
            lastSeen: new Date().toISOString(),
          };
          console.log(`✅ Yakalandı: ${vessels[mmsi].name} → ${dest} (${matchedPort.name})`);
        }
      }

      if (msg.MessageType === 'PositionReport') {
        const p = msg.Message?.PositionReport || {};
        if (vessels[mmsi]) {
          vessels[mmsi].lat = p.Latitude || vessels[mmsi].lat;
          vessels[mmsi].lon = p.Longitude || vessels[mmsi].lon;
          vessels[mmsi].speed = p.Sog ? p.Sog.toFixed(1) : '—';
          vessels[mmsi].lastSeen = new Date().toISOString();
        }
      }
    } catch (e) {}
  });

  ws.on('close', () => {
    console.log('Bağlantı kesildi, 5sn sonra yeniden bağlanıyor...');
    setTimeout(startAISStream, 5000);
  });

  ws.on('error', (err) => { console.error('WS hata:', err.message); });
}

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', '*');
  next();
});

app.get('/vessels', (req, res) => {
  const list = Object.values(vessels).sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen));
  res.json({ count: list.length, vessels: list, updatedAt: new Date().toISOString() });
});

app.get('/health', (req, res) => res.json({ status: 'ok', vessels: Object.keys(vessels).length }));

const PORT = process.env.PORT || 8000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Sunucu çalışıyor: ${PORT}`);
  startAISStream();
});
