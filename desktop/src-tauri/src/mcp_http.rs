use http_body_util::{BodyExt, Full, Limited};
use hyper::{
    body::{Bytes, Incoming},
    server::conn::http1,
    service::service_fn,
    Method, Request, Response, StatusCode,
};
use hyper_util::rt::TokioIo;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    convert::Infallible,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, State};
use tokio::{
    net::TcpListener,
    sync::oneshot,
    task::{JoinHandle, JoinSet},
    time::timeout,
};
use uuid::Uuid;

type Reply = Response<Full<Bytes>>;
type Pending = Arc<Mutex<HashMap<String, oneshot::Sender<McpReply>>>>;

#[derive(Deserialize)]
pub struct McpReply {
    status: u16,
    body: String,
}

type WritePath = Arc<Mutex<Option<String>>>;

struct Listener {
    write_path: WritePath,
    url: String,
    task: JoinHandle<()>,
}

#[derive(Default)]
pub struct McpHttp {
    listener: tokio::sync::Mutex<Option<Listener>>,
    pending: Pending,
}

#[tauri::command]
pub async fn mcp_http_url(state: State<'_, McpHttp>) -> Result<Option<String>, String> {
    Ok(state
        .listener
        .lock()
        .await
        .as_ref()
        .filter(|l| !l.task.is_finished())
        .map(|l| l.url.clone()))
}

// A writable URL is a separate, revocable capability, never saved to disk.
#[tauri::command]
pub async fn mcp_write_url(
    state: State<'_, McpHttp>,
    enabled: Option<bool>,
) -> Result<Option<String>, String> {
    let current = state.listener.lock().await;
    let Some(listener) = current.as_ref().filter(|l| !l.task.is_finished()) else {
        return Ok(None);
    };
    let mut path = listener.write_path.lock().unwrap();
    if let Some(on) = enabled {
        *path = on.then(|| format!("/mcp/{}", Uuid::new_v4()));
    }
    let host = listener.url.split("/mcp/").next().unwrap();
    Ok(path.as_ref().map(|p| format!("{host}{p}")))
}

// Keep the capability local to this database directory, outside synced preferences.
fn endpoint_key(root: &std::path::Path) -> std::io::Result<Uuid> {
    use std::io::Write;
    let file = root.join("mcp-http.key");
    let mut options = std::fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    match options.open(&file) {
        Ok(mut f) => {
            let id = Uuid::new_v4();
            f.write_all(id.as_bytes())?;
            Ok(id)
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            Uuid::from_slice(&std::fs::read(file)?).map_err(std::io::Error::other)
        }
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub(super) async fn set_mcp_http(
    app: AppHandle,
    state: State<'_, McpHttp>,
    port: Option<u16>,
    store: State<'_, super::Store>,
) -> Result<(), String> {
    let mut current = state.listener.lock().await;
    let next = if let Some(port) = port {
        if port == 0 {
            return Err("端口范围为 1–65535".into());
        }

        let socket = TcpListener::bind(("127.0.0.1", port))
            .await
            .map_err(|e| match e.kind() {
                std::io::ErrorKind::AddrInUse => format!("端口 {port} 已被占用，请换一个端口"),
                std::io::ErrorKind::PermissionDenied => {
                    format!("无权使用端口 {port}，请换一个端口")
                }
                _ => format!("无法启动本地服务：{e}"),
            })?;
        let key = endpoint_key(&store.root).map_err(|_| "无法读取或保存本地 MCP 接口密钥")?;
        let pending = state.pending.clone();
        let write_path = WritePath::default();
        let task = tokio::spawn(serve(
            socket,
            write_path.clone(),
            format!("/mcp/{key}"),
            pending,
            move |payload| app.emit_to("main", "mcp-http-request", payload).is_ok(),
        ));
        Some(Listener {
            write_path,
            url: format!("http://127.0.0.1:{port}/mcp/{key}"),
            task,
        })
    } else {
        None
    };
    if let Some(old) = std::mem::replace(&mut *current, next) {
        old.task.abort();
        let _ = old.task.await;
    }
    Ok(())
}

#[tauri::command]
pub fn mcp_http_reply(state: State<'_, McpHttp>, id: String, reply: McpReply) {
    if let Some(tx) = state.pending.lock().unwrap().remove(&id) {
        let _ = tx.send(reply);
    }
}

// Dropping the listener also cancels accepted connections and outstanding replies.
async fn serve(
    socket: TcpListener,
    write_path: WritePath,
    path: String,
    pending: Pending,
    dispatch: impl Fn(Value) -> bool + Clone + Send + Sync + 'static,
) {
    let host = socket.local_addr().unwrap().to_string();
    let mut clients = JoinSet::new();
    loop {
        tokio::select! {
            Some(_) = clients.join_next(), if !clients.is_empty() => (),
            result = socket.accept(), if clients.len() < 16 => {
                let Ok((stream, _)) = result else {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    continue;
                };
                let (host, path, pending, dispatch) = (host.clone(), path.clone(), pending.clone(), dispatch.clone());
                let write_path = write_path.clone();
                clients.spawn(async move {
                    let service = service_fn(|req| async {
                        Ok::<_, Infallible>(handle(req, &host, &path, &write_path, &pending, &dispatch).await)
                    });
                    let conn = http1::Builder::new().keep_alive(false).serve_connection(TokioIo::new(stream), service);
                    let _ = timeout(Duration::from_secs(45), conn).await;
                });
            }
        }
    }
}

struct RequestGuard<'a>(&'a Pending, String);
impl Drop for RequestGuard<'_> {
    fn drop(&mut self) {
        self.0.lock().unwrap().remove(&self.1);
    }
}

