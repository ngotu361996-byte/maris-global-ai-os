//! MARIS Desktop Pro without its window (spec Part 36): checks that an address is a MARIS server,
//! pins the license issuer keys it trusts, pairs this computer as a device, reports its hardware,
//! and fetches Desktop updates whose Ed25519 signature and SHA-256 both check out.
//! Nothing secret is built in: the device key comes from pairing and lives in the OS key store.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub type Result<T> = std::result::Result<T, String>;

// ---------------------------------------------------------------- server address

fn private_host(host: &str) -> bool {
    let h = host.trim_start_matches('[').trim_end_matches(']');
    if h == "localhost" || h == "::1" || h.starts_with("127.") || h.starts_with("10.") || h.starts_with("192.168.") {
        return true;
    }
    if let Some(rest) = h.strip_prefix("172.") {
        if let Some(n) = rest.split('.').next().and_then(|n| n.parse::<u8>().ok()) {
            return (16..=31).contains(&n);
        }
    }
    false
}

/// The site address of a MARIS server ("https://maris.congty.vn"), from what a person typed.
/// Same rule as the Worker: https on the Internet; http only for this machine or the office network.
pub fn normalize_server(input: &str) -> Result<String> {
    let raw = input.trim();
    let u = url::Url::parse(raw).map_err(|_| format!("Địa chỉ máy chủ không hợp lệ: {raw}"))?;
    let host = u.host_str().unwrap_or_default().to_string();
    match u.scheme() {
        "https" => {}
        "http" if private_host(&host) => {}
        "http" => return Err("Máy chủ trên Internet phải dùng https://".into()),
        _ => return Err("Địa chỉ máy chủ phải bắt đầu bằng https://".into()),
    }
    if !u.username().is_empty() || u.password().is_some() {
        return Err("Không ghi tên đăng nhập hay mật khẩu trong địa chỉ".into());
    }
    let mut path = u.path().trim_end_matches('/').to_string();
    if let Some(p) = path.strip_suffix("/api/v1") {
        path = p.to_string();
    }
    let port = u.port().map(|p| format!(":{p}")).unwrap_or_default();
    Ok(format!("{}://{}{}{}", u.scheme(), host, port, path))
}

fn api(server: &str, path: &str) -> String {
    format!("{server}/api/v1{path}")
}

fn client(timeout_sec: u64) -> Result<reqwest::blocking::Client> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(timeout_sec))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(format!("MARIS-Desktop/{VERSION}"))
        .build()
        .map_err(|e| e.to_string())
}

/// The error message MARIS sent ({"error":{"message":…}}), or the HTTP status.
fn fail(res: reqwest::blocking::Response) -> String {
    let status = res.status();
    let body: serde_json::Value = res.json().unwrap_or_default();
    body["error"]["message"].as_str().map(str::to_string).unwrap_or_else(|| format!("Máy chủ trả lỗi {status}"))
}

// ---------------------------------------------------------------- about and pinned keys

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct About {
    pub product: String,
    pub version: String,
    pub issuer_keys: Vec<String>,
}

pub fn about(server: &str) -> Result<About> {
    let res = client(15)?.get(api(server, "/about")).send().map_err(|e| format!("Không kết nối được {server}: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("{server} không phải máy chủ MARIS (hoặc là phiên bản quá cũ)"));
    }
    let a: About = res.json().map_err(|_| format!("{server} không phải máy chủ MARIS"))?;
    if a.product != "MARIS" {
        return Err(format!("{server} không phải máy chủ MARIS"));
    }
    Ok(a)
}

/// Keys pinned at the first connection stay: a server that suddenly trusts other issuer keys could
/// hand this computer a program signed by someone else. A server may add keys, never swap them all.
pub fn pin_keys(pinned: &[String], offered: &[String]) -> Result<Vec<String>> {
    if pinned.is_empty() {
        return Ok(offered.to_vec());
    }
    if pinned.iter().any(|k| offered.contains(k)) {
        return Ok(pinned.to_vec());
    }
    Err("Máy chủ này tin một khóa bản quyền khác với lần kết nối đầu. Nếu đúng là đã đổi bên cấp bản quyền, gỡ và cài lại MARIS Desktop Pro.".into())
}

// ---------------------------------------------------------------- settings (no secret)

/// Settings kept in the app's folder. The device key is not here: it is in the OS key store.
#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub server: Option<String>,
    pub issuer_keys: Vec<String>,
    pub device_name: Option<String>,
}

