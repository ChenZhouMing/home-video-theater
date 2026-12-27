const dgram = require('dgram');
const os = require('os');

const IDENTITY = Object.freeze({
  appId: 'com.crazee.homevideo.theater',
  protocol: 'home-video-lan-v1',
  fingerprint: 'HV-THEATER-7F3A9C2E',
  serviceType: '_homevideo-theater._tcp.local',
  udpPort: parseInt(process.env.DISCOVERY_PORT || '41234', 10) || 41234,
  probeMagic: 'HV_DISCOVER_V1|com.crazee.homevideo.theater|HV-THEATER-7F3A9C2E',
  version: '1.0.0',
  name: '映室 · 局域网家庭影院',
});

function buildDiscoveryPayload({ config, lan, stats }) {
  const hostIp = lan && lan.primary ? lan.primary.address : '127.0.0.1';
  const port = config.port;
  return {
    appId: IDENTITY.appId,
    protocol: IDENTITY.protocol,
    fingerprint: IDENTITY.fingerprint,
    instanceId: config.instanceId,
    name: IDENTITY.name,
    version: IDENTITY.version,
    port,
    host: hostIp,
    url: `http://${hostIp}:${port}`,
    hostname: os.hostname(),
    mediaDirName: config.mediaDir ? config.mediaDir.split(/[\\/]/).filter(Boolean).pop() || '' : '',
    seriesCount: stats ? stats.folderCount : 0,
    videoCount: stats ? stats.videoCount : 0,
    timestamp: Date.now(),
  };
}

/* ==================== Minimal RFC 6762 mDNS Responder ==================== */

function encodeDnsName(name) {
  const labels = name.replace(/\.$/, '').split('.').filter(Boolean);
  const parts = [];
  for (const label of labels) {
    const buf = Buffer.from(label, 'utf8');
    parts.push(Buffer.from([buf.length]), buf);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

function readDnsName(buf, offset) {
  const labels = [];
  let pos = offset;
  let jumped = false;
  let endPos = offset;
  let guard = 0;

  while (pos < buf.length && guard++ < 64) {
    const len = buf[pos];
    if (len === 0) {
      if (!jumped) endPos = pos + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) break;
      const ptr = ((len & 0x3f) << 8) | buf[pos + 1];
      if (!jumped) endPos = pos + 2;
      pos = ptr;
      jumped = true;
      continue;
    }
    pos += 1;
    if (pos + len > buf.length) break;
    labels.push(buf.subarray(pos, pos + len).toString('utf8'));
    pos += len;
  }

  return { name: labels.join('.').toLowerCase(), nextOffset: endPos };
}

function encodeDnsRecord(name, type, cls, ttl, rdata) {
  const nameBuf = encodeDnsName(name);
  const meta = Buffer.allocUnsafe(10);
  meta.writeUInt16BE(type, 0);
  meta.writeUInt16BE(cls, 2);
  meta.writeUInt32BE(ttl, 4);
  meta.writeUInt16BE(rdata.length, 8);
  return Buffer.concat([nameBuf, meta, rdata]);
}

function encodeTxtRdata(entries) {
  const chunks = entries.map((entry) => {
    const b = Buffer.from(entry, 'utf8');
    return Buffer.concat([Buffer.from([Math.min(255, b.length)]), b.subarray(0, 255)]);
  });
  return Buffer.concat(chunks);
}

function ipv4ToBuffer(ip) {
  const parts = String(ip || '').split('.').map((n) => parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return null;
  }
  return Buffer.from(parts);
}

function buildMdnsResponsePacket(payload) {
  const ipBuf = ipv4ToBuffer(payload.host);
  if (!ipBuf) return null;

  const instanceShort = `home-video-${String(payload.instanceId || 'default').slice(0, 6)}`;
  const serviceType = IDENTITY.serviceType; // _homevideo-theater._tcp.local
  const instanceFqdn = `${instanceShort}.${serviceType}`;
  const hostFqdn = `${instanceShort}.local`;

  const ptrRdata = encodeDnsName(instanceFqdn);
  const srvTarget = encodeDnsName(hostFqdn);
  const srvHeader = Buffer.allocUnsafe(6);
  srvHeader.writeUInt16BE(0, 0); // priority
  srvHeader.writeUInt16BE(0, 2); // weight
  srvHeader.writeUInt16BE(payload.port, 4);
  const srvRdata = Buffer.concat([srvHeader, srvTarget]);

  const txtRdata = encodeTxtRdata([
    `appId=${IDENTITY.appId}`,
    `proto=${IDENTITY.protocol}`,
    `fp=${IDENTITY.fingerprint}`,
    `id=${payload.instanceId || ''}`,
    `port=${payload.port}`,
    `name=${IDENTITY.name}`,
  ]);

  const answers = [
    encodeDnsRecord(serviceType, 12, 0x0001, 120, ptrRdata), // PTR
    encodeDnsRecord(instanceFqdn, 33, 0x8001, 120, srvRdata), // SRV
    encodeDnsRecord(instanceFqdn, 16, 0x8001, 120, txtRdata), // TXT
    encodeDnsRecord(hostFqdn, 1, 0x8001, 120, ipBuf), // A
  ];

  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0); // ID
  header.writeUInt16BE(0x8400, 2); // Standard query response, authoritative
  header.writeUInt16BE(0, 4); // QDCOUNT
  header.writeUInt16BE(answers.length, 6); // ANCOUNT
  header.writeUInt16BE(0, 8); // NSCOUNT
  header.writeUInt16BE(0, 10); // ARCOUNT

  return Buffer.concat([header, ...answers]);
}

