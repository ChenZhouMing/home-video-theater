/**
 * Zero-dependency LAN Real-Time Progress Sync Hub powered by Server-Sent Events (SSE).
 * Keeps watch history, episode progress bars, and cross-device resume timestamps
 * synchronized across every phone, tablet, TV, and computer on the home LAN without page reloads.
 */

function createSyncHub() {
  // clientId -> { clientId, deviceName, res, connectedAt }
  const clients = new Map();

  function sendSse(res, eventName, data) {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      // client socket already closed
    }
  }

  function broadcast(eventName, data, excludeClientId = null) {
    for (const [cid, client] of clients.entries()) {
      if (excludeClientId && cid === excludeClientId) continue;
      sendSse(client.res, eventName, data);
    }
  }

  // Heartbeat every 20s to keep LAN SSE connections alive across mobile/TV browsers
  const heartbeat = setInterval(() => {
    for (const client of clients.values()) {
      try {
        client.res.write(': ping\n\n');
      } catch {
        // handled on close
      }
    }
  }, 20_000);
  heartbeat.unref?.();

  function addClient(req, res, clientId, deviceName) {
    const safeId = String(clientId || '').trim() || `c_${Math.random().toString(36).slice(2, 10)}`;
    const safeName = String(deviceName || '局域网设备').trim().slice(0, 32) || '局域网设备';

    const prev = clients.get(safeId);
    if (prev && prev.res !== res) {
      try {
        prev.res.end();
      } catch {
        // ignore
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();

    clients.set(safeId, {
      clientId: safeId,
      deviceName: safeName,
      res,
      connectedAt: Date.now(),
    });

    sendSse(res, 'hello', {
      clientId: safeId,
      serverNow: Date.now(),
      onlineCount: clients.size,
    });

    broadcast('presence', { onlineCount: clients.size, serverNow: Date.now() }, safeId);

    req.on('close', () => {
      const current = clients.get(safeId);
      if (!current || current.res !== res) return;
      clients.delete(safeId);
      broadcast('presence', { onlineCount: clients.size, serverNow: Date.now() });
    });
  }

  function broadcastProgress(senderId, deviceName, relPath, item, seriesId, seriesLastEntry) {
    broadcast(
      'progress',
      {
        senderId: senderId || null,
        deviceName: deviceName || '其他设备',
        relPath,
        item,
        seriesId: seriesId || null,
        seriesLastEntry: seriesLastEntry || null,
        serverNow: Date.now(),
      },
      senderId || null
    );
  }

  function broadcastProgressCleared(senderId) {
    broadcast(
      'progress_cleared',
      { senderId: senderId || null, serverNow: Date.now() },
      senderId || null
    );
  }

  function broadcastLibraryChanged(mediaDir) {
    broadcast('library_changed', { mediaDir, serverNow: Date.now() });
  }

  return {
    addClient,
    broadcastProgress,
    broadcastProgressCleared,
    broadcastLibraryChanged,
  };
}

module.exports = { createSyncHub };
