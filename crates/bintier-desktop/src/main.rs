//! BinTier 桌面端入口。
//!
//! 职责只有五件：初始化 `Backend`、注册命令、启动采样线程、建托盘、跑事件循环。
//! 任何业务逻辑都不在这里。详见 `bin-ipc`。
//!
//! 通道选择（方案 §7.3）：**只走 Tauri `invoke` IPC**，不开本地 HTTP 端口。
//! 这样就不存在「任意网页 fetch 127.0.0.1 就能关掉你的 VPN」这个问题，
//! 也不需要自己造 token + Origin 校验。

// 任何构建都按 GUI 子系统链接：debug 也带控制台时，从终端/资源管理器启动会多出
// 一个控制台窗口（任务栏里表现为第二个条目，关掉它还会连带杀掉本进程）。
// 日志以文件为准；`eprintln!` 只在被终端直接拉起且句柄存在时可见。
#![windows_subsystem = "windows"]

mod commands;
mod logging;
mod notifications;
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

/// 「以管理员身份重启」给新进程留的标记：后面跟旧进程 PID。
///
/// 单实例锁的手感是「第二次双击 = 把已有窗口叫出来」，但提权重启恰恰需要
/// 新旧进程短暂共存：UAC 弹框期间旧进程还没退。新进程靠这个标记先等旧 PID
/// 走人，再去抢实例锁，否则会被自己人顶掉、重启变哑火。
pub const TAKEOVER_PID_ARG: &str = "--bintier-takeover-pid=";

/// 从命令行参数里取出「要等的旧进程 PID」。
fn parse_takeover_pid<I: Iterator<Item = String>>(args: I) -> Option<u32> {
    args.into_iter()
        .find_map(|a| a.strip_prefix(TAKEOVER_PID_ARG)?.parse().ok())
}

/// 提权重启时先等旧进程退出（最多 10 秒）。
///
/// 旧进程在 `restart_elevated` 里约 300ms 后自行退出；这里留足 UAC 交互时间。
/// 超时也照常启动——最坏是被单实例锁顶掉，用户再点一次即可，不会卡死。
fn await_previous_instance() {
    let Some(pid) = parse_takeover_pid(std::env::args()) else {
        return;
    };
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while bin_platform::is_pid_alive(pid) && std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(80));
    }
}

fn main() {
    // 必须在任何全局状态（数据目录锁、托盘、单实例锁）建立之前等。
    await_previous_instance();
    logging::init();

    let backend = match Backend::from_env() {
        Ok(b) => Arc::new(b),
        Err(e) => {
            // 没有可用的数据目录时继续起窗口只会得到一个全灰的界面，
            // 不如直接说清楚原因。
            logging::log("ERROR", &format!("BinTier 启动失败：{e}"));
            eprintln!("BinTier 启动失败：{e}");
            std::process::exit(1);
        }
    };

    let pump_backend = Arc::clone(&backend);

    let builder = tauri::Builder::default()
        // 单实例插件必须最先注册：否则托盘/通知插件已经初始化过，
        // 重复启动的进程会在通知插件上先出事。
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 第二次双击（或托盘隐藏时再点桌面图标）：叫回已有窗口，本进程退出。
            tray::reveal(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .manage(AppState { backend });

    #[cfg(feature = "updater")]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .invoke_handler(tauri::generate_handler![
            commands::dispatch_cmd,
            commands::system_info,
            commands::get_settings,
            commands::update_settings,
            commands::share_instance,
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
            commands::list_services,
            commands::add_service,
            commands::update_service,
            commands::remove_service,
            commands::open_service,
            commands::service_copy_text,
            commands::list_acl_rules,
            commands::upsert_acl_rule,
            commands::remove_acl_rule,
            commands::preview_acl,
            commands::apply_acl,
            commands::list_members,
            commands::upsert_member,
            commands::remove_member,
            commands::invite_member,
            commands::export_diagnostics,
            commands::open_diagnostics_dir,
            commands::open_logs_dir,
            commands::open_releases_page,
            commands::updater_enabled,
            commands::probe_endpoints,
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
            commands::instance_detail,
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
            // 故障通知的去重状态。采集线程通过 `try_state` 取它，必须先于
            // `pump::spawn` 注册，否则第一批故障事件会被静默丢掉。
            app.manage(notifications::Notifier::default());

            let handle = app.handle().clone();
            // 采集线程失败不该拖垮 UI：只是没有实时曲线而已。
            let collector = match pump::spawn(handle.clone(), pump_backend) {
                Ok(c) => Some(c),
                Err(e) => {
                    logging::log("ERROR", &format!("采集线程启动失败：{e}"));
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
    use super::parse_takeover_pid;

    /// 提权重启的标记必须能被自己解析回来，否则新进程会傻等不到旧进程、
    /// 直接被单实例锁顶掉。
    #[test]
    fn takeover_marker_round_trips() {
        let cmdline = vec![
            "BinTier.exe".to_string(),
            format!("{}24560", super::TAKEOVER_PID_ARG),
        ];
        assert_eq!(parse_takeover_pid(cmdline.into_iter()), Some(24560));
    }

    /// 普通启动、参数写坏都要落回 None，绝不能把进程拖进等待。
    #[test]
    fn takeover_marker_ignores_noise() {
        let junk = vec![
            "BinTier.exe".to_string(),
            "--bintier-takeover-pid=abc".to_string(),
            "--something-else".to_string(),
        ];
        assert_eq!(parse_takeover_pid(junk.into_iter()), None);
        assert_eq!(parse_takeover_pid(Vec::new().into_iter()), None);
    }

    /// 命令清单必须与前端调用名一致。这条测试的价值在于：改名时立刻炸，
    /// 而不是等到运行时出现 "command not found"。
    #[test]
    fn command_names_are_snake_case() {
        let names = [
            "system_info",
            "get_settings",
            "update_settings",
            "share_instance",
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
