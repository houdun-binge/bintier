package dev.bintier.android

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * 新建实例：字段与桌面端一致（网络名、密钥、虚拟地址、对端、监听端口、代理网段），
 * 生成同一份 TOML，两个端可以互相导入。
 */
@Composable
fun NewNetworkScreen(modifier: Modifier, onCreate: (String) -> Unit) {
    var hostname by remember { mutableStateOf("android") }
    var network by remember { mutableStateOf("") }
    var secret by remember { mutableStateOf("") }
    var dhcp by remember { mutableStateOf(true) }
    var ipv4 by remember { mutableStateOf("") }
    var peer by remember { mutableStateOf("") }
    var peers by remember { mutableStateOf(listOf<String>()) }
    var port by remember { mutableStateOf("") }
    var proxy by remember { mutableStateOf("") }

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
            TextButton(onClick = { EtState.showNewNetwork = false }) {
                Text("←", fontSize = 20.sp, color = TextPrimary)
            }
            Text("新建网络", style = MaterialTheme.typography.titleLarge, color = TextPrimary)
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                "和桌面端一样，填写同一套字段。网络名和密钥必须与对方一致。",
                style = MaterialTheme.typography.bodyMedium,
                color = TextSecondary,
            )

            Field("设备名", hostname) { hostname = it }
            Field("网络名（必填）", network) { network = it }
            Field("网络密钥（可选，但建议填）", secret) { secret = it }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("自动分配地址（DHCP）", style = MaterialTheme.typography.bodyLarge, color = TextPrimary)
                    Text("关掉后需要手填虚拟地址", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                }
                Switch(
                    checked = dhcp,
                    onCheckedChange = { dhcp = it },
                    colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = Accent),
                )
            }
            if (!dhcp) Field("虚拟地址（如 10.126.126.5）", ipv4) { ipv4 = it }

            Text("对端服务器", style = MaterialTheme.typography.titleMedium, color = TextPrimary, modifier = Modifier.padding(top = 4.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = peer,
                    onValueChange = { peer = it },
                    placeholder = { Text("tcp://host:11010", fontSize = 13.sp) },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(16.dp),
                    textStyle = androidx.compose.ui.text.TextStyle(fontSize = 13.sp, fontFamily = FontFamily.Monospace),
                    singleLine = true,
                )
                TextButton(onClick = {
                    if (peer.isNotBlank()) {
                        peers = peers + peer.trim()
                        peer = ""
                    }
                }) { Text("添加", color = Accent) }
            }
            if (EtState.servers.isNotEmpty()) {
                Text("从地址簿选择", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                EtState.servers.forEach { srv ->
                    TextButton(onClick = { if (srv.uri !in peers) peers = peers + srv.uri }) {
                        Text("+ ${srv.uri}", fontSize = 12.sp, color = Accent)
                    }
                }
            }
            peers.forEachIndexed { index, p ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        p,
                        style = MaterialTheme.typography.bodyMedium,
                        fontFamily = FontFamily.Monospace,
                        color = TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = { peers = peers.filterIndexed { i, _ -> i != index } }) {
                        Text("移除", color = TextSecondary, fontSize = 12.sp)
                    }
                }
            }

            Field("监听端口（可选，留空表示不监听）", port, numeric = true) { port = it }
            Field("代理网段（可选，如 192.168.1.0/24）", proxy) { proxy = it }

            Spacer(Modifier.height(8.dp))
            val valid = network.isNotBlank() && (dhcp || ipv4.isNotBlank())
            Button(
                onClick = {
                    val toml = Invite.renderToml(
                        hostname = hostname,
                        networkName = network.trim(),
                        secret = secret.trim(),
                        dhcp = dhcp,
                        ipv4 = ipv4.trim(),
                        peers = peers,
                        listenPort = port.trim().toIntOrNull(),
                        proxies = proxy.split(',', ' ').map { it.trim() }.filter { it.isNotEmpty() },
                    )
                    EtState.showNewNetwork = false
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
            ) { Text("创建", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Medium) }
            Spacer(Modifier.height(24.dp))
        }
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
