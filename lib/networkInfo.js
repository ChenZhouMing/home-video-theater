const os = require('os');

const VIRTUAL_ADAPTER_RE =
  /vmware|vmnet|vethernet|wsl|hyper-v|virtualbox|vbox|docker|loopback|tailscale|zerotier|bluetooth|npcap|tap-|tun|hamachi|radmin|wireguard/i;

function scoreInterface(name, address) {
  let score = 0;

  // Ignore APIPA link-local addresses heavily
  if (address.startsWith('169.254.')) {
    return -100;
  }

  // Private LAN ranges
  if (address.startsWith('192.168.')) score += 40;
  else if (address.startsWith('10.')) score += 35;
  else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) score += 30;
  else score += 10;

  // Penalize virtual adapters
  if (VIRTUAL_ADAPTER_RE.test(name)) {
    score -= 60;
  }

  // Boost common home physical LAN adapters
  if (/wi-?fi|wlan|无线|ethernet|以太网|en0|eth0/i.test(name)) {
    score += 30;
  }

  return score;
}

function getLanAddresses(port) {
  const ifaces = os.networkInterfaces();
  const results = [];

  const envHostIp = String(process.env.HOST_LAN_IP || '').trim();
  if (envHostIp && /^\d{1,3}(\.\d{1,3}){3}$/.test(envHostIp)) {
    results.push({
      name: '宿主机局域网',
      address: envHostIp,
      url: `http://${envHostIp}:${port}`,
      isVirtual: false,
      score: 1000,
    });
  }

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      const isV4 = entry.family === 'IPv4' || entry.family === 4;
      if (!isV4 || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue;
      if (envHostIp && entry.address === envHostIp) continue;

      const score = scoreInterface(name, entry.address);
      const isVirtual = VIRTUAL_ADAPTER_RE.test(name);
      results.push({
        name,
        address: entry.address,
        url: `http://${entry.address}:${port}`,
        isVirtual,
        score,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);

  const primary = results[0] || {
    name: 'localhost',
    address: '127.0.0.1',
    url: `http://127.0.0.1:${port}`,
    isVirtual: false,
    score: 0,
  };

  return {
    port,
    localUrl: `http://localhost:${port}`,
    primary,
    addresses: results,
    hostname: os.hostname(),
  };
}

module.exports = { getLanAddresses };
