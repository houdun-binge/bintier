//! 命令路由表：`name + JSON → JSON`。
//!
//! 为什么要有这一层，而不是只写一堆 `#[tauri::command]`：
//!
//! 1. **可测**。命令契约（名字、入参键、错误码、返回结构）能在这里被普通
//!    `cargo test` 全覆盖，不需要起 webview；
//! 2. **可复用**。`bintier-cli ipc call <name>` 走同一张表，于是「CLI 能跑通」
//!    就等于「前端调用能跑通」，不会出现两条路径各错一半；
//! 3. **不会漂移**。新增命令只要改这一处 + [`COMMANDS`]，漏改立刻被
//!    [`tests::every_declared_command_is_routed`] 抓住。
//!
//! Tauri 侧保留逐个 `#[tauri::command]` 的类型化薄壳（前端调用体验更好），
//! 但语义一律以本表为准。

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::backend::Backend;
use crate::dto::DownloadKernelInput;
use crate::dto::ImportKernelInput;
use crate::dto::UpdateInstanceInput;
use crate::error::IpcError;

/// 未知命令。
pub const UNKNOWN_COMMAND: &str = "B1006";

/// 命令清单。**顺序不影响语义**，仅用于文档与测试。
pub const COMMANDS: &[&str] = &[
    "system_info",
    "dashboard_summary",
    "purge_events",
    "list_networks",
    "upsert_network",
    "list_servers",
    "add_server",
    "update_server",
    "remove_server",
    "list_services",
    "add_service",
    "update_service",
    "remove_service",
    "list_acl_rules",
    "upsert_acl_rule",
    "remove_acl_rule",
    "preview_acl",
    "apply_acl",
    "list_members",
    "upsert_member",
    "remove_member",
    "invite_member",
    "export_diagnostics",
    "listener_defaults",
    "list_instances",
    "get_instance",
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
    "instance_detail",
    "instance_routes",
    "instance_log",
    "get_settings",
    "update_settings",
    "share_instance",
];

