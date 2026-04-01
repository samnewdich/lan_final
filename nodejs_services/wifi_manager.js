// ────────────────────────────────────────────────
// WiFi Manager for Paid Hotspot (MAC-based)
// Anti-Tethering / Hotspot-Sharing Protection
// Real-time device state via HTTP API
// Maintained by NEWDICH TECHNOLOGY
// ────────────────────────────────────────────────

const { exec } = require('child_process');
const http = require('http');
const axios = require('axios');

const DOWNSTREAM_IFACE        = "eth0";
const UPSTREAM_IFACE          = "wlan0";
const GATEWAY_IP              = "192.168.200.1";
const CHECK_PAID_API          = "http://192.168.200.1:8080/newdichlan/ansofra/api/checkpaid";
const PORTAL_PORT             = 3000;
const REALTIME_PORT           = 4000;   // realtimedevices.js reads from here
const MAX_CONNECTIONS_PER_MAC = 60;

// ── Device State Store ──
// Tracks every device seen, its MAC, IP, status and timestamps
const deviceStore = {};
// Values: { mac, ip, status: "blocked"|"allowed", firstSeen, lastSeen, lastChecked }

// ── MAC State (for iptables rule tracking) ──
const macState = {};

// ───────── EXEC HELPER ─────────
function run(cmd) {
  return new Promise((resolve) => {
    exec(cmd, (err, stdout, stderr) => {
      resolve({ err, stdout, stderr });
    });
  });
}

// ───────── INITIAL SETUP ─────────
async function setupGlobalRules() {
  console.log("[SETUP] Applying global anti-tethering rules...");

  // Allow return traffic for established connections
  await run(`iptables -D FORWARD -m state --state ESTABLISHED,RELATED -j ACCEPT 2>/dev/null || true`);
  await run(`iptables -I FORWARD 1 -m state --state ESTABLISHED,RELATED -j ACCEPT`);

  // TTL-based tethering detection
  await run(`iptables -D FORWARD -i ${DOWNSTREAM_IFACE} -m ttl --ttl-eq 63 -j DROP 2>/dev/null || true`);
  await run(`iptables -A FORWARD -i ${DOWNSTREAM_IFACE} -m ttl --ttl-eq 63 -j DROP`);

  await run(`iptables -D FORWARD -i ${DOWNSTREAM_IFACE} -m ttl --ttl-eq 127 -j DROP 2>/dev/null || true`);
  await run(`iptables -A FORWARD -i ${DOWNSTREAM_IFACE} -m ttl --ttl-eq 127 -j DROP`);

  // Block DHCP re-broadcasting
  await run(`iptables -D FORWARD -i ${DOWNSTREAM_IFACE} -p udp --dport 67 -j DROP 2>/dev/null || true`);
  await run(`iptables -A FORWARD -i ${DOWNSTREAM_IFACE} -p udp --dport 67 -j DROP`);

  // Load kernel modules
  await run(`modprobe xt_ttl 2>/dev/null || true`);
  await run(`modprobe xt_connlimit 2>/dev/null || true`);

  console.log("[SETUP] Global rules applied.");
}

// ───────── CONNECTION LIMIT ─────────
async function applyConnectionLimit(mac) {
  await run(`iptables -D FORWARD -m mac --mac-source ${mac} -m connlimit --connlimit-above ${MAX_CONNECTIONS_PER_MAC} -j REJECT --reject-with tcp-reset 2>/dev/null || true`);
  await run(`iptables -A FORWARD -m mac --mac-source ${mac} -m connlimit --connlimit-above ${MAX_CONNECTIONS_PER_MAC} -j REJECT --reject-with tcp-reset`);
}

async function removeConnectionLimit(mac) {
  await run(`iptables -D FORWARD -m mac --mac-source ${mac} -m connlimit --connlimit-above ${MAX_CONNECTIONS_PER_MAC} -j REJECT --reject-with tcp-reset 2>/dev/null || true`);
}

