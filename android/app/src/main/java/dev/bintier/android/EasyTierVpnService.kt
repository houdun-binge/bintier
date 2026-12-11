package dev.bintier.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log
import com.easytier.jni.EasyTierJNI
import org.json.JSONObject
import java.util.Locale

/**
 * EasyTier 跑在本进程里：内核先起，拿到虚拟地址后再建 TUN，把 fd 交回内核。
 * 只接管组网网段，不接管全网流量。
 *
 * 断线由两层兜底：内核实例消失会触发整体重建；系统网络一变化就提前重连。
 */
class EasyTierVpnService : VpnService() {

    companion object {
        const val ACTION_START = "dev.bintier.android.START"
        const val ACTION_STOP = "dev.bintier.android.STOP"
        private const val CHANNEL_ID = "bintier_vpn"
        private const val NOTI_ID = 1001
        private const val MAX_BACKOFF_MS = 30_000L
    }

    private var tun: ParcelFileDescriptor? = null
    private var worker: Thread? = null
    private var probeThread: Thread? = null

    @Volatile
    private var running = false

    @Volatile
    private var networkName: String = ""

    @Volatile
    private var virtualAddr: String = ""

    /** 系统网络变化时置位，让等待循环提前发起重连。 */
    @Volatile
    private var networkChanged = false

