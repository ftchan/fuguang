use reqwest::{Client, Url};
use std::{net::IpAddr, time::Duration};

fn public_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            !v.is_private()
                && !v.is_loopback()
                && !v.is_link_local()
                && !v.is_documentation()
                && !matches!(
                    v.octets(),
                    [0 | 224..=255, ..]
                        | [100, 64..=127, ..]
                        | [192, 0, 0, _]
                        | [192, 88, 99, _]
                        | [198, 18..=19, ..]
                )
        }
        IpAddr::V6(v) => {
            matches!(v.segments()[0], 0x2000..=0x3fff)
                && !matches!(
                    v.segments(),
                    [0x2001, 0..=0x1ff | 0xdb8, ..] | [0x2002 | 0x3fff, ..]
                )
        }
    }
}

#[tauri::command]
pub(crate) async fn bookmark_html(url: String) -> Result<String, String> {
    // Resolve again on transient failures, never on an HTTP denial or an invalid target.
    async fn attempt(url: &str) -> Result<String, String> {
        tokio::time::timeout(Duration::from_secs(10), fetch(url))
            .await
            .unwrap_or_else(|_| Err(TIMEOUT.into()))
    }
    let first = attempt(&url).await;
    if let Err(error) = &first {
        if matches!(error.as_str(), CONNECT | TIMEOUT | READ | DNS) {
            tokio::time::sleep(Duration::from_millis(300)).await;
            return attempt(&url).await;
        }
    }
    first
}

const CONNECT: &str = "无法访问网页";
const TIMEOUT: &str = "解析网页超时";
const READ: &str = "读取网页失败";
const DNS: &str = "无法解析域名";

async fn request(url: &Url) -> Result<reqwest::Response, String> {
    let invalid = "仅支持公开的 HTTP 或 HTTPS 网页";
    let host = url
        .domain()
        .filter(|h| h.contains('.') && !h.ends_with('.'))
        .ok_or(invalid)?;
    if !matches!(url.scheme(), "http" | "https")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(invalid.into());
    }
    // Pin the checked addresses so a second lookup cannot change the destination.
    let addresses: Vec<_> =
        tokio::net::lookup_host((host, url.port_or_known_default().ok_or(invalid)?))
            .await
            .map_err(|_| DNS)?
            .filter(|addr| public_address(addr.ip()))
            .collect();
    if addresses.is_empty() {
        return Err(invalid.into());
    }
    Client::builder()
        .user_agent(concat!(
            "Yuji/",
            env!("CARGO_PKG_VERSION"),
            " (Link Preview)"
        ))
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .resolve_to_addrs(host, &addresses)
        .build()
        .map_err(|_| "无法初始化请求")?
        .get(url.clone())
        .header("Accept", "text/html,application/xhtml+xml")
        .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.6")
        .send()
        .await
        .map_err(|_| CONNECT.to_owned())
}

async fn fetch(value: &str) -> Result<String, String> {
    let mut url = Url::parse(value).map_err(|_| "网页链接无效")?;
    let mut response = request(&url).await?;
    // Every hop gets its own public DNS check and pinned client.
    for _ in 0..3 {
        if !matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            break;
        }
        url = response
            .headers()
            .get("location")
            .and_then(|s| s.to_str().ok())
            .and_then(|s| url.join(s).ok())
            .filter(|next| next.scheme() == "https")
            .ok_or("仅支持跳转到 HTTPS 网页")?;
        response = request(&url).await?;
    }
    if response.status() != 200 {
        return Err(format!("网页不可访问（{}）", response.status().as_u16()));
    }
    if !response
        .headers()
        .get("content-type")
        .and_then(|s| s.to_str().ok())
        .is_some_and(|s| {
            let mime = s.split(';').next().unwrap_or("").trim();
            mime.eq_ignore_ascii_case("text/html")
                || mime.eq_ignore_ascii_case("application/xhtml+xml")
        })
    {
        return Err("该链接不是 HTML 网页".into());
    }
    let mut bytes = vec![];
    while let Some(chunk) = response.chunk().await.map_err(|_| READ)? {
        if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
            return Err("网页超过 2 MB".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| "不支持该网页编码".into())
}

#[test]
fn public_web_only() {
    for ip in [
        "127.0.0.1",
        "10.1.2.3",
        "169.254.169.254",
        "100.64.0.1",
        "::1",
        "::ffff:127.0.0.1",
        "fd00::1",
        "fe80::1",
    ] {
        assert!(!public_address(ip.parse().unwrap()));
    }
    for ip in ["1.1.1.1", "2606:4700:4700::1111"] {
        assert!(public_address(ip.parse().unwrap()));
    }
}

#[tokio::test]
async fn rejects_non_web_and_non_public_targets_before_connecting() {
    for value in [
        "file:///etc/hosts",
        "https://localhost/",
        "http://127.0.0.1/",
        "https://user:secret@example.com/",
        "https://example.com:8888/",
    ] {
        assert!(request(&Url::parse(value).unwrap()).await.is_err());
    }
}

#[tauri::command]
pub(crate) async fn render_bookmark(html: String) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        use std::ffi::{c_char, c_void, CStr};
        use tokio::sync::{oneshot, Semaphore};
        type Reply = oneshot::Sender<Option<String>>;
        static LIMIT: Semaphore = Semaphore::const_new(2);
        extern "C" {
            fn yuji_render_preview(
                bytes: *const u8,
                length: usize,
                context: *mut c_void,
                callback: extern "C" fn(*mut c_void, *const c_char),
            );
        }
        extern "C" fn complete(context: *mut c_void, value: *const c_char) {
            // The native completion and timeout share a single main-thread callback.
            let reply = unsafe { Box::from_raw(context.cast::<Reply>()) };
            let html = (!value.is_null())
                .then(|| unsafe { CStr::from_ptr(value).to_string_lossy().into_owned() });
            let _ = reply.send(html);
        }
        if html.len() > 2 * 1024 * 1024 {
            return None;
        }
        let _permit = LIMIT.acquire().await.ok()?;
        let (tx, rx) = oneshot::channel::<Option<String>>();
        // The Objective-C bridge copies the input before returning.
        unsafe {
            yuji_render_preview(
                html.as_ptr(),
                html.len(),
                Box::into_raw(Box::new(tx)).cast(),
                complete,
            );
        }
        rx.await.ok().flatten()
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = html;
        None
    }
}