// ───────── BLOCK DEVICE ─────────
async function blockDevice(mac, ip) {
  if (macState[mac] === "blocked") {
    // Update IP in store even if already blocked
    if (deviceStore[mac]) {
      deviceStore[mac].ip = ip || deviceStore[mac].ip;
      deviceStore[mac].lastSeen = new Date().toISOString();
    }
    return;
  }

  console.log(`[BLOCK] ${mac} (${ip})`);

  await run(`iptables -D FORWARD -m mac --mac-source ${mac} -j ACCEPT 2>/dev/null || true`);
  await removeConnectionLimit(mac);

  const { err: checkErr } = await run(`iptables -C FORWARD -m mac --mac-source ${mac} -j DROP 2>/dev/null`);
  if (checkErr) {
    const { err } = await run(`iptables -A FORWARD -m mac --mac-source ${mac} -j DROP`);
    if (err) console.error(`  DROP failed for ${mac}:`, err.message);
  }

  // Redirect HTTP to portal
  const { err: nat80 } = await run(`iptables -t nat -C PREROUTING -m mac --mac-source ${mac} -p tcp --dport 80 -j DNAT --to-destination ${GATEWAY_IP}:${PORTAL_PORT} 2>/dev/null`);
  if (nat80) await run(`iptables -t nat -A PREROUTING -m mac --mac-source ${mac} -p tcp --dport 80 -j DNAT --to-destination ${GATEWAY_IP}:${PORTAL_PORT}`);

  // Redirect HTTPS to portal
  const { err: nat443 } = await run(`iptables -t nat -C PREROUTING -m mac --mac-source ${mac} -p tcp --dport 443 -j DNAT --to-destination ${GATEWAY_IP}:${PORTAL_PORT} 2>/dev/null`);
  if (nat443) await run(`iptables -t nat -A PREROUTING -m mac --mac-source ${mac} -p tcp --dport 443 -j DNAT --to-destination ${GATEWAY_IP}:${PORTAL_PORT}`);

  macState[mac] = "blocked";

  // Update device store
  const now = new Date().toISOString();
  if (!deviceStore[mac]) {
    deviceStore[mac] = { mac, ip: ip || 'unknown', status: 'blocked', firstSeen: now, lastSeen: now, lastChecked: now };
  } else {
    deviceStore[mac].status = 'blocked';
    deviceStore[mac].ip = ip || deviceStore[mac].ip;
    deviceStore[mac].lastSeen = now;
    deviceStore[mac].lastChecked = now;
  }

  console.log(`  ✓ Blocked ${mac}`);
}

// ───────── UNBLOCK DEVICE ─────────
async function unblockDevice(mac, ip) {
  if (macState[mac] === "allowed") {
    if (deviceStore[mac]) {
      deviceStore[mac].ip = ip || deviceStore[mac].ip;
      deviceStore[mac].lastSeen = new Date().toISOString();
    }
    return;
  }

  console.log(`[UNBLOCK] ${mac} (${ip})`);

  await run(`iptables -D FORWARD -m mac --mac-source ${mac} -j DROP 2>/dev/null || true`);
  await run(`iptables -t nat -D PREROUTING -m mac --mac-source ${mac} -p tcp --dport 80 -j DNAT --to-destination ${GATEWAY_IP}:${PORTAL_PORT} 2>/dev/null || true`);
  await run(`iptables -t nat -D PREROUTING -m mac --mac-source ${mac} -p tcp --dport 443 -j DNAT --to-destination ${GATEWAY_IP}:${PORTAL_PORT} 2>/dev/null || true`);

  const { err: checkErr } = await run(`iptables -C FORWARD -m mac --mac-source ${mac} -j ACCEPT 2>/dev/null`);
  if (checkErr) {
    const { err } = await run(`iptables -I FORWARD 1 -m mac --mac-source ${mac} -j ACCEPT`);
    if (err) console.error(`  ACCEPT failed for ${mac}:`, err.message);
  }

  await applyConnectionLimit(mac);

  macState[mac] = "allowed";

  // Update device store
  const now = new Date().toISOString();
  if (!deviceStore[mac]) {
    deviceStore[mac] = { mac, ip: ip || 'unknown', status: 'allowed', firstSeen: now, lastSeen: now, lastChecked: now };
  } else {
    deviceStore[mac].status = 'allowed';
    deviceStore[mac].ip = ip || deviceStore[mac].ip;
    deviceStore[mac].lastSeen = now;
    deviceStore[mac].lastChecked = now;
  }

  console.log(`  ✓ Unblocked ${mac} (conn limit: ${MAX_CONNECTIONS_PER_MAC})`);
}

// ───────── GET CONNECTED MACs FROM ARP ─────────
async function getConnectedMacs() {
  const { err, stdout } = await run(`arp -i ${DOWNSTREAM_IFACE} -a`);
  if (err) {
    console.error('ARP scan error:', err.message);
    return [];
  }

  const devices = [];
  stdout.split("\n").forEach(line => {
    const macMatch = line.match(/at\s([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5})/i);
    const ipMatch  = line.match(/\(([\d.]+)\)/);
    if (macMatch) {
      const mac = macMatch[1].toUpperCase();
      const ip  = ipMatch ? ipMatch[1] : 'unknown';
      if (mac !== "FF:FF:FF:FF:FF:FF" && mac !== "00:00:00:00:00:00") {
        devices.push({ mac, ip });
      }
    }
  });

  // Deduplicate by MAC — keep last IP seen
  const seen = {};
  devices.forEach(d => { seen[d.mac] = d.ip; });
  return Object.entries(seen).map(([mac, ip]) => ({ mac, ip }));
}

