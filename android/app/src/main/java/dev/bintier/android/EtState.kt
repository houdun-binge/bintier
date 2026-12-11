package dev.bintier.android

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class ConnState { Idle, Connecting, Connected, Failed }

/** 节点列表的一行：来自内核的 routes + peers。 */
data class NodeRow(
    val name: String,
    val ip: String,
    val latencyMs: Int,
    val tunnel: String,
    val lossRate: Float,
    val isSelf: Boolean,
    /** 公共服务器/中继：内核用 is_public_server 标记，它们通常没有虚拟地址。 */
    val isServer: Boolean,
)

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
    /** 服务可达性：id -> 是否连通；没有条目表示还没探测。 */
    var serviceStatus by mutableStateOf<Map<String, Boolean>>(emptyMap())
    var servers by mutableStateOf<List<ServerItem>>(emptyList())
    /** 地址簿探测结果：uri -> (是否可达, 延迟毫秒) */
    var serverStatus by mutableStateOf<Map<String, Pair<Boolean, Int>>>(emptyMap())
    var members by mutableStateOf<List<MemberItem>>(emptyList())
    var showPerApp by mutableStateOf(false)
    var perAppMode by mutableStateOf("all")
    var allowedApps by mutableStateOf<Set<String>>(emptySet())
    var nodes by mutableStateOf<List<NodeRow>>(emptyList())
    var events by mutableStateOf<List<String>>(emptyList())
    /** 最近约 3 分钟的速率采样（字节/秒）。 */
    val rxHistory = mutableStateListOf<Long>()
    val txHistory = mutableStateListOf<Long>()
    var showDetail by mutableStateOf(false)
    var showNewNetwork by mutableStateOf(false)
    var showEdit by mutableStateOf(false)
    var editId: String? = null
    var showShareQr by mutableStateOf(false)
    var shareLink by mutableStateOf("")
    var shareNetwork by mutableStateOf("")

    fun pushRate(rx: Long, tx: Long) {
        rxHistory.add(rx)
        txHistory.add(tx)
        while (rxHistory.size > 90) rxHistory.removeAt(0)
        while (txHistory.size > 90) txHistory.removeAt(0)
    }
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