fn empty(status: u16) -> Reply {
    Response::builder()
        .status(status)
        .body(Full::default())
        .unwrap()
}

async fn handle(
    req: Request<Incoming>,
    host: &str,
    path: &str,
    write_path: &WritePath,
    pending: &Pending,
    dispatch: &impl Fn(Value) -> bool,
) -> Reply {
    let headers = req.headers();
    if !headers
        .get_all("host")
        .iter()
        .map(|v| v.as_bytes())
        .eq([host.as_bytes()])
        || headers
            .get_all("origin")
            .iter()
            .any(|o| o.as_bytes() != format!("http://{host}").as_bytes())
    {
        return empty(403);
    }
    let requested = req.uri().path().to_owned();
    // Never forward the bearer secret, and never treat a client path as a legacy URL.
    let client_hash = requested
        .strip_prefix("/mcp/client/")
        .filter(|s| s.len() == 36 && Uuid::parse_str(s).is_ok())
        .map(|s| format!("{:x}", Sha256::digest(s.as_bytes())));
    let writable = requested != path && client_hash.is_none();
    if writable && write_path.lock().unwrap().as_deref() != Some(&requested) {
        return empty(404);
    }
    if req.method() != Method::POST {
        let mut reply = empty(405);
        reply.headers_mut().insert("allow", "POST".parse().unwrap());
        return reply;
    }
    let mut forwarded = HashMap::new();
    for name in [
        "accept",
        "content-type",
        "mcp-protocol-version",
        "mcp-session-id",
    ] {
        if let Some(value) = headers.get(name).and_then(|v| v.to_str().ok()) {
            forwarded.insert(name, value.to_owned());
        }
    }
    let Ok(data) = Limited::new(req.into_body(), 1024 * 1024).collect().await else {
        return empty(413);
    };
    let Ok(body) = String::from_utf8(data.to_bytes().to_vec()) else {
        return empty(400);
    };
    let id = Uuid::new_v4().to_string();
    let (tx, rx) = oneshot::channel();
    pending.lock().unwrap().insert(id.clone(), tx);
    let _guard = RequestGuard(pending, id.clone());
    if writable && write_path.lock().unwrap().as_deref() != Some(&requested) {
        return empty(404);
    }
    if !dispatch(
        json!({"id": id, "clientHash": client_hash, "writable": writable, "headers": forwarded, "body": body}),
    ) {
        return empty(503);
    }
    match timeout(Duration::from_secs(30), rx).await {
        Ok(Ok(reply)) => Response::builder()
            .status(StatusCode::from_u16(reply.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR))
            .header("content-type", "application/json")
            .header("cache-control", "no-store")
            .body(Full::new(Bytes::from(reply.body)))
            .unwrap(),
        _ => empty(504),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn loopback_checks_origin_host_key_method_and_limits() {
        let socket = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let addr = socket.local_addr().unwrap();
        let pending = Pending::default();
        let replies = pending.clone();
        let write_path = WritePath::default();
        let task = tokio::spawn(serve(
            socket,
            write_path.clone(),
            "/mcp/test".into(),
            pending.clone(),
            move |msg| {
                let id = msg["id"].as_str().unwrap();
                assert_eq!(msg["writable"], msg["body"] == "write");
                if msg["body"] == "client" {
                    assert_eq!(msg["clientHash"].as_str().unwrap().len(), 64);
                } else {
                    assert!(msg["clientHash"].is_null());
                }
                let tx = replies.lock().unwrap().remove(id).unwrap();
                tx.send(McpReply {
                    status: 200,
                    body: "ok".into(),
                })
                .is_ok()
            },
        ));
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let url = format!("http://{addr}/mcp/test");
        for (request, status) in [
            (
                client
                    .post(format!("http://{addr}/mcp/client/{}", Uuid::new_v4()))
                    .body("client"),
                200,
            ),
            (
                client.post(format!("http://{addr}/mcp/client/invalid")),
                404,
            ),
            (client.get(&url), 405),
            (client.post(format!("{url}x")), 404),
            (
                client
                    .post(&url)
                    .header("Origin", "https://example.invalid"),
                403,
            ),
            (client.post(&url).header("Host", "example.invalid"), 403),
            (client.post(&url).body(vec![0u8; 1024 * 1024 + 1]), 413),
            (client.post(&url).body("{}"), 200),
        ] {
            assert_eq!(request.send().await.unwrap().status(), status);
        }
        let write_url = format!("http://{addr}/mcp/write");
        *write_path.lock().unwrap() = Some("/mcp/write".into());
        assert_eq!(
            client
                .post(&write_url)
                .body("write")
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        assert_eq!(
            client.post(&url).body("{}").send().await.unwrap().status(),
            200
        );
        *write_path.lock().unwrap() = None;
        assert_eq!(client.post(&write_url).send().await.unwrap().status(), 404);
        assert!(pending.lock().unwrap().is_empty());
        task.abort();
        let _ = task.await;
        TcpListener::bind(addr).await.unwrap();
    }

    #[test]
    fn key_is_stable_in_one_data_directory() {
        let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&root).unwrap();
        let key = endpoint_key(&root).unwrap();
        assert_eq!(key, endpoint_key(&root).unwrap());
        std::fs::remove_file(root.join("mcp-http.key")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
