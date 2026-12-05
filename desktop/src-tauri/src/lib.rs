//! GreenReserve's desktop apps. One codebase, two bundles: the config passed to `tauri build`
//! (tauri.dashboard.conf.json or tauri.admin.conf.json) sets the name and bundle identifier, and the
//! identifier picks the area (rules.rs). The window shows the live site; the app adds its own
//! cookie jar, a launch and offline page, window memory, one instance, and signed updates.

mod rules;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use rules::{Area, Decision};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::window::Color;
use tauri::{AppHandle, Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;
use tauri_plugin_window_state::StateFlags;

/// The launch background, the same charcoal as the site's opening splash (OPEN-SMOOTH).
const CHARCOAL: Color = Color(0x1D, 0x1E, 0x1D, 0xFF);
const HEALTH_URL: &str = "https://greenreserve.app/api/health";
/// How often a long-running app (the pro shop leaves it open all day) looks for an update.
const UPDATE_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

static PAGE_WINDOWS: AtomicUsize = AtomicUsize::new(0);

/// Hands a URL to the system browser, mail or phone app.
fn open_outside<R: Runtime>(app: &AppHandle<R>, url: &Url) {
    if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
        eprintln!("could not open {} outside the app: {e}", url.scheme());
    }
}

/// Picks a free file name in the Downloads folder ("report.csv", then "report (1).csv", ...).
fn download_path(dir: &Path, suggested: &Path) -> PathBuf {
    let name = suggested
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "download".into());
    let first = dir.join(&name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")),
        _ => (name.clone(), String::new()),
    };
    (1..1000)
        .map(|i| dir.join(format!("{stem} ({i}){ext}")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

/// Scripts the app adds to its pages. They never reach a page off greenreserve.app or the app's own
/// launch page.
fn init_script(area: Area, app_name: &str) -> String {
    let launch = format!(
        r#"(function(){{var l=location;if(l.protocol==='tauri:'||l.hostname==='tauri.localhost'){{window.__GR_APP__={{start:{start:?},health:{health:?},name:{name:?}}};}}}})();"#,
        start = area.start_url(),
        health = HEALTH_URL,
        name = app_name,
    );
    // The owner's door. /admin sends an APPROVED owner device to /admin/cam, but on a fresh install
    // nothing is approved yet and the employee sign-in page never links to the owner's (OWNER-DOOR-IN-APP),
    // so the admin app has a keyboard shortcut instead: Ctrl+Shift+O (Cmd+Shift+O on a Mac).
    let owner = match area {
        Area::Admin => {
            r#"(function(){if(location.hostname!=='greenreserve.app')return;addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&e.shiftKey&&!e.altKey&&(e.key==='O'||e.key==='o')){e.preventDefault();location.assign('/admin/cam?source=app');}},true);})();"#
        }
        Area::Dashboard => "",
    };
    format!("{launch}{owner}")
}

/// One app window. "main" is the window the app opens with; "page-N" windows hold this app's own pages
/// that the site opens with target="_blank" (the dashboard's "Your booking page"), sharing the sign-in.
fn build_window<R: Runtime>(
    app: &AppHandle<R>,
    area: Area,
    label: &str,
    url: WebviewUrl,
) -> tauri::Result<WebviewWindow<R>> {
    let name = app.package_info().name.clone();
    let nav_app = app.clone();
    let win_app = app.clone();
    let dl_dir = app.path().download_dir().ok();

    WebviewWindowBuilder::new(app, label, url)
        .title(&name)
        .inner_size(1280.0, 820.0)
        .min_inner_size(960.0, 640.0)
        .center()
        .background_color(CHARCOAL)
        // No inspector in a release build (tauri's "devtools" feature is off, and this says so again).
        .devtools(cfg!(debug_assertions))
        .initialization_script(init_script(area, &name))
        .on_navigation(move |url| match rules::navigation(area, url) {
            Decision::InApp => true,
            Decision::Browser => {
                open_outside(&nav_app, url);
                false
            }
            Decision::Block => false,
        })
        .on_new_window(move |url, _features| {
            match rules::new_window(area, &url) {
                Decision::InApp => {
                    // Built off the webview's own callback: creating a webview inside it can deadlock
                    // WebView2 on Windows.
                    let app = win_app.clone();
                    tauri::async_runtime::spawn(async move {
                        let n = PAGE_WINDOWS.fetch_add(1, Ordering::Relaxed) + 1;
                        let label = format!("page-{n}");
                        if let Err(e) = build_window(&app, area, &label, WebviewUrl::External(url))
                        {
                            eprintln!("could not open a page window: {e}");
                        }
                    });
                }
                Decision::Browser => open_outside(&win_app, &url),
                Decision::Block => {}
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_webview, event| {
            // File exports (CSV, receipts) go to the Downloads folder, never over an existing file.
            if let DownloadEvent::Requested { destination, .. } = event {
                if let Some(dir) = &dl_dir {
                    *destination = download_path(dir, destination);
                }
            }
            true
        })
        .build()
}

/// Looks for a signed update; when one is downloaded, asks before restarting. "Later" is asked again
/// at the next launch, or at the next check if the app stays open.
fn watch_for_updates<R: Runtime>(app: AppHandle<R>) {
    std::thread::spawn(move || {
        let mut declined: Option<String> = None;
        loop {
            let result = tauri::async_runtime::block_on(async {
                let Some(update) = app.updater()?.check().await? else {
                    return Ok::<_, tauri_plugin_updater::Error>(None);
                };
                if declined.as_deref() == Some(update.version.as_str()) {
                    return Ok(None);
                }
                let bytes = update.download(|_, _| {}, || {}).await?;
                Ok(Some((update, bytes)))
            });
            match result {
                Ok(Some((update, bytes))) => {
                    let name = app.package_info().name.clone();
                    let restart = app
                        .dialog()
                        .message(format!(
                            "A new version of {name} ({}) is ready. Restart now to use it?",
                            update.version
                        ))
                        .title("Update ready")
                        .buttons(MessageDialogButtons::OkCancelCustom(
                            "Restart now".into(),
                            "Later".into(),
                        ))
                        .blocking_show();
                    if restart {
                        // On Windows the installer closes the app itself and opens it again.
                        match update.install(bytes) {
                            Ok(()) => app.restart(),
                            Err(e) => eprintln!("update install failed: {e}"),
                        }
                    } else {
                        declined = Some(update.version.clone());
                    }
                }
                Ok(None) => {}
                // Offline, GitHub unreachable, or a bad signature: try again at the next check.
                Err(e) => eprintln!("update check failed: {e}"),
            }
            std::thread::sleep(UPDATE_EVERY);
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // First: a second launch focuses the open window instead of starting another copy.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .with_filter(|label| label == "main")
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let area = Area::from_identifier(&app.config().identifier);
            build_window(
                app.handle(),
                area,
                "main",
                WebviewUrl::App("index.html".into()),
            )?;
            if !cfg!(debug_assertions) {
                watch_for_updates(app.handle().clone());
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running GreenReserve");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downloads_never_overwrite() {
        let dir = std::env::temp_dir().join(format!("gr-dl-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = download_path(&dir, Path::new("bookings.csv"));
        assert_eq!(p, dir.join("bookings.csv"));
        std::fs::write(&p, "x").unwrap();
        assert_eq!(
            download_path(&dir, Path::new("/somewhere/bookings.csv")),
            dir.join("bookings (1).csv")
        );
        assert_eq!(download_path(&dir, Path::new("")), dir.join("download"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn scripts_name_the_right_door() {
        let admin = init_script(Area::Admin, "GreenReserve Admin");
        assert!(admin.contains("\"https://greenreserve.app/admin\""));
        assert!(admin.contains("/admin/cam?source=app"));
        let dash = init_script(Area::Dashboard, "GreenReserve");
        assert!(dash.contains("\"https://greenreserve.app/dashboard\""));
        assert!(!dash.contains("/admin/cam"));
    }
}
