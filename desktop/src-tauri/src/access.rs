// Device-local launch lock. No verifier or AI credential in the note database.
use crate::{err, Result};
use ring::{
    aead, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};
use std::{io::Write, num::NonZeroU32, path::PathBuf, sync::Mutex};
use zeroize::Zeroizing;

#[derive(Serialize, Deserialize)]
struct Envelope {
    version: u8,
    salt: [u8; 16],
    nonce: [u8; 12],
    ciphertext: Vec<u8>,
}

#[derive(Default, Serialize, Deserialize)]
struct Credential {
    endpoint: String,
    key: String,
}

type Key = Zeroizing<[u8; 32]>;
fn derive(password: &str, salt: &[u8; 16]) -> Key {
    let mut key = Zeroizing::new([0; 32]);
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(600_000).unwrap(),
        salt,
        password.as_bytes(),
        key.as_mut(),
    );
    key
}

fn cipher(key: &Key) -> Result<aead::LessSafeKey> {
    let raw = aead::UnboundKey::new(&aead::AES_256_GCM, key.as_ref()).map_err(err)?;
    Ok(aead::LessSafeKey::new(raw))
}

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    SystemRandom::new().fill(&mut bytes).map_err(err)?;
    Ok(bytes)
}

const CONTEXT: &[u8] = b"yuji-desktop-access-v1";
impl Envelope {
    fn verify(&self, password: &str) -> Result<(Key, Credential)> {
        let key = derive(password, &self.salt);
        let mut bytes = Zeroizing::new(self.ciphertext.clone());
        let data = cipher(&key)?
            .open_in_place(
                aead::Nonce::assume_unique_for_key(self.nonce),
                aead::Aad::from(CONTEXT),
                &mut bytes,
            )
            .map_err(|_| "访问密码不正确或本机凭据已损坏")?;
        Ok((key, serde_json::from_slice(data).map_err(err)?))
    }
}

struct Vault {
    path: PathBuf,
    envelope: Option<Envelope>,
    key: Option<Key>,
    ai: Credential,
}
impl Vault {
    fn load(path: PathBuf) -> Result<Self> {
        let envelope = match std::fs::read(&path) {
            Ok(bytes) => {
                let record: Envelope = serde_json::from_slice(&bytes).map_err(err)?;
                if record.version != 1 {
                    return Err("无法识别访问密码版本".into());
                }
                Some(record)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(err(e)),
        };
        Ok(Self {
            path,
            envelope,
            key: None,
            ai: Credential::default(),
        })
    }
    fn locked(&self) -> bool {
        self.envelope.is_some() && self.key.is_none()
    }
    fn unlock(&mut self, password: &str) -> Result<()> {
        if let Some(record) = &self.envelope {
            let (key, ai) = record.verify(password)?;
            self.key = Some(key);
            self.ai = ai;
        }
        Ok(())
    }
    fn persist(&self, key: &Key, salt: [u8; 16], ai: &Credential) -> Result<Envelope> {
        let nonce = random()?;
        let mut ciphertext = serde_json::to_vec(ai).map_err(err)?;
        cipher(key)?
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(nonce),
                aead::Aad::from(CONTEXT),
                &mut ciphertext,
            )
            .map_err(err)?;
        let record = Envelope {
            version: 1,
            salt,
            nonce,
            ciphertext,
        };
        let mut file = tempfile::NamedTempFile::new_in(self.path.parent().unwrap()).map_err(err)?;
        file.write_all(&serde_json::to_vec(&record).map_err(err)?)
            .map_err(err)?;
        file.as_file().sync_all().map_err(err)?;
        file.persist(&self.path).map_err(err)?;
        Ok(record)
    }
    fn change(&mut self, current: &str, next: Option<&str>) -> Result<()> {
        if self.locked() {
            return Err("请先解锁浮光笔记".into());
        }
        if let Some(record) = &self.envelope {
            record.verify(current)?;
        }
        if let Some(password) = next {
            if password.trim().chars().count() < 8 {
                return Err("请设置至少 8 位访问密码".into());
            }
            let salt = random()?;
            let key = derive(password, &salt);
            let record = self.persist(&key, salt, &self.ai)?;
            self.envelope = Some(record);
            self.key = Some(key);
        } else if self.envelope.is_some() {
            std::fs::remove_file(&self.path).map_err(err)?;
            self.envelope = None;
            self.key = None;
        }
        Ok(())
    }
    fn set_ai(&mut self, ai: Credential) -> Result<()> {
        if self.locked() {
            return Err("请先解锁浮光笔记".into());
        }
        if let (Some(record), Some(key)) = (&self.envelope, &self.key) {
            self.envelope = Some(self.persist(key, record.salt, &ai)?);
        }
        self.ai = ai;
        Ok(())
    }
}