impl Settings {
    pub fn load(path: &Path) -> Settings {
        std::fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(path, serde_json::to_vec_pretty(self).unwrap()).map_err(|e| e.to_string())
    }
}

/// An issued configuration beside the installer or program: {"server": "https://…"} (no secret).
pub fn issued_server(dirs: &[PathBuf]) -> Option<String> {
    dirs.iter().find_map(|d| {
        let t = std::fs::read_to_string(d.join("maris-desktop.json")).ok()?;
        let v: serde_json::Value = serde_json::from_str(&t).ok()?;
        v["server"].as_str().map(str::to_string)
    })
}

// ---------------------------------------------------------------- hardware

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub hostname: Option<String>,
    pub os: Option<String>,
    pub arch: String,
    pub cpu_model: Option<String>,
    pub cpu_cores: usize,
    pub ram_total_mb: u64,
    pub agent_version: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub cpu_pct: Option<f64>,
    pub ram_used_mb: Option<u64>,
    pub ram_total_mb: Option<u64>,
    pub disk_used_gb: Option<f64>,
    pub disk_total_gb: Option<f64>,
    pub gpus: Vec<serde_json::Value>,
    pub agent_version: String,
    /// A Desktop takes no jobs.
    pub capabilities: Vec<String>,
}

pub fn device_info() -> DeviceInfo {
    let mut s = sysinfo::System::new();
    s.refresh_memory();
    s.refresh_cpu_all();
    let model = s.cpus().first().map(|c| c.brand().trim().to_string()).filter(|m| !m.is_empty());
    DeviceInfo {
        hostname: sysinfo::System::host_name(),
        os: sysinfo::System::long_os_version(),
        arch: std::env::consts::ARCH.to_string(),
        cpu_model: model,
        cpu_cores: s.cpus().len(),
        ram_total_mb: s.total_memory() / 1_048_576,
        agent_version: format!("desktop {VERSION}"),
    }
}

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

/// CPU, RAM and the disks of this computer now (CPU is measured over about a quarter second).
pub fn sample() -> Sample {
    let mut s = sysinfo::System::new();
    s.refresh_cpu_usage();
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL.max(Duration::from_millis(250)));
    s.refresh_cpu_usage();
    s.refresh_memory();
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let (mut total, mut free) = (0u64, 0u64);
    for d in disks.list().iter().filter(|d| !d.is_removable()) {
        total += d.total_space();
        free += d.available_space();
    }
    let gb = |b: u64| round2(b as f64 / 1_073_741_824.0);
    Sample {
        cpu_pct: Some(round2(s.global_cpu_usage() as f64).clamp(0.0, 100.0)),
        ram_used_mb: Some(s.used_memory() / 1_048_576),
        ram_total_mb: Some(s.total_memory() / 1_048_576),
        disk_used_gb: (total > 0).then(|| gb(total - free)),
        disk_total_gb: (total > 0).then(|| gb(total)),
        gpus: vec![],
        agent_version: format!("desktop {VERSION}"),
        capabilities: vec![],
    }
}

// ---------------------------------------------------------------- device verification

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Paired {
    pub device_id: String,
    pub tenant_id: String,
    pub token: String,
    pub name: String,
}

