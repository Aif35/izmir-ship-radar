const express = require('express');
const cors = require('cors');
const https = require('https');

const app = express();
app.use(cors({origin: '*'}));
app.use(express.json());

const VF_API_KEY = process.env.VF_API_KEY || '';

function fetchExpectedArrivals(locode, interval) {
  return new Promise((resolve, reject) => {
    const url = `https://api.vesselfinder.com/expectedarrivals?userkey=${VF_API_KEY}&locode=${locode}&interval=${interval}&extradata=master`;
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch(e) { reject(e); }
      });
    }).on('error', reject);
  });
}

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', '*');
  next();
});

app.get('/vessels', async (req, res) => {
  try {
    const interval = 10080; // 7 gün = 10080 dakika

    // Aliağa ve İzmir'i paralel çek
    const [aliaga, izmir] = await Promise.all([
      fetchExpectedArrivals('TRALI', interval),
      fetchExpectedArrivals('TRIZM', interval)
    ]);

    const processVessels = (data, portName) => {
      if (!Array.isArray(data)) return [];
      return data.map(v => {
        const ais = v.AIS || {};
        const master = v.MASTER || {};
        return {
          mmsi: ais.MMSI || '—',
          name: ais.NAME || '—',
          imo: master.IMO || ais.IMO || '—',
          destination: ais.DESTINATION || '—',
          matchedPort: portName,
          eta: ais.ETA || '—',
          type: master.TYPE_NAME || ais.TYPE || '—',
          flag: master.FLAG || ais.FLAG || '—',
          manager: master.MANAGER || '—',
          callsign: ais.CALLSIGN || '—',
          draught: ais.DRAUGHT || '—',
          speed: ais.SPEED || '—',
          lat: ais.LAT || '—',
          lon: ais.LNG || '—',
          lastSeen: new Date().toISOString(),
        };
      });
    };

    const aliagaList = processVessels(aliaga, 'Aliağa / Nemrut');
    const izmirList = processVessels(izmir, 'İzmir');
    const allVessels = [...aliagaList, ...izmirList];

    console.log(`Aliağa: ${aliagaList.length} gemi, İzmir: ${izmirList.length} gemi`);

    res.json({
      count: allVessels.length,
      vessels: allVessels,
      updatedAt: new Date().toISOString()
    });
  } catch(err) {
    console.error('API hatası:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 8000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Sunucu çalışıyor: ${PORT}`);
});
