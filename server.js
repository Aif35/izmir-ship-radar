const WebSocket = require('ws');
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors({origin: '*'}));
app.use(express.json());

const API_KEY = process.env.AIS_API_KEY || '';

const PORTS = [
  { name: 'Aliağa / Nemrut', keywords: [
    'ALIAGA','ALIAĞA','ALIAGA PORT','ALIAGA ANCH','ALIAGA TERM',
    'NEMRUT','NEMRUT BAY','NEMRUT KRF','NEMRUT ANCH','NEMRUT B',
    'IZMIR ALIAGA','TR ALI','TRAL','ALIAG','TR ALIAGA',
    'NEMRUT KORFEZI','NEMRUT BAY TUR','ALIAGATURKEY'
  ]},
  { name: 'İzmir', keywords: [
    'IZMIR','İZMIR','IZMIR PORT','ALSANCAK','IZMIR ALSANCAK',
    'IZMIR ANCH','IZMIR TUR','TR IZM','TRIZM','IZMIR TURKEY',
    'IZMIR CONTAINER','IZMIR PETKIM','PETKIM','PETRAS',
    'IZMIR INCIRALT','IZMIR CIGLI','CIGLI','INCIRALT'
  ]},
  { name: 'Çeşme', keywords: [
    'CESME','ÇEŞME','CESME PORT','CESME TUR','TR CES',
    'CESME ANCH','CESME MARINA','CESME TURKEY'
  ]},
  { name: 'Kuşadası', keywords: [
    'KUSADASI','KUŞADASI','KUSADASI PORT','KUSADASI TUR',
    'TR KUS','KUSADASI ANCH','KUSADASI TURKEY','KUSADAS'
  ]},
  { name: 'Bodrum', keywords: [
    'BODRUM','BODRUM PORT','BODRUM TUR','TR BOD','BODRUM ANCH',
    'BODRUM MARINA','BODRUM TURKEY','MILAS','MILAS BODRUM'
  ]},
  { name: 'Marmaris', keywords: [
    'MARMARIS','MARMARIS PORT','MARMARIS TUR','TR MAR',
    'MARMARIS ANCH','MARMARIS TURKEY'
  ]},
];

const AEGEAN_BBOX = [[35.0, 25.0], [40.0, 29.5]];

let vessels = {};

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
        if (!dest) return;
        const matchedPort = PORTS.find(p => p.keywords.some(k => dest.includes(k)));
        if (matchedPort) {
          vessels[mmsi] = {
            mmsi, name: meta.ShipName || s.Name || '—',
            imo: s.ImoNumber || '—', destination: dest,
            matchedPort: matchedPort.name,
            eta: s.Eta ? `${s.Eta.Month}/${s.Eta.Day} ${s.Eta.Hour}:${String(s.Eta.Minute).padStart(2,'0')}` : '—',
            type: s.Type || '—', callsign: s.CallSign || '—',
            draught: s.MaximumStaticDraught || '—',
            lat: meta.latitude || '—', lon: meta.longitude || '—',
            lastSeen: new Date().toISOString(),
          };
          console.log(`Yakalandı: ${vessels[mmsi].name} → ${dest} (${matchedPort.name})`);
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