/// Trades the one-time pairing string (MARIS: Hạ tầng, Thêm thiết bị) for this computer's device key.
pub fn pair(server: &str, pairing: &str) -> Result<Paired> {
    let pairing = pairing.trim();
    if !pairing.starts_with("maris1.") {
        return Err("Chuỗi ghép nối bắt đầu bằng maris1.".into());
    }
    let body = serde_json::json!({ "pairing": pairing, "info": device_info() });
    let res = client(20)?.post(api(server, "/agent/pair")).json(&body).send().map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(fail(res));
    }
    res.json().map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Beat {
    pub status: String,
    pub heartbeat_sec: u64,
}

pub enum HeartbeatError {
    /// The key was revoked or is wrong: pair again.
    Revoked,
    Other(String),
}

pub fn heartbeat(server: &str, token: &str, s: &Sample) -> std::result::Result<Beat, HeartbeatError> {
    let c = client(15).map_err(HeartbeatError::Other)?;
    let res = c
        .post(api(server, "/agent/heartbeat"))
        .header("X-Maris-Device", token)
        .json(s)
        .send()
        .map_err(|e| HeartbeatError::Other(e.to_string()))?;
    if res.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Err(HeartbeatError::Revoked);
    }
    if !res.status().is_success() {
        return Err(HeartbeatError::Other(fail(res)));
    }
    res.json().map_err(|e| HeartbeatError::Other(e.to_string()))
}

// ---------------------------------------------------------------- signed updates

/// Ed25519 public keys travel as SPKI DER in base64: a fixed 12-byte header, then the 32-byte key.
const SPKI_ED25519: [u8; 12] = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];

fn verifying_key(spki_b64: &str) -> Option<VerifyingKey> {
    let der = B64.decode(spki_b64.trim()).ok()?;
    if der.len() != 44 || der[..12] != SPKI_ED25519 {
        return None;
    }
    VerifyingKey::from_bytes(der[12..].try_into().ok()?).ok()
}

/// Whether one of the pinned keys signed exactly these bytes.
pub fn signed_by(keys: &[String], message: &[u8], signature_b64: &str) -> bool {
    let Ok(sig) = B64.decode(signature_b64.trim()) else { return false };
    let Ok(sig) = Signature::from_slice(&sig) else { return false };
    keys.iter().filter_map(|k| verifying_key(k)).any(|k| k.verify(message, &sig).is_ok())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OfferWire {
    download_id: String,
    manifest: String,
    signature: String,
}

/// A Desktop update whose manifest was signed by a pinned key.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    pub download_id: String,
    pub version: String,
    pub file_name: String,
    pub size: u64,
    pub sha256: String,
    pub changelog: String,
}

/// Checks the offer: signature first, then only what the signed text says counts.
pub fn verify_offer(keys: &[String], current: &str, download_id: &str, manifest: &str, signature: &str) -> Result<Update> {
    if !signed_by(keys, manifest.as_bytes(), signature) {
        return Err("Bản cập nhật không có chữ ký hợp lệ của bên cấp bản quyền: không cài.".into());
    }
    let m: serde_json::Value = serde_json::from_str(manifest).map_err(|_| "Bản kê cập nhật hỏng".to_string())?;
    if m["format"] != "maris-update/1" || m["component"] != "desktop" {
        return Err("Gói này không phải bản MARIS Desktop".into());
    }
    let version = m["version"].as_str().unwrap_or_default().to_string();
    let newer = match (semver::Version::parse(&version), semver::Version::parse(current)) {
        (Ok(v), Ok(c)) => v > c,
        _ => false,
    };
    if !newer {
        return Err(format!("Bản {version} không mới hơn bản đang dùng {current}"));
    }
    let sha256 = m["sha256"].as_str().unwrap_or_default().to_lowercase();
    let file_name = m["fileName"].as_str().unwrap_or_default().to_string();
    let size = m["size"].as_u64().unwrap_or(0);
    if sha256.len() != 64 || !sha256.bytes().all(|b| b.is_ascii_hexdigit()) || file_name.is_empty() || size == 0 {
        return Err("Bản kê cập nhật thiếu tệp hoặc checksum".into());
    }
    Ok(Update {
        download_id: download_id.to_string(),
        version,
        file_name,
        size,
        sha256,
        changelog: m["changelog"].as_str().unwrap_or_default().to_string(),
    })
}