function queryMatchesService(msg, instancePrefix) {
  if (msg.length < 12) return false;
  const flags = msg.readUInt16BE(2);
  if ((flags & 0x8000) !== 0) return false; // ignore responses

  const qdCount = msg.readUInt16BE(4);
  let offset = 12;
  for (let i = 0; i < qdCount && offset < msg.length; i++) {
    const { name, nextOffset } = readDnsName(msg, offset);
    offset = nextOffset + 4; // QTYPE + QCLASS
    if (
      name === IDENTITY.serviceType ||
      name === '_services._dns-sd._udp.local' ||
      name.endsWith(`.${IDENTITY.serviceType}`) ||
      name === `${instancePrefix}.local`
    ) {
      return true;
    }
  }
  return false;
}

function startDiscoveryServices(getPayload) {
  const sockets = [];
  let mdnsAnnounceTimer = null;

  // 1. Verified UDP Broadcast Discovery Responder (UDP 41234)
  try {
    const udpSock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    udpSock.on('error', () => {
      // Non-fatal if UDP discovery port cannot bind
    });
    udpSock.on('message', (msg, rinfo) => {
      const text = msg.toString('utf8').trim();
      if (!text.startsWith(IDENTITY.probeMagic)) return;
      const payload = getPayload();
      const reply = Buffer.from(JSON.stringify(payload), 'utf8');
      udpSock.send(reply, rinfo.port, rinfo.address, () => {});
    });
    udpSock.bind(IDENTITY.udpPort, '0.0.0.0', () => {
      try {
        udpSock.setBroadcast(true);
      } catch {
        // ignore
      }
    });
    sockets.push(udpSock);
  } catch {
    // non-fatal
  }

  // 2. Minimal mDNS Responder (_homevideo-theater._tcp.local on 224.0.0.251:5353)
  try {
    const mdnsSock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    mdnsSock.on('error', () => {
      // Non-fatal on restricted environments
    });
    mdnsSock.on('message', (msg) => {
      const payload = getPayload();
      const instancePrefix = `home-video-${String(payload.instanceId || 'default').slice(0, 6)}`;
      if (!queryMatchesService(msg, instancePrefix)) return;
      const packet = buildMdnsResponsePacket(payload);
      if (packet) {
        mdnsSock.send(packet, 5353, '224.0.0.251', () => {});
      }
    });
    mdnsSock.bind(5353, () => {
      try {
        mdnsSock.addMembership('224.0.0.251');
        mdnsSock.setMulticastTTL(255);
        mdnsSock.setMulticastLoopback(true);

        const announce = () => {
          const packet = buildMdnsResponsePacket(getPayload());
          if (packet) mdnsSock.send(packet, 5353, '224.0.0.251', () => {});
        };
        announce();
        mdnsAnnounceTimer = setInterval(announce, 60_000);
        mdnsAnnounceTimer.unref?.();
      } catch {
        // ignore multicast membership errors in isolated containers
      }
    });
    sockets.push(mdnsSock);
  } catch {
    // non-fatal
  }

  return {
    stop() {
      if (mdnsAnnounceTimer) clearInterval(mdnsAnnounceTimer);
      for (const s of sockets) {
        try {
          s.close();
        } catch {
          // ignore
        }
      }
    },
  };
}

module.exports = {
  IDENTITY,
  buildDiscoveryPayload,
  startDiscoveryServices,
};
