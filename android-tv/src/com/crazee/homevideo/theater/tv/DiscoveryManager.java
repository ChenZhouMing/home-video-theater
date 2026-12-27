package com.crazee.homevideo.theater.tv;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Multi-layer verified LAN service discovery strictly locked to this home-video project:
 *  - Stage 0: Re-verify last connected server via /api/discover (never trusts stale IP blindly)
 *  - Stage 1: Signed UDP broadcast probe (port 41234) + NSD mDNS (_homevideo-theater._tcp.)
 *  - Stage 2: Fast parallel /24 subnet scan on port 3000 (ensures Docker Desktop on Windows works)
 *
 * Every candidate MUST pass HTTP GET /api/discover checking appId + protocol + fingerprint,
 * guaranteeing it can never connect to any unrelated web project on the LAN.
 */
public class DiscoveryManager {
    public static final String EXPECTED_APP_ID = "com.crazee.homevideo.theater";
    public static final String EXPECTED_PROTOCOL = "home-video-lan-v1";
    public static final String EXPECTED_FINGERPRINT = "HV-THEATER-7F3A9C2E";
    public static final String NSD_SERVICE_TYPE = "_homevideo-theater._tcp.";
    public static final int UDP_DISCOVERY_PORT = 41234;
    public static final int DEFAULT_HTTP_PORT = 3000;
    public static final String UDP_PROBE_MAGIC =
            "HV_DISCOVER_V1|" + EXPECTED_APP_ID + "|" + EXPECTED_FINGERPRINT;

    public interface Callback {
        void onStatus(String message);
        void onServerDiscovered(ServerInfo server);
        void onDiscoveryFinished(List<ServerInfo> servers);
    }

    private final Context context;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final Map<String, ServerInfo> discoveredMap = Collections.synchronizedMap(new LinkedHashMap<>());

    private ExecutorService workerPool;
    private NsdManager nsdManager;
    private NsdManager.DiscoveryListener nsdListener;
    private WifiManager.MulticastLock multicastLock;

    public DiscoveryManager(Context context) {
        this.context = context.getApplicationContext();
    }

