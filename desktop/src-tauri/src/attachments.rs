use super::{err, file_impl, Result, Store};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{Read, Seek, Write},
    path::PathBuf,
    time::Duration,
};
use tauri::State;

// Framing keeps attachment chunks separate from existing inline image assets.
const PART: usize = 1024 * 1024;
const LIMIT: usize = 128 * PART;
const PREFIX: &[u8] = b"YUMO1\0";

fn store_parts(state: &Store, mut input: impl Read) -> Result<Value> {
    let mut parts = Vec::new();
    let mut whole = Sha256::new();
    let mut size = 0;
    loop {
        let mut bytes = Vec::with_capacity(PART + PREFIX.len());
        bytes.extend_from_slice(PREFIX);
        let len = input
            .by_ref()
            .take(PART as u64)
            .read_to_end(&mut bytes)
            .map_err(err)?;
        if len == 0 {
            break;
        }
        size += len;
        if size > LIMIT {
            return Err("单个附件不能超过 128 MB".into());
        }
        whole.update(&bytes[PREFIX.len()..]);
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let relative = format!("assets/{hash}");
        let valid = {
            let root = state.data_dir.read().map_err(err)?;
            std::fs::read(root.join(&relative)).is_ok_and(|old| old == bytes)
        };
        if !valid {
            file_impl(state, "write".into(), relative, Some(bytes))?;
        }
        parts.push(hash);
        if len < PART {
            break;
        }
    }
    Ok(json!({"hash":format!("{:x}",whole.finalize()),"size":size,"parts":parts}))
}

#[tauri::command]
pub async fn import_attachment(
    state: State<'_, Store>,
    path: Option<PathBuf>,
    url: Option<String>,
    size: Option<usize>,
) -> Result<Value> {
    if let Some(path) = path {
        let file = File::open(path).map_err(err)?;
        let meta = file.metadata().map_err(err)?;
        if !meta.is_file() || meta.len() > LIMIT as u64 {
            return Err("请选择不超过 128 MB 的文件".into());
        }
        return store_parts(&state, file);
    }
    let url = reqwest::Url::parse(&url.ok_or("缺少来源")?).map_err(|_| "附件地址无效")?;
    if url.scheme() != "https"
        || !matches!(
            url.host_str(),
            Some("cdn.nlark.com" | "lark-assets-prod-aliyun.oss-cn-hangzhou.aliyuncs.com")
        )
        || !url.path().starts_with("/yuque/")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("不支持该附件地址".into());
    }
    let client = reqwest::Client::builder()
        .user_agent("Yuji")
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(err)?;
    let mut response = client.get(url).send().await.map_err(|_| "附件下载失败")?;
    if response.status() != 200
        || response.content_length().is_some_and(|n| n > LIMIT as u64)
        || response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.starts_with("text/html"))
    {
        return Err("附件不可访问或超过大小限制".into());
    }
    let mut temporary = tempfile::tempfile().map_err(err)?;
    let mut received = 0;
    while let Some(chunk) = response.chunk().await.map_err(|_| "附件下载中断")? {
        if received + chunk.len() > LIMIT {
            return Err("附件超过 128 MB".into());
        }
        temporary.write_all(&chunk).map_err(err)?;
        received += chunk.len();
    }
    if received == 0 || size.is_some_and(|n| n > 0 && n != received) {
        return Err("附件大小不匹配".into());
    }
    temporary.rewind().map_err(err)?;
    store_parts(&state, temporary)
}

#[tauri::command]
pub fn read_asset(state: State<Store>, hash: String) -> Result<tauri::ipc::Response> {
    if hash.len() != 64 || !hash.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("附件标识无效".into());
    }
    let root = state.data_dir.read().map_err(err)?;
    let path = root.join("assets").join(hash);
    let data = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => vec![],
        Err(e) => return Err(err(e)),
    };
    Ok(tauri::ipc::Response::new(data))
}

