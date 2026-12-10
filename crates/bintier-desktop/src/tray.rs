//! 系统托盘与「关闭到托盘」。
//!
//! 关窗 ≠ 退出：EasyTier 内核是独立进程，窗口关掉它们照样在跑。所以点 X 只隐藏
//! 窗口，托盘图标继续常驻；真正的退出放在托盘右键菜单里，要用户明确选一次。
//!
//! 左键直接唤起窗口而不是弹菜单——Windows 上托盘图标的左键就是「打开」，
//! 弹菜单是 macOS 的习惯，照搬过来每次都要多点一次。
//!
//! 菜单里的实例条目是**动态**的：运行中的实例给「停止」，停着的给「启动」，
//! 让用户不开主窗就能启停组网。后台线程每 2 秒重建一次菜单，兜住「在 UI 里
//! 启停、托盘菜单还没刷新」的窗口期；启停动作本身在独立线程里跑，不阻塞
//! 事件循环，失败时把主窗亮出来——错误详情（比如 TUN 提权 E5001）只有 UI 有。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

use crate::AppState;

const TRAY_ID: &str = "main";
const TIP_IDLE: &str = "BinTier · EasyTier 组网管理";
const TIP_HIDDEN: &str = "BinTier · 仍在后台运行，右键可退出";
const REFRESH_INTERVAL: Duration = Duration::from_secs(2);

/// 点 X 后不是直接藏窗口，而是交给前端弹「最小化 / 退出」询问框，
/// 这个事件就是通知。决定权在前端：选最小化回 `hide_main_window`，
/// 选退出回 `quit_and_stop_all`（都在 commands.rs）。
pub const CLOSE_ASK_EVENT: &str = "bintier://close-ask";

/// 「真的要退出」标志。
///
/// 默认 `false`：点关闭按钮只隐藏窗口。只有托盘菜单的「退出」把它置真，
/// 事件循环才允许窗口真正销毁。
#[derive(Default)]
pub struct QuitFlag(AtomicBool);