/// Asks this computer's MARIS server for a newer Desktop (one an administrator made ready there).
pub fn check_update(server: &str, token: &str, keys: &[String], current: &str) -> Result<Option<Update>> {
    let res = client(20)?
        .get(api(server, "/agent/desktop/update"))
        .query(&[("version", current)])
        .header("X-Maris-Device", token)
        .send()
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(fail(res));
    }
    let body: serde_json::Value = res.json().map_err(|e| e.to_string())?;
    if body["offer"].is_null() {
        return Ok(None);
    }
    let o: OfferWire = serde_json::from_value(body["offer"].clone()).map_err(|e| e.to_string())?;
    verify_offer(keys, current, &o.download_id, &o.manifest, &o.signature).map(Some)
}

/// Only the last part of a name, without characters Windows refuses.
fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = base.chars().filter(|c| !"<>:\"|?*".contains(*c) && !c.is_control()).collect();
    if clean.trim_matches('.').is_empty() { "MARIS-Desktop-Setup.exe".into() } else { clean }
}

/// Downloads the installer into `dir`, keeping it only when its size and SHA-256 match the signed
/// manifest.
pub fn download_update(server: &str, token: &str, u: &Update, dir: &Path) -> Result<PathBuf> {
    let mut res = client(600)?
        .get(api(server, &format!("/agent/desktop/update/{}/file", u.download_id)))
        .header("X-Maris-Device", token)
        .send()
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(fail(res));
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = dir.join(safe_file_name(&u.file_name));
    let part = path.with_extension("part");
    let mut out = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut total = 0u64;
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = res.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > u.size {
            break;
        }
        hash.update(&buf[..n]);
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
    }
    drop(out);
    let got = hex::encode(hash.finalize());
    if total != u.size || got != u.sha256 {
        let _ = std::fs::remove_file(&part);
        return Err(format!("Tệp tải về không khớp checksum đã ký ({got}): không cài."));
    }
    std::fs::rename(&part, &path).map_err(|e| e.to_string())?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use std::net::TcpListener;

    fn keypair(seed: u8) -> (SigningKey, String) {
        let sk = SigningKey::from_bytes(&[seed; 32]);
        let mut der = SPKI_ED25519.to_vec();
        der.extend_from_slice(sk.verifying_key().as_bytes());
        (sk, B64.encode(der))
    }

    fn manifest(version: &str, sha: &str, size: u64) -> String {
        format!(r#"{{"changelog":"Mới","component":"desktop","fileName":"MARIS-Desktop-Setup-{version}.exe","format":"maris-update/1","sha256":"{sha}","size":{size},"version":"{version}"}}"#)
    }

    #[test]
    fn server_addresses_follow_the_worker_rules() {
        assert_eq!(normalize_server(" https://maris.congty.vn/ ").unwrap(), "https://maris.congty.vn");
        assert_eq!(normalize_server("https://maris.congty.vn/api/v1").unwrap(), "https://maris.congty.vn");
        assert_eq!(normalize_server("http://192.168.1.10:8080").unwrap(), "http://192.168.1.10:8080");
        assert_eq!(normalize_server("http://localhost:4000/api/v1/").unwrap(), "http://localhost:4000");
        assert!(normalize_server("http://maris.congty.vn").is_err());
        assert!(normalize_server("http://172.40.0.1").is_err());
        assert!(normalize_server("ftp://maris.vn").is_err());
        assert!(normalize_server("https://a:b@maris.vn").is_err());
        assert!(normalize_server("maris.vn").is_err());
    }

    #[test]
    fn pinned_keys_cannot_be_swapped() {
        let a = vec!["A".to_string()];
        assert_eq!(pin_keys(&[], &a).unwrap(), a);
        assert_eq!(pin_keys(&a, &["A".into(), "B".into()]).unwrap(), a);
        assert!(pin_keys(&a, &["B".into()]).is_err());
        assert!(pin_keys(&a, &[]).is_err());
    }

    #[test]
    fn only_a_pinned_key_signature_on_a_newer_desktop_counts() {
        let (sk, pk) = keypair(7);
        let (other, _) = keypair(9);
        let m = manifest("0.44.0", &"ab".repeat(32), 10);
        let sig = B64.encode(sk.sign(m.as_bytes()).to_bytes());
        let u = verify_offer(&[pk.clone()], "0.43.0", "id", &m, &sig).unwrap();
        assert_eq!(u.version, "0.44.0");
        assert_eq!(u.size, 10);
        // Another signer, a changed text, an older version, another component: refused.
        assert!(verify_offer(&[pk.clone()], "0.43.0", "id", &m, &B64.encode(other.sign(m.as_bytes()).to_bytes())).is_err());
        assert!(verify_offer(&[pk.clone()], "0.43.0", "id", &m.replace("0.44.0", "9.9.9"), &sig).is_err());
        assert!(verify_offer(&[pk.clone()], "0.44.0", "id", &m, &sig).is_err());
        let w = m.replace("\"desktop\"", "\"worker\"");
        assert!(verify_offer(&[pk.clone()], "0.43.0", "id", &w, &B64.encode(sk.sign(w.as_bytes()).to_bytes())).is_err());
        assert!(verify_offer(&[], "0.43.0", "id", &m, &sig).is_err());
        assert!(!signed_by(&["bad".into()], m.as_bytes(), &sig));
    }

    /// Serves one HTTP answer with `body`.
    fn serve(body: Vec<u8>) -> String {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let mut req = [0u8; 4096];
            let _ = s.read(&mut req);
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
            s.write_all(head.as_bytes()).unwrap();
            s.write_all(&body).unwrap();
        });
        format!("http://{addr}")
    }

    #[test]
    fn keeps_a_download_only_when_the_signed_checksum_matches() {
        let bytes = b"installer bytes".to_vec();
        let sha = hex::encode(Sha256::digest(&bytes));
        let dir = std::env::temp_dir().join(format!("maris-desktop-test-{}", std::process::id()));
        let mut u = Update { download_id: "d".into(), version: "0.44.0".into(), file_name: "../../MARIS-Desktop-Setup.exe".into(), size: bytes.len() as u64, sha256: sha, changelog: String::new() };
        let p = download_update(&serve(bytes.clone()), "k", &u, &dir).unwrap();
        assert_eq!(p, dir.join("MARIS-Desktop-Setup.exe"));
        assert_eq!(std::fs::read(&p).unwrap(), bytes);
        u.sha256 = "00".repeat(32);
        assert!(download_update(&serve(bytes), "k", &u, &dir).unwrap_err().contains("không khớp"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn settings_hold_no_secret_and_survive_a_bad_file() {
        let dir = std::env::temp_dir().join(format!("maris-desktop-settings-{}", std::process::id()));
        let path = dir.join("settings.json");
        assert_eq!(Settings::load(&path), Settings::default());
        let s = Settings { server: Some("https://maris.vn".into()), issuer_keys: vec!["K".into()], device_name: Some("MAY".into()) };
        s.save(&path).unwrap();
        assert_eq!(Settings::load(&path), s);
        std::fs::write(&path, "{hỏng").unwrap();
        assert_eq!(Settings::load(&path), Settings::default());
        std::fs::write(dir.join("maris-desktop.json"), r#"{"server":"https://cap.vn"}"#).unwrap();
        assert_eq!(issued_server(&[dir.join("khong-co"), dir.clone()]), Some("https://cap.vn".into()));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_sample_reads_this_computer() {
        let s = sample();
        assert!(s.ram_total_mb.unwrap() > 0);
        assert!(s.capabilities.is_empty());
        assert!(device_info().cpu_cores > 0);
    }
}
