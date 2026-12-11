package dev.bintier.android

import android.Manifest
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.util.Locale

class MainActivity : ComponentActivity() {

    private val vpnConsent =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) {
                askNotificationThenStart()
            } else {
                EtState.log("用户拒绝了 VPN 授权")
            }
        }

    // 只负责启动：不能在回调里再调 askNotificationThenStart，否则已授权时会自循环。
    private val notifPerm =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { startVpn() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 浅色背景配深色系统栏图标：不设的话状态栏图标是白的，看不见。
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        refreshConfig()
        handleIncoming(intent)
        setContent {
            BinTierTheme {
                Screen(
                    networks = EtState.networks,
                    selectedId = EtState.selectedId,
                    showImport = EtState.showImport,
                    onImport = ::importText,
                    onSelect = ::selectNetwork,
                    onOpenImport = { EtState.showImport = true },
                    onCloseImport = { EtState.showImport = false },
                    onConnect = ::connectClicked,
                    onDisconnect = ::disconnectClicked,
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncoming(intent)
        refreshConfig()
    }

    /** 从聊天里点 `bin://` 链接会走到这里。 */
    private fun handleIncoming(intent: Intent?) {
        val uri = intent?.data?.toString() ?: return
        importText(uri)
    }

    private fun refreshConfig() {
        EtState.networks = ConfigStore.list(this)
        EtState.selectedId = ConfigStore.selectedId(this) ?: EtState.networks.firstOrNull()?.id
        EtState.hasConfig = EtState.networks.isNotEmpty()
        if (!EtState.hasConfig) EtState.showImport = true
        EtState.networkName = ConfigStore.current(this)?.name ?: ""
    }

    private fun importText(text: String) {
        val toml = Invite.toToml(text)
        if (toml == null) {
            EtState.log("导入失败：不是有效的邀请链接或 TOML")
            return
        }
        val net = ConfigStore.add(this, toml)
        refreshConfig()
        EtState.showImport = false
        EtState.log("已导入 ${net.name}，密钥存进设备密钥库")
    }

    /** 切换网络：连着的话断开后用新配置重连。 */
    private fun selectNetwork(id: String) {
        if (id == EtState.selectedId) return
        val wasActive = EtState.state == ConnState.Connected || EtState.state == ConnState.Connecting
        ConfigStore.select(this, id)
        refreshConfig()
        EtState.log("已切换到 ${EtState.networkName}")
        if (wasActive) {
            disconnectClicked()
            android.os.Handler(mainLooper).postDelayed({ if (EtState.state != ConnState.Connected) startVpn() }, 600)
        }
    }

    private fun connectClicked() {
        val prepare = VpnService.prepare(this)
        if (prepare != null) {
            vpnConsent.launch(prepare)
            return
        }
        askNotificationThenStart()
    }

    private fun askNotificationThenStart() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        startVpn()
    }

    private fun startVpn() {
        startForegroundService(
            Intent(this, EasyTierVpnService::class.java).setAction(EasyTierVpnService.ACTION_START),
        )
    }

    private fun disconnectClicked() {
        startService(
            Intent(this, EasyTierVpnService::class.java).setAction(EasyTierVpnService.ACTION_STOP),
        )
    }
}

@Composable
private fun Screen(
    networks: List<Net>,
    selectedId: String?,
    showImport: Boolean,
    onImport: (String) -> Unit,
    onSelect: (String) -> Unit,
    onOpenImport: () -> Unit,
    onCloseImport: () -> Unit,
    onConnect: () -> Unit,
    onDisconnect: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp),
    ) {
        Spacer(Modifier.height(28.dp))
        Text(
            "BinTier",
            style = MaterialTheme.typography.headlineMedium,
            color = MaterialTheme.colorScheme.onBackground,
        )
        Spacer(Modifier.height(4.dp))
        Text(
            "手机直接进入组网",
            style = MaterialTheme.typography.bodyMedium,
            color = TextSecondary,
        )
        Spacer(Modifier.height(20.dp))

        if (!showImport) {
            StatusCard(onConnect = onConnect, onDisconnect = onDisconnect)
            Spacer(Modifier.height(24.dp))
            SectionTitle("我的网络")
            Spacer(Modifier.height(10.dp))
            networks.forEach { net ->
                NetworkRow(
                    net = net,
                    selected = net.id == selectedId,
                    onClick = { onSelect(net.id) },
                )
                Spacer(Modifier.height(10.dp))
            }
            GhostRow(text = "导入网络", onClick = onOpenImport)
        } else {
            ImportCard(onImport = onImport, onCancel = if (networks.isEmpty()) null else onCloseImport)
            if (networks.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                GhostRow(text = "取消", onClick = onCloseImport)
            }
        }

        Spacer(Modifier.height(24.dp))
        LogsSection()
        Spacer(Modifier.height(28.dp))
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.titleMedium,
        color = TextSecondary,
        modifier = Modifier.padding(start = 4.dp),
    )
}