impl QuitFlag {
    pub fn set(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    pub fn is_set(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

fn tray_id() -> tauri::tray::TrayIconId {
    TRAY_ID.into()
}

/// 托盘实例条目的动作前缀。
const ACT_START: &str = "start";
const ACT_STOP: &str = "stop";

/// 把菜单项 id 拆回 `(动作, 实例 id)`。普通条目（show/quit）返回 None。
fn parse_menu_id(id: &str) -> Option<(&str, &str)> {
    let (action, instance_id) = id.split_once(':')?;
    matches!(action, ACT_START | ACT_STOP).then_some((action, instance_id))
}

/// 当前实例清单（id、名称、是否运行中），供菜单与提示语共用。
fn instance_entries(app: &AppHandle) -> Vec<(String, String, bool)> {
    let Some(state) = app.try_state::<AppState>() else {
        return Vec::new();
    };
    state
        .backend
        .list_instances()
        .unwrap_or_default()
        .into_iter()
        .map(|i| (i.id, i.name, i.running.is_some()))
        .collect()
}

/// 重建托盘菜单。返回菜单与运行中实例数。
fn build_menu(app: &AppHandle) -> tauri::Result<(Menu<tauri::Wry>, usize)> {
    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出 BinTier", true, None::<&str>)?;
    let head_sep = PredefinedMenuItem::separator(app)?;
    let tail_sep = PredefinedMenuItem::separator(app)?;

    let entries = instance_entries(app);
    let running_count = entries.iter().filter(|(_, _, r)| *r).count();

    let mut items: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = vec![
        Box::new(show),
        Box::new(head_sep),
    ];
    if entries.is_empty() {
        // 占位条目置灰，让用户知道这里应该有东西而不是菜单断了。
        let empty = MenuItem::with_id(app, "no-instance", "（暂无实例）", false, None::<&str>)?;
        items.push(Box::new(empty));
    }
    for (id, name, running) in &entries {
        let (action, label) = if *running {
            (ACT_STOP, format!("⏹ 停止 · {name}"))
        } else {
            (ACT_START, format!("▶ 启动 · {name}"))
        };
        let item = MenuItem::with_id(app, format!("{action}:{id}"), label, true, None::<&str>)?;
        items.push(Box::new(item));
    }
    items.push(Box::new(tail_sep));
    items.push(Box::new(quit));

    let refs: Vec<&dyn IsMenuItem<tauri::Wry>> = items.iter().map(|b| &**b).collect();
    let menu = Menu::with_items(app, &refs)?;
    Ok((menu, running_count))
}

/// 重建菜单并按需更新提示语。
///
/// 提示语只在主窗可见时更新：窗口隐藏后 TIP_HIDDEN 是唯一在告诉用户
/// 「程序还活着」的东西，不能被周期刷新冲掉。
pub fn refresh(app: &AppHandle) {
    let (menu, running) = match build_menu(app) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("托盘菜单刷新失败：{e}");
            return;
        }
    };
    if let Some(tray) = app.tray_by_id(&tray_id()) {
        let _ = tray.set_menu(Some(menu));
        let visible = app
            .get_webview_window("main")
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(false);
        if visible {
            let tip = if running > 0 {
                format!("BinTier · {running} 个实例运行中")
            } else {
                TIP_IDLE.to_string()
            };
            let _ = tray.set_tooltip(Some(tip));
        }
    }
}

/// 托盘菜单触发的实例启停。动作在后台线程执行：起内核不是瞬时操作，
/// 阻塞菜单回调会把整个事件循环卡住。
fn handle_instance_action(app: &AppHandle, action: &str, instance_id: &str) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let backend = Arc::clone(&state.backend);
    let app = app.clone();
    let action = action.to_string();
    let instance_id = instance_id.to_string();
    std::thread::spawn(move || {
        let result = match action.as_str() {
            ACT_START => backend.start_instance(&instance_id),
            ACT_STOP => backend.stop_instance(&instance_id),
            _ => return,
        };
        if let Err(e) = &result {
            eprintln!("托盘{}实例失败：{e}", if action == ACT_START { "启动" } else { "停止" });
        }
        // 不等下个周期，立刻反映新状态。
        refresh(&app);
        // 启动失败（典型：TUN 未提权 E5001）要把主窗亮出来，
        // 错误详情和提权重启入口都在 UI 里，托盘没有地方展示。
        if action == ACT_START && result.is_err() {
            reveal(&app);
        }
    });
}

/// 建托盘：图标 + 菜单 + 左键唤起 + 周期刷新线程。
pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let (menu, _) = build_menu(app)?;

    let mut builder = TrayIconBuilder::with_id(tray_id())
        .tooltip(TIP_IDLE)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| {
            let id = e.id.as_ref();
            match id {
                "show" => reveal(app),
                "quit" => {
                    quit_stopping_all(app);
                }
                _ => {
                    if let Some((action, instance_id)) = parse_menu_id(id) {
                        handle_instance_action(app, action, instance_id);
                    }
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                reveal(tray.app_handle());
            }
        });

    // 图标直接取窗口图标：conf 里的 bundle.icon 已在编译期解码进 context，
    // 不需要额外的 image-png / image-ico feature（那会拖进 image crate）。
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    } else {
        eprintln!("托盘：没有可用的窗口图标，托盘位置会显示为空白");
    }

    builder.build(app)?;

    // 周期刷新：UI 里启停实例后托盘菜单最多滞后 2 秒。进程退出时线程随进程消亡。
    let handle = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(REFRESH_INTERVAL);
        refresh(&handle);
    });
    Ok(())
}

/// 把主窗口亮出来（可能已隐藏，也可能只是最小化）。
pub fn reveal(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    if let Some(tray) = app.tray_by_id(&tray_id()) {
        let _ = tray.set_tooltip(Some(TIP_IDLE));
    }
}

/// 只把主窗藏起来、更新托盘提示，不动实例。关窗询问框选「最小化」走这里。
pub fn hide_to_tray(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    if let Some(tray) = app.tray_by_id(&tray_id()) {
        let _ = tray.set_tooltip(Some(TIP_HIDDEN));
    }
}

