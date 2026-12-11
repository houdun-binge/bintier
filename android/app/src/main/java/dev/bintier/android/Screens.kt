package dev.bintier.android

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import androidx.compose.ui.platform.LocalContext
import java.util.Locale

// ---------------------------------------------------------------- 共用骨架

@Composable
private fun PageScaffold(
    modifier: Modifier,
    title: String,
    subtitle: String?,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp),
    ) {
        Spacer(Modifier.height(20.dp))
        Text(title, style = MaterialTheme.typography.headlineMedium, color = TextPrimary)
        if (subtitle != null) {
            Spacer(Modifier.height(4.dp))
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = TextSecondary)
        }
        Spacer(Modifier.height(18.dp))
        content()
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun CardSurface(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(28.dp),
        modifier = modifier.fillMaxWidth(),
    ) { Column(Modifier.padding(18.dp), content = content) }
}

@Composable
private fun IconBubble(text: String, tint: Pair<Color, Color>, size: Int = 44) {
    Box(
        Modifier
            .size(size.dp)
            .clip(CircleShape)
            .background(tint.first),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, color = tint.second, fontSize = (size / 2.4).sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.titleMedium,
        color = TextSecondary,
        modifier = Modifier.padding(start = 4.dp, bottom = 10.dp),
    )
}

private fun rate(bps: Long): String = when {
    bps >= 1024 * 1024 -> String.format(Locale.US, "%.1f MB/s", bps / 1024.0 / 1024.0)
    bps >= 1024 -> String.format(Locale.US, "%.1f KB/s", bps / 1024.0)
    else -> "$bps B/s"
}

// ---------------------------------------------------------------- 首页

@Composable
fun HomeScreen(modifier: Modifier, onConnect: () -> Unit, onDisconnect: () -> Unit) {
    val state = EtState.state
    val connected = state == ConnState.Connected

    PageScaffold(modifier, "BinTier", "手机直接进组网") {
        if (!EtState.hasConfig) {
            CardSurface {
                Text("还没有网络", style = MaterialTheme.typography.titleLarge, color = TextPrimary)
                Spacer(Modifier.height(6.dp))
                Text("先在「网络」里导入桌面端的邀请链接。", style = MaterialTheme.typography.bodyMedium, color = TextSecondary)
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = { EtState.tab = Tab.Networks },
                    shape = RoundedCornerShape(50),
                    colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color.White),
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                ) { Text("去导入", style = MaterialTheme.typography.labelLarge) }
            }
            return@PageScaffold
        }

        CardSurface(Modifier.clickable { if (connected) EtState.showDetail = true }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconBubble(
                    EtState.networkName.take(1).uppercase().ifEmpty { "B" },
                    Tints.of(EtState.networkName),
                    46,
                )
                Column(
                    Modifier
                        .padding(start = 14.dp)
                        .weight(1f),
                ) {
                    Text(EtState.networkName, style = MaterialTheme.typography.titleLarge, color = TextPrimary)
                    Text(
                        when (state) {
                            ConnState.Connected -> EtState.detail
                            ConnState.Connecting -> "正在连接…"
                            ConnState.Failed -> "连接失败"
                            ConnState.Idle -> "点按下方按钮建立连接"
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextSecondary,
                    )
                }
                StatusChip(state)
            }

            if (connected) {
                Spacer(Modifier.height(18.dp))
                Text(
                    "${EtState.nodes.count { !it.isServer && !it.isSelf }} 台设备 · ${EtState.nodes.count { it.isServer }} 个中继",
                    style = MaterialTheme.typography.bodySmall,
                    color = TextSecondary,
                )
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(28.dp)) {
                    Metric("下行", rate(EtState.rxRate))
                    Metric("上行", rate(EtState.txRate))
                }
            }

            Spacer(Modifier.height(20.dp))
            Button(
                onClick = if (connected) onDisconnect else onConnect,
                shape = RoundedCornerShape(50),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (connected) MaterialTheme.colorScheme.surfaceVariant else Accent,
                    contentColor = if (connected) TextPrimary else Color.White,
                ),
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (connected) "断开连接" else "连接", style = MaterialTheme.typography.labelLarge) }
        }
    }
}

