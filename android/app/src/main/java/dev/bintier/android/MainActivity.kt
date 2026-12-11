package dev.bintier.android

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.BackHandler
import androidx.activity.result.contract.ActivityResultContracts
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Apps
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Lan
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : ComponentActivity() {

    private var onboarded by mutableStateOf(false)

    private val vpnConsent =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) askNotificationThenStart() else EtState.log("用户拒绝了 VPN 授权")
        }

    // 只负责启动：不能在回调里再调 askNotificationThenStart，否则已授权时会自循环。
    private val notifPerm =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { startVpn() }

    /** 扫码加入：识别到内容后走和粘贴链接完全相同的导入逻辑。 */
    private val scanLauncher =
        registerForActivityResult(ScanContract()) { result ->
            val text = result.contents
            if (text.isNullOrBlank()) {
                EtState.log("没有识别到二维码")
                return@registerForActivityResult
            }
            importText(text)
            EtState.tab = Tab.Networks
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        onboarded = AppStore.onboardingDone(this)
        refreshConfig()
        handleIncoming(intent)
        applyDebugIntent(intent)

        setContent {
            BinTierTheme {
                // 返回手势/返回键：先关覆盖层，再回首页 tab，最后才退出。
                BackHandler {
                    when {
                        !onboarded -> {
                            AppStore.markOnboarded(this)
                            onboarded = true
                        }
                        EtState.showDetail -> EtState.showDetail = false
                        EtState.showPerApp -> EtState.showPerApp = false
                        EtState.showNewNetwork -> EtState.showNewNetwork = false
                        EtState.showEdit -> EtState.showEdit = false
                        EtState.showShareQr -> EtState.showShareQr = false
                        EtState.tab != Tab.Home -> EtState.tab = Tab.Home
                        else -> finish()
                    }
                }
                if (!onboarded) {
                    Onboarding {
                        AppStore.markOnboarded(this)
                        onboarded = true
                    }
                } else {
                    Scaffold(
                        containerColor = MaterialTheme.colorScheme.background,
                        bottomBar = {
                            if (!EtState.showPerApp && !EtState.showDetail && !EtState.showNewNetwork &&
                                !EtState.showEdit && !EtState.showShareQr
                            ) BottomBar()
                        },
                    ) { padding ->
                        if (EtState.showDetail) {
                            DetailScreen(androidx.compose.ui.Modifier.padding(padding))
                        } else if (EtState.showPerApp) {
                            PerAppScreen(androidx.compose.ui.Modifier.padding(padding))
                        } else if (EtState.showNewNetwork) {
                            NewNetworkScreen(androidx.compose.ui.Modifier.padding(padding)) { toml ->
                                importText(toml)
                                EtState.tab = Tab.Networks
                            }
                        } else if (EtState.showEdit) {
                            val net = EtState.networks.firstOrNull { it.id == EtState.editId }
                            if (net != null) {
                                EditScreen(androidx.compose.ui.Modifier.padding(padding), net.toml) { edited ->
                                    ConfigStore.update(this, net.id, edited)
                                    refreshConfig()
                                    EtState.log("已保存 ${Invite.networkNameOf(edited)}")
                                }
                            }
                        } else if (EtState.showShareQr) {
                            ShareQrScreen(androidx.compose.ui.Modifier.padding(padding))
                        } else {
                            Shell(
                                modifier = androidx.compose.ui.Modifier.padding(padding),
                                onConnect = ::connectClicked,
                                onDisconnect = ::disconnectClicked,
                                onImport = ::importText,
                                onSelect = ::selectNetwork,
                                onShare = ::shareInvite,
                                onOpenService = ::openService,
                                onRemoveNetwork = ::removeNetwork,
                                onScan = ::startScan,
                            )
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncoming(intent)
        refreshConfig()
        applyDebugIntent(intent)
    }

    /** 仅 debug 包：adb 可以直接落到某个页面看布局。必须在 refreshConfig 之后调用。 */
    private fun applyDebugIntent(intent: Intent?) {
        if (!BuildConfig.DEBUG) return
        intent?.getStringExtra("tab")?.let { name ->
            Tab.entries.firstOrNull { it.name.equals(name, ignoreCase = true) }?.let { EtState.tab = it }
        }
        when (intent?.getStringExtra("screen")) {
            "perapp" -> EtState.showPerApp = true
            "detail" -> EtState.showDetail = true
            "new" -> EtState.showNewNetwork = true
            "edit" -> {
                EtState.editId = EtState.networks.firstOrNull()?.id
                EtState.showEdit = EtState.editId != null
            }
            "qr" -> {
                EtState.networks.firstOrNull()?.let {
                    EtState.shareLink = Invite.toLink(it.toml).orEmpty()
                    EtState.shareNetwork = it.name
                    EtState.showShareQr = true
                }
            }
        }
    }

    private fun handleIncoming(intent: Intent?) {
        val uri = intent?.data?.toString() ?: return
        importText(uri)
        // 点了邀请链接就是来入网的，没必要再走一遍引导。
        AppStore.markOnboarded(this)
        onboarded = true
    }

    private fun refreshConfig() {
        EtState.networks = ConfigStore.list(this)
        EtState.selectedId = ConfigStore.selectedId(this) ?: EtState.networks.firstOrNull()?.id
        EtState.hasConfig = EtState.networks.isNotEmpty()
        EtState.networkName = ConfigStore.current(this)?.name ?: ""
        EtState.services = AppStore.services(this)
        EtState.servers = AppStore.servers(this)
        EtState.members = AppStore.members(this)
        EtState.perAppMode = AppStore.perAppMode(this)
        EtState.allowedApps = AppStore.allowedApps(this)
        EtState.tab = EtState.tab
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
        EtState.tab = Tab.Home
        EtState.log("已导入 ${net.name}")
    }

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

    private fun removeNetwork(id: String) {
        ConfigStore.remove(this, id)
        refreshConfig()
        EtState.log("已移除网络")
    }

    private fun shareInvite() {
        val net = ConfigStore.current(this) ?: return
        val link = Invite.toLink(net.toml) ?: run {
            EtState.log("这条配置无法生成邀请链接")
            return
        }
        EtState.shareLink = link
        EtState.shareNetwork = net.name
        EtState.showShareQr = true
    }

    private fun openUrl(url: String) {
        runCatching {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            startActivity(intent)
        }.onFailure { EtState.log("打不开 $url") }
    }

    /** 按类型拼出能交给系统打开的地址；没有对应客户端就把地址复制走。 */
    private fun openService(s: ServiceItem) {
        val raw = s.url.trim()
        val scheme = when (s.type) {
            "rdp" -> "rdp"
            "ssh" -> "ssh"
            "smb" -> "smb"
            "http" -> "http"
            "https" -> "https"
            else -> null
        }
        val url = when {
            raw.contains("://") -> raw
            scheme != null -> "$scheme://$raw"
            else -> "http://$raw"
        }
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
            .onFailure {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("服务地址", url))
                EtState.log("没有能打开 $url 的应用，地址已复制")
            }
    }

    private fun startScan() {
        val options = ScanOptions().apply {
            setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            setPrompt("把邀请二维码放进框内")
            setBeepEnabled(false)
            setOrientationLocked(true)
        }
        runCatching { scanLauncher.launch(options) }
            .onFailure { EtState.log("打不开扫码界面：${it.message}") }
    }

    private fun connectClicked() {
        if (EtState.networks.isEmpty()) {
            EtState.tab = Tab.Networks
            EtState.log("还没有网络，先导入一个")
            return
        }
        // 代理型实例不需要 VPN 授权。
        val cfg = ConfigStore.current(this)?.toml
        if (cfg != null && Invite.socks5Port(cfg) != null) {
            startVpn()
            return
        }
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
        startForegroundService(Intent(this, EasyTierVpnService::class.java).setAction(EasyTierVpnService.ACTION_START))
    }

    private fun disconnectClicked() {
        startService(Intent(this, EasyTierVpnService::class.java).setAction(EasyTierVpnService.ACTION_STOP))
    }
}

@Composable
private fun BottomBar() {
    NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
        Tab.entries.forEach { tab ->
            NavigationBarItem(
                selected = EtState.tab == tab,
                onClick = { EtState.tab = tab },
                icon = { Icon(tab.icon, contentDescription = tab.label) },
                label = { Text(tab.label, style = MaterialTheme.typography.bodySmall) },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = Accent,
                    selectedTextColor = Accent,
                    indicatorColor = AccentSoft,
                    unselectedIconColor = TextSecondary,
                    unselectedTextColor = TextSecondary,
                ),
            )
        }
    }
}

enum class Tab(val label: String, val icon: ImageVector) {
    Home("首页", Icons.Outlined.Home),
    Networks("网络", Icons.Outlined.Lan),
    Services("服务", Icons.Outlined.Apps),
    Servers("服务器", Icons.Outlined.Dns),
    Settings("设置", Icons.Outlined.Settings),
}

@Composable
private fun Shell(
    modifier: androidx.compose.ui.Modifier,
    onConnect: () -> Unit,
    onDisconnect: () -> Unit,
    onImport: (String) -> Unit,
    onSelect: (String) -> Unit,
    onShare: () -> Unit,
    onOpenService: (ServiceItem) -> Unit,
    onRemoveNetwork: (String) -> Unit,
    onScan: () -> Unit,
) {
    when (EtState.tab) {
        Tab.Home -> HomeScreen(modifier, onConnect, onDisconnect)
        Tab.Networks -> NetworksScreen(modifier, onImport, onSelect, onShare, onRemoveNetwork, onScan)
        Tab.Services -> ServicesScreen(modifier, onOpenService)
        Tab.Servers -> ServersScreen(modifier)
        Tab.Settings -> SettingsScreen(modifier)
    }
}