/// 执行一条命令。
pub fn dispatch(backend: &Backend, name: &str, args: Value) -> Result<Value, IpcError> {
    match name {
        // -- 系统 ---------------------------------------------------------
        "system_info" => out(backend.system_info()?),
        "dashboard_summary" => {
            // `fast: true` = 只读缓存不采样，给首屏用。
            let fast = args.get("fast").and_then(Value::as_bool).unwrap_or(false);
            out(backend.dashboard(fast)?)
        }
        "listener_defaults" => out(crate::backend::default_listeners()),
        "purge_events" => out(backend.purge_events()?),
        "list_networks" => out(backend.networks()?),
        "upsert_network" => out(backend.upsert_network(req(&args, "input")?)?),
        "list_servers" => out(backend.servers()?),
        "add_server" => out(backend.add_server(req(&args, "input")?)?),
        "update_server" => out(backend.update_server(&req_str(&args, "serverId")?, req(&args, "input")?)?),
        "remove_server" => out(backend.remove_server(&req_str(&args, "serverId")?)?),
        "list_services" => out(backend.services()?),
        "add_service" => out(backend.add_service(req(&args, "input")?)?),
        "update_service" => out(backend.update_service(&req_str(&args, "serviceId")?, req(&args, "input")?)?),
        "remove_service" => out(backend.remove_service(&req_str(&args, "serviceId")?)?),
        "list_acl_rules" => out(backend.acl_rules()?),
        "upsert_acl_rule" => {
            let id = args.get("ruleId").and_then(Value::as_str).map(str::to_string);
            out(backend.upsert_acl_rule(id.as_deref(), req(&args, "input")?)?)
        }
        "remove_acl_rule" => out(backend.remove_acl_rule(&req_str(&args, "ruleId")?)?),
        "preview_acl" => out(backend.preview_acl()?),
        "apply_acl" => out(backend.apply_acl()?),
        "list_members" => out(backend.members()?),
        "upsert_member" => {
            let id = args.get("memberId").and_then(Value::as_str).map(str::to_string);
            out(backend.upsert_member(id.as_deref(), req(&args, "input")?)?)
        }
        "remove_member" => out(backend.remove_member(&req_str(&args, "memberId")?)?),
        "invite_member" => {
            let secret = args
                .get("includeSecret")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            out(backend.invite_member(
                &req_str(&args, "memberId")?,
                &req_str(&args, "instanceId")?,
                secret,
            )?)
        }
        "export_diagnostics" => out(backend.export_diagnostics()?),

        // -- 实例查询 -----------------------------------------------------
        "list_instances" => out(backend.list_instances()?),
        "get_instance" => out(backend.instance(&req_str(&args, "instanceId")?)?),
        "preflight_instance" => out(backend.preflight(&req_str(&args, "instanceId")?)?),
        "instance_dir_path" => out(backend.instance_dir(&req_str(&args, "instanceId")?)?),

        // -- 实例写 -------------------------------------------------------
        "create_instance" => out(backend.create_instance(req(&args, "input")?)?),
        "update_instance" => {
            let id = req_str(&args, "instanceId")?;
            let patch: UpdateInstanceInput = req(&args, "patch")?;
            out(backend.update_instance(&id, patch)?)
        }
        "remove_instance" => {
            backend.remove_instance(&req_str(&args, "instanceId")?)?;
            Ok(Value::Null)
        }
        "start_instance" => out(backend.start_instance(&req_str(&args, "instanceId")?)?),
        "stop_instance" => out(backend.stop_instance(&req_str(&args, "instanceId")?)?),
        "restart_instance" => out(backend.restart_instance(&req_str(&args, "instanceId")?)?),

        // -- 内核 ---------------------------------------------------------
        "list_kernels" => out(backend.list_kernels()?),
        "probe_kernel" => out(backend.probe_kernel(&req_str(&args, "version")?)?),
        "import_kernel" => {
            let input: ImportKernelInput = req(&args, "input")?;
            out(backend.import_kernel(input)?)
        }
        "verify_kernel" => out(backend.verify_kernel(&req_str(&args, "version")?)?),
        "set_default_kernel" => out(backend.set_default_kernel(&req_str(&args, "version")?)?),
        "uninstall_kernel" => out(backend.uninstall_kernel(&req_str(&args, "version")?)?),
        "list_remote_kernels" => out(backend.list_remote_kernels()?),
        "download_kernel" => {
            let input: DownloadKernelInput = req(&args, "input")?;
            out(backend.download_kernel(input, None)?)
        }

        // -- 观测 ---------------------------------------------------------
        "instance_metrics" => out(backend.metrics(&req_str(&args, "instanceId")?)?),
        "instance_topology" => out(backend.topology(&req_str(&args, "instanceId")?)?),
        "instance_node" => out(backend.node(&req_str(&args, "instanceId")?)?),
        "instance_detail" => out(backend.instance_detail(&req_str(&args, "instanceId")?)?),
        "instance_routes" => out(backend.routes(&req_str(&args, "instanceId")?)?),
        "instance_log" => {
            let id = req_str(&args, "instanceId")?;
            let lines = args.get("lines").and_then(Value::as_u64).map(|n| n as usize);
            out(backend.log_tail(&id, lines)?)
        }

        // -- 设置与分享 ---------------------------------------------------
        "get_settings" => out(backend.settings()?),
        "update_settings" => out(backend.update_settings(req(&args, "input")?)?),
        "share_instance" => {
            let id = req_str(&args, "instanceId")?;
            let include_secret = args
                .get("includeSecret")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            out(backend.share_instance(&id, include_secret)?)
        }

        other => Err(IpcError::new(
            UNKNOWN_COMMAND,
            format!("未知命令 `{other}`"),
            "前后端版本不一致，请重新构建前端",
        )),
    }
}

fn out<T: Serialize>(value: T) -> Result<Value, IpcError> {
    serde_json::to_value(value).map_err(|e| IpcError::internal(format!("serialize: {e}")))
}

