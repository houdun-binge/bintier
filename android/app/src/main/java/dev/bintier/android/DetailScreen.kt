package dev.bintier.android

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale

/** 连接详情：流量曲线、节点列表、事件流。 */
@Composable
fun DetailScreen(modifier: Modifier) {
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
            TextButton(onClick = { EtState.showDetail = false }) { Text("←", fontSize = 20.sp, color = TextPrimary) }
            Text(
                EtState.networkName.ifEmpty { "连接详情" },
                style = MaterialTheme.typography.titleLarge,
                color = TextPrimary,
                modifier = Modifier.weight(1f),
            )
            Text(
                EtState.detail,
                style = MaterialTheme.typography.bodySmall,
                color = TextSecondary,
            )
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp),
        ) {
            Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(28.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(18.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("流量", style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                        Spacer(Modifier.weight(1f))
                        Text("↓ ${fmtRate(EtState.rxRate)}", style = MaterialTheme.typography.bodySmall, color = Color(0xFF1E8E3E))
                        Spacer(Modifier.size(12.dp))
                        Text("↑ ${fmtRate(EtState.txRate)}", style = MaterialTheme.typography.bodySmall, color = Accent)
                    }
                    Spacer(Modifier.height(12.dp))
                    TrafficChart()
                    Spacer(Modifier.height(6.dp))
                    Text("最近 3 分钟，每 2 秒采样", style = MaterialTheme.typography.bodySmall, color = TextSecondary)
                }
            }

            val devices = EtState.nodes.filter { !it.isServer }
            val servers = EtState.nodes.filter { it.isServer }

            Spacer(Modifier.height(20.dp))
            Text("设备 · ${devices.count { !it.isSelf }}", style = MaterialTheme.typography.titleMedium, color = TextSecondary, modifier = Modifier.padding(start = 4.dp, bottom = 10.dp))
            if (devices.isEmpty()) {
                Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(28.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "还没有其它设备上线。把邀请链接发给对方，或先在桌面端启动一台。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextSecondary,
                        modifier = Modifier.padding(18.dp),
                    )
                }
            } else {
                devices.forEach { n -> NodeCard(n); Spacer(Modifier.height(10.dp)) }
            }

            Spacer(Modifier.height(8.dp))
            Text("服务器 · ${servers.size}", style = MaterialTheme.typography.titleMedium, color = TextSecondary, modifier = Modifier.padding(start = 4.dp, bottom = 10.dp))
            if (servers.isEmpty()) {
                Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(28.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "没有使用中继服务器：当前是直连。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextSecondary,
                        modifier = Modifier.padding(18.dp),
                    )
                }
            } else {
                servers.forEach { n -> NodeCard(n); Spacer(Modifier.height(10.dp)) }
            }

            Spacer(Modifier.height(14.dp))
            Text("事件", style = MaterialTheme.typography.titleMedium, color = TextSecondary, modifier = Modifier.padding(start = 4.dp, bottom = 10.dp))
            Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(28.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(18.dp)) {
                    if (EtState.events.isEmpty()) {
                        Text("暂无事件", style = MaterialTheme.typography.bodyMedium, color = TextSecondary)
                    } else {
                        EtState.events.forEach { e ->
                            Text(
                                e,
                                style = MaterialTheme.typography.bodySmall,
                                fontFamily = FontFamily.Monospace,
                                color = TextSecondary,
                                modifier = Modifier.padding(vertical = 3.dp),
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(28.dp))
        }
    }
}

@Composable
private fun NodeCard(n: NodeRow) {
    Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(24.dp), modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(if (n.isServer) Tints.purple.first else Tints.of(n.name).first),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    if (n.isServer) "◈" else n.name.take(1).uppercase(),
                    color = if (n.isServer) Tints.purple.second else Tints.of(n.name).second,
                    fontWeight = FontWeight.Medium,
                )
            }
            Column(
                Modifier
                    .weight(1f)
                    .padding(start = 12.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(n.name, style = MaterialTheme.typography.titleMedium, color = TextPrimary)
                    if (n.isSelf) {
                        Spacer(Modifier.size(6.dp))
                        Text("本机", style = MaterialTheme.typography.bodySmall, color = OkGreen)
                    }
                    if (n.isServer) {
                        Spacer(Modifier.size(6.dp))
                        Text("中继", style = MaterialTheme.typography.bodySmall, color = Tints.purple.second)
                    }
                }
                Text(
                    listOfNotNull(
                        n.ip.takeIf { it != "—" },
                        n.tunnel.uppercase().takeIf { it.isNotEmpty() },
                    ).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = TextSecondary,
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    if (n.latencyMs > 0) "${n.latencyMs} ms" else "—",
                    style = MaterialTheme.typography.titleMedium,
                    color = TextPrimary,
                    fontFamily = FontFamily.Monospace,
                )
                if (n.lossRate > 0f) {
                    Text(
                        String.format(Locale.US, "丢包 %.0f%%", n.lossRate * 100),
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFFB3261E),
                    )
                }
            }
        }
    }
}

@Composable
private fun TrafficChart() {
    val rx = EtState.rxHistory.toList()
    val tx = EtState.txHistory.toList()
    val peak = maxOf(1L, (rx.maxOrNull() ?: 0L).coerceAtLeast(tx.maxOrNull() ?: 0L))
    val grid = Color(0xFFE8EAED)

    Canvas(
        Modifier
            .fillMaxWidth()
            .height(120.dp),
    ) {
        val w = size.width
        val h = size.height
        // 网格：4 条横线
        repeat(5) { i ->
            val y = h * i / 4f
            drawLine(grid, Offset(0f, y), Offset(w, y), strokeWidth = 1f)
        }
        fun drawSeries(data: List<Long>, color: Color) {
            if (data.size < 2) return
            val path = Path()
            data.forEachIndexed { i, v ->
                val x = w * i / (data.size - 1).toFloat()
                val y = h - (v.toFloat() / peak) * (h - 8f) - 4f
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(path, color, style = Stroke(width = 2.5f, cap = StrokeCap.Round))
        }
        drawSeries(tx, Accent)
        drawSeries(rx, Color(0xFF1E8E3E))
    }
}

private fun fmtRate(bps: Long): String = when {
    bps >= 1024 * 1024 -> String.format(Locale.US, "%.1f MB/s", bps / 1024.0 / 1024.0)
    bps >= 1024 -> String.format(Locale.US, "%.1f KB/s", bps / 1024.0)
    else -> "$bps B/s"
}
