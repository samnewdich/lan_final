// ────────────────────────────────────────────────
// Real-Time Devices Monitor
// Reads live device data from wifi_manager.js
// Maintained by NEWDICH TECHNOLOGY
// ────────────────────────────────────────────────

const http = require('http');

const WIFI_MANAGER_HOST = '192.168.200.1';
const WIFI_MANAGER_PORT = 4000;
const SERVE_PORT        = 4001;
const GATEWAY_IP        = '192.168.200.1';
const POLL_INTERVAL     = 5000; // poll every 5 seconds

// Cache of latest device data
let latestData = {
  all:     { count: 0, devices: [] },
  allowed: { count: 0, devices: [] },
  blocked: { count: 0, devices: [] },
  summary: { total: 0, allowed: 0, blocked: 0 },
  lastUpdated: null,
};

// ── Fetch data from wifi_manager.js ──
function fetchFromWifiManager(endpoint) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: WIFI_MANAGER_HOST,
      port:     WIFI_MANAGER_PORT,
      path:     endpoint,
      method:   'GET',
      timeout:  3000,
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(e); }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.end();
  });
}

// ── Poll wifi_manager.js every 5 seconds ──
async function pollDevices() {
  try {
    const [all, allowed, blocked, summary] = await Promise.all([
      fetchFromWifiManager('/devices/all'),
      fetchFromWifiManager('/devices/allowed'),
      fetchFromWifiManager('/devices/blocked'),
      fetchFromWifiManager('/devices/summary'),
    ]);

    latestData = {
      all,
      allowed,
      blocked,
      summary: summary.summary,
      lastUpdated: new Date().toISOString(),
    };

    console.log(`[POLL] Total: ${latestData.summary.total} | Allowed: ${latestData.summary.allowed} | Blocked: ${latestData.summary.blocked}`);
  } catch (err) {
    console.error(`[POLL ERROR] Cannot reach wifi_manager.js: ${err.message}`);
  }
}

// ── HTTP Server — serves device data to your web app ──
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (req.url === '/devices/all') {
    res.writeHead(200);
    res.end(JSON.stringify({ ...latestData.all, lastUpdated: latestData.lastUpdated }));

  } else if (req.url === '/devices/allowed') {
    res.writeHead(200);
    res.end(JSON.stringify({ ...latestData.allowed, lastUpdated: latestData.lastUpdated }));

  } else if (req.url === '/devices/blocked') {
    res.writeHead(200);
    res.end(JSON.stringify({ ...latestData.blocked, lastUpdated: latestData.lastUpdated }));

  } else if (req.url === '/devices/summary') {
    res.writeHead(200);
    res.end(JSON.stringify({
      success: true,
      summary: latestData.summary,
      lastUpdated: latestData.lastUpdated,
    }));

  } else {
    res.writeHead(404);
    res.end(JSON.stringify({ success: false, message: 'Unknown endpoint. Use /devices/all, /devices/allowed, /devices/blocked, /devices/summary' }));
  }
});

server.listen(SERVE_PORT, GATEWAY_IP, () => {
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("  Real-Time Devices Monitor — NEWDICH TECHNOLOGY");
  console.log(`  Serving on ${GATEWAY_IP}:${SERVE_PORT}`);
  console.log(`  Polling wifi_manager.js every ${POLL_INTERVAL/1000} seconds`);
  console.log("  Endpoints:");
  console.log(`  GET http://${GATEWAY_IP}:${SERVE_PORT}/devices/all`);
  console.log(`  GET http://${GATEWAY_IP}:${SERVE_PORT}/devices/allowed`);
  console.log(`  GET http://${GATEWAY_IP}:${SERVE_PORT}/devices/blocked`);
  console.log(`  GET http://${GATEWAY_IP}:${SERVE_PORT}/devices/summary`);
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
});

// Start polling immediately then every 5 seconds
pollDevices();
setInterval(pollDevices, POLL_INTERVAL);