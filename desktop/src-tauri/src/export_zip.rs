use super::{err, Result, Store};
use std::{io::Write, path::PathBuf, sync::Mutex};
use tauri::State;
use tempfile::NamedTempFile;

struct Output {
    id: String,
    target: PathBuf,
    file: NamedTempFile,
}

#[derive(Default)]
pub struct ExportZip(Mutex<Option<Output>>);

// Only replace the destination after writing the central directory and syncing the temporary file.
#[tauri::command]
pub fn begin_zip(store: State<Store>, state: State<ExportZip>, path: PathBuf) -> Result<String> {
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
    {
        return Err("导出文件请使用 .zip 扩展名".into());
    }
    let dir = path
        .parent()
        .ok_or("导出位置无效")?
        .canonicalize()
        .map_err(err)?;
    if dir.starts_with(&*store.data_dir.read().map_err(err)?) || dir.starts_with(&store.root) {
        return Err("请选择浮光笔记数据目录以外的位置".into());
    }
    let target = dir.join(path.file_name().ok_or("导出文件名无效")?);
    let id = uuid::Uuid::new_v4().to_string();
    let file = NamedTempFile::new_in(dir).map_err(err)?;
    // A WebView reload may have abandoned a previous stream. Its ID becomes invalid.
    *state.0.lock().map_err(err)? = Some(Output {
        id: id.clone(),
        target,
        file,
    });
    Ok(id)
}

#[tauri::command]
pub fn append_zip(state: State<ExportZip>, request: tauri::ipc::Request<'_>) -> Result<()> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少导出数据".into());
    };
    let mut current = state.0.lock().map_err(err)?;
    let out = current.as_mut().ok_or("导出任务已结束")?;
    let chunk = bytes
        .strip_prefix(out.id.as_bytes())
        .ok_or("导出任务已改变")?;
    out.file.write_all(chunk).map_err(err)
}

#[tauri::command]
pub fn finish_zip(state: State<ExportZip>, id: String, commit: bool) -> Result<()> {
    let mut current = state.0.lock().map_err(err)?;
    if current.as_ref().map(|out| &out.id) != Some(&id) {
        return Err("导出任务已改变".into());
    }
    let out = current.take().ok_or("导出任务已结束")?;
    if commit {
        out.file.as_file().sync_all().map_err(err)?;
        out.file.persist(out.target).map_err(err)?;
    }
    Ok(())
}
