package dev.bintier.android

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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private enum class Scene(val title: String, val desc: String, val badge: String?, val glyph: String) {
    Join("加入已有网络", "朋友发来一条 bin:// 链接，粘贴即可入网", "推荐先选这个", "↘"),
    Create("创建新网络", "当第一台节点：起好网络名与密钥，再让其他人加入", null, "＋"),
    Server("连接服务器节点", "已有公网服务器 / 中转节点，填地址后通过 TUN 组网", null, "◉"),
    Proxy("仅开 SOCKS5 代理", "不创建虚拟网卡、不需要 VPN 授权；本机应用走代理进虚拟网", "免授权", "⇄"),
}

/**
 * 新建实例：先选场景，再只填这个场景需要的字段。与桌面端的四张卡一一对应。
 */
@Composable
fun NewNetworkScreen(modifier: Modifier, onCreate: (String) -> Unit) {
    var scene by remember { mutableStateOf<Scene?>(null) }
    val current = scene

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
            TextButton(onClick = {
                if (current == null) EtState.showNewNetwork = false else scene = null
            }) { Text("←", fontSize = 20.sp, color = TextPrimary) }
            Text(
                if (current == null) "新建实例" else current.title,
                style = MaterialTheme.typography.titleLarge,
                color = TextPrimary,
            )
        }

        if (current == null) {
            ScenePicker(
                onPick = { scene = it },
                onCancel = { EtState.showNewNetwork = false },
            )
        } else {
            SceneForm(
                scene = current,
                onCreate = {
                    EtState.showNewNetwork = false
                    onCreate(it)
                },
            )
        }
    }
}

@Composable
private fun ScenePicker(onPick: (Scene) -> Unit, onCancel: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp),
    ) {
        Text(
            "你这次想做什么？选一个，下面只填这个场景真正需要的字段。",
            style = MaterialTheme.typography.bodyMedium,
            color = TextSecondary,
        )
        Spacer(Modifier.height(16.dp))
        Scene.entries.forEach { s ->
            Surface(
                color = MaterialTheme.colorScheme.surface,
                shape = RoundedCornerShape(24.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onPick(s) },
            ) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .background(AccentSoft),
                        contentAlignment = Alignment.Center,
                    ) { Text(s.glyph, color = Accent, fontSize = 18.sp) }
                    Column(
                        Modifier
                            .weight(1f)
                            .padding(start = 14.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(s.title, style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                            if (s.badge != null) {
                                Spacer(Modifier.width(8.dp))
                                Box(
                                    Modifier
                                        .clip(RoundedCornerShape(50))
                                        .background(Color(0xFFDDF3E4))
                                        .padding(horizontal = 8.dp, vertical = 2.dp),
                                ) {
                                    Text(s.badge, fontSize = 10.sp, color = OkGreen, fontWeight = FontWeight.Medium)
                                }
                            }
                        }
                        Spacer(Modifier.height(2.dp))
                        Text(s.desc, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
        }
        Text(
            "不确定选哪个？第一次用就选「加入已有网络」，把对方发来的链接粘贴进来即可。",
            style = MaterialTheme.typography.bodySmall,
            color = TextSecondary,
            modifier = Modifier.padding(vertical = 4.dp),
        )
        Spacer(Modifier.height(8.dp))
        TextButton(onClick = onCancel) { Text("取消", color = TextSecondary) }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun SceneForm(scene: Scene, onCreate: (String) -> Unit) {
    var hostname by remember { mutableStateOf("android") }
    var network by remember { mutableStateOf("") }
    var secret by remember { mutableStateOf("") }
    var peer by remember { mutableStateOf("") }
    var port by remember { mutableStateOf(if (scene == Scene.Proxy) "1080" else "") }
    var link by remember { mutableStateOf("") }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(scene.desc, style = MaterialTheme.typography.bodyMedium, color = TextSecondary)
        Spacer(Modifier.height(2.dp))

        if (scene == Scene.Join) {
            OutlinedTextField(
                value = link,
                onValueChange = { link = it },
                label = { Text("bin:// 邀请链接或 TOML", fontSize = 13.sp) },
                minLines = 4,
                shape = RoundedCornerShape(16.dp),
                textStyle = TextStyle(fontSize = 12.sp, fontFamily = FontFamily.Monospace),
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = { onCreate(link) },
                enabled = link.isNotBlank(),
                shape = RoundedCornerShape(50),
                colors = ButtonDefaults.buttonColors(
                    containerColor = Accent,
                    contentColor = Color.White,
                    disabledContainerColor = Color(0xFFE8EAED),
                    disabledContentColor = TextSecondary,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
            ) { Text("粘贴并加入", style = MaterialTheme.typography.labelLarge) }
            return@Column
        }

        Field("设备名", hostname) { hostname = it }
        Field("网络名（必填）", network) { network = it }
        Field("网络密钥", secret) { secret = it }

        if (scene == Scene.Server || scene == Scene.Proxy) {
            Field("服务器地址（tcp://host:11010）", peer) { peer = it }
        }
        if (scene == Scene.Create) {
            Field("监听端口（可选）", port, numeric = true) { port = it }
        }
        if (scene == Scene.Proxy) {
            Field("本机 SOCKS5 端口", port, numeric = true) { port = it }
            Text(
                "手机上的 SOCKS5 只监听 127.0.0.1，需要应用自己支持设置代理。普通 App 建议用「创建新网络」走 VPN。",
                style = MaterialTheme.typography.bodySmall,
                color = TextSecondary,
            )
        }
        if (EtState.servers.isNotEmpty() && scene != Scene.Create) {
            Text("从地址簿选择服务器", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
            EtState.servers.forEach { srv ->
                TextButton(onClick = { peer = srv.uri }) { Text("+ ${srv.uri}", fontSize = 12.sp, color = Accent) }
            }
        }

        val valid = network.isNotBlank() && (scene == Scene.Create || peer.isNotBlank())
        Spacer(Modifier.height(4.dp))
        Button(
            onClick = {
                val toml = Invite.renderToml(
                    hostname = hostname,
                    networkName = network.trim(),
                    secret = secret.trim(),
                    dhcp = true,
                    ipv4 = "",
                    peers = if (peer.isBlank()) emptyList() else listOf(peer.trim()),
                    listenPort = if (scene == Scene.Create) port.trim().toIntOrNull() else null,
                    proxies = emptyList(),
                    socks5Port = if (scene == Scene.Proxy) port.trim().toIntOrNull() ?: 1080 else null,
                )
                onCreate(toml)
            },
            enabled = valid,
            shape = RoundedCornerShape(50),
            colors = ButtonDefaults.buttonColors(
                containerColor = Accent,
                contentColor = Color.White,
                disabledContainerColor = Color(0xFFE8EAED),
                disabledContentColor = TextSecondary,
            ),
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp),
        ) {
            Text(
                if (scene == Scene.Proxy) "创建代理" else "创建",
                style = MaterialTheme.typography.labelLarge,
            )
        }
        Spacer(Modifier.height(24.dp))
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