@Composable
private fun Metric(label: String, value: String) {
    Column {
        Text(label, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
        Spacer(Modifier.height(2.dp))
        Text(value, style = MaterialTheme.typography.titleMedium, color = TextPrimary, fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun StatusChip(state: ConnState) {
    val (bg, fg, text) = when (state) {
        ConnState.Connected -> Triple(Color(0xFFDDF3E4), OkGreen, "已连接")
        ConnState.Connecting -> Triple(AccentSoft, Color(0xFF0B57D0), "连接中")
        ConnState.Failed -> Triple(Color(0xFFFCE8E6), Color(0xFFB3261E), "失败")
        ConnState.Idle -> Triple(Color(0xFFF1F3F4), TextSecondary, "未连接")
    }
    Box(
        Modifier
            .clip(RoundedCornerShape(50))
            .background(bg)
            .padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Text(text, style = MaterialTheme.typography.bodySmall, color = fg, fontWeight = FontWeight.Medium)
    }
}

// ---------------------------------------------------------------- 网络

@Composable
fun NetworksScreen(
    modifier: Modifier,
    onImport: (String) -> Unit,
    onSelect: (String) -> Unit,
    onShare: () -> Unit,
    onRemove: (String) -> Unit,
    onScan: () -> Unit,
) {
    var importing by remember { mutableStateOf(false) }

    PageScaffold(modifier, "网络", "导入、切换与分享") {
        SectionLabel("我的网络")
        EtState.networks.forEach { net ->
            val tint = Tints.of(net.name)
            CardSurface(Modifier.clickable { onSelect(net.id) }) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconBubble(net.name.take(1).uppercase(), tint)
                    Column(
                        Modifier
                            .padding(start = 14.dp)
                            .weight(1f),
                    ) {
                        Text(net.name, style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                        Text(
                            if (net.id == EtState.selectedId) "当前网络" else "点按切换",
                            style = MaterialTheme.typography.bodySmall,
                            color = if (net.id == EtState.selectedId) OkGreen else TextSecondary,
                        )
                    }
                    Text("›", fontSize = 20.sp, color = TextSecondary)
                }
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(top = 4.dp),
                    horizontalArrangement = Arrangement.End,
                ) {
                    TextButton(onClick = {
                        EtState.editId = net.id
                        EtState.showEdit = true
                    }) { Text("编辑", color = Accent, fontSize = 13.sp) }
                    TextButton(onClick = onShare) { Text("分享", color = Accent, fontSize = 13.sp) }
                    TextButton(onClick = { onRemove(net.id) }) { Text("移除", color = TextSecondary, fontSize = 13.sp) }
                }
            }
            Spacer(Modifier.height(10.dp))
        }

        GhostButton("导入网络") { importing = true }
        Spacer(Modifier.height(10.dp))
        GhostButton("扫码加入") { onScan() }
        Spacer(Modifier.height(10.dp))
        GhostButton("新建网络") { EtState.showNewNetwork = true }

        Spacer(Modifier.height(24.dp))
        SectionLabel("成员")
        val ctx = LocalContext.current
        var addingMember by remember { mutableStateOf(false) }
        EtState.members.forEach { m ->
            CardSurface {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconBubble(m.name.take(1).uppercase(), Tints.orange)
                    Column(
                        Modifier
                            .padding(start = 14.dp)
                            .weight(1f),
                    ) {
                        Text(m.name, style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                Modifier
                                    .clip(RoundedCornerShape(50))
                                    .background(roleColor(m.role).first)
                                    .padding(horizontal = 8.dp, vertical = 2.dp),
                            ) {
                                Text(m.role, style = MaterialTheme.typography.bodySmall, color = roleColor(m.role).second)
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
        }
        Text(
            if (EtState.members.isEmpty()) "把成员记在这里，方便知道自己把谁拉进了网。" else "",
            style = MaterialTheme.typography.bodySmall,
            color = TextSecondary,
            modifier = Modifier.padding(start = 4.dp, bottom = 8.dp),
        )
        GhostButton("添加成员") { addingMember = true }

        if (addingMember) {
            MemberDialog(
                onDismiss = { addingMember = false },
                onConfirm = { name, role ->
                    addingMember = false
                    if (name.isNotBlank()) {
                        AppStore.addMember(ctx, name, role)
                        EtState.members = AppStore.members(ctx)
                    }
                },
            )
        }
    }

    if (importing) {
        ImportDialog(
            onDismiss = { importing = false },
            onConfirm = {
                importing = false
                onImport(it)
            },
        )
    }
}

@Composable
private fun ImportDialog(onDismiss: () -> Unit, onConfirm: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(28.dp),
        containerColor = MaterialTheme.colorScheme.surface,
        title = { Text("导入网络", style = MaterialTheme.typography.titleLarge) },
        text = {
            Column {
                Text(
                    "粘贴桌面端「分享」生成的 bin:// 链接，或直接贴 TOML。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextSecondary,
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    minLines = 3,
                    shape = RoundedCornerShape(16.dp),
                    textStyle = TextStyle(fontSize = 12.sp, fontFamily = FontFamily.Monospace),
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { onConfirm(text) }) { Text("导入", color = Accent) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消", color = TextSecondary) } },
    )
}

// ---------------------------------------------------------------- 服务

@Composable
fun ServicesScreen(modifier: Modifier, onOpenService: (ServiceItem) -> Unit) {
    var adding by remember { mutableStateOf(false) }
    val ctx = LocalContext.current

    PageScaffold(modifier, "服务", "进网后可直达的网页与端口") {
        if (EtState.services.isEmpty()) {
            CardSurface {
                Text("还没有服务", style = MaterialTheme.typography.titleLarge, color = TextPrimary)
                Spacer(Modifier.height(6.dp))
                Text(
                    "把常用的内网地址记在这里，连上后一点就打开。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextSecondary,
                )
            }
        } else {
            EtState.services.forEach { s ->
                CardSurface(Modifier.clickable { onOpenService(s) }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconBubble(typeGlyph(s), Tints.of(s.name))
                        Column(
                            Modifier
                                .padding(start = 14.dp)
                                .weight(1f),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(s.name, style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    typeLabel(s),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = TextSecondary,
                                )
                            }
                            Text(s.url, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                        }
                        StatusDot(EtState.serviceStatus[s.id])
                        Spacer(Modifier.width(8.dp))
                        Text("›", fontSize = 20.sp, color = TextSecondary)
                    }
                }
                Spacer(Modifier.height(10.dp))
            }
        }
        Spacer(Modifier.height(6.dp))
        GhostButton("添加服务") { adding = true }
    }

    if (adding) {
        ServiceDialog(
            onDismiss = { adding = false },
            onConfirm = { name, url, type ->
                adding = false
                if (name.isNotBlank() && url.isNotBlank()) {
                    AppStore.addService(ctx, name, url, "", type)
                    EtState.services = AppStore.services(ctx)
                }
            },
        )
    }
}

private fun typeLabel(s: ServiceItem): String = when (s.type) {
    "rdp" -> "远程桌面"
    "ssh" -> "SSH"
    "smb" -> "共享目录"
    "http" -> "网页"
    "https" -> "网页 (HTTPS)"
    else -> when {
        s.url.startsWith("https") -> "网页 (HTTPS)"
        s.url.startsWith("rdp") -> "远程桌面"
        s.url.startsWith("ssh") -> "SSH"
        s.url.startsWith("smb") -> "共享目录"
        else -> "网页"
    }
}

private fun typeGlyph(s: ServiceItem): String = when (s.type) {
    "rdp" -> "▣"
    "ssh" -> ">_"
    "smb" -> "⛁"
    else -> "◫"
}

private fun roleColor(role: String): Pair<Color, Color> = when (role) {
    "管理员" -> Color(0xFFFCE8E6) to Color(0xFFB3261E)
    "家人" -> Color(0xFFDDF3E4) to OkGreen
    "同事" -> Color(0xFFD7E6FF) to Accent
    else -> Color(0xFFF1F3F4) to TextSecondary
}

@Composable
private fun MemberDialog(onDismiss: () -> Unit, onConfirm: (String, String) -> Unit) {
    var name by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("家人") }
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(28.dp),
        containerColor = MaterialTheme.colorScheme.surface,
        title = { Text("添加成员", style = MaterialTheme.typography.titleLarge) },
        text = {
            Column {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("名字") },
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(14.dp))
                Text("角色", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("管理员", "家人", "同事", "访客").forEach { r ->
                        val active = role == r
                        Surface(
                            color = if (active) Accent else MaterialTheme.colorScheme.surfaceVariant,
                            shape = RoundedCornerShape(50),
                            modifier = Modifier.clickable { role = r },
                        ) {
                            Text(
                                r,
                                style = MaterialTheme.typography.bodySmall,
                                color = if (active) Color.White else TextPrimary,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { onConfirm(name.trim(), role) }) { Text("保存", color = Accent) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消", color = TextSecondary) } },
    )
}

@Composable
private fun StatusDot(online: Boolean?) {
    val (color, label) = when (online) {
        true -> OkGreen to "在线"
        false -> Color(0xFFB3261E) to "离线"
        null -> Color(0xFFB0B6BE) to "未探测"
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier
                .size(7.dp)
                .clip(CircleShape)
                .background(color),
        )
        Spacer(Modifier.width(5.dp))
        Text(label, style = MaterialTheme.typography.bodySmall, color = color)
    }
}

@Composable
private fun ServiceDialog(onDismiss: () -> Unit, onConfirm: (String, String, String) -> Unit) {
    var name by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    var type by remember { mutableStateOf("auto") }
    val options = listOf(
        "auto" to "自动",
        "http" to "网页",
        "rdp" to "远程桌面",
        "ssh" to "SSH",
        "smb" to "共享目录",
    )
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(28.dp),
        containerColor = MaterialTheme.colorScheme.surface,
        title = { Text("添加服务", style = MaterialTheme.typography.titleLarge) },
        text = {
            Column {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("名称") },
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = url,
                    onValueChange = { url = it },
                    label = { Text("地址（可省协议，如 10.126.126.1:8080）") },
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(14.dp))
                Text("类型", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    options.forEach { (value, label) ->
                        val active = type == value
                        Surface(
                            color = if (active) Accent else MaterialTheme.colorScheme.surfaceVariant,
                            shape = RoundedCornerShape(50),
                            modifier = Modifier.clickable { type = value },
                        ) {
                            Text(
                                label,
                                style = MaterialTheme.typography.bodySmall,
                                color = if (active) Color.White else TextPrimary,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 7.dp),
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { onConfirm(name.trim(), url.trim(), type) }) { Text("保存", color = Accent) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消", color = TextSecondary) } },
    )
}

// ---------------------------------------------------------------- 服务器

@Composable
fun ServersScreen(modifier: Modifier) {
    var adding by remember { mutableStateOf(false) }
    val ctx = LocalContext.current

    // 进页面就探测一轮，之后每 20 秒刷新；离开页面协程自动取消。
    LaunchedEffect(Unit) {
        while (true) {
            val list = EtState.servers
            if (list.isNotEmpty()) {
                val result = withContext(Dispatchers.IO) {
                    list.mapNotNull { s -> Probe.server(s.uri)?.let { s.uri to it } }.toMap()
                }
                EtState.serverStatus = result
            }
            delay(20000)
        }
    }

    PageScaffold(modifier, "服务器", "公共节点地址簿") {
        if (EtState.servers.isEmpty()) {
            CardSurface {
                Text("地址簿是空的", style = MaterialTheme.typography.titleLarge, color = TextPrimary)
                Spacer(Modifier.height(6.dp))
                Text(
                    "把常用中继写在这里，方便复制到邀请链接里。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextSecondary,
                )
            }
        } else {
            EtState.servers.forEach { srv ->
                val status = EtState.serverStatus[srv.uri]
                CardSurface(Modifier.clickable {
                    val cm = ctx.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                    cm.setPrimaryClip(android.content.ClipData.newPlainText("服务器地址", srv.uri))
                    EtState.log("已复制 ${srv.uri}")
                }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconBubble("S", Tints.purple)
                        Column(
                            Modifier
                                .padding(start = 14.dp)
                                .weight(1f),
                        ) {
                            Text(srv.uri, style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                            if (srv.note.isNotBlank()) {
                                Text(srv.note, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                            }
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            val (color, label) = when {
                                status == null -> Color(0xFFB0B6BE) to "—"
                                status.first -> OkGreen to "${status.second} ms"
                                else -> Color(0xFFB3261E) to "不可达"
                            }
                            Text(label, style = MaterialTheme.typography.bodySmall, color = color)
                        }
                        Spacer(Modifier.width(6.dp))
                        TextButton(onClick = {
                            AppStore.removeServer(ctx, srv.id)
                            EtState.servers = AppStore.servers(ctx)
                        }) { Text("移除", color = TextSecondary) }
                    }
                }
                Spacer(Modifier.height(10.dp))
            }
        }
        Spacer(Modifier.height(6.dp))
        GhostButton("添加地址") { adding = true }
    }

    if (adding) {
        TwoFieldDialog(
            title = "添加服务器",
            firstLabel = "地址（tcp://host:port）",
            secondLabel = "备注（可选）",
            numeric = false,
            onDismiss = { adding = false },
            onConfirm = { uri, note ->
                adding = false
                if (uri.isNotBlank()) {
                    AppStore.addServer(ctx, uri, note)
                    EtState.servers = AppStore.servers(ctx)
                }
            },
        )
    }
}

// ---------------------------------------------------------------- 设置

@Composable
fun SettingsScreen(modifier: Modifier) {
    var logsOpen by remember { mutableStateOf(false) }

    PageScaffold(modifier, "设置", null) {
        SectionLabel("连接")
        CardSurface {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable { EtState.showPerApp = true },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text("分应用代理", style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                    Text(
                        if (EtState.perAppMode == "selected") {
                            "仅 ${EtState.allowedApps.size} 个 App 走内网"
                        } else {
                            "全部应用都能访问内网"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = TextSecondary,
                    )
                }
                Text("›", fontSize = 20.sp, color = TextSecondary)
            }
            HorizontalDivider(color = Divider, modifier = Modifier.padding(vertical = 14.dp))
            SettingRow("自动重连", "网络切换后自动恢复", enabled = true)
        }

        Spacer(Modifier.height(24.dp))
        SectionLabel("内核")
        CardSurface {
            SettingRow("内核版本", "EasyTier 2.7.1（随 App 内置）", enabled = true)
            HorizontalDivider(color = Divider, modifier = Modifier.padding(vertical = 14.dp))
            SettingRow("运行模式", "进程内运行，无需 root", enabled = true)
        }

        Spacer(Modifier.height(24.dp))
        SectionLabel("诊断")
        CardSurface {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable { logsOpen = !logsOpen },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("运行日志", style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                Spacer(Modifier.weight(1f))
                Text(if (logsOpen) "收起" else "展开", style = MaterialTheme.typography.bodyMedium, color = Accent)
            }
            if (logsOpen) {
                Spacer(Modifier.height(12.dp))
                Column(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(max = 240.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color(0xFFF1F3F4))
                        .verticalScroll(rememberScrollState())
                        .padding(12.dp),
                ) {
                    EtState.logs.forEach { line ->
                        Text(
                            line,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            color = TextSecondary,
                            modifier = Modifier.padding(vertical = 2.dp),
                        )
                    }
                }
            }
        }

        Spacer(Modifier.height(24.dp))
        SectionLabel("关于")
        CardSurface {
            SettingRow("BinTier Android", "M1 开发版", enabled = true)
            HorizontalDivider(color = Divider, modifier = Modifier.padding(vertical = 14.dp))
            SettingRow("数据存储", "配置与密钥经 Android Keystore 加密", enabled = true)
        }
    }
}

@Composable
private fun SettingRow(title: String, subtitle: String, enabled: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(
                title,
                style = MaterialTheme.typography.titleMedium,
                color = if (enabled) TextPrimary else TextSecondary,
            )
            Spacer(Modifier.height(2.dp))
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
        }
        if (!enabled) {
            Box(
                Modifier
                    .clip(RoundedCornerShape(50))
                    .background(Color(0xFFF1F3F4))
                    .padding(horizontal = 10.dp, vertical = 4.dp),
            ) {
                Text("即将支持", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
            }
        }
    }
}

// ---------------------------------------------------------------- 通用控件

@Composable
private fun GhostButton(text: String, onClick: () -> Unit) {
    Surface(
        color = Color.Transparent,
        shape = RoundedCornerShape(28.dp),
        border = androidx.compose.foundation.BorderStroke(1.dp, Divider),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
    ) {
        Row(Modifier.padding(horizontal = 18.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("+", fontSize = 20.sp, color = Accent)
            Spacer(Modifier.width(12.dp))
            Text(text, style = MaterialTheme.typography.titleMedium, color = Accent)
        }
    }
}

@Composable
private fun TwoFieldDialog(
    title: String,
    firstLabel: String,
    secondLabel: String,
    numeric: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (String, String) -> Unit,
) {
    var first by remember { mutableStateOf("") }
    var second by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(28.dp),
        containerColor = MaterialTheme.colorScheme.surface,
        title = { Text(title, style = MaterialTheme.typography.titleLarge) },
        text = {
            Column {
                OutlinedTextField(
                    value = first,
                    onValueChange = { first = it },
                    label = { Text(firstLabel) },
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = second,
                    onValueChange = { second = it },
                    label = { Text(secondLabel) },
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = { TextButton(onClick = { onConfirm(first.trim(), second.trim()) }) { Text("保存", color = Accent) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消", color = TextSecondary) } },
    )
}

