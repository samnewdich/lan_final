// ────────────────────────────────────────────────
// Captive Portal Redirect
// Auto popup + redirect blocked devices to payment page
// with MAC, IP and current_time parameters
// Maintained by NEWDICH TECHNOLOGY
// ────────────────────────────────────────────────

const http = require('http');
const { execSync } = require('child_process');

const PORT         = 3000;
const GATEWAY_IP   = '192.168.200.1';
const PAYMENT_PAGE = 'http://192.168.200.1:8080/newdichlan/ansofra/pay';

// OS captive portal detection paths
const CAPTIVE_PORTAL_PATHS = [
  '/generate_204',               // Android
  '/gen_204',                    // Android
  '/connectivitycheck',          // Android
  '/hotspot-detect.html',        // iOS / MacOS
  '/library/test/success.html',  // iOS
  '/ncsi.txt',                   // Windows
  '/connecttest.txt',            // Windows
  '/redirect',                   // Windows
  '/success.txt',                // General
];

// Get MAC address from IP using ARP table
function getMacFromIp(ip) {
  try {
    const arp = execSync(`arp -n ${ip}`).toString();
    const match = arp.match(/([0-9a-f]{2}(?::[0-9a-f]{2}){5})/i);
    return match ? match[1].toUpperCase() : 'UNKNOWN';
  } catch {
    return 'UNKNOWN';
  }
}

const server = http.createServer((req, res) => {
  // Get device IP — strip IPv6 prefix if present
  const ip = req.socket.remoteAddress.replace('::ffff:', '');

  // Get MAC from ARP table
  const mac = getMacFromIp(ip);

  // Current unix timestamp
  const current_time = Math.floor(Date.now() / 1000);

  // Build redirect URL with all parameters
  const redirectUrl = `${PAYMENT_PAGE}?mac=${encodeURIComponent(mac)}&ip=${encodeURIComponent(ip)}&current_time=${current_time}`;

  // Check if this is an OS captive portal probe
  const isCaptiveProbe = CAPTIVE_PORTAL_PATHS.some(path =>
    req.url.startsWith(path)
  );

  if (isCaptiveProbe) {
    console.log(`[PORTAL] Captive probe from ${ip} (${mac}) — triggering popup`);
  } else {
    console.log(`[PORTAL] Browser request from ${ip} (${mac}) — redirecting`);
  }

  console.log(`[PORTAL] → ${redirectUrl}`);

  // Always redirect to payment page with parameters
  res.writeHead(302, {
    'Location': redirectUrl,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
  });
  res.end();
});

server.listen(PORT, GATEWAY_IP, () => {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  Captive Portal Redirect — NEWDICH TECHNOLOGY');
  console.log(`  Listening on ${GATEWAY_IP}:${PORT}`);
  console.log(`  Payment page: ${PAYMENT_PAGE}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
});