    /**
     * Strictly verifies that http://host:port belongs to THIS exact home-video project.
     */
    public static ServerInfo verifyHttpDiscover(String host, int port, String via, int connectTimeoutMs) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("http://" + host + ":" + port + "/api/discover");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(900);
            conn.setUseCaches(false);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "HomeVideoTV/1.0");

            int code = conn.getResponseCode();
            if (code != 200) return null;

            // Optional fast header guard when present
            String hdrApp = conn.getHeaderField("X-Home-Video-App");
            String hdrFp = conn.getHeaderField("X-Home-Video-Fingerprint");
            if (hdrApp != null && !EXPECTED_APP_ID.equals(hdrApp.trim())) return null;
            if (hdrFp != null && !EXPECTED_FINGERPRINT.equals(hdrFp.trim())) return null;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                    if (sb.length() > 16384) return null;
                }
            }

            JSONObject json = new JSONObject(sb.toString());
            String appId = json.optString("appId", "");
            String protocol = json.optString("protocol", "");
            String fingerprint = json.optString("fingerprint", "");

            if (!EXPECTED_APP_ID.equals(appId)
                    || !EXPECTED_PROTOCOL.equals(protocol)
                    || !EXPECTED_FINGERPRINT.equals(fingerprint)) {
                return null;
            }

            int verifiedPort = json.optInt("port", port);
            if (verifiedPort <= 0 || verifiedPort >= 65536) verifiedPort = port;

            return new ServerInfo(
                    host,
                    verifiedPort,
                    json.optString("name", "映室 · 局域网家庭影院"),
                    json.optString("instanceId", ""),
                    json.optString("mediaDirName", ""),
                    json.optInt("seriesCount", 0),
                    json.optInt("videoCount", 0),
                    via
            );
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    public void startDiscovery(String cachedHost, int cachedPort, boolean autoStopOnFirst, Callback callback) {
        stop();
        running.set(true);
        discoveredMap.clear();

        workerPool = Executors.newCachedThreadPool();
        acquireMulticastLock();

        workerPool.execute(() -> {
            try {
                // Stage 0: Fast re-verification of last known verified server
                if (cachedHost != null && !cachedHost.trim().isEmpty() && cachedPort > 0) {
                    postStatus(callback, "正在校验上次连接的映室服务 (" + cachedHost + ":" + cachedPort + ")...");
                    ServerInfo verified = verifyHttpDiscover(cachedHost.trim(), cachedPort, "上次记录", 550);
                    if (verified != null && running.get()) {
                        recordServer(verified, callback);
                        if (autoStopOnFirst) {
                            finish(callback);
                            return;
                        }
                    }
                }

                if (!running.get()) return;

                // Stage 1: Parallel UDP Broadcast (41234) + NSD mDNS (_homevideo-theater._tcp.)
                postStatus(callback, "正在通过 UDP 广播与 mDNS 发现 home-video 服务...");
                startNsdDiscovery(callback);
                runUdpBroadcastProbe(callback, 1100);

                if (!running.get()) return;
                if (autoStopOnFirst && !discoveredMap.isEmpty()) {
                    finish(callback);
                    return;
                }

                // Stage 2: Fast parallel LAN /24 subnet verified scan (essential for Docker Desktop Windows!)
                postStatus(callback, "正在快速扫描局域网并校验 home-video 身份指纹...");
                Set<Integer> portsToProbe = new HashSet<>();
                portsToProbe.add(DEFAULT_HTTP_PORT);
                if (cachedPort > 0 && cachedPort != DEFAULT_HTTP_PORT) {
                    portsToProbe.add(cachedPort);
                }
                runSubnetScan(portsToProbe, autoStopOnFirst, callback);

                finish(callback);
            } catch (Exception ignored) {
                finish(callback);
            }
        });
    }

    public void stop() {
        running.set(false);
        stopNsdDiscovery();
        releaseMulticastLock();
        if (workerPool != null) {
            workerPool.shutdownNow();
            workerPool = null;
        }
    }

    private void recordServer(ServerInfo server, Callback callback) {
        String key = server.getUniqueKey();
        if (discoveredMap.containsKey(key)) return;
        discoveredMap.put(key, server);
        mainHandler.post(() -> callback.onServerDiscovered(server));
    }

    private void postStatus(Callback callback, String msg) {
        if (!running.get()) return;
        mainHandler.post(() -> callback.onStatus(msg));
    }

    private void finish(Callback callback) {
        if (!running.getAndSet(false)) return;
        stopNsdDiscovery();
        releaseMulticastLock();
        List<ServerInfo> list = new ArrayList<>(discoveredMap.values());
        mainHandler.post(() -> callback.onDiscoveryFinished(list));
    }

    private void runUdpBroadcastProbe(Callback callback, int listenMs) {
        DatagramSocket socket = null;
        try {
            socket = new DatagramSocket();
            socket.setBroadcast(true);
            socket.setSoTimeout(300);

            byte[] probeBytes = UDP_PROBE_MAGIC.getBytes(StandardCharsets.UTF_8);
            Set<InetAddress> targets = getBroadcastAddresses();
            for (InetAddress addr : targets) {
                try {
                    DatagramPacket packet = new DatagramPacket(probeBytes, probeBytes.length, addr, UDP_DISCOVERY_PORT);
                    socket.send(packet);
                } catch (Exception ignored) {
                }
            }

            long deadline = System.currentTimeMillis() + listenMs;
            byte[] buf = new byte[2048];
            while (running.get() && System.currentTimeMillis() < deadline) {
                try {
                    DatagramPacket recv = new DatagramPacket(buf, buf.length);
                    socket.receive(recv);
                    String text = new String(recv.getData(), 0, recv.getLength(), StandardCharsets.UTF_8).trim();
                    JSONObject json = new JSONObject(text);
                    if (!EXPECTED_APP_ID.equals(json.optString("appId"))
                            || !EXPECTED_PROTOCOL.equals(json.optString("protocol"))
                            || !EXPECTED_FINGERPRINT.equals(json.optString("fingerprint"))) {
                        continue;
                    }
                    String senderIp = recv.getAddress().getHostAddress();
                    int port = json.optInt("port", DEFAULT_HTTP_PORT);
                    // Always double-verify via HTTP /api/discover to ensure HTTP reachability + identity
                    ServerInfo verified = verifyHttpDiscover(senderIp, port, "UDP 局域网发现", 600);
                    if (verified == null) {
                        String advertisedHost = json.optString("host", "");
                        if (!advertisedHost.isEmpty() && !advertisedHost.equals(senderIp)) {
                            verified = verifyHttpDiscover(advertisedHost, port, "UDP 局域网发现", 600);
                        }
                    }
                    if (verified != null) {
                        recordServer(verified, callback);
                    }
                } catch (Exception ignored) {
                    // socket timeout slice, loop until deadline
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (socket != null) socket.close();
        }
    }

    private void startNsdDiscovery(Callback callback) {
        try {
            nsdManager = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
            if (nsdManager == null) return;

            nsdListener = new NsdManager.DiscoveryListener() {
                @Override
                public void onDiscoveryStarted(String regType) {}

                @Override
                public void onServiceFound(NsdServiceInfo serviceInfo) {
                    if (!running.get()) return;
                    try {
                        nsdManager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                            @Override
                            public void onResolveFailed(NsdServiceInfo info, int errorCode) {}

                            @Override
                            public void onServiceResolved(NsdServiceInfo info) {
                                if (!running.get()) return;
                                InetAddress host = info.getHost();
                                int port = info.getPort();
                                if (host == null || port <= 0) return;
                                String ip = host.getHostAddress();
                                if (workerPool != null && !workerPool.isShutdown()) {
                                    workerPool.execute(() -> {
                                        ServerInfo verified = verifyHttpDiscover(ip, port, "mDNS 发现", 700);
                                        if (verified != null && running.get()) {
                                            recordServer(verified, callback);
                                        }
                                    });
                                }
                            }
                        });
                    } catch (Exception ignored) {
                    }
                }

                @Override
                public void onServiceLost(NsdServiceInfo serviceInfo) {}

                @Override
                public void onDiscoveryStopped(String serviceType) {}

                @Override
                public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                    stopNsdDiscovery();
                }

                @Override
                public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                    stopNsdDiscovery();
                }
            };

            nsdManager.discoverServices(NSD_SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, nsdListener);
        } catch (Exception ignored) {
        }
    }

    private void stopNsdDiscovery() {
        if (nsdManager != null && nsdListener != null) {
            try {
                nsdManager.stopServiceDiscovery(nsdListener);
            } catch (Exception ignored) {
            }
            nsdListener = null;
        }
    }

    private void runSubnetScan(Set<Integer> ports, boolean autoStopOnFirst, Callback callback) {
        List<String> prefixes = getLocalSubnetPrefixes();
        if (prefixes.isEmpty()) return;

        ExecutorService scanPool = Executors.newFixedThreadPool(48);
        List<String> ips = new ArrayList<>();
        for (String prefix : prefixes) {
            for (int host = 1; host <= 254; host++) {
                ips.add(prefix + host);
            }
        }

        CountDownLatch latch = new CountDownLatch(ips.size() * ports.size());
        AtomicBoolean foundStop = new AtomicBoolean(false);

        for (int port : ports) {
            for (String ip : ips) {
                scanPool.execute(() -> {
                    try {
                        if (!running.get() || (autoStopOnFirst && foundStop.get())) return;
                        // Fast TCP connect filter (280ms) before HTTP /api/discover verification
                        if (!isTcpPortOpen(ip, port, 280)) return;
                        if (!running.get() || (autoStopOnFirst && foundStop.get())) return;
                        ServerInfo verified = verifyHttpDiscover(ip, port, "局域网指纹扫描", 650);
                        if (verified != null && running.get()) {
                            recordServer(verified, callback);
                            if (autoStopOnFirst) {
                                foundStop.set(true);
                            }
                        }
                    } finally {
                        latch.countDown();
                    }
                });
            }
        }

        try {
            latch.await(6, TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {
        } finally {
            scanPool.shutdownNow();
        }
    }

    private static boolean isTcpPortOpen(String ip, int port, int timeoutMs) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(ip, port), timeoutMs);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private Set<InetAddress> getBroadcastAddresses() {
        Set<InetAddress> result = new HashSet<>();
        try {
            result.add(InetAddress.getByName("255.255.255.255"));
        } catch (Exception ignored) {
        }
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface nif = ifaces.nextElement();
                if (!nif.isUp() || nif.isLoopback()) continue;
                for (InterfaceAddress ia : nif.getInterfaceAddresses()) {
                    InetAddress bcast = ia.getBroadcast();
                    if (bcast instanceof Inet4Address) {
                        result.add(bcast);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return result;
    }

    private List<String> getLocalSubnetPrefixes() {
        Set<String> prefixes = new HashSet<>();
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface nif = ifaces.nextElement();
                if (!nif.isUp() || nif.isLoopback()) continue;
                Enumeration<InetAddress> addrs = nif.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress()) continue;
                    String ip = addr.getHostAddress();
                    if (ip == null || ip.startsWith("169.254.") || ip.startsWith("127.")) continue;
                    int lastDot = ip.lastIndexOf('.');
                    if (lastDot > 0) {
                        prefixes.add(ip.substring(0, lastDot + 1));
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return new ArrayList<>(prefixes);
    }

    private void acquireMulticastLock() {
        try {
            WifiManager wm = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                multicastLock = wm.createMulticastLock("HomeVideoTVDiscovery");
                multicastLock.setReferenceCounted(false);
                multicastLock.acquire();
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseMulticastLock() {
        if (multicastLock != null) {
            try {
                if (multicastLock.isHeld()) multicastLock.release();
            } catch (Exception ignored) {
            }
            multicastLock = null;
        }
    }
}