pub struct Access(Mutex<Result<Vault>>);
impl Access {
    pub fn new(root: &std::path::Path) -> Self {
        Self(Mutex::new(Vault::load(root.join("desktop-access.json"))))
    }
    fn with<T>(&self, f: impl FnOnce(&mut Vault) -> Result<T>) -> Result<T> {
        let mut state = self.0.lock().map_err(err)?;
        f(state
            .as_mut()
            .map_err(|_| "无法读取本机访问密码，请检查应用数据目录")?)
    }
    pub fn locked(&self) -> bool {
        self.with(|v| Ok(v.locked())).unwrap_or(true)
    }
}

#[tauri::command]
pub fn access_status(state: tauri::State<Access>) -> Result<&'static str> {
    state.with(|v| {
        Ok(if v.locked() {
            "locked"
        } else if v.envelope.is_some() {
            "enabled"
        } else {
            "disabled"
        })
    })
}
#[tauri::command]
pub async fn unlock_app(app: tauri::AppHandle, password: String) -> Result<()> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Access>()
            .with(|v| v.unlock(&Zeroizing::new(password)))
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub async fn change_access(
    app: tauri::AppHandle,
    current: String,
    next: Option<String>,
) -> Result<()> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let current = Zeroizing::new(current);
        let next = next.map(Zeroizing::new);
        app.state::<Access>()
            .with(|v| v.change(&current, next.as_ref().map(|s| s.as_str())))
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub fn ai_credential(
    state: tauri::State<Access>,
    endpoint: String,
    value: Option<String>,
) -> Result<String> {
    state.with(|v| {
        if v.locked() {
            return Err("请先解锁浮光笔记".into());
        }
        if let Some(key) = value {
            v.set_ai(Credential { endpoint, key })?;
            return Ok(String::new());
        }
        Ok(if v.ai.endpoint == endpoint {
            v.ai.key.clone()
        } else {
            String::new()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_password_and_ai_credential_lifecycle() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("desktop-access.json");
        let load = || Vault::load(path.clone()).unwrap();
        let mut v = load();
        assert!(!v.locked());
        v.set_ai(Credential {
            endpoint: "https://example.invalid".into(),
            key: "test-key".into(),
        })
        .unwrap();
        assert!(!path.exists());
        assert!(load().ai.key.is_empty());
        v.change("", Some("first-pass")).unwrap();
        let raw = std::fs::read_to_string(&path).unwrap();
        assert!(!raw.contains("test-key") && !raw.contains("first-pass"));
        let mut v = load();
        assert!(v.locked());
        assert!(v.change("", None).is_err());
        assert!(v.unlock("wrong").is_err());
        assert!(v.locked());
        v.unlock("first-pass").unwrap();
        assert_eq!(v.ai.key, "test-key");
        assert!(v.change("wrong", None).is_err());
        v.set_ai(Credential {
            endpoint: "endpoint".into(),
            key: "updated-key".into(),
        })
        .unwrap();
        v.change("first-pass", Some("second-pass")).unwrap();
        let mut v = load();
        assert!(v.unlock("first-pass").is_err());
        v.unlock("second-pass").unwrap();
        assert_eq!(v.ai.key, "updated-key");
        v.change("second-pass", None).unwrap();
        assert!(!load().locked());
        assert!(!path.exists());
    }

    #[test]
    fn unreadable_lock_does_not_open_workspace() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("desktop-access.json"), b"broken").unwrap();
        assert!(Access::new(dir.path()).locked());
    }
}
