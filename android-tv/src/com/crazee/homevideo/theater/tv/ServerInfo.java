package com.crazee.homevideo.theater.tv;

public class ServerInfo {
    public final String host;
    public final int port;
    public final String name;
    public final String instanceId;
    public final String mediaDirName;
    public final int seriesCount;
    public final int videoCount;
    public final String via;

    public ServerInfo(
            String host,
            int port,
            String name,
            String instanceId,
            String mediaDirName,
            int seriesCount,
            int videoCount,
            String via) {
        this.host = host;
        this.port = port;
        this.name = name;
        this.instanceId = instanceId;
        this.mediaDirName = mediaDirName;
        this.seriesCount = seriesCount;
        this.videoCount = videoCount;
        this.via = via;
    }

    public String getBaseUrl() {
        return "http://" + host + ":" + port;
    }

    public String getTvUrl() {
        return getBaseUrl() + "/?tv=1";
    }

    public String getUniqueKey() {
        if (instanceId != null && !instanceId.isEmpty()) {
            return instanceId + "@" + host + ":" + port;
        }
        return host + ":" + port;
    }
}
