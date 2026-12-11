package dev.bintier.android

import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI

/** 地址簿探测：只对 tcp:// 做建连测试，udp/ws 之类无法用同等方式判断。 */
object Probe {
    fun server(uri: String): Pair<Boolean, Int>? {
        val text = uri.trim()
        if (!text.startsWith("tcp://", ignoreCase = true)) return null
        val parsed = runCatching { URI(text) }.getOrNull() ?: return null
        val host = parsed.host ?: return null
        val port = if (parsed.port > 0) parsed.port else 11010
        val started = System.currentTimeMillis()
        return try {
            Socket().use { it.connect(InetSocketAddress(host, port), 1500) }
            true to ((System.currentTimeMillis() - started).toInt())
        } catch (e: Exception) {
            false to 0
        }
    }
}