fn export_parts(
    state: &Store,
    path: PathBuf,
    hash: String,
    parts: Vec<String>,
    size: usize,
) -> Result<()> {
    if size > LIMIT || parts.len() != size.div_ceil(PART) {
        return Err("附件索引无效".into());
    }
    let root = state.data_dir.read().map_err(err)?;
    let parent = path
        .parent()
        .ok_or("保存位置无效")?
        .canonicalize()
        .map_err(err)?;
    if parent.starts_with(root.canonicalize().map_err(err)?) {
        return Err("请选择浮光笔记数据目录以外的位置".into());
    }
    let tmp = parent.join(format!(".{}.tmp", uuid::Uuid::new_v4()));
    let mut out = File::create_new(&tmp).map_err(err)?;
    let result = (|| {
        let mut digest = Sha256::new();
        for (i, key) in parts.iter().enumerate() {
            if key.len() != 64 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("附件路径无效".into());
            }
            let bytes = std::fs::read(root.join("assets").join(key)).map_err(err)?;
            if !bytes.starts_with(PREFIX)
                || bytes.len() != PREFIX.len() + PART.min(size - i * PART)
                || format!("{:x}", Sha256::digest(&bytes)) != *key
            {
                return Err("附件分块损坏".into());
            }
            let raw = &bytes[PREFIX.len()..];
            digest.update(raw);
            out.write_all(raw).map_err(err)?;
        }
        if format!("{:x}", digest.finalize()) != hash {
            return Err("附件校验失败".into());
        }
        out.sync_all().map_err(err)?;
        drop(out);
        std::fs::rename(&tmp, path).map_err(err)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(tmp);
    }
    result
}
#[tauri::command]
pub async fn save_attachment(
    state: State<'_, Store>,
    path: PathBuf,
    hash: String,
    parts: Vec<String>,
    size: usize,
) -> Result<()> {
    export_parts(&state, path, hash, parts, size)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_chunks_and_atomic_export() {
        let state = super::super::tests::store();
        let raw = vec![9; PART * 2 + 5];
        let data = store_parts(&state, std::io::Cursor::new(&raw)).unwrap();
        let parts: Vec<String> = serde_json::from_value(data["parts"].clone()).unwrap();
        assert_eq!(parts[0], parts[1]);
        assert_eq!(
            std::fs::read_dir(state.root.join("assets"))
                .unwrap()
                .count(),
            2
        );
        let out = state.root.with_extension("bin");
        let save = || {
            export_parts(
                &state,
                out.clone(),
                data["hash"].as_str().unwrap().into(),
                parts.clone(),
                raw.len(),
            )
        };
        save().unwrap();
        std::fs::write(state.root.join("assets").join(&parts[0]), b"broken").unwrap();
        assert!(save().is_err());
        assert_eq!(std::fs::read(&out).unwrap(), raw);
        std::fs::remove_file(out).unwrap();
        std::fs::remove_dir_all(state.root).unwrap();
    }
}

// Large backup and cache writes bypass the JSON number-array transport.
// The header is a scope byte and a NUL-terminated UTF-8 file name.
#[tauri::command]
pub fn write_binary(state: State<Store>, request: tauri::ipc::Request<'_>) -> Result<()> {
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("缺少文件内容".into());
    };
    let (scope, payload) = body.split_first().ok_or("缺少文件路径")?;
    let end = payload.iter().position(|b| *b == 0).ok_or("文件路径无效")?;
    let path = std::str::from_utf8(&payload[..end])
        .map_err(err)?
        .to_owned();
    let bytes = &payload[end + 1..];
    if bytes.len() > 512 * PART {
        return Err("文件超过 512 MB".into());
    }
    match scope {
        0 => file_impl(&state, "write".into(), path, Some(bytes.to_vec()))?,
        1 => super::external_file("write".into(), path, Some(bytes.to_vec()))?,
        _ => return Err("文件位置无效".into()),
    };
    Ok(())
}

#[tauri::command]
pub fn read_backup(
    state: State<Store>,
    path: String,
    external: bool,
) -> Result<tauri::ipc::Response> {
    let path = if external {
        PathBuf::from(path)
    } else {
        super::safe(&*state.data_dir.read().map_err(err)?, &path)?
    };
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
        || path.metadata().map_err(err)?.len() > 256 * PART as u64
    {
        return Err("请选择不超过 256 MB 的 ZIP 备份".into());
    }
    Ok(tauri::ipc::Response::new(std::fs::read(path).map_err(err)?))
}
