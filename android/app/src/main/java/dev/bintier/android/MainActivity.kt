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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val Bg = Color(0xFF0B0F14)
private val Panel = Color(0xFF121821)
private val Accent = Color(0xFF4BA3FF)
private val Ok = Color(0xFF3DDC97)
private val Danger = Color(0xFFFF6B6B)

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
        refreshConfig()
        handleIncoming(intent)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme()) {
                Screen(
                    hasConfig = EtState.hasConfig,
                    networkName = EtState.networkName,
                    onImport = ::importText,
                    onClear = ::clearConfig,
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
        val cfg = ConfigStore.load(this)
        EtState.hasConfig = cfg != null
        EtState.networkName = cfg?.let(Invite::networkNameOf) ?: ""
    }

    private fun importText(text: String) {
        val toml = Invite.toToml(text)
        if (toml == null) {
            EtState.log("导入失败：不是有效的邀请链接或 TOML")
            return
        }
        ConfigStore.save(this, toml)
        refreshConfig()
        EtState.log("已导入 ${EtState.networkName}，密钥存进设备密钥库")
    }

    private fun clearConfig() {
        ConfigStore.clear(this)
        refreshConfig()
        EtState.log("已移除本地网络配置")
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
    hasConfig: Boolean,
    networkName: String,
    onImport: (String) -> Unit,
    onClear: () -> Unit,
    onConnect: () -> Unit,
    onDisconnect: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Bg)
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text("BinTier", color = Color(0xFFE6EDF3), fontSize = 26.sp, fontWeight = FontWeight.SemiBold)
        Text("M1 · 手机直接进入组网", color = Color(0xFF8B98A8), fontSize = 13.sp)

        if (hasConfig) {
            StatusCard(networkName, onConnect, onDisconnect, onClear)
        } else {
            ImportCard(onImport)
        }

        Text("日志", color = Color(0xFF8B98A8), fontSize = 12.sp, letterSpacing = 1.sp)
        LazyColumn(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .background(Panel, RoundedCornerShape(12.dp))
                .padding(12.dp),
        ) {
            items(EtState.logs) { line ->
                Text(
                    line,
                    color = Color(0xFFB8C4D2),
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier.padding(vertical = 2.dp),
                )
            }
        }
    }
}

@Composable
private fun ImportCard(onImport: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    Card(
        colors = CardDefaults.cardColors(containerColor = Panel),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("导入网络", color = Color(0xFFE6EDF3), fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
            Text(
                "粘贴桌面端「分享」生成的 bin:// 邀请链接，或直接贴 TOML 配置。",
                color = Color(0xFF8B98A8),
                fontSize = 13.sp,
            )
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                modifier = Modifier.fillMaxWidth(),
                minLines = 3,
                textStyle = androidx.compose.ui.text.TextStyle(fontSize = 12.sp, fontFamily = FontFamily.Monospace),
                placeholder = { Text("bin://…", fontSize = 12.sp) },
            )
            Button(
                onClick = { onImport(text) },
                colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color(0xFF06121F)),
            ) { Text("导入") }
        }
    }
}

@Composable
private fun StatusCard(
    networkName: String,
    onConnect: () -> Unit,
    onDisconnect: () -> Unit,
    onClear: () -> Unit,
) {
    val state = EtState.state
    val detail = EtState.detail
    var confirmClear by remember { mutableStateOf(false) }
    Card(
        colors = CardDefaults.cardColors(containerColor = Panel),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(10.dp)
                        .clip(CircleShape)
                        .background(
                            when (state) {
                                ConnState.Connected -> Ok
                                ConnState.Connecting -> Accent
                                ConnState.Failed -> Danger
                                ConnState.Idle -> Color(0xFF4A5563)
                            },
                        ),
                )
                Text(
                    text = when (state) {
                        ConnState.Connected -> "已连接"
                        ConnState.Connecting -> "连接中…"
                        ConnState.Failed -> "连接失败"
                        ConnState.Idle -> "未连接"
                    },
                    color = Color(0xFFE6EDF3),
                    fontSize = 20.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(start = 10.dp),
                )
            }
            Text(networkName, color = Color(0xFFB8C4D2), fontSize = 14.sp)
            if (detail.isNotEmpty()) Text(detail, color = Color(0xFF8B98A8), fontSize = 13.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (state == ConnState.Connected) {
                    OutlinedButton(onClick = onDisconnect) { Text("断开") }
                } else {
                    Button(
                        onClick = onConnect,
                        colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color(0xFF06121F)),
                    ) { Text("连接") }
                }
                OutlinedButton(onClick = { confirmClear = true }) { Text("更换网络") }
            }
        }
    }
    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("更换网络？") },
            text = { Text("会清掉本机保存的网络配置和密钥，之后要重新导入邀请链接。") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClear = false
                    onClear()
                }) { Text("确定") }
            },
            dismissButton = {
                TextButton(onClick = { confirmClear = false }) { Text("取消") }
            },
        )
    }
}