/// 优雅退出：先逐个停掉运行中的实例，再退出进程。
///
/// Job Object（KILL_ON_JOB_CLOSE）兜底也能收走内核，但那是硬杀——内核没机会
/// 删 TUN 适配器、刷日志缓冲。逐个 `stop_instance` 给内核留收尾时间；
/// 停实例可能各要几百毫秒，所以放后台线程，不阻塞菜单/命令回调。
pub fn quit_stopping_all(app: &AppHandle) {
    let backend = app.try_state::<AppState>().map(|s| Arc::clone(&s.backend));
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(backend) = backend {
            match backend.list_instances() {
                Ok(instances) => {
                    for inst in instances {
                        if inst.running.is_some() {
                            if let Err(e) = backend.stop_instance(&inst.id) {
                                eprintln!("退出前停止实例 {} 失败：{e}", inst.name);
                            }
                        }
                    }
                }
                Err(e) => eprintln!("退出前列举实例失败：{e}（内核交给 Job Object 兜底）"),
            }
        }
        if let Some(f) = app.try_state::<QuitFlag>() {
            f.set();
        }
        app.exit(0);
    });
}

/// 拦截关闭：交给前端询问「最小化到托盘还是退出」。
///
/// 事件发出去就不管了：选了什么由前端回对应的命令。极端情况下前端没起来
/// （刚双击图标立刻点 X），事件没人接、窗口保持打开——再点一次 X 即可，
/// 比起在 Rust 里造一套 UI 或盲藏窗口（用户以为退出了其实没有）都更可控。
pub fn hook_close(app: &AppHandle) {
    if app.get_webview_window("main").is_none() {
        eprintln!("托盘：找不到 main 窗口，关闭到托盘不生效");
        return;
    }
    let handle = app.clone();
    let Some(win) = app.get_webview_window("main") else {
        eprintln!("托盘：找不到 main 窗口，关闭到托盘不生效");
        return;
    };
    win.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            let quitting = handle
                .try_state::<QuitFlag>()
                .map(|f| f.is_set())
                .unwrap_or(false);
            // 托盘点了「退出」或退出命令已置标志：放行，让窗口正常销毁。
            if quitting {
                return;
            }
            api.prevent_close();
            let _ = handle.emit(CLOSE_ASK_EVENT, ());
            // eval 直达兜底：不走 ACL 也不受 CSP 管（WebView2 ExecuteScript）。
            // 若 listen 通道因权限或时机丢失，前端弹窗仍能被叫起来。
            if let Some(w) = handle.get_webview_window("main") {
                let _ = w.eval("window.__bintierOnCloseAsk && window.__bintierOnCloseAsk();");
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{parse_menu_id, QuitFlag, ACT_START, ACT_STOP};

    /// 默认值必须是「不退出」。
    ///
    /// 写反了的后果很隐蔽：编译、启动、点 X 都正常，只是进程直接没了，
    /// 用户以为程序崩了。这条测试就守这一个默认值。
    #[test]
    fn quit_flag_defaults_to_false() {
        let f = QuitFlag::default();
        assert!(!f.is_set(), "默认必须是 false，否则点 X 会直接杀掉进程");
        f.set();
        assert!(f.is_set());
    }

    #[test]
    fn menu_id_parses_into_action_and_instance() {
        let id = format!("{ACT_START}:0197abcd-1234-5678-9abc-def012345678");
        let (action, instance) = parse_menu_id(&id).expect("实例菜单项必须能解析");
        assert_eq!(action, ACT_START);
        assert_eq!(instance, "0197abcd-1234-5678-9abc-def012345678");

        let id = format!("{ACT_STOP}:xyz");
        let (action, instance) = parse_menu_id(&id).expect("实例菜单项必须能解析");
        assert_eq!(action, ACT_STOP);
        assert_eq!(instance, "xyz");
    }

    /// show / quit 这类普通条目绝不能被当成实例动作，
    /// 否则点「退出」会去启动一个叫 "quit" 的实例。
    #[test]
    fn plain_menu_ids_are_not_instance_actions() {
        assert!(parse_menu_id("show").is_none());
        assert!(parse_menu_id("quit").is_none());
        assert!(parse_menu_id("no-instance").is_none());
        // 未知动作前缀同样拒绝，防止未来加条目时误触发启停。
        assert!(parse_menu_id("remove:some-id").is_none());
        assert!(parse_menu_id(":").is_none());
    }
}
