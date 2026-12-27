use super::{err, Result, Store};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};
use tauri::{Emitter, Manager, State};
use uuid::Uuid;

const LOCATION: &str = "storage-location.json";
const MARKER: &str = ".yumo-storage-id";

#[derive(Serialize, Deserialize)]
struct Location {
    path: PathBuf,
    id: String,
}

// Never start a new sync history if a removable volume is offline or replaced.
pub fn resolve(base: &Path) -> Result<PathBuf> {
    let bytes = match fs::read(base.join(LOCATION)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(base.to_owned()),
        Err(e) => return Err(err(e)),
    };
    let location: Location = serde_json::from_slice(&bytes).map_err(err)?;
    let root = location.path;
    if !root.is_absolute()
        || fs::read_to_string(root.join(MARKER)).ok().as_ref() != Some(&location.id)
        || !root.join("assets").is_dir()
        || !root
            .join("shiye.db")
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() > 0)
    {
        return Err(format!(
            "无法访问原存储位置「{}」。请重新连接磁盘或恢复目录后再打开浮光笔记。",
            root.display()
        ));
    }
    Ok(root)
}

pub fn connect(path: &Path, create: bool) -> Result<Connection> {
    let mut flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    if create {
        flags |= OpenFlags::SQLITE_OPEN_CREATE;
    }
    let conn = Connection::open_with_flags(path.join("shiye.db"), flags).map_err(err)?;
    conn.execute_batch("PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;")
        .map_err(err)?;
    Ok(conn)
}

fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut file = fs::File::create_new(path).map_err(err)?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(err)
}

fn copy_tree(source: &Path, dest: &Path) -> Result<()> {
    if !source.symlink_metadata().map_err(err)?.is_dir() {
        return Err("数据目录不能是符号链接".into());
    }
    fs::create_dir(dest).map_err(err)?;
    for entry in fs::read_dir(source).map_err(err)? {
        let entry = entry.map_err(err)?;
        let path = entry.path();
        let target = dest.join(entry.file_name());
        let kind = entry.file_type().map_err(err)?;
        if kind.is_dir() {
            copy_tree(&path, &target)?;
            continue;
        }
        if !kind.is_file() {
            return Err(format!("不支持迁移链接或特殊文件：{}", path.display()));
        }
        let mut input = fs::File::open(&path).map_err(err)?;
        let mut output = fs::File::create_new(&target).map_err(err)?;
        io::copy(&mut input, &mut output).map_err(err)?;
        output.sync_all().map_err(err)?;
        let digest = |p: &Path| -> Result<_> {
            let mut hash = Sha256::new();
            io::copy(&mut fs::File::open(p).map_err(err)?, &mut hash).map_err(err)?;
            Ok(hash.finalize())
        };
        if digest(&path)? != digest(&target)? {
            return Err(format!("文件校验失败：{}", path.display()));
        }
    }
    Ok(())
}

fn destination(current: &Path, parent: &Path) -> Result<PathBuf> {
    let parent = parent.canonicalize().map_err(err)?;
    if !parent.is_dir() || parent.starts_with(current) {
        return Err("请选择当前存储目录以外的文件夹".into());
    }
    let target = parent.join("浮光笔记数据");
    if target.try_exists().map_err(err)? {
        return Err("此处已有「浮光笔记数据」文件夹，请选择其他位置，已有文件不会被覆盖".into());
    }
    Ok(target)
}

fn migrate(
    store: &Store,
    parent: &Path,
    allow: impl FnOnce(&Path) -> Result<()>,
    progress: impl Fn(&str),
) -> Result<PathBuf> {
    // Same order as db_impl. No asset writes or secondary DB handles during cutover.
    let mut current = store.data_dir.write().map_err(err)?;
    let mut db = store.db.lock().map_err(err)?;
    let source = db.get("main").ok_or("数据库已关闭")?;
    if db.len() != 1 || !source.is_autocommit() {
        return Err("数据库正在使用，请稍后重试".into());
    }
    let target = destination(&current, parent)?;
    let id = Uuid::new_v4().to_string();
    let tmp = store.root.join(format!(".location-{id}.tmp"));
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(&target).map_err(err)?;
    let result = (|| {
        progress("正在复制数据库…");
        source
            .backup("main", target.join("shiye.db"), None)
            .map_err(err)?;
        progress("正在复制并校验附件和本地备份…");
        copy_tree(&current.join("assets"), &target.join("assets"))?;
        let backups = current.join("backups");
        if backups.try_exists().map_err(err)? {
            copy_tree(&backups, &target.join("backups"))?;
        }
        progress("正在校验数据库…");
        let next = connect(&target, false)?;
        let check: String = next
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .map_err(err)?;
        if check != "ok"
            || next
                .prepare("PRAGMA foreign_key_check")
                .map_err(err)?
                .exists([])
                .map_err(err)?
        {
            return Err("迁移后的数据库未通过完整性检查".into());
        }
        next.execute_batch("BEGIN IMMEDIATE;ROLLBACK;")
            .map_err(err)?;
        write_new(&target.join(MARKER), id.as_bytes())?;
        allow(&target.join("assets"))?;
        let location = Location {
            path: target.clone(),
            id,
        };
        write_new(&tmp, &serde_json::to_vec(&location).map_err(err)?)?;
        // The locator is the commit point. Everything after it is an in-memory swap.
        fs::rename(&tmp, store.root.join(LOCATION)).map_err(err)?;
        Ok(next)
    })();
    match result {
        Ok(next) => {
            db.insert("main".into(), next);
            *current = target.clone();
            Ok(target)
        }
        Err(error) => {
            let _ = fs::remove_file(tmp);
            let _ = fs::remove_dir_all(target);
            Err(error)
        }
    }
}

