mod access;
mod bookmark;
mod export_zip;
mod attachments;
mod lakebook;
mod mcp_http;
mod storage;
use rusqlite::{
    types::{Value as SqlValue, ValueRef},
    Connection,
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{Emitter, Manager, State};
struct Store {
    allow_exit: AtomicBool,
    root: PathBuf,
    data_dir: std::sync::RwLock<PathBuf>,
    db: Mutex<HashMap<String, Connection>>,
    requests: Mutex<HashMap<String, tokio::sync::oneshot::Sender<()>>>,
}
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn safe(root: &PathBuf, path: &str) -> Result<PathBuf> {
    if path.split('/').any(|s| s == ".." || s.is_empty())
        || path.starts_with('/')
        || path.contains('\\')
    {
        return Err("无效文件路径".into());
    }
    Ok(root.join(path))
}
#[tauri::command]
fn db(
    state: State<Store>,
    action: String,
    sql: Option<String>,
    params: Option<Vec<Value>>,
    handle: Option<String>,
) -> Result<Value> {
    db_impl(&state, action, sql, params, handle)
}
fn db_impl(
    state: &Store,
    action: String,
    sql: Option<String>,
    params: Option<Vec<Value>>,
    handle: Option<String>,
) -> Result<Value> {
    let data_dir = state.data_dir.read().map_err(err)?;
    let mut databases = state.db.lock().map_err(err)?;
    let key = handle.unwrap_or("main".into());
    if action == "open" {
        let id = uuid::Uuid::new_v4().to_string();
        let path = safe(&data_dir, sql.as_deref().ok_or("缺少路径")?)?;
        let c = Connection::open(path).map_err(err)?;
        c.execute_batch("PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;")
            .map_err(err)?;
        databases.insert(id.clone(), c);
        return Ok(json!(id));
    }
    if action == "close" && key != "main" {
        databases.remove(&key);
        return Ok(Value::Null);
    }
    // Local MCP grants and audit events stay outside snapshots and storage migration.
    // Each access is a standalone statement, never a transaction on the note connection.
    let mut local;
    let conn = if key == "mcp-local" {
        let path = state.root.join("mcp-access.db");
        #[cfg(unix)]
        if !path.exists() {
            use std::os::unix::fs::OpenOptionsExt;
            std::fs::OpenOptions::new().write(true).create(true).truncate(false)
                .mode(0o600).open(&path).map_err(err)?;
        }
        local = Connection::open(path).map_err(err)?;
        local.busy_timeout(std::time::Duration::from_secs(3)).map_err(err)?;
        &mut local
    } else {
        databases.get_mut(&key).ok_or("数据库已关闭")?
    };
    if action == "snapshot" {
        let data = conn.serialize("main").map_err(err)?;
        return Ok(json!(data.to_vec()));
    }
    let sql = sql.unwrap_or_default();
    if action == "exec" {
        conn.execute_batch(&sql).map_err(err)?;
        return Ok(Value::Null);
    }
    let values: Vec<SqlValue> = params
        .unwrap_or_default()
        .into_iter()
        .map(|v| match v {
            Value::Null => SqlValue::Null,
            Value::Bool(b) => SqlValue::Integer(b as i64),
            Value::Number(n) => {
                if let Some(i) = n.as_i64() {
                    SqlValue::Integer(i)
                } else {
                    SqlValue::Real(n.as_f64().unwrap_or(0.))
                }
            }
            Value::String(s) => SqlValue::Text(s),
            Value::Array(a) => {
                SqlValue::Blob(a.iter().map(|v| v.as_u64().unwrap_or(0) as u8).collect())
            }
            _ => SqlValue::Text(v.to_string()),
        })
        .collect();
    if action == "run" {
        let changes = conn
            .execute(&sql, rusqlite::params_from_iter(values))
            .map_err(err)?;
        return Ok(json!({"changes":changes,"lastInsertRowId":conn.last_insert_rowid()}));
    }
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let rows = stmt
        .query_map(rusqlite::params_from_iter(values), |row| {
            let mut obj = serde_json::Map::new();
            for (i, name) in names.iter().enumerate() {
                let value = match row.get_ref(i)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(v) => json!(v),
                    ValueRef::Real(v) => json!(v),
                    ValueRef::Text(v) => json!(String::from_utf8_lossy(v)),
                    ValueRef::Blob(v) => json!(v),
                };
                obj.insert(name.clone(), value);
            }
            Ok(Value::Object(obj))
        })
        .map_err(err)?
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(err)?;
    Ok(json!(rows))
}
#[tauri::command]
fn file(
    state: State<Store>,
    action: String,
    path: String,
    bytes: Option<Vec<u8>>,
) -> Result<Value> {
    file_impl(&state, action, path, bytes)
}
fn file_impl(state: &Store, action: String, path: String, bytes: Option<Vec<u8>>) -> Result<Value> {
    let data_dir = state.data_dir.read().map_err(err)?;
    let p = safe(&data_dir, &path)?;
    match action.as_str() {
        "read" => {
            if p.exists() {
                Ok(json!(std::fs::read(p).map_err(err)?))
            } else {
                Ok(Value::Null)
            }
        }
        "path" => Ok(json!(p)),
        "write" => {
            if let Some(parent) = p.parent() {
                std::fs::create_dir_all(parent).map_err(err)?;
            }
            let temp = p.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
            std::fs::write(&temp, bytes.ok_or("缺少内容")?).map_err(err)?;
            if let Err(e) = std::fs::rename(&temp, &p) {
                let _ = std::fs::remove_file(temp);
                return Err(err(e));
            }
            Ok(Value::Null)
        }
        "remove" => {
            if p.exists() {
                std::fs::remove_file(p).map_err(err)?;
            }
            Ok(Value::Null)
        }
        _ => Err("未知文件操作".into()),
    }
}
#[tauri::command]
fn external_file(action: String, path: String, bytes: Option<Vec<u8>>) -> Result<Value> {
    match action.as_str() {
        "read" => {
            let p = PathBuf::from(path);
            if std::fs::metadata(&p).map_err(err)?.len() > 512 * 1024 * 1024 {
                return Err("文件超过 512MB 限制".into());
            }
            Ok(json!(std::fs::read(p).map_err(err)?))
        }
        "write" => {
            let p = PathBuf::from(path);
            let temp = p.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
            std::fs::write(&temp, bytes.ok_or("缺少内容")?).map_err(err)?;
            std::fs::rename(temp, p).map_err(err)?;
            Ok(Value::Null)
        }
        _ => Err("未知文件操作".into()),
    }
}
#[tauri::command]
fn secret(action: String, key: String, value: Option<String>) -> Result<Option<String>> {
    let entry = keyring::Entry::new("com.yumo.notes.desktop", &key).map_err(err)?;
    match action.as_str() {
        "get" => match entry.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(err(e)),
        },
        "set" => {
            entry.set_password(&value.ok_or("缺少凭据")?).map_err(err)?;
            Ok(None)
        }
        "remove" => match entry.delete_credential() {
            Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(err(e)),
        },
        _ => Err("未知凭据操作".into()),
    }
}
#[tauri::command]
fn cancel_http(state: State<Store>, id: String) {
    if let Ok(mut requests) = state.requests.lock() {
        if let Some(sender) = requests.remove(&id) {
            let _ = sender.send(());
        }
    }
}
#[derive(serde::Deserialize)]
struct HttpMeta {
    id: String,
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: bool,
}

