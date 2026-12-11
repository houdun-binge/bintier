package dev.bintier.android

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class FlagSpec(val key: String, val label: String)

private val TRANSPORT_FLAGS = listOf(
    FlagSpec("enable_kcp_proxy", "启用 KCP 代理"),
    FlagSpec("disable_kcp_input", "禁用 KCP 输入"),
    FlagSpec("enable_quic_proxy", "启用 QUIC 代理"),
    FlagSpec("disable_quic_input", "禁用 QUIC 输入"),
    FlagSpec("disable_relay_quic", "禁止转发 QUIC"),
    FlagSpec("enable_relay_foreign_network_kcp", "允许转发其他网络 KCP"),
    FlagSpec("enable_relay_foreign_network_quic", "允许转发其他网络 QUIC"),
)

private val P2P_FLAGS = listOf(
    FlagSpec("p2p_only", "仅 P2P"),
    FlagSpec("need_p2p", "需要 P2P"),
    FlagSpec("lazy_p2p", "按需 P2P"),
    FlagSpec("disable_p2p", "禁用 P2P"),
    FlagSpec("disable_udp_hole_punching", "禁用 UDP 打洞"),
    FlagSpec("disable_tcp_hole_punching", "禁用 TCP 打洞"),
    FlagSpec("disable_upnp", "禁用 UPnP"),
    FlagSpec("disable_sym_hole_punching", "禁用对称 NAT 打洞"),
    FlagSpec("relay_all_peer_rpc", "转发 RPC 包"),
    FlagSpec("bind_device", "仅使用物理网卡"),
)