// ───────── SUBSCRIPTION CHECK LOOP ─────────
async function checkSubscriptions() {
  const devices = await getConnectedMacs();
  if (devices.length === 0) return;

  console.log(`[CHECK] ${devices.length} device(s): ${devices.map(d => d.mac).join(', ')}`);

  for (const { mac, ip } of devices) {
    try {
      const res = await axios.get(CHECK_PAID_API, {
        params: { mac, current_time: Math.floor(Date.now() / 1000) },
        timeout: 5000,
      });

      const { sub_status } = res.data;

      if (sub_status === "active") {
        await unblockDevice(mac, ip);
      } else {
        await blockDevice(mac, ip);
      }
    } catch (err) {
      console.error(`[API ERROR] ${mac}: ${err.message} — blocking as fail-safe`);
      await blockDevice(mac, ip);
    }
  }
}

// ───────── REAL-TIME DEVICE API SERVER ─────────
// realtimedevices.js connects to this to get live device data
function startRealtimeServer() {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');

    const all      = Object.values(deviceStore);
    const allowed  = all.filter(d => d.status === 'allowed');
    const blocked  = all.filter(d => d.status === 'blocked');

    if (req.url === '/devices/all') {
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, count: all.length, devices: all }));

    } else if (req.url === '/devices/allowed') {
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, count: allowed.length, devices: allowed }));

    } else if (req.url === '/devices/blocked') {
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, count: blocked.length, devices: blocked }));

    } else if (req.url === '/devices/summary') {
      res.writeHead(200);
      res.end(JSON.stringify({
        success: true,
        summary: {
          total:   all.length,
          allowed: allowed.length,
          blocked: blocked.length,
        },
        devices: all,
      }));

    } else {
      res.writeHead(404);
      res.end(JSON.stringify({ success: false, message: 'Unknown endpoint' }));
    }
  });

  server.listen(REALTIME_PORT, GATEWAY_IP, () => {
    console.log(`[REALTIME] Device API running on ${GATEWAY_IP}:${REALTIME_PORT}`);
    console.log(`[REALTIME] Endpoints:`);
    console.log(`  GET http://${GATEWAY_IP}:${REALTIME_PORT}/devices/all`);
    console.log(`  GET http://${GATEWAY_IP}:${REALTIME_PORT}/devices/allowed`);
    console.log(`  GET http://${GATEWAY_IP}:${REALTIME_PORT}/devices/blocked`);
    console.log(`  GET http://${GATEWAY_IP}:${REALTIME_PORT}/devices/summary`);
  });
}

// ───────── CLEANUP ON EXIT ─────────
async function cleanup() {
  console.log("\n[CLEANUP] Flushing all rules...");

  await run(`iptables -D FORWARD -m state --state ESTABLISHED,RELATED -j ACCEPT 2>/dev/null || true`);
  await run(`iptables -D FORWARD -i ${DOWNSTREAM_IFACE} -m ttl --ttl-eq 63 -j DROP 2>/dev/null || true`);
  await run(`iptables -D FORWARD -i ${DOWNSTREAM_IFACE} -m ttl --ttl-eq 127 -j DROP 2>/dev/null || true`);
  await run(`iptables -D FORWARD -i ${DOWNSTREAM_IFACE} -p udp --dport 67 -j DROP 2>/dev/null || true`);

  for (const mac in macState) {
    await run(`iptables -D FORWARD -m mac --mac-source ${mac} -j ACCEPT 2>/dev/null || true`);
    await run(`iptables -D FORWARD -m mac --mac-source ${mac} -j DROP 2>/dev/null || true`);
    await run(`iptables -D FORWARD -m mac --mac-source ${mac} -m connlimit --connlimit-above ${MAX_CONNECTIONS_PER_MAC} -j REJECT --reject-with tcp-reset 2>/dev/null || true`);
    await run(`iptables -t nat -D PREROUTING -m mac --mac-source ${mac} -p tcp --dport 80 -j DNAT --to-destination ${GATEWAY_IP}:${PORTAL_PORT} 2>/dev/null || true`);
    await run(`iptables -t nat -D PREROUTING -m mac --mac-source ${mac} -p tcp --dport 443 -j DNAT --to-destination ${GATEWAY_IP}:${PORTAL_PORT} 2>/dev/null || true`);
  }

  console.log("[CLEANUP] Done.");
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

// ───────── START ─────────
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("  WiFi Manager — MAC-based + Anti-Tethering");
console.log("  Maintained by NEWDICH TECHNOLOGY");
console.log(`  Downstream : ${DOWNSTREAM_IFACE}  |  Upstream: ${UPSTREAM_IFACE}`);
console.log(`  Gateway    : ${GATEWAY_IP}`);
console.log(`  API        : ${CHECK_PAID_API}`);
console.log(`  Max conns  : ${MAX_CONNECTIONS_PER_MAC} per MAC`);
console.log(`  Realtime   : port ${REALTIME_PORT}`);
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

(async () => {
  await setupGlobalRules();
  startRealtimeServer();
  await checkSubscriptions();
  setInterval(checkSubscriptions, 10000);
})();