use super::{err, file_impl, Result, Store};
use reqwest::{Client, Url};
use sha2::{Digest, Sha256};
use std::{path::Path, sync::OnceLock, time::Duration};
use tauri::State;

// Binary IPC avoids expanding the entire TAR into an array of JSON numbers.
#[tauri::command]
pub(crate) async fn read_lakebook(path: String) -> Result<tauri::ipc::Response> {
    let file = Path::new(&path);
    if !file
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("lakebook"))
        || !file.is_file()
        || file.metadata().map_err(err)?.len() > 512 * 1024 * 1024
    {
        return Err("请选择不超过 512 MB 的 .lakebook 文件".into());
    }
    Ok(tauri::ipc::Response::new(std::fs::read(file).map_err(err)?))
}

fn cdn_url(value: &str) -> Result<Url> {
    let url = Url::parse(value).map_err(err)?;
    if url.scheme() != "https"
        || url.host_str() != Some("cdn.nlark.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("不支持该图片地址".into());
    }
    Ok(url)
}

fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [137, 80, 78, 71, 13, 10, 26, 10, ..] => Some("image/png"),
        [255, 216, 255, ..] => Some("image/jpeg"),
        [71, 73, 70, 56, 55 | 57, 97, ..] => Some("image/gif"),
        _ if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") => Some("image/webp"),
        _ => None,
    }
}

#[tauri::command]
pub(crate) async fn lake_image(state: State<'_, Store>, url: String) -> Result<serde_json::Value> {
    static CLIENT: OnceLock<Result<Client>> = OnceLock::new();
    let client = CLIENT
        .get_or_init(|| {
            Client::builder()
                .user_agent(concat!("Yuji/", env!("CARGO_PKG_VERSION")))
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(30))
                .build()
                .map_err(err)
        })
        .as_ref()
        .map_err(err)?;
    let mut response = client
        .get(cdn_url(&url)?)
        .send()
        .await
        .map_err(|e| err(e.without_url()))?;
    if response.status() != 200 {
        return Err(format!("图片不可访问 {}", response.status()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(err)? {
        if bytes.len() + chunk.len() > 64 * 1024 * 1024 {
            return Err("单张图片超过 64 MB".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let mime = image_mime(&bytes).ok_or("不支持的图片格式")?;
    let hash = format!("{:x}", Sha256::digest(&bytes));
    let size = bytes.len();
    file_impl(
        &state,
        "write".into(),
        format!("assets/{hash}"),
        Some(bytes),
    )?;
    Ok(serde_json::json!({ "hash":hash, "size":size, "mime":mime }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_anonymous_cdn_images() {
        assert!(cdn_url("https://cdn.nlark.com/a.png?x-oss-process=image").is_ok());
        for bad in [
            "https://cdn.nlark.com.other.org",
            "https://a@cdn.nlark.com",
            "http://cdn.nlark.com",
            "https://cdn.nlark.com:8000",
        ] {
            assert!(cdn_url(bad).is_err());
        }
        assert_eq!(image_mime(b"<html>login"), None);
        assert_eq!(image_mime(b"RIFFxxxxWEBP"), Some("image/webp"));
    }
}
