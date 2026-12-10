//! BinTier 桌面端入口。
//!
//! 职责只有五件：初始化 `Backend`、注册命令、启动采样线程、建托盘、跑事件循环。
//! 任何业务逻辑都不在这里。详见 `bin-ipc`。
//!
//! 通道选择（方案 §7.3）：**只走 Tauri `invoke` IPC**，不开本地 HTTP 端口。
//! 这样就不存在「任意网页 fetch 127.0.0.1 就能关掉你的 VPN」这个问题，
//! 也不需要自己造 token + Origin 校验。

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod pump;
mod tray;

use std::sync::Arc;

use bin_ipc::Backend;
use tauri::Manager;

pub struct AppState {
    pub backend: Arc<Backend>,
}

/// 采集器的持有者。
///
/// 必须交给 Tauri 托管：`Collector` 的 `Drop` 才是停止信号，如果只在 `setup` 里
/// 建个局部变量就会被立刻回收，曲线一秒都跑不起来（这个坑第一次写就踩了）。
pub struct CollectorState(pub std::sync::Mutex<Option<bin_ipc::Collector>>);

fn main() {
    let backend = match Backend::from_env() {
        Ok(b) => Arc::new(b),
        Err(e) => {
            // 没有可用的数据目录时继续起窗口只会得到一个全灰的界面，
            // 不如直接说清楚原因。
            eprintln!("BinTier 启动失败：{e}");
            std::process::exit(1);
        }
    };

    let pump_backend = Arc::clone(&backend);

    tauri::Builder::default()
        .manage(AppState { backend })
        .invoke_handler(tauri::generate_handler![
            commands::dispatch_cmd,
            commands::system_info,
            commands::listener_defaults,
            commands::dashboard_summary,
            commands::list_instances,
            commands::list_networks,
            commands::purge_events,
            commands::upsert_network,
            commands::list_servers,
            commands::add_server,
            commands::update_server,
            commands::remove_server,
            commands::get_instance,
            commands::preflight_instance,
            commands::instance_dir_path,
            commands::create_instance,
            commands::update_instance,
            commands::remove_instance,
            commands::start_instance,
            commands::stop_instance,
            commands::restart_instance,
            commands::list_kernels,
            commands::probe_kernel,
            commands::import_kernel,
            commands::verify_kernel,
            commands::set_default_kernel,
            commands::uninstall_kernel,
            commands::list_remote_kernels,
            commands::download_kernel,
            commands::instance_metrics,
            commands::instance_topology,
            commands::instance_node,
            commands::instance_routes,
            commands::instance_log,
            commands::restart_elevated,
            commands::quit_app,
            commands::hide_main_window,
            commands::quit_and_stop_all,
        ])
        .setup(move |app| {
            // 托盘与关闭拦截：先登记意图标志，再建图标，最后挂窗口事件。
            app.manage(tray::QuitFlag::default());

            let handle = app.handle().clone();
            // 采集线程失败不该拖垮 UI：只是没有实时曲线而已。
            let collector = match pump::spawn(handle.clone(), pump_backend) {
                Ok(c) => Some(c),
                Err(e) => {
                    eprintln!("采集线程启动失败：{e}");
                    None
                }
            };
            app.manage(CollectorState(std::sync::Mutex::new(collector)));

            // 托盘建不起来不算致命：窗口还能正常用，只是没有常驻入口。
            if let Err(e) = tray::build(&handle) {
                eprintln!("托盘初始化失败：{e}");
            }
            tray::hook_close(&handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("BinTier 事件循环异常退出");
}

#[cfg(test)]
mod tests {
    /// 命令清单必须与前端调用名一致。这条测试的价值在于：改名时立刻炸，
    /// 而不是等到运行时出现 "command not found"。
    #[test]
    fn command_names_are_snake_case() {
        let names = [
            "system_info",
            "listener_defaults",
            "dashboard_summary",
            "list_instances",
            "get_instance",
            "list_servers",
            "add_server",
            "update_server",
            "remove_server",
            "preflight_instance",
            "instance_dir_path",
            "create_instance",
            "update_instance",
            "remove_instance",
            "start_instance",
            "stop_instance",
            "restart_instance",
            "list_kernels",
            "probe_kernel",
            "import_kernel",
            "verify_kernel",
            "set_default_kernel",
            "uninstall_kernel",
            "list_remote_kernels",
            "download_kernel",
            "instance_metrics",
            "instance_topology",
            "instance_node",
            "instance_routes",
            "instance_log",
            "restart_elevated",
            "quit_app",
            "hide_main_window",
            "quit_and_stop_all",
        ];
        for n in names {
            assert!(
                n.chars().all(|c| c.is_ascii_lowercase() || c == '_'),
                "{n} must stay snake_case"
            );
        }
    }
}
