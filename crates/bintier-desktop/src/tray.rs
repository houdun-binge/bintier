//! 系统托盘与「关闭到托盘」。
//!
//! 关窗 ≠ 退出：EasyTier 内核是独立进程，窗口关掉它们照样在跑。所以点 X 只隐藏
//! 窗口，托盘图标继续常驻；真正的退出放在托盘右键菜单里，要用户明确选一次。
//!
//! 左键直接唤起窗口而不是弹菜单——Windows 上托盘图标的左键就是「打开」，
//! 弹菜单是 macOS 的习惯，照搬过来每次都要多点一次。

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WindowEvent};

const TRAY_ID: &str = "main";
const TIP_IDLE: &str = "BinTier · EasyTier 组网管理";
const TIP_HIDDEN: &str = "BinTier · 仍在后台运行，右键可退出";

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

/// 建托盘：图标 + 菜单 + 左键唤起。
pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出 BinTier", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &sep, &quit])?;

    let mut builder = TrayIconBuilder::with_id(tray_id())
        .tooltip(TIP_IDLE)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "show" => reveal(app),
            "quit" => {
                if let Some(f) = app.try_state::<QuitFlag>() {
                    f.set();
                }
                app.exit(0);
            }
            _ => {}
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

/// 拦截关闭：不是真退出就只隐藏。
pub fn hook_close(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        eprintln!("托盘：找不到 main 窗口，关闭到托盘不生效");
        return;
    };
    let handle = app.clone();
    // Tauri 2 的 on_window_event 只把事件传进来，窗口句柄得自己捕获一份。
    let win_for_hide = win.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            let quitting = handle
                .try_state::<QuitFlag>()
                .map(|f| f.is_set())
                .unwrap_or(false);
            // 托盘点了「退出」：放行，让窗口正常销毁。
            if quitting {
                return;
            }
            api.prevent_close();
            let _ = win_for_hide.hide();
            // 窗口没了就只剩托盘这一处入口，悬停时把话说清楚。
            if let Some(tray) = handle.tray_by_id(&tray_id()) {
                let _ = tray.set_tooltip(Some(TIP_HIDDEN));
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::QuitFlag;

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
}
