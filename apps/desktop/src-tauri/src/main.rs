//! MARIS Desktop Pro (spec Part 36): a window on the company's MARIS server, plus what a browser
//! cannot do: device verification with a key kept in the OS credential store (Windows Credential
//! Manager), a hardware report, and updates checked against the pinned license issuer key.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use maris_desktop_core as core;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, State, Url, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

const KEYRING_SERVICE: &str = "MARIS Desktop Pro";
const UPDATE_EVERY: Duration = Duration::from_secs(6 * 3600);

struct App {
    settings_path: PathBuf,
    settings: Mutex<core::Settings>,
    /// The connection screen, to come back to from the MARIS site.
    home: Mutex<Option<Url>>,
    update: Mutex<Option<core::Update>>,
}

fn host_of(server: &str) -> String {
    Url::parse(server).ok().and_then(|u| u.host_str().map(|h| format!("{h}{}", u.port().map(|p| format!(":{p}")).unwrap_or_default()))).unwrap_or_default()
}

/// The device key of this computer for that server, in the OS credential store.
fn key_entry(server: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, &host_of(server)).map_err(|e| e.to_string())
}

fn device_key(server: &str) -> Option<String> {
    key_entry(server).ok()?.get_password().ok()
}

fn forget_key(server: &str) {
    if let Ok(e) = key_entry(server) {
        let _ = e.delete_credential();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StateView {
    version: &'static str,
    server: Option<String>,
    issued_server: Option<String>,
    device_name: Option<String>,
    paired: bool,
    pinned_keys: usize,
    update: Option<core::Update>,
}

fn issued_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut d = vec![];
    if let Ok(exe) = std::env::current_exe() {
        if let Some(p) = exe.parent() {
            d.push(p.to_path_buf());
        }
    }
    if let Ok(p) = app.path().app_config_dir() {
        d.push(p);
    }
    d
}

#[tauri::command]
fn state(app: AppHandle, s: State<'_, App>) -> StateView {
    let st = s.settings.lock().unwrap().clone();
    StateView {
        version: core::VERSION,
        paired: st.server.as_deref().map(|sv| device_key(sv).is_some()).unwrap_or(false),
        server: st.server,
        issued_server: core::issued_server(&issued_dirs(&app)),
        device_name: st.device_name,
        pinned_keys: st.issuer_keys.len(),
        update: s.update.lock().unwrap().clone(),
    }
}

/// Runs blocking network work off the async runtime (reqwest's blocking client must not run on it).
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

/// Checks that the address is a MARIS server and pins the issuer keys it trusts.
#[tauri::command]
async fn connect(app: AppHandle, server: String) -> Result<core::About, String> {
    blocking(move || connect_now(&app, &server)).await
}

fn connect_now(app: &AppHandle, server: &str) -> Result<core::About, String> {
    let s = app.state::<App>();
    let server = core::normalize_server(server)?;
    let about = core::about(&server)?;
    let mut st = s.settings.lock().unwrap().clone();
    if st.server.as_deref() != Some(server.as_str()) {
        // Another server: its own keys, its own device key.
        if let Some(old) = &st.server {
            forget_key(old);
        }
        st = core::Settings { server: Some(server.clone()), ..Default::default() };
    }
    st.issuer_keys = core::pin_keys(&st.issuer_keys, &about.issuer_keys)?;
    st.save(&s.settings_path)?;
    *s.settings.lock().unwrap() = st;
    Ok(about)
}

/// Device verification: the one-time pairing string becomes this computer's device key.
#[tauri::command]
async fn pair(app: AppHandle, pairing: String) -> Result<String, String> {
    blocking(move || pair_now(&app, &pairing)).await
}

fn pair_now(app: &AppHandle, pairing: &str) -> Result<String, String> {
    let s = app.state::<App>();
    let mut st = s.settings.lock().unwrap().clone();
    let server = st.server.clone().ok_or("Kết nối máy chủ trước")?;
    let p = core::pair(&server, pairing)?;
    key_entry(&server)?.set_password(&p.token).map_err(|e| format!("Không lưu được khóa thiết bị vào kho khóa của Windows: {e}"))?;
    st.device_name = Some(p.name.clone());
    st.save(&s.settings_path)?;
    *s.settings.lock().unwrap() = st;
    Ok(p.name)
}

#[derive(Serialize)]
struct Hardware {
    info: core::DeviceInfo,
    now: core::Sample,
}

#[tauri::command]
async fn hardware() -> Result<Hardware, String> {
    blocking(|| Ok(Hardware { info: core::device_info(), now: core::sample() })).await
}

fn navigate(w: &WebviewWindow, url: &str) -> Result<(), String> {
    w.navigate(Url::parse(url).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_maris(app: AppHandle, s: State<'_, App>) -> Result<(), String> {
    let server = s.settings.lock().unwrap().server.clone().ok_or("Kết nối máy chủ trước")?;
    let w = app.get_webview_window("main").ok_or("Không thấy cửa sổ")?;
    navigate(&w, &format!("{server}/"))
}

fn check_update_now(app: &AppHandle) -> Result<Option<core::Update>, String> {
    let s = app.state::<App>();
    let st = s.settings.lock().unwrap().clone();
    let server = st.server.ok_or("Kết nối máy chủ trước")?;
    let key = device_key(&server).ok_or("Xác thực thiết bị trước để nhận cập nhật")?;
    let u = core::check_update(&server, &key, &st.issuer_keys, core::VERSION)?;
    *s.update.lock().unwrap() = u.clone();
    Ok(u)
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<core::Update>, String> {
    blocking(move || check_update_now(&app)).await
}

/// Downloads the signed installer, checks it, starts it and closes this program.
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    blocking(move || install_update_now(&app)).await
}

fn install_update_now(app: &AppHandle) -> Result<(), String> {
    let s = app.state::<App>();
    let u = s.update.lock().unwrap().clone().ok_or("Không có bản cập nhật")?;
    let server = s.settings.lock().unwrap().server.clone().ok_or("Kết nối máy chủ trước")?;
    let key = device_key(&server).ok_or("Xác thực thiết bị trước")?;
    let dir = std::env::temp_dir().join("maris-desktop-update");
    let file = core::download_update(&server, &key, &u, &dir)?;
    std::process::Command::new(&file).spawn().map_err(|e| format!("Không chạy được bộ cài: {e}"))?;
    app.exit(0);
    Ok(())
}

fn offer_update(app: &AppHandle) {
    let Ok(Some(u)) = check_update_now(app) else { return };
    let h = app.clone();
    app.dialog()
        .message(format!("Có MARIS Desktop Pro {} (đang dùng {}).\n\n{}\n\nBản cập nhật đã được quản trị viên duyệt và có chữ ký hợp lệ. Cập nhật ngay?", u.version, core::VERSION, u.changelog))
        .title("Cập nhật MARIS Desktop Pro")
        .buttons(MessageDialogButtons::OkCancelCustom("Cập nhật".into(), "Để sau".into()))
        .show(move |yes| {
            if yes {
                std::thread::spawn(move || {
                    if let Err(e) = install_update_now(&h) {
                        h.dialog().message(e).title("Không cập nhật được").show(|_| {});
                    }
                });
            }
        });
}

/// Reports this computer's resources while paired (it shows on MARIS: Hạ tầng) and looks for
/// updates now and then. A revoked key is forgotten.
fn background(app: AppHandle) {
    std::thread::spawn(move || {
        let mut next_update = Instant::now() + Duration::from_secs(20);
        loop {
            let mut wait = Duration::from_secs(60);
            let server = app.state::<App>().settings.lock().unwrap().server.clone();
            if let Some(server) = server {
                if let Some(key) = device_key(&server) {
                    match core::heartbeat(&server, &key, &core::sample()) {
                        Ok(b) => wait = Duration::from_secs(b.heartbeat_sec.clamp(15, 300)),
                        Err(core::HeartbeatError::Revoked) => forget_key(&server),
                        Err(core::HeartbeatError::Other(_)) => {}
                    }
                    if Instant::now() >= next_update {
                        offer_update(&app);
                        next_update = Instant::now() + UPDATE_EVERY;
                    }
                }
            }
            std::thread::sleep(wait);
        }
    });
}

/// `--version`; `--self-test` stores, reads and deletes a key in the OS credential store.
fn cli() -> Option<i32> {
    let arg = std::env::args().nth(1)?;
    match arg.as_str() {
        "--version" => {
            println!("MARIS Desktop Pro {}", core::VERSION);
            Some(0)
        }
        "--self-test" => {
            let r = (|| -> Result<(), String> {
                let e = keyring::Entry::new(KEYRING_SERVICE, "self-test").map_err(|e| e.to_string())?;
                e.set_password("thu").map_err(|e| e.to_string())?;
                let back = e.get_password().map_err(|e| e.to_string())?;
                e.delete_credential().map_err(|e| e.to_string())?;
                if back != "thu" {
                    return Err("credential store returned another value".into());
                }
                let s = core::sample();
                if s.ram_total_mb.unwrap_or(0) == 0 {
                    return Err("no hardware report".into());
                }
                Ok(())
            })();
            match r {
                Ok(()) => {
                    println!("self-test ok {}", core::VERSION);
                    Some(0)
                }
                Err(e) => {
                    eprintln!("self-test failed: {e}");
                    Some(1)
                }
            }
        }
        _ => None,
    }
}

fn main() {
    if let Some(code) = cli() {
        std::process::exit(code);
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let path = app.path().app_config_dir()?.join("settings.json");
            app.manage(App { settings: Mutex::new(core::Settings::load(&path)), settings_path: path, home: Mutex::new(None), update: Mutex::new(None) });
            let w = app.get_webview_window("main").expect("main window");
            *app.state::<App>().home.lock().unwrap() = w.url().ok();

            let h = app.handle();
            let setup = MenuItem::with_id(h, "setup", "Kết nối và thiết bị", true, None::<&str>)?;
            let update = MenuItem::with_id(h, "update", "Kiểm tra cập nhật", true, None::<&str>)?;
            let open = MenuItem::with_id(h, "open", "Mở MARIS", true, None::<&str>)?;
            let quit = PredefinedMenuItem::quit(h, Some("Thoát"))?;
            let maris = Submenu::with_items(h, "MARIS", true, &[&open, &setup, &update, &PredefinedMenuItem::separator(h)?, &quit])?;
            app.set_menu(Menu::with_items(h, &[&maris])?)?;
            background(app.handle().clone());
            Ok(())
        })
        .on_menu_event(|app, e| {
            let Some(w) = app.get_webview_window("main") else { return };
            match e.id().as_ref() {
                "setup" => {
                    if let Some(mut home) = app.state::<App>().home.lock().unwrap().clone() {
                        home.set_query(Some("setup=1"));
                        let _ = w.navigate(home);
                    }
                }
                "open" => {
                    let _ = open_maris(app.clone(), app.state::<App>());
                }
                "update" => {
                    let h = app.clone();
                    std::thread::spawn(move || match check_update_now(&h) {
                        Ok(Some(_)) => offer_update(&h),
                        Ok(None) => h.dialog().message(format!("Đang dùng bản mới nhất ({}).", core::VERSION)).title("Cập nhật").show(|_| {}),
                        Err(e) => h.dialog().message(e).title("Cập nhật").show(|_| {}),
                    });
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![state, connect, pair, hardware, open_maris, check_update, install_update])
        .run(tauri::generate_context!())
        .expect("MARIS Desktop Pro could not start");
}