@Composable
private fun StatusCard(onConnect: () -> Unit, onDisconnect: () -> Unit) {
    val state = EtState.state
    val detail = EtState.detail
    val connected = state == ConnState.Connected

    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(28.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(20.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconBubble(
                    label = EtState.networkName.take(1).uppercase().ifEmpty { "B" },
                    tint = Tints.of(EtState.networkName).first,
                    ink = Tints.of(EtState.networkName).second,
                    size = 46,
                )
                Column(
                    Modifier
                        .padding(start = 14.dp)
                        .weight(1f),
                ) {
                    Text(
                        EtState.networkName.ifEmpty { "未选择网络" },
                        style = MaterialTheme.typography.titleLarge,
                        color = TextPrimary,
                    )
                    Text(
                        when (state) {
                            ConnState.Connected -> detail
                            ConnState.Connecting -> "正在连接…"
                            ConnState.Failed -> "连接失败"
                            ConnState.Idle -> "点按下方按钮建立连接"
                        }.ifEmpty { "点按下方按钮建立连接" },
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextSecondary,
                    )
                }
                StatusChip(state)
            }

            if (connected) {
                Spacer(Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                    Metric("下行", fmt(EtState.rxRate))
                    Metric("上行", fmt(EtState.txRate))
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
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
            ) {
                Text(
                    if (connected) "断开连接" else "连接",
                    style = MaterialTheme.typography.labelLarge,
                )
            }
        }
    }
}

@Composable
private fun Metric(label: String, value: String) {
    Column {
        Text(label, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
        Spacer(Modifier.height(2.dp))
        Text(
            value,
            style = MaterialTheme.typography.titleMedium,
            color = TextPrimary,
            fontFamily = FontFamily.Monospace,
        )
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

@Composable
private fun IconBubble(label: String, tint: Color, ink: Color, size: Int) {
    Box(
        Modifier
            .size(size.dp)
            .clip(CircleShape)
            .background(tint),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = ink, fontSize = (size / 2.4).sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun NetworkRow(net: Net, selected: Boolean, onClick: () -> Unit) {
    val tint = Tints.of(net.name)
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(28.dp),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
    ) {
        Row(
            Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconBubble(net.name.take(1).uppercase(), tint.first, tint.second, 44)
            Column(
                Modifier
                    .padding(start = 14.dp)
                    .weight(1f),
            ) {
                Text(net.name, style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                Text(
                    if (selected) "当前网络" else "点按切换",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (selected) OkGreen else TextSecondary,
                )
            }
            Text("›", fontSize = 20.sp, color = TextSecondary)
        }
    }
}

@Composable
private fun GhostRow(text: String, onClick: () -> Unit) {
    Surface(
        color = Color.Transparent,
        shape = RoundedCornerShape(28.dp),
        border = androidx.compose.foundation.BorderStroke(1.dp, Divider),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
    ) {
        Row(
            Modifier.padding(horizontal = 18.dp, vertical = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("+", fontSize = 20.sp, color = Accent)
            Spacer(Modifier.width(12.dp))
            Text(text, style = MaterialTheme.typography.titleMedium, color = Accent)
        }
    }
}

@Composable
private fun ImportCard(onImport: (String) -> Unit, onCancel: (() -> Unit)?) {
    var text by remember { mutableStateOf("") }
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(28.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(20.dp)) {
            Text("导入网络", style = MaterialTheme.typography.titleLarge, color = TextPrimary)
            Spacer(Modifier.height(6.dp))
            Text(
                "粘贴桌面端「分享」生成的 bin:// 链接，或直接贴 TOML。",
                style = MaterialTheme.typography.bodyMedium,
                color = TextSecondary,
            )
            Spacer(Modifier.height(16.dp))
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                modifier = Modifier.fillMaxWidth(),
                minLines = 3,
                shape = RoundedCornerShape(16.dp),
                textStyle = TextStyle(fontSize = 12.sp, fontFamily = FontFamily.Monospace),
                placeholder = { Text("bin://…", fontSize = 12.sp) },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Accent,
                    unfocusedBorderColor = Divider,
                ),
            )
            Spacer(Modifier.height(16.dp))
            Button(
                onClick = { onImport(text) },
                shape = RoundedCornerShape(50),
                colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color.White),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
            ) { Text("导入", style = MaterialTheme.typography.labelLarge) }
        }
    }
}

@Composable
private fun LogsSection() {
    var open by remember { mutableStateOf(false) }
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(28.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 16.dp)) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable { open = !open },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("诊断日志", style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                Spacer(Modifier.weight(1f))
                Text(if (open) "收起" else "展开", style = MaterialTheme.typography.bodyMedium, color = Accent)
            }
            if (open) {
                Spacer(Modifier.height(12.dp))
                Column(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(max = 260.dp)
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
    }
}

private fun fmt(bps: Long): String = when {
    bps >= 1024 * 1024 -> String.format(Locale.US, "%.1f MB/s", bps / 1024.0 / 1024.0)
    bps >= 1024 -> String.format(Locale.US, "%.1f KB/s", bps / 1024.0)
    else -> "$bps B/s"
}