fn req<T: DeserializeOwned>(args: &Value, key: &str) -> Result<T, IpcError> {
    // 只报键名，绝不 dump args —— create_instance 的 args 里带明文密钥。
    let v = args.get(key).ok_or_else(|| {
        IpcError::bad_input(format!("缺少参数 `{key}`"), "检查调用方入参结构")
            .with_detail(format!("missing key `{key}`"))
    })?;
    serde_json::from_value(v.clone()).map_err(|e| {
        IpcError::bad_input(format!("参数 `{key}` 结构不合法"), "对照 api 定义检查字段名与类型")
            .with_detail(e.to_string())
    })
}

fn req_str(args: &Value, key: &str) -> Result<String, IpcError> {
    let s: String = req(args, key)?;
    if s.trim().is_empty() {
        return Err(IpcError::bad_input(
            format!("参数 `{key}` 不能为空"),
            "检查调用方入参",
        ));
    }
    Ok(s)
}

/// 便于 CLI 打印的统一出口。
pub fn dispatch_str(backend: &Backend, name: &str, args: &str) -> Result<Value, IpcError> {
    let parsed = if args.trim().is_empty() {
        Value::Object(Default::default())
    } else {
        serde_json::from_str(args)
            .map_err(|e| IpcError::bad_input("参数不是合法 JSON", "用 -'{\"k\":\"v\"}' 形式传入").with_detail(e.to_string()))?
    };
    dispatch(backend, name, parsed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backend::Backend;
    use crate::error::code;
    use bin_config::BinPaths;
    use serde_json::json;

    fn backend() -> (Backend, std::path::PathBuf) {
        use std::sync::atomic::{AtomicU32, Ordering};
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!("bintier-disp-{}-{}", std::process::id(), n));
        (Backend::new(BinPaths::with_base(&base)).unwrap(), base)
    }

    /// 名字表与路由表必须完全一致：漏一个就等于前端点不动一个按钮。
    #[test]
    fn every_declared_command_is_routed() {
        let (b, base) = backend();
        for name in COMMANDS {
            let r = dispatch(&b, name, json!({ "instanceId": "nope", "version": "2.6.4" }));
            if let Err(e) = &r {
                assert_ne!(e.code, UNKNOWN_COMMAND, "{name} is declared but not routed");
            }
        }
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn unknown_command_is_rejected_with_b1006() {
        let (b, base) = backend();
        let e = dispatch(&b, "no_such_cmd", json!({})).unwrap_err();
        assert_eq!(e.code, UNKNOWN_COMMAND);
        assert!(e.message.contains("no_such_cmd"));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn missing_argument_is_bad_input_not_panic() {
        let (b, base) = backend();
        let e = dispatch(&b, "get_instance", json!({})).unwrap_err();
        assert_eq!(e.code, code::BAD_INPUT);
        assert!(e.detail.is_some());
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn empty_instance_id_is_rejected() {
        let (b, base) = backend();
        let e = dispatch(&b, "get_instance", json!({ "instanceId": "  " })).unwrap_err();
        assert_eq!(e.code, code::BAD_INPUT);
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn create_then_list_through_dispatch() {
        let (b, base) = backend();
        let created = dispatch(
            &b,
            "create_instance",
            json!({
                "input": {
                    "name": "home-lan",
                    "secret": "s3cret",
                    "ipv4": "10.126.126.10",
                    "peers": ["tcp://public.easytier.cn:11010"]
                }
            }),
        )
        .unwrap();

        let id = created["id"].as_str().unwrap().to_string();
        assert_eq!(created["network_name"], "home-lan");
        assert_eq!(created["has_secret"], true);

        let list = dispatch(&b, "list_instances", json!({})).unwrap();
        assert_eq!(list.as_array().unwrap().len(), 1);

        let one = dispatch(&b, "get_instance", json!({ "instanceId": id })).unwrap();
        assert_eq!(one["id"], id);

        let removed = dispatch(&b, "remove_instance", json!({ "instanceId": id })).unwrap();
        assert!(removed.is_null());

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn update_through_dispatch_returns_new_values() {
        let (b, base) = backend();
        let created = dispatch(
            &b,
            "create_instance",
            json!({ "input": { "name": "a", "secret": "s", "ipv4": "10.1.1.1" } }),
        )
        .unwrap();
        let id = created["id"].as_str().unwrap().to_string();

        let updated = dispatch(
            &b,
            "update_instance",
            json!({ "instanceId": id, "patch": { "name": "b" } }),
        )
        .unwrap();
        assert_eq!(updated["name"], "b");

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn metrics_payload_has_capacity_and_empty_samples() {
        let (b, base) = backend();
        let created = dispatch(
            &b,
            "create_instance",
            json!({ "input": { "name": "a", "secret": "s", "ipv4": "10.1.1.1" } }),
        )
        .unwrap();
        let id = created["id"].as_str().unwrap().to_string();

        let m = dispatch(&b, "instance_metrics", json!({ "instanceId": id })).unwrap();
        assert_eq!(m["capacity"], 300);
        assert_eq!(m["samples"].as_array().unwrap().len(), 0);
        assert_eq!(m["rate"]["tx_bps"], 0);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn detail_payload_wraps_metrics_topology_and_node() {
        let (b, base) = backend();
        let created = dispatch(
            &b,
            "create_instance",
            json!({ "input": { "name": "a", "secret": "s", "ipv4": "10.1.1.1" } }),
        )
        .unwrap();
        let id = created["id"].as_str().unwrap().to_string();

        // 前端按这三个键取值，少一个就是运行时 undefined。
        let d = dispatch(&b, "instance_detail", json!({ "instanceId": id })).unwrap();
        assert_eq!(d["metrics"]["capacity"], 300);
        assert_eq!(d["metrics"]["samples"].as_array().unwrap().len(), 0);
        assert_eq!(d["topology"]["id"], id);
        assert_eq!(d["topology"]["peers"].as_array().unwrap().len(), 0);
        assert!(d["node"].is_null(), "未运行没有本机节点");

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn start_without_kernel_returns_e1001_over_the_wire() {
        let (b, base) = backend();
        let created = dispatch(
            &b,
            "create_instance",
            json!({ "input": { "name": "a", "secret": "s", "ipv4": "10.1.1.1" } }),
        )
        .unwrap();
        let id = created["id"].as_str().unwrap().to_string();

        let e = dispatch(&b, "start_instance", json!({ "instanceId": id })).unwrap_err();
        assert_eq!(e.code, "E1001");

        let v = serde_json::to_value(&e).unwrap();
        assert_eq!(v["code"], "E1001");
        assert!(v["hint"].as_str().unwrap().contains("内核"));

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn listener_defaults_exposes_ports_without_frontend_hardcoding() {
        let (b, base) = backend();
        let v = dispatch(&b, "listener_defaults", json!({})).unwrap();

        // 端口不能写死断言：默认值会顺延到第一个空闲端口（多开实例时 11010 常被占）。
        // 真正要保证的是「前端不用自己编端口」这件事，以及这几个不变量。
        let tcp = v["tcp"].as_u64().expect("tcp 必须是数字");
        assert!(tcp >= 11010, "只能在默认端口之后顺延：{tcp}");
        assert_eq!(v["udp"].as_u64(), Some(tcp), "tcp/udp 用同一个端口号");
        assert_eq!(v["wg"].as_u64(), Some(0), "wg 默认关闭");
        assert_eq!(v["ws"], json!(false));

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn dispatch_str_accepts_empty_and_json() {
        let (b, base) = backend();
        let v = dispatch_str(&b, "system_info", "").unwrap();
        assert_eq!(v["default_kernel_version"], "2.6.4");

        let e = dispatch_str(&b, "get_instance", "{oops}").unwrap_err();
        assert_eq!(e.code, code::BAD_INPUT);

        let _ = std::fs::remove_dir_all(base);
    }
}