// JSON header, NUL separator, then unmodified binary bytes.
fn http_payload(raw: &[u8]) -> Result<(HttpMeta, Option<Vec<u8>>)> {
    let end = raw.iter().position(|&b| b == 0).ok_or("缺少请求头")?;
    let meta: HttpMeta = serde_json::from_slice(&raw[..end]).map_err(err)?;
    let data = meta.body.then(|| raw[end + 1..].to_vec());
    Ok((meta, data))
}

#[tauri::command]
async fn http(
    state: State<'_, Store>,
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response> {
    let tauri::ipc::InvokeBody::Raw(raw) = request.body() else {
        return Err("请求格式无效，请刷新应用".into());
    };
    let (meta, body) = http_payload(raw)?;
    http_impl(&state, meta.id, meta.url, meta.method, meta.headers, body)
        .await
        .map(tauri::ipc::Response::new)
}

fn http_client() -> Result<&'static reqwest::Client> {
    static CLIENT: std::sync::OnceLock<Result<reqwest::Client>> = std::sync::OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .pool_max_idle_per_host(6)
                .timeout(std::time::Duration::from_secs(90))
                .build()
                .map_err(err)
        })
        .as_ref()
        .map_err(Clone::clone)
}
async fn http_impl(
    state: &Store,
    id: String,
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<Vec<u8>>,
) -> Result<Vec<u8>> {
    let parsed = reqwest::Url::parse(&url).map_err(err)?;
    if !["http", "https"].contains(&parsed.scheme())
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("同步地址无效".into());
    }
    let client = http_client()?;
    let mut req = client.request(method.parse().map_err(err)?, parsed);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    if let Some(bytes) = body {
        req = req.body(bytes);
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    state.requests.lock().map_err(err)?.insert(id.clone(), tx);
    let result = tokio::select! {
        _ = rx => Err("请求已取消".into()),
        result = async {
            const LIMIT: usize = 512 * 1024 * 1024;
            let mut response = req.send().await.map_err(err)?;
            if response.content_length().is_some_and(|size| size > LIMIT as u64) {
                return Err("远端文件过大".into());
            }
            let headers: HashMap<String, String> = response.headers().iter()
                .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("").to_string())).collect();
            let mut packet = serde_json::to_vec(&json!({
                "status": response.status().as_u16(), "headers": headers
            })).map_err(err)?;
            packet.push(0);
            let start = packet.len();
            while let Some(chunk) = response.chunk().await.map_err(err)? {
                if packet.len() - start + chunk.len() > LIMIT {
                    return Err("远端文件过大".into());
                }
                packet.extend_from_slice(&chunk);
            }
            Ok(packet)
        } => result
    };
    state.requests.lock().map_err(err)?.remove(&id);
    result
}
#[tauri::command]
fn print_document(window: tauri::WebviewWindow) -> Result<()> {
    window.print().map_err(err)
}
#[tauri::command]
fn finish_exit(app: tauri::AppHandle, state: State<Store>) {
    state.allow_exit.store(true, Ordering::SeqCst);
    app.exit(0);
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let window_state = tauri_plugin_window_state::Builder::default();
    // Closing the macOS window is temporary, even if the app quits while hidden.
    #[cfg(target_os = "macos")]
    let window_state = window_state.with_state_flags(
        tauri_plugin_window_state::StateFlags::all() - tauri_plugin_window_state::StateFlags::VISIBLE,
    );
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(window_state.build())
        .setup(|app| {
            let root = std::env::var_os("YUMO_DATA_DIR")
                .map(PathBuf::from)
                .unwrap_or(app.path().app_data_dir()?);
            std::fs::create_dir_all(&root)?;
            let root = root.canonicalize()?;
            let opened = (|| -> Result<_> {
                let path = storage::resolve(&root)?;
                let assets = path.join("assets");
                if path == root {
                    std::fs::create_dir_all(&assets).map_err(err)?;
                }
                let conn = storage::connect(&path, path == root)?;
                app.asset_protocol_scope()
                    .allow_directory(&assets, true)
                    .map_err(err)?;
                Ok((path, conn))
            })();
            let (data_dir, conn) = match opened {
                Ok(result) => result,
                Err(message) => {
                    use tauri_plugin_dialog::DialogExt;
                    app.dialog()
                        .message(message)
                        .title("无法打开本地数据")
                        .show(|_| std::process::exit(1));
                    return Ok(());
                }
            };
            app.manage(access::Access::new(&root));
            app.manage(Store {
                allow_exit: AtomicBool::new(false),
                root,
                data_dir: std::sync::RwLock::new(data_dir),
                db: Mutex::new(HashMap::from([("main".into(), conn)])),
                requests: Mutex::new(HashMap::new()),
            });
            Ok(())
        })
        .manage(export_zip::ExportZip::default())
        .manage(mcp_http::McpHttp::default())
        .invoke_handler({
            let dispatch: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
                access::access_status, access::unlock_app, access::change_access, access::ai_credential,
                bookmark::bookmark_html,
                bookmark::render_bookmark,
                mcp_http::mcp_http_url,
                mcp_http::mcp_write_url,
                mcp_http::set_mcp_http,
                mcp_http::mcp_http_reply,
                storage::storage_location,
                storage::migrate_storage,
                db,
                file,
                external_file,
                attachments::import_attachment,
                export_zip::begin_zip,
                export_zip::append_zip,
                export_zip::finish_zip,
                attachments::read_asset,
                attachments::write_binary,
                attachments::read_backup,
                attachments::save_attachment,
                lakebook::read_lakebook,
                lakebook::lake_image,
                secret,
                http,
                cancel_http,
                print_document,
                finish_exit
            ];
            move |request| {
                if !matches!(request.message.command(), "access_status" | "unlock_app" | "finish_exit")
                    && request.message.webview_ref().state::<access::Access>().locked() {
                    request.resolver.reject("请先解锁浮光笔记");
                    return true;
                }
                dispatch(request)
            }
        })
        .build(tauri::generate_context!())
        .expect("无法启动浮光笔记")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows: false, .. } = &event {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if app
                    .try_state::<Store>()
                    .is_some_and(|store| !store.allow_exit.load(Ordering::SeqCst))
                {
                    api.prevent_exit();
                    let _ = app.emit("yumo-exit-requested", ());
                }
            }
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    pub(super) fn store() -> Store {
        let root = std::env::temp_dir().join(format!("yumo-native-{}", uuid::Uuid::new_v4()));
        Store {
            allow_exit: AtomicBool::new(false),
            data_dir: std::sync::RwLock::new(root.clone()),
            root,
            db: Mutex::new(HashMap::from([(
                "main".into(),
                Connection::open_in_memory().unwrap(),
            )])),
            requests: Mutex::new(HashMap::new()),
        }
    }
    fn call(s: &Store, a: &str, sql: &str, p: Vec<Value>) -> Result<Value> {
        db_impl(s, a.into(), Some(sql.into()), Some(p), None)
    }
    #[test]
    fn transaction_rollback_and_snapshot() {
        let s = store();
        call(
            &s,
            "exec",
            "CREATE TABLE test(id INTEGER PRIMARY KEY,body TEXT);BEGIN IMMEDIATE;",
            vec![],
        )
        .unwrap();
        call(
            &s,
            "run",
            "INSERT INTO test VALUES(?,?)",
            vec![json!(1), json!("中文内容")],
        )
        .unwrap();
        assert!(call(
            &s,
            "run",
            "INSERT INTO test VALUES(?,?)",
            vec![json!(1), json!("冲突")]
        )
        .is_err());
        call(&s, "exec", "ROLLBACK", vec![]).unwrap();
        assert_eq!(
            call(&s, "query", "SELECT * FROM test", vec![]).unwrap(),
            json!([])
        );
        call(
            &s,
            "run",
            "INSERT INTO test VALUES(?,?)",
            vec![json!(2), json!("持久化")],
        )
        .unwrap();
        let bytes = call(&s, "snapshot", "", vec![]).unwrap();
        let bytes: Vec<u8> = serde_json::from_value(bytes).unwrap();
        assert_eq!(&bytes[..16], b"SQLite format 3\0");
        std::fs::create_dir_all(&s.root).unwrap();
        let path = s.root.join("snapshot.db");
        std::fs::write(&path, bytes).unwrap();
        assert_eq!(
            Connection::open(path)
                .unwrap()
                .query_row("SELECT body FROM test", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "持久化"
        );
        std::fs::remove_dir_all(s.root).unwrap();
    }
    #[test]
    fn atomic_files_and_traversal() {
        let s = store();
        assert!(safe(&s.root, "../outside").is_err());
        assert!(safe(&s.root, "/outside").is_err());
        assert!(safe(&s.root, "assets/../../outside").is_err());
        for content in [vec![0, 255, 1, 128], vec![4, 5]] {
            file_impl(
                &s,
                "write".into(),
                "assets/test".into(),
                Some(content.clone()),
            )
            .unwrap();
            assert_eq!(
                file_impl(&s, "read".into(), "assets/test".into(), None).unwrap(),
                json!(content)
            );
        }
        assert_eq!(std::fs::read_dir(s.root.join("assets")).unwrap().count(), 1);
        std::fs::remove_dir_all(s.root).unwrap();
    }
    #[tokio::test]
    async fn http_preserves_bytes_conditions_and_redirect() {
        let mut packet = br#"{"id":"a","url":"https://example.invalid","method":"PUT","headers":{},"body":true}"#.to_vec();
        packet.extend([0, 0, 255, 128, 13]);
        assert_eq!(http_payload(&packet).unwrap().1.unwrap(), [0, 255, 128, 13]);
        assert!(http_payload(b"invalid").is_err());
        use std::io::{Read, Write};
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let worker = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut raw = Vec::new();
            loop {
                let mut b = [0u8; 1024];
                let n = socket.read(&mut b).unwrap();
                raw.extend_from_slice(&b[..n]);
                if let Some(end) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                    if raw.len() >= end + 4 + 4 {
                        break;
                    }
                }
            }
            let end = raw.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
            assert_eq!(&raw[end + 4..], &[0, 255, 128, 13]);
            assert!(String::from_utf8_lossy(&raw[..end])
                .to_lowercase()
                .contains("if-match: \"revision-1\""));
            socket.write_all(b"HTTP/1.1 307 Temporary Redirect\r\nLocation: http://127.0.0.1:1/forbidden\r\nContent-Length: 4\r\nConnection: close\r\n\r\n").unwrap();
            socket.write_all(&[1, 0, 255, 128]).unwrap();
        });
        let s = store();
        let response = http_impl(
            &s,
            "test".into(),
            format!("http://{addr}/test"),
            "PUT".into(),
            HashMap::from([("If-Match".into(), "\"revision-1\"".into())]),
            Some(vec![0, 255, 128, 13]),
        )
        .await
        .unwrap();
        let end = response.iter().position(|&b| b == 0).unwrap();
        let meta: Value = serde_json::from_slice(&response[..end]).unwrap();
        assert_eq!(meta["status"], 307);
        assert_eq!(&response[end + 1..], &[1, 0, 255, 128]);
        assert!(std::ptr::eq(http_client().unwrap(), http_client().unwrap()));
        assert!(s.requests.lock().unwrap().is_empty());
        worker.join().unwrap();
    }
}
