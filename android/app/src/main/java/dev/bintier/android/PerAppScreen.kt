package dev.bintier.android

import android.graphics.drawable.Drawable
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.drawable.toBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private data class AppEntry(val pkg: String, val label: String, val icon: ImageBitmap?)

/**
 * 分应用代理：决定哪些 App 的流量进入组网 TUN。
 *
 * 这是桌面端「安全 ACL」在手机上的等价物：桌面管 Windows 防火墙，
 * 手机管的是 VPN 路由边界。
 */
@Composable
fun PerAppScreen(modifier: Modifier) {
    val ctx = LocalContext.current
    var apps by remember { mutableStateOf<List<AppEntry>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var mode by remember { mutableStateOf(EtState.perAppMode) }
    var selected by remember { mutableStateOf(EtState.allowedApps) }

    LaunchedEffect(Unit) {
        val loaded = withContext(Dispatchers.IO) {
            val pm = ctx.packageManager
            pm.getInstalledApplications(0)
                .asSequence()
                .filter { it.packageName != ctx.packageName }
                .filter { pm.getLaunchIntentForPackage(it.packageName) != null }
                .map {
                    val icon = runCatching {
                        (pm.getApplicationIcon(it.packageName) as Drawable)
                            .toBitmap(96, 96)
                            .asImageBitmap()
                    }.getOrNull()
                    AppEntry(it.packageName, pm.getApplicationLabel(it).toString(), icon)
                }
                .sortedBy { it.label.lowercase() }
                .toList()
        }
        apps = loaded
        loading = false
    }

    fun persist(newMode: String, newSelected: Set<String>) {
        mode = newMode
        selected = newSelected
        AppStore.setPerApp(ctx, newMode, newSelected)
        EtState.perAppMode = newMode
        EtState.allowedApps = newSelected
    }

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
            TextButton(onClick = { EtState.showPerApp = false }) {
                Text("←", fontSize = 20.sp, color = TextPrimary)
            }
            Text(
                "分应用代理",
                style = MaterialTheme.typography.titleLarge,
                color = TextPrimary,
                modifier = Modifier.weight(1f),
            )
        }

        Column(Modifier.padding(horizontal = 20.dp)) {
            Text(
                "选择哪些 App 的流量进入组网。其余 App 照常走运营商网络。",
                style = MaterialTheme.typography.bodyMedium,
                color = TextSecondary,
            )
            Spacer(Modifier.height(14.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                ModePill("全部应用", mode == "all") { persist("all", selected) }
                ModePill("仅选中的应用", mode == "selected") { persist("selected", selected) }
            }
            Spacer(Modifier.height(8.dp))
            Text(
                "切换后需要重新连接才会生效。",
                style = MaterialTheme.typography.bodySmall,
                color = TextSecondary,
            )
            Spacer(Modifier.height(12.dp))
        }

        if (loading) {
            Spacer(Modifier.height(24.dp))
            Text("正在读取应用列表…", style = MaterialTheme.typography.bodyMedium, color = TextSecondary, modifier = Modifier.padding(horizontal = 24.dp))
        } else if (apps.isEmpty()) {
            Spacer(Modifier.height(24.dp))
            Text(
                "读不到应用列表。请在系统弹窗里允许 BinTier「获取已安装的应用信息」，或到 设置 → 应用管理 → BinTier → 权限 里打开。",
                style = MaterialTheme.typography.bodyMedium,
                color = TextSecondary,
                modifier = Modifier.padding(horizontal = 24.dp),
            )
        } else {
            // 全部应用模式下也把列表列出来，只是置灰：用户能先看到可选范围。
            LazyColumn(Modifier.weight(1f).alpha(if (mode == "all") 0.45f else 1f)) {
                items(apps, key = { it.pkg }) { app ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickable {
                                if (mode == "all") return@clickable
                                val next = if (app.pkg in selected) selected - app.pkg else selected + app.pkg
                                persist("selected", next)
                            }
                            .padding(horizontal = 20.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (app.icon != null) {
                            Image(
                                app.icon,
                                contentDescription = null,
                                modifier = Modifier
                                    .size(38.dp)
                                    .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(10.dp)),
                            )
                        } else {
                            Spacer(Modifier.size(38.dp))
                        }
                        Column(
                            Modifier
                                .weight(1f)
                                .padding(start = 12.dp),
                        ) {
                            Text(app.label, style = MaterialTheme.typography.bodyLarge, color = TextPrimary)
                            Text(app.pkg, style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                        }
                        Checkbox(
                            checked = app.pkg in selected,
                            onCheckedChange = { checked ->
                                if (mode == "all") return@Checkbox
                                val next = if (checked) selected + app.pkg else selected - app.pkg
                                persist("selected", next)
                            },
                            enabled = mode == "selected",
                            colors = CheckboxDefaults.colors(
                                checkedColor = Accent,
                                uncheckedColor = TextSecondary,
                            ),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ModePill(text: String, active: Boolean, onClick: () -> Unit) {
    Surface(
        color = if (active) Accent else MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(50),
        border = if (active) null else androidx.compose.foundation.BorderStroke(1.dp, Divider),
        modifier = Modifier.clickable(onClick = onClick),
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = if (active) androidx.compose.ui.graphics.Color.White else TextPrimary,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 9.dp),
        )
    }
}