    private var netCallback: ConnectivityManager.NetworkCallback? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopAll()
            stopSelf()
            return START_NOT_STICKY
        }
        startAll()
        return START_STICKY
    }

    private fun startAll() {
        if (running) return
        running = true
        createChannel()
        startForeground(NOTI_ID, buildNotification("正在连接…"))
        EtState.set(ConnState.Connecting, "正在启动内核")
        EtState.log("VpnService 启动")
        watchNetworks()
        worker = Thread({ supervise() }, "bintier-tunnel").also { it.start() }
    }

    /** 断线重建的主循环：连上 → 盯着 → 断了就退避重试。 */
    private fun supervise() {
        var attempt = 0
        while (running) {
            attempt += 1
            val connected = try {
                attemptConnect()
            } catch (t: Throwable) {
                EtState.log("异常: ${t.message}")
                false
            }
            if (!running) break
            if (connected) {
                attempt = 0
                watchConnection()
            } else if (attempt > 1) {
                val delay = minOf(MAX_BACKOFF_MS, 2000L * attempt)
                EtState.log("第 $attempt 次失败，${delay / 1000}s 后重试")
                Thread.sleep(delay)
            }
        }
    }

    private fun attemptConnect(): Boolean {
        networkChanged = false
        val cfg = ConfigStore.current(this)?.toml ?: run {
            fail("还没有导入网络配置")
            return false
        }
        networkName = Invite.networkNameOf(cfg)

        try {
            EasyTierJNI.stopAllInstances()
        } catch (_: Exception) {
        }

        val rc = EasyTierJNI.runNetworkInstance(cfg)
        if (rc != 0) {
            EtState.log("内核启动失败: ${EasyTierJNI.getLastError()}")
            EtState.set(ConnState.Connecting, "内核启动失败，正在重试")
            return false
        }

        val inst = resolveInstanceName(cfg)
        // 代理型：不建 TUN，不接管流量，只在本机开 SOCKS5。
        val socks5 = Invite.socks5Port(cfg)
        if (socks5 != null) {
            virtualAddr = "127.0.0.1:$socks5"
            EtState.set(ConnState.Connected, "SOCKS5 127.0.0.1:$socks5")
            EtState.log("代理模式：SOCKS5 监听 $socks5")
            updateNotification("SOCKS5 代理 127.0.0.1:$socks5")
            startProbing()
            return true
        }
        val addr = waitForAddress(inst) ?: return false
        val (ip, plen, routes) = addr

        val builder = Builder()
            .setSession("BinTier")
            .setMtu(1380)
            .addAddress(ip, plen)
        builder.addRoute(networkAddress(ip, plen), plen)
        routes.forEach { (a, p) -> builder.addRoute(a, p) }
        // 分应用代理：选中模式下只把这些 App 的流量接进 TUN。
        val mode = AppStore.perAppMode(this)
        val allowed = AppStore.allowedApps(this)
        if (mode == "selected" && allowed.isNotEmpty()) {
            var ok = 0
            allowed.forEach { pkg ->
                if (pkg == packageName) return@forEach
                runCatching { builder.addAllowedApplication(pkg) }.onSuccess { ok += 1 }
            }
            EtState.log("分应用代理：仅 $ok 个 App 走内网")
        } else {
            try {
                builder.addDisallowedApplication(packageName)
            } catch (e: Exception) {
                EtState.log("排除自身失败: ${e.message}")
            }
        }

        val fd = builder.establish()
        if (fd == null) {
            EtState.log("establish 失败")
            return false
        }
        closeTun()
        tun = fd
        val bound = EasyTierJNI.setTunFd(inst, fd.fd)
        if (bound != 0) {
            EtState.log("绑定 TUN 失败: ${EasyTierJNI.getLastError()}")
            return false
        }

        virtualAddr = ip
        EtState.set(ConnState.Connected, "$ip/$plen")
        EtState.log("已连接 $ip/$plen")
        updateNotification("已连接 $ip")
        startProbing()
        return true
    }

    /**
     * 服务可达性探测：连上组网后每 20 秒对每个服务做一次 TCP 连接测试。
     * 只测端口通不通，不发应用层数据，所以对 SSH/RDP 这类协议也安全。
     */
    private fun startProbing() {
        if (probeThread?.isAlive == true) return
        probeThread = Thread({
            while (running) {
                val list = AppStore.services(this)
                if (list.isEmpty()) {
                    Thread.sleep(20000)
                    continue
                }
                val result = mutableMapOf<String, Boolean>()
                list.forEach { s ->
                    val hp = hostPortOf(s) ?: return@forEach
                    result[s.id] = runCatching {
                        java.net.Socket().use {
                            it.connect(java.net.InetSocketAddress(hp.first, hp.second), 1200)
                        }
                        true
                    }.getOrDefault(false)
                }
                if (running) EtState.serviceStatus = result
                Thread.sleep(20000)
            }
        }, "bintier-probe").also { it.start() }
    }

    private fun hostPortOf(srv: ServiceItem): Pair<String, Int>? {
        val raw = srv.url.trim()
        val withScheme = if (raw.contains("://")) raw else "tcp://$raw"
        val uri = runCatching { java.net.URI(withScheme) }.getOrNull() ?: return null
        val host = uri.host?.takeIf { it.isNotBlank() } ?: return null
        val port = if (uri.port > 0) uri.port else defaultPort(srv.type, uri.scheme)
        return host to port
    }

    private fun defaultPort(type: String, scheme: String?): Int = when (type) {
        "rdp" -> 3389
        "ssh" -> 22
        "smb" -> 445
        "http" -> 80
        "https" -> 443
        else -> when (scheme) {
            "https" -> 443
            "http" -> 80
            "ssh" -> 22
            "rdp" -> 3389
            "smb" -> 445
            else -> 80
        }
    }

    private fun resolveInstanceName(cfg: String): String = runCatching {
        val raw = EasyTierJNI.listInstances(10).orEmpty()
        JSONObject(raw).keys().asSequence().firstOrNull()
    }.getOrNull()
        ?: Regex("""instance_name\s*=\s*"([^"]+)"""").find(cfg)?.groupValues?.get(1)
        ?: "default"

    private data class Addr(val ip: String, val plen: Int, val routes: List<Pair<String, Int>>)

    private fun waitForAddress(inst: String): Addr? {
        EtState.log("实例: $inst，等待地址分配")
        for (i in 0 until 40) {
            if (!running) return null
            if (i > 0) Thread.sleep(1000)
            val info = EasyTierJNI.collectNetworkInfos(10) ?: continue
            if (i % 10 == 0) Log.d("BinTier", "network info: " + info.take(1200))
            parseInfo(info, inst)?.let { return it }
        }
        EtState.log("没有拿到虚拟地址")
        return null
    }

    /** 连上之后盯着：内核实例没了、或者系统换了网络，就退出去重连。 */
    private fun watchConnection() {
        val inst = resolveInstanceName("")
        var prev: Pair<Long, Long>? = readTraffic(inst)
        var lastAt = System.currentTimeMillis()
        var missCount = 0

        while (running) {
            Thread.sleep(2000)
            if (!running) return

            if (networkChanged) {
                EtState.log("网络发生变化，重连")
                return
            }

            val node = runningNode(inst)
            if (node == null || !node.optBoolean("running", true)) {
                missCount += 1
                if (missCount >= 2) {
                    EtState.log("内核实例已退出，准备重建")
                    EtState.set(ConnState.Connecting, "连接中断，正在重连")
                    return
                }
                continue
            }
            missCount = 0

            val now = readTraffic(inst)
            val at = System.currentTimeMillis()
            val dt = ((at - lastAt).coerceAtLeast(1)) / 1000.0
            if (now != null && prev != null) {
                EtState.rxRate = (((now.first - prev.first).coerceAtLeast(0)) / dt).toLong()
                EtState.txRate = (((now.second - prev.second).coerceAtLeast(0)) / dt).toLong()
                EtState.pushRate(EtState.rxRate, EtState.txRate)
                updateNotification("已连接 $virtualAddr · ↓${rate(EtState.rxRate)} ↑${rate(EtState.txRate)}")
            }
            prev = now
            lastAt = at

            // 节点与事件：每 2 秒随心跳一起刷新，详情页直接用。
            EtState.nodes = parseNodes(node)
            EtState.events = parseEvents(node)
        }
    }

    /** routes 提供主机名/地址/路由延迟，peers 提供链路类型与丢包，按 peer_id 合并。 */
    private fun parseNodes(node: JSONObject): List<NodeRow> {
        val selfId = node.optJSONObject("my_node_info")?.optInt("peer_id")
            ?: node.optJSONObject("myNodeInfo")?.optInt("peer_id")
            ?: -1

        val byPeer = mutableMapOf<Int, Triple<String, Float, Int>>()
        val peers = node.optJSONArray("peers")
        if (peers != null) {
            for (i in 0 until peers.length()) {
                val p = peers.optJSONObject(i) ?: continue
                val pid = p.optInt("peer_id")
                val conns = p.optJSONArray("conns") ?: continue
                for (j in 0 until conns.length()) {
                    val c = conns.optJSONObject(j) ?: continue
                    if (c.optBoolean("is_closed")) continue
                    val tunnel = c.optJSONObject("tunnel")?.optString("tunnel_type").orEmpty()
                    val stats = c.optJSONObject("stats")
                    val lat = ((stats?.num("latency_us") ?: 0L) / 1000).toInt()
                    byPeer[pid] = Triple(tunnel, c.optDouble("loss_rate", 0.0).toFloat(), lat)
                    break
                }
            }
        }

        val out = mutableListOf<NodeRow>()
        val routes = node.optJSONArray("routes")
        if (routes != null) {
            for (i in 0 until routes.length()) {
                val r = routes.optJSONObject(i) ?: continue
                val pid = r.optInt("peer_id")
                val addr = r.optJSONObject("ipv4_addr")?.optJSONObject("address")?.optInt("addr") ?: 0
                val s = byPeer[pid]
                val ff = r.optJSONObject("feature_flag") ?: r.optJSONObject("featureFlag")
                val isServer = ff?.optBoolean("is_public_server", false)
                    ?: ff?.optBoolean("isPublicServer", false)
                    ?: false
                out.add(
                    NodeRow(
                        name = r.optString("hostname").ifEmpty { "peer-$pid" },
                        ip = if (addr == 0) "—" else dotted(addr),
                        latencyMs = s?.third?.takeIf { it > 0 } ?: r.optInt("path_latency"),
                        tunnel = s?.first.orEmpty(),
                        lossRate = s?.second ?: 0f,
                        isSelf = pid == selfId,
                        isServer = isServer,
                    ),
                )
            }
        }
        return out.sortedBy { if (it.isSelf) 0 else 1 }
    }

    private fun parseEvents(node: JSONObject): List<String> {
        val arr = node.optJSONArray("events") ?: return emptyList()
        val out = mutableListOf<String>()
        for (i in maxOf(0, arr.length() - 30) until arr.length()) {
            val s = arr.optString(i)
            if (s.isNotEmpty()) out.add(s)
        }
        return out.asReversed()
    }

    private fun runningNode(inst: String): JSONObject? = try {
        val info = EasyTierJNI.collectNetworkInfos(10) ?: return null
        val root = JSONObject(info)
        val map = root.optJSONObject("map") ?: root
        map.optJSONObject(inst)
    } catch (e: Exception) {
        null
    }

    private fun parseInfo(json: String, inst: String): Addr? {
        return try {
            val root = JSONObject(json)
            val map = root.optJSONObject("map") ?: root
            val info = map.optJSONObject(inst) ?: return null
            if (!info.optBoolean("running", true)) return null
            // protobuf JSON 可能用下划线或驼峰，两个都试。
            val node = info.optJSONObject("my_node_info") ?: info.optJSONObject("myNodeInfo") ?: info
            val v4 = node.optJSONObject("virtual_ipv4")
                ?: node.optJSONObject("virtualIpv4")
                ?: node.optJSONObject("ipv4")
                ?: return null
            val addr = v4.optJSONObject("address")?.optInt("addr") ?: 0
            if (addr == 0) return null
            val plen = v4.optInt("network_length", 24)
            val out = mutableListOf<Pair<String, Int>>()
            val arr = node.optJSONArray("proxy_cidrs") ?: node.optJSONArray("proxyCidrs")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val a = o.optJSONObject("address")?.optInt("addr") ?: continue
                    out.add(dotted(a) to o.optInt("network_length", 24))
                }
            }
            Addr(dotted(addr), plen, out)
        } catch (e: Exception) {
            EtState.log("解析网络信息失败: ${e.message}")
            null
        }
    }

    private fun readTraffic(inst: String): Pair<Long, Long>? {
        return try {
            val node = runningNode(inst) ?: return null
            val peers = node.optJSONArray("peers") ?: return 0L to 0L
            var rx = 0L
            var tx = 0L
            for (i in 0 until peers.length()) {
                val conns = peers.optJSONObject(i)?.optJSONArray("conns") ?: continue
                for (j in 0 until conns.length()) {
                    val stats = conns.optJSONObject(j)?.optJSONObject("stats") ?: continue
                    rx += stats.num("rx_bytes")
                    tx += stats.num("tx_bytes")
                }
            }
            rx to tx
        } catch (e: Exception) {
            null
        }
    }

    /** protobuf JSON 里 uint64 是字符串。 */
    private fun JSONObject.num(key: String): Long =
        optString(key).toLongOrNull() ?: optLong(key, 0L)

    private fun rate(bps: Long): String = when {
        bps >= 1024 * 1024 -> String.format(Locale.US, "%.1f MB/s", bps / 1024.0 / 1024.0)
        bps >= 1024 -> String.format(Locale.US, "%.1f KB/s", bps / 1024.0)
        else -> "$bps B/s"
    }

    private fun watchNetworks() {
        val cm = getSystemService(ConnectivityManager::class.java) ?: return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (running) networkChanged = true
            }

            override fun onLost(network: Network) {
                if (running) networkChanged = true
            }
        }
        runCatching { cm.registerDefaultNetworkCallback(cb) }
        netCallback = cb
    }

    private fun dotted(v: Int): String = String.format(
        Locale.US, "%d.%d.%d.%d",
        (v shr 24) and 0xFF, (v shr 16) and 0xFF, (v shr 8) and 0xFF, v and 0xFF,
    )

    private fun networkAddress(ip: String, plen: Int): String {
        val parts = ip.split(".").map { it.toIntOrNull() ?: 0 }
        if (parts.size != 4) return ip
        var v = (parts[0] shl 24) or (parts[1] shl 16) or (parts[2] shl 8) or parts[3]
        val mask = if (plen == 0) 0 else (-1 shl (32 - plen))
        v = v and mask
        return dotted(v)
    }

    private fun closeTun() {
        try {
            tun?.close()
        } catch (_: Exception) {
        }
        tun = null
    }

    private fun fail(msg: String) {
        EtState.set(ConnState.Failed, msg)
        EtState.log("失败: $msg")
        updateNotification("连接失败")
    }

    private fun stopAll() {
        if (!running) return
        running = false
        EtState.rxRate = 0
        EtState.txRate = 0
        EtState.serviceStatus = emptyMap()
        runCatching { netCallback?.let { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(it) } }
        try {
            EasyTierJNI.stopAllInstances()
        } catch (e: Exception) {
            EtState.log("停止内核出错: ${e.message}")
        }
        closeTun()
        EtState.log("已断开")
        if (EtState.state != ConnState.Failed) EtState.set(ConnState.Idle)
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    override fun onDestroy() {
        stopAll()
        super.onDestroy()
    }

    private fun createChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "组网状态", NotificationManager.IMPORTANCE_LOW),
            )
        }
    }

    private fun buildNotification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val stop = PendingIntent.getService(
            this, 0,
            Intent(this, EasyTierVpnService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle(if (networkName.isEmpty()) "BinTier" else "BinTier · $networkName")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(null, "断开", stop).build())
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        try {
            getSystemService(NotificationManager::class.java).notify(NOTI_ID, buildNotification(text))
        } catch (_: Exception) {
        }
    }
}
