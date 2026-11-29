//! Runs the Desktop steps against a real MARIS server:
//!   cargo run -p maris-desktop-core --example live -- <server> <pairing>
//! connect and pin keys, pair, report hardware, look for a signed update and download it.
fn main() -> Result<(), String> {
    let a: Vec<String> = std::env::args().collect();
    let server = maris_desktop_core::normalize_server(a.get(1).ok_or("server?")?)?;
    let about = maris_desktop_core::about(&server)?;
    println!("about: MARIS {} trusts {} issuer key(s)", about.version, about.issuer_keys.len());
    let keys = maris_desktop_core::pin_keys(&[], &about.issuer_keys)?;
    let p = maris_desktop_core::pair(&server, a.get(2).ok_or("pairing?")?)?;
    println!("paired: {} ({})", p.name, p.device_id);
    match maris_desktop_core::heartbeat(&server, &p.token, &maris_desktop_core::sample()) {
        Ok(b) => println!("heartbeat: {} every {}s", b.status, b.heartbeat_sec),
        Err(_) => return Err("heartbeat failed".into()),
    }
    let u = maris_desktop_core::check_update(&server, &p.token, &keys, maris_desktop_core::VERSION)?.ok_or("no update offered")?;
    println!("update: {} {} ({} bytes, sha {})", u.version, u.file_name, u.size, &u.sha256[..12]);
    let f = maris_desktop_core::download_update(&server, &p.token, &u, &std::env::temp_dir().join("maris-live"))?;
    println!("downloaded and checked: {}", f.display());
    // A tampered key list: the same offer is refused.
    let fake = vec!["MCowBQYDK2VwAyEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=".to_string()];
    println!("with another key: {}", maris_desktop_core::check_update(&server, &p.token, &fake, maris_desktop_core::VERSION).unwrap_err());
    Ok(())
}