@Composable
fun EditScreen(modifier: Modifier, toml: String, onSave: (String) -> Unit) {
    val draft = remember { InstanceToml.parse(toml) }
    var advanced by remember { mutableStateOf(false) }
    var pickingServer by remember { mutableStateOf(false) }

    Column(
        modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TextButton(onClick = { EtState.showEdit = false }) { Text("←", fontSize = 20.sp, color = TextPrimary) }
            Text("编辑 ${draft.networkName}", style = MaterialTheme.typography.titleLarge, color = TextPrimary)
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SectionCard("基本信息") {
                Field("名称", draft.hostname) { draft.hostname = it }
                Field("network_name", draft.networkName) { draft.networkName = it }
                Field("密钥（留空不轮换）", draft.secret) { draft.secret = it }
            }

            SectionCard("虚拟地址") {
                Pills(
                    options = listOf("自动分配 (DHCP)", "手动指定"),
                    selected = if (draft.dhcp) 0 else 1,
                ) { draft.dhcp = it == 0 }
                if (!draft.dhcp) Field("虚拟地址", draft.ipv4) { draft.ipv4 = it }
            }

            SectionCard("组网模式") {
                Pills(
                    options = listOf("TUN 组网", "无 TUN 代理", "仅中转"),
                    selected = when (draft.kind) {
                        "proxy" -> 1
                        "relay" -> 2
                        else -> 0
                    },
                ) { draft.kind = listOf("tun", "proxy", "relay")[it] }
                when (draft.kind) {
                    "tun" -> Text("创建虚拟网卡，任何应用都能直连内网。", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                    "proxy" -> {
                        Text("不建虚拟网卡，只在本机开 SOCKS5。", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                        Field("SOCKS5 端口", draft.socks5Port.toString(), numeric = true) { draft.socks5Port = it.toIntOrNull() ?: 1080 }
                    }
                    else -> Text("只做中转，不参与数据面。", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                }
            }

            SectionCard("服务器与网段") {
                MultiField("服务器地址（每行一个）", draft.peers.joinToString("\n")) {
                    draft.peers = it.split('\n').map { s -> s.trim() }.filter { s -> s.isNotEmpty() }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { pickingServer = true }, enabled = EtState.servers.isNotEmpty()) {
                        Text(
                            if (EtState.servers.isEmpty()) "地址簿为空" else "从地址簿选择（${EtState.servers.size}）",
                            fontSize = 13.sp,
                            color = if (EtState.servers.isEmpty()) TextSecondary else Accent,
                        )
                    }
                    Text("可在「服务器」页添加常用中继", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                }
                MultiField("代理网段（每行一个 CIDR）", draft.proxies.joinToString("\n")) {
                    draft.proxies = it.split('\n').map { s -> s.trim() }.filter { s -> s.isNotEmpty() }
                }
            }

            SectionCard("监听") {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column(Modifier.weight(1f)) {
                        Field("TCP 监听", draft.tcpPort?.toString() ?: "", numeric = true) { draft.tcpPort = it.toIntOrNull() }
                    }
                    Column(Modifier.weight(1f)) {
                        Field("UDP 监听", draft.udpPort?.toString() ?: "", numeric = true) { draft.udpPort = it.toIntOrNull() }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column(Modifier.weight(1f)) {
                        Field("WireGuard（0=关）", draft.wgPort.toString(), numeric = true) { draft.wgPort = it.toIntOrNull() ?: 0 }
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.Center) {
                        Toggle("WebSocket 监听", draft.ws) { draft.ws = it }
                    }
                }
                Toggle("低延迟优先", draft.flags["latency_first"] == true) { draft.flags["latency_first"] = it }
                Toggle("私有模式", draft.flags["private_mode"] == true) { draft.flags["private_mode"] = it }
            }

            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(28.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { advanced = !advanced },
            ) {
                Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("更多高级设置", style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                    Spacer(Modifier.weight(1f))
                    Text(if (advanced) "收起" else "展开", style = MaterialTheme.typography.bodyMedium, color = Accent)
                }
            }

            if (advanced) {
                SectionCard("传输协议") {
                    Toggle("启用加密", draft.flags["enable_encryption"] == true) { draft.flags["enable_encryption"] = it }
                    Field("加密算法", draft.encryption) { draft.encryption = it }
                    Field("默认连接协议（tcp/udp/ws/wg）", draft.defaultProtocol) { draft.defaultProtocol = it }
                    TRANSPORT_FLAGS.forEach { f ->
                        Toggle(f.label, draft.flags[f.key] == true) { draft.flags[f.key] = it }
                    }
                }
                SectionCard("P2P 连接") {
                    P2P_FLAGS.forEach { f ->
                        Toggle(f.label, draft.flags[f.key] == true) { draft.flags[f.key] = it }
                    }
                }
                SectionCard("性能与系统") {
                    Toggle("启用多线程", draft.flags["multi_thread"] == true) { draft.flags["multi_thread"] = it }
                    Toggle("使用用户态协议栈", draft.flags["use_smoltcp"] == true) { draft.flags["use_smoltcp"] = it }
                    Toggle("不创建 TUN", draft.flags["no_tun"] == true) { draft.flags["no_tun"] = it }
                    Toggle("启用 IPv6", draft.flags["enable_ipv6"] == true) { draft.flags["enable_ipv6"] = it }
                    Field("MTU", draft.mtu.toString(), numeric = true) { draft.mtu = it.toIntOrNull() ?: 1380 }
                    Field("TUN 设备名（留空随机）", draft.devName) { draft.devName = it }
                }
                SectionCard("网络服务") {
                    Toggle("启用出口节点", draft.flags["enable_exit_node"] == true) { draft.flags["enable_exit_node"] = it }
                    Toggle("系统转发", draft.flags["proxy_forward_by_system"] == true) { draft.flags["proxy_forward_by_system"] = it }
                    Toggle("启用魔法 DNS", draft.flags["accept_dns"] == true) { draft.flags["accept_dns"] = it }
                    Field("网络白名单（* 表示不限制）", draft.whitelist) { draft.whitelist = it }
                }
                SectionCard("安全模式") {
                    Toggle("启用安全模式（零信任 / Noise）", draft.secureMode) { draft.secureMode = it }
                    Field("节点私钥（Base64，留空随机）", draft.privateKey) { draft.privateKey = it }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                TextButton(onClick = { EtState.showEdit = false }) { Text("取消", color = TextSecondary) }
                Button(
                    onClick = {
                        EtState.showEdit = false
                        onSave(InstanceToml.render(draft))
                    },
                    shape = RoundedCornerShape(50),
                    colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color.White),
                    modifier = Modifier
                        .weight(1f)
                        .height(50.dp),
                ) { Text("保存修改", style = MaterialTheme.typography.labelLarge) }
            }
            Spacer(Modifier.height(24.dp))
        }
    }

    if (pickingServer) {
        ServerPickerDialog(
            existing = draft.peers,
            onDismiss = { pickingServer = false },
            onPick = { picked ->
                pickingServer = false
                draft.peers = (draft.peers + picked).distinct()
            },
        )
    }
}

@Composable
private fun ServerPickerDialog(
    existing: List<String>,
    onDismiss: () -> Unit,
    onPick: (List<String>) -> Unit,
) {
    val chosen = remember { mutableStateMapOf<String, Boolean>() }
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(28.dp),
        containerColor = MaterialTheme.colorScheme.surface,
        title = { Text("从地址簿选择", style = MaterialTheme.typography.titleLarge) },
        text = {
            Column(Modifier.heightIn(max = 360.dp)) {
                EtState.servers.forEach { srv ->
                    val already = srv.uri in existing
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickable(enabled = !already) { chosen[srv.uri] = !(chosen[srv.uri] ?: false) }
                            .padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(
                            checked = already || (chosen[srv.uri] ?: false),
                            onCheckedChange = { if (!already) chosen[srv.uri] = it },
                            enabled = !already,
                        )
                        Column(Modifier.weight(1f)) {
                            Text(
                                srv.uri,
                                style = MaterialTheme.typography.bodyMedium,
                                fontFamily = FontFamily.Monospace,
                                color = if (already) TextSecondary else TextPrimary,
                            )
                            if (srv.note.isNotBlank()) {
                                Text(srv.note, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                            }
                        }
                        EtState.serverStatus[srv.uri]?.let { st ->
                            Text(
                                if (st.first) "${st.second} ms" else "不可达",
                                style = MaterialTheme.typography.bodySmall,
                                color = if (st.first) OkGreen else Color(0xFFB3261E),
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                onPick(chosen.filterValues { it }.keys.toList())
            }) { Text("添加", color = Accent) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消", color = TextSecondary) } },
    )
}

@Composable
private fun SectionCard(title: String, content: @Composable () -> Unit) {
    Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(28.dp), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, color = TextPrimary)
            content()
        }
    }
}

@Composable
private fun Pills(options: List<String>, selected: Int, onSelect: (Int) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        options.forEachIndexed { i, label ->
            val active = i == selected
            Surface(
                color = if (active) Accent else MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(50),
                modifier = Modifier
                    .weight(1f)
                    .clickable { onSelect(i) },
            ) {
                Text(
                    label,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (active) Color.White else TextPrimary,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
                )
            }
        }
    }
}

@Composable
private fun Toggle(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyLarge, color = TextPrimary, modifier = Modifier.weight(1f))
        Switch(
            checked = checked,
            onCheckedChange = onChange,
            colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = Accent),
        )
    }
}

@Composable
private fun Field(label: String, value: String, numeric: Boolean = false, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label, fontSize = 13.sp) },
        singleLine = true,
        shape = RoundedCornerShape(16.dp),
        keyboardOptions = if (numeric) KeyboardOptions(keyboardType = KeyboardType.Number) else KeyboardOptions.Default,
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun MultiField(label: String, value: String, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label, fontSize = 13.sp) },
        minLines = 2,
        shape = RoundedCornerShape(16.dp),
        textStyle = TextStyle(fontSize = 13.sp, fontFamily = FontFamily.Monospace),
        modifier = Modifier.fillMaxWidth(),
    )
}
