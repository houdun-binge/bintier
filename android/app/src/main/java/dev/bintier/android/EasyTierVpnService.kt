package dev.bintier.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log
import com.easytier.jni.EasyTierJNI
import org.json.JSONObject
import java.util.Locale

/**
 * M0 spike：EasyTier 跑在本进程里，拿到虚拟地址后再建 TUN 并把 fd 交回内核。
 * 只接管组网网段，不接管全网流量。
 */
class EasyTierVpnService : VpnService() {

    companion object {
        const val ACTION_START = "dev.bintier.android.START"
        const val ACTION_STOP = "dev.bintier.android.STOP"
        private const val CHANNEL_ID = "bintier_vpn"
        private const val NOTI_ID = 1001
    }

    private var tun: ParcelFileDescriptor? = null
    private var worker: Thread? = null

    @Volatile
    private var running = false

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
        worker = Thread({ runTunnel() }, "bintier-tunnel").also { it.start() }
    }

    private fun runTunnel() {
        try {
            val cfg = ConfigStore.load(this) ?: run {
                fail("还没有导入网络配置")
                return
            }
            val rc = EasyTierJNI.runNetworkInstance(cfg)
            if (rc != 0) {
                fail("内核启动失败: ${EasyTierJNI.getLastError()}")
                return
            }
            // 实例名以内核实际注册的为准：配置里的名字可能被内核改掉（默认 default）。
            val inst = runCatching {
                val raw = EasyTierJNI.listInstances(10).orEmpty()
                JSONObject(raw).keys().asSequence().firstOrNull()
            }.getOrNull()
                ?: Regex("""instance_name\s*=\s*"([^"]+)"""").find(cfg)?.groupValues?.get(1)
                ?: "default"
            EtState.log("实例: $inst，等待地址分配")

            var ip: String? = null
            var plen = 24
            var routes = emptyList<Pair<String, Int>>()
            for (i in 0 until 40) {
                if (!running) return
                val info = EasyTierJNI.collectNetworkInfos(10)
                if (!info.isNullOrBlank()) {
                    if (i % 10 == 0) Log.d("BinTier", "network info: " + info.take(1500))
                    val parsed = parseInfo(info, inst)
                    if (parsed != null) {
                        ip = parsed.first
                        plen = parsed.second
                        routes = parsed.third
                        break
                    }
                }
                Thread.sleep(1000)
            }
            if (ip == null) {
                fail("没有拿到虚拟地址")
                return
            }
            EtState.log("虚拟地址 $ip/$plen，代理网段 $routes")

            val builder = Builder()
                .setSession("BinTier")
                .setMtu(1380)
                .addAddress(ip, plen)
            builder.addRoute(networkAddress(ip, plen), plen)
            routes.forEach { (a, p) -> builder.addRoute(a, p) }
            try {
                builder.addDisallowedApplication(packageName)
            } catch (e: Exception) {
                EtState.log("排除自身失败: ${e.message}")
            }

            val fd = builder.establish() ?: run {
                fail("establish 失败")
                return
            }
            tun = fd
            EtState.log("TUN 已建立 fd=${fd.fd}")
            val bound = EasyTierJNI.setTunFd(inst, fd.fd)
            EtState.log("setTunFd -> $bound")
            if (bound != 0) {
                fail("绑定 TUN 失败: ${EasyTierJNI.getLastError()}")
                return
            }
            EtState.set(ConnState.Connected, "$ip/$plen")
            updateNotification("已连接 $ip")
        } catch (t: Throwable) {
            fail("异常: ${t.message}")
        }
    }

    private fun parseInfo(json: String, inst: String): Triple<String, Int, List<Pair<String, Int>>>? {
        return try {
            val root = JSONObject(json)
            val map = root.optJSONObject("map") ?: root
            val info = map.optJSONObject(inst) ?: return null
            if (!info.optBoolean("running", true)) {
                EtState.log("实例未运行: ${info.optString("error_msg")}")
                return null
            }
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
            Triple(dotted(addr), plen, out)
        } catch (e: Exception) {
            EtState.log("解析网络信息失败: ${e.message}")
            null
        }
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

    private fun fail(msg: String) {
        EtState.set(ConnState.Failed, msg)
        EtState.log("失败: $msg")
        updateNotification("连接失败")
        stopAll()
    }

    private fun stopAll() {
        if (!running) return
        running = false
        try {
            EasyTierJNI.stopAllInstances()
        } catch (e: Exception) {
            EtState.log("停止内核出错: ${e.message}")
        }
        try {
            tun?.close()
        } catch (_: Exception) {
        }
        tun = null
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
        val pi = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("BinTier")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentIntent(pi)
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
