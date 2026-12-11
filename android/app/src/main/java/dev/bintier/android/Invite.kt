package dev.bintier.android

import android.util.Base64
import org.json.JSONObject

/**
 * 把 `bin://` 邀请链接或手写 TOML 转成内核配置。
 *
 * 链接格式和桌面端一致：`bin://` + base64url(JSON)，字段见 ui/src/share.ts。
 */
object Invite {
    private val PREFIXES = listOf("bin://", "bineasytier://")

    fun toToml(input: String): String? {
        val text = input.trim()
        if (text.isEmpty()) return null

        val prefix = PREFIXES.firstOrNull { text.startsWith(it, ignoreCase = true) }
        if (prefix == null) {
            // 直接贴 TOML 的情况
            return if (text.contains("network_name")) normalizeToml(text) else null
        }

        val payload = text.removePrefix(prefix).trim().trim('"', '\'', '`')
        val json = runCatching { JSONObject(String(decodeUrlSafe(payload), Charsets.UTF_8)) }.getOrNull()
            ?: return null
        return fromJson(json)
    }

    private fun decodeUrlSafe(s: String): ByteArray {
        val padded = s.replace('-', '+').replace('_', '/').let {
            it + "=".repeat((4 - it.length % 4) % 4)
        }
        return Base64.decode(padded, Base64.NO_WRAP)
    }

    private fun fromJson(json: JSONObject): String? {
        val network = json.optString("network_name")
        if (network.isEmpty()) return null
        val secret = json.optString("secret")
        val peers = json.optJSONArray("peers")

        val sb = StringBuilder()
        sb.appendLine("instance_name = \"android\"")
        sb.appendLine("hostname = \"android\"")
        sb.appendLine("dhcp = true")
        sb.appendLine("listeners = []")
        sb.appendLine()
        if (peers != null && peers.length() > 0) {
            for (i in 0 until peers.length()) {
                val uri = peers.optString(i)
                if (uri.isEmpty()) continue
                sb.appendLine("[[peer]]")
                sb.appendLine("uri = \"${escape(uri)}\"")
                sb.appendLine()
            }
        }
        sb.appendLine("[network_identity]")
        sb.appendLine("network_name = \"${escape(network)}\"")
        if (secret.isNotEmpty()) sb.appendLine("network_secret = \"${escape(secret)}\"")
        sb.appendLine()
        sb.appendLine("[flags]")
        sb.appendLine("latency_first = true")
        sb.appendLine("private_mode = true")
        sb.appendLine("encryption_algorithm = \"aes-gcm\"")
        return sb.toString()
    }

    /** 手写 TOML 也统一成 android 的身份，避免和桌面实例重名。 */
    private fun normalizeToml(toml: String): String {
        val lines = toml.lines().filterNot {
            it.trimStart().startsWith("instance_name") || it.trimStart().startsWith("inst_name")
        }
        return buildList {
            add("instance_name = \"android\"")
            addAll(lines)
        }.joinToString("\n")
    }

    fun networkNameOf(toml: String): String =
        Regex("""network_name\s*=\s*"([^"]*)"""").find(toml)?.groupValues?.get(1) ?: "未知网络"

    /**
     * 按桌面端的字段生成配置：手机端只负责填表，生成规则与桌面一致，
     * 这样两边导出的实例可以互导。
     */
    fun renderToml(
        hostname: String,
        networkName: String,
        secret: String,
        dhcp: Boolean,
        ipv4: String,
        peers: List<String>,
        listenPort: Int?,
        proxies: List<String>,
        socks5Port: Int? = null,
    ): String {
        val sb = StringBuilder()
        sb.appendLine("instance_name = \"android\"")
        sb.appendLine("hostname = \"${escape(hostname.ifBlank { "android" })}\"")
        if (dhcp) {
            sb.appendLine("dhcp = true")
        } else if (ipv4.isNotBlank()) {
            sb.appendLine("ipv4 = \"${escape(ipv4)}\"")
        }
        if (listenPort != null && socks5Port == null) {
            sb.appendLine("listeners = [")
            sb.appendLine("    \"tcp://0.0.0.0:$listenPort\",")
            sb.appendLine("    \"udp://0.0.0.0:$listenPort\",")
            sb.appendLine("]")
        } else {
            sb.appendLine("listeners = []")
        }
        if (socks5Port != null) sb.appendLine("socks5 = $socks5Port")
        sb.appendLine()
        peers.filter { it.isNotBlank() }.forEach { p ->
            sb.appendLine("[[peer]]")
            sb.appendLine("uri = \"${escape(p)}\"")
            sb.appendLine()
        }
        sb.appendLine("[network_identity]")
        sb.appendLine("network_name = \"${escape(networkName)}\"")
        if (secret.isNotBlank()) sb.appendLine("network_secret = \"${escape(secret)}\"")
        sb.appendLine()
        proxies.filter { it.isNotBlank() }.forEach { c ->
            sb.appendLine("[[proxy_network]]")
            sb.appendLine("cidr = \"${escape(c)}\"")
            sb.appendLine()
        }
        sb.appendLine("[flags]")
        sb.appendLine("latency_first = true")
        sb.appendLine("private_mode = true")
        sb.appendLine("encryption_algorithm = \"aes-gcm\"")
        if (socks5Port != null) sb.appendLine("no_tun = true")
        return sb.toString()
    }

    /** 代理型实例：顶层 `socks5 = 端口`，不建立 TUN。 */
    fun socks5Port(toml: String): Int? =
        Regex("""(?m)^socks5\s*=\s*(\d+)""").find(toml)?.groupValues?.get(1)?.toIntOrNull()

    /** 把本地 TOML 还原成邀请链接，用于「分享」给别人的手机。 */
    fun toLink(toml: String): String? {
        val name = Regex("""network_name\s*=\s*"([^"]*)"""").find(toml)?.groupValues?.get(1)
            ?: return null
        val secret = Regex("""network_secret\s*=\s*"([^"]*)"""").find(toml)?.groupValues?.get(1).orEmpty()
        val peers = Regex("""uri\s*=\s*"([^"]+)"""").findAll(toml).map { it.groupValues[1] }.toList()

        val json = JSONObject()
            .put("v", 1)
            .put("name", name)
            .put("network_name", name)
            .put("kind", "tun")
            .put("dhcp", true)
        if (secret.isNotEmpty()) json.put("secret", secret)
        val arr = org.json.JSONArray()
        peers.forEach { arr.put(it) }
        json.put("peers", arr)
        json.put("listeners", JSONObject().put("tcp", 0).put("udp", 0).put("wg", 0).put("ws", false))
        json.put("proxy_networks", org.json.JSONArray())

        val b64 = android.util.Base64.encodeToString(
            json.toString().toByteArray(Charsets.UTF_8),
            android.util.Base64.NO_PADDING or android.util.Base64.NO_WRAP or android.util.Base64.URL_SAFE,
        )
        return "bin://$b64"
    }

    private fun escape(s: String) = s.replace("\\", "\\\\").replace("\"", "\\\"")
}