#[tauri::command]
pub fn storage_location(state: State<Store>, parent: Option<PathBuf>) -> Result<PathBuf> {
    let current = state.data_dir.read().map_err(err)?;
    match parent {
        Some(path) => destination(&current, &path),
        None => Ok(current.clone()),
    }
}

#[tauri::command]
pub async fn migrate_storage(app: tauri::AppHandle, parent: PathBuf) -> Result<PathBuf> {
    tauri::async_runtime::spawn_blocking(move || {
        migrate(
            &app.state::<Store>(),
            &parent,
            |assets| {
                app.asset_protocol_scope()
                    .allow_directory(assets, true)
                    .map_err(err)
            },
            |message| {
                let _ = app.emit("storage-progress", message);
            },
        )
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        collections::HashMap,
        sync::{Mutex, RwLock},
    };

    fn fixture() -> (Store, PathBuf) {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir_all(dir.join("base/assets")).unwrap();
        let dir = dir.canonicalize().unwrap();
        let root = dir.join("base");
        fs::create_dir(root.join("backups")).unwrap();
        fs::write(root.join("assets/image"), [1, 2, 3]).unwrap();
        fs::write(root.join("backups/desktop-index.json"), "[]").unwrap();
        let db = connect(&root, true).unwrap();
        db.execute_batch("PRAGMA journal_mode=WAL;
          CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT);
          INSERT INTO preferences VALUES ('syncConfiguration:webdav','dav'),('syncConfiguration:s3','s3'),('syncJournal:s3','pending');
          CREATE TABLE sync_pending(target TEXT PRIMARY KEY);
          INSERT INTO sync_pending VALUES ('dav:objects-v3');").unwrap();
        (
            Store {
                data_dir: RwLock::new(root.clone()),
                root,
                db: Mutex::new(HashMap::from([("main".into(), db)])),
                allow_exit: Default::default(),
                requests: Default::default(),
            },
            dir,
        )
    }

    #[test]
    fn wal_sync_state_files_and_repeated_cutover() {
        let (store, dir) = fixture();
        let first = migrate(&store, &dir, |_| Ok(()), |_| {}).unwrap();
        assert_eq!(resolve(&store.root).unwrap(), first);
        assert_eq!(fs::read(first.join("assets/image")).unwrap(), [1, 2, 3]);
        assert_eq!(
            fs::read(first.join("backups/desktop-index.json")).unwrap(),
            b"[]"
        );
        store.db.lock().unwrap()["main"]
            .execute_batch("INSERT INTO preferences VALUES('after','write')")
            .unwrap();
        super::super::file_impl(&store, "write".into(), "assets/new".into(), Some(vec![4]))
            .unwrap();
        assert!(!store.root.join("assets/new").exists());
        let second = dir.join("second");
        fs::create_dir(&second).unwrap();
        let next = migrate(&store, &second, |_| Ok(()), |_| {}).unwrap();
        assert_eq!(resolve(&store.root).unwrap(), next);
        let db = connect(&next, false).unwrap();
        assert_eq!(
            db.query_row("SELECT count(*) FROM preferences", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            4
        );
        assert_eq!(
            db.query_row("SELECT target FROM sync_pending", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "dav:objects-v3"
        );
        assert_eq!(fs::read(next.join("assets/new")).unwrap(), [4]);
        drop(db);
        drop(store);
        fs::remove_file(next.join(MARKER)).unwrap();
        assert!(resolve(&dir.join("base")).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn refuses_nested_existing_and_busy_destinations_and_rolls_back() {
        let (store, dir) = fixture();
        assert!(destination(&store.root, &store.root.join("assets")).is_err());
        let target = dir.join("浮光笔记数据");
        fs::write(&target, "preserved").unwrap();
        assert!(migrate(&store, &dir, |_| Ok(()), |_| {}).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "preserved");
        fs::remove_file(&target).unwrap();
        store.db.lock().unwrap()["main"]
            .execute_batch("BEGIN")
            .unwrap();
        assert!(migrate(&store, &dir, |_| Ok(()), |_| {}).is_err());
        store.db.lock().unwrap()["main"]
            .execute_batch("ROLLBACK")
            .unwrap();
        assert!(migrate(&store, &dir, |_| Err("denied".into()), |_| {}).is_err());
        assert!(!target.exists());
        assert_eq!(resolve(&store.root).unwrap(), store.root);
        assert_eq!(*store.data_dir.read().unwrap(), store.root);
        drop(store);
        fs::remove_dir_all(dir).unwrap();
    }
}
