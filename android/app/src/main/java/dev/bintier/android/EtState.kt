package dev.bintier.android

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class ConnState { Idle, Connecting, Connected, Failed }

/** 极简状态容器：M0 只验证链路通不通，不做持久化。 */
object EtState {
    var state by mutableStateOf(ConnState.Idle)
    var detail by mutableStateOf("")
    /** 本地是否已经导入过网络配置。 */
    var hasConfig by mutableStateOf(false)
    var networkName by mutableStateOf("")
    var networks by mutableStateOf<List<Net>>(emptyList())
    var selectedId by mutableStateOf<String?>(null)
    /** 是否正在展示导入页（没有网络时强制展示）。 */
    var showImport by mutableStateOf(false)
    var tab by mutableStateOf(Tab.Home)
    var services by mutableStateOf<List<ServiceItem>>(emptyList())
    var servers by mutableStateOf<List<ServerItem>>(emptyList())
    var members by mutableStateOf<List<MemberItem>>(emptyList())
    var showPerApp by mutableStateOf(false)
    var perAppMode by mutableStateOf("all")
    var allowedApps by mutableStateOf<Set<String>>(emptySet())
    /** 实时速率（字节/秒），来自内核连接统计。 */
    var rxRate by mutableStateOf(0L)
    var txRate by mutableStateOf(0L)
    val logs = mutableStateListOf<String>()

    fun log(msg: String) {
        val ts = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        logs.add(0, "$ts  $msg")
        if (logs.size > 300) logs.removeAt(logs.lastIndex)
    }

    fun set(s: ConnState, d: String = "") {
        state = s
        detail = d
    }
}
