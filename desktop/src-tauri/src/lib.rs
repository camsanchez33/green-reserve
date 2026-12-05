//! GreenReserve's desktop apps. One codebase, two bundles: the config passed to `tauri build`
//! (tauri.dashboard.conf.json or tauri.admin.conf.json) sets the name and bundle identifier, and the
//! identifier picks the area (rules.rs). The window shows the live site; the app adds its own
//! cookie jar, a launch and offline page, window memory, one instance, and signed updates.

mod rules;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rules::{Area, Decision};
use tauri::webview::{DownloadEvent, NewWindowFeatures, NewWindowResponse, PageLoadEvent};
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

/// The webview's navigation hook sees iframes too everywhere except Windows (see rules::navigation_hook).
const HOOK_SEES_FRAMES: bool = !cfg!(windows);

/// What a window has shown, for sending it back after a page it must not show.
#[derive(Default)]
struct PageState {
    /// The last page of this app it finished showing (never about:blank).
    last_good: Option<Url>,
    /// The last page handed to the browser from the page-load hook (one hand-off per page, not two).
    bounced: Option<Url>,
}

/// A "page-N" window that never showed a page of its own (a window.open('') tab whose first real page
/// went to the browser) is closed rather than left blank.
fn close_if_blank<R: Runtime>(app: &AppHandle<R>, label: &str, state: &Mutex<PageState>) {
    let blank = state.lock().map(|s| s.last_good.is_none()).unwrap_or(false);
    if label != "main" && blank {
        let app = app.clone();
        let label = label.to_string();
        // Off the webview's own callback: closing a webview inside it can deadlock.
        tauri::async_runtime::spawn(async move {
            if let Some(w) = app.get_webview_window(&label) {
                let _ = w.close();
            }
        });
    }
}

/// One app window. "main" is the window the app opens with; "page-N" windows are the ones the site
/// opens itself (target="_blank" to its own pages, window.open('') that it fills a moment later). They
/// share the sign-in and follow the same rules.
fn build_window<R: Runtime>(
    app: &AppHandle<R>,
    area: Area,
    label: &str,
    url: WebviewUrl,
    features: Option<NewWindowFeatures>,
) -> tauri::Result<WebviewWindow<R>> {
    let name = app.package_info().name.clone();
    let dl_dir = app.path().download_dir().ok();
    let state = Arc::new(Mutex::new(PageState::default()));

    let nav_app = app.clone();
    let nav_state = state.clone();
    let nav_label = label.to_string();
    let win_app = app.clone();
    let load_app = app.clone();
    let load_state = state;
    let load_label = label.to_string();

    let mut builder = WebviewWindowBuilder::new(app, label, url)
        .title(&name)
        .inner_size(1280.0, 820.0)
        .min_inner_size(960.0, 640.0)
        .center()
        .background_color(CHARCOAL)
        // No inspector in a release build (tauri's "devtools" feature is off, and this says so again).
        .devtools(cfg!(debug_assertions))
        // Leave drag and drop to the page: Tauri's own file-drop handler would swallow HTML5 drag and
        // drop on Windows (moving a group on the tee sheet, dropping files on the upload boxes).
        .disable_drag_drop_handler()
        .initialization_script(init_script(area, &name))
        .on_navigation(
            move |url| match rules::navigation_hook(area, url, HOOK_SEES_FRAMES) {
                Decision::InApp => true,
                Decision::Browser => {
                    open_outside(&nav_app, url);
                    close_if_blank(&nav_app, &nav_label, &nav_state);
                    false
                }
                Decision::Block => false,
            },
        )
        .on_page_load(move |window, payload| {
            // Only the main frame's page reaches this hook. Where the navigation hook let every web
            // address through (macOS, Linux), this is where the allowlist holds: a page this app must not
            // show goes to the browser and the window goes back to the last page it showed.
            let url = payload.url().clone();
            let decision = rules::main_frame(area, &url);
            let Ok(mut st) = load_state.lock() else {
                return;
            };
            if decision == Decision::InApp {
                if payload.event() == PageLoadEvent::Finished && url.scheme() != "about" {
                    st.last_good = Some(url);
                    st.bounced = None;
                }
                return;
            }
            if !HOOK_SEES_FRAMES || st.bounced.as_ref() == Some(&url) {
                return;
            }
            st.bounced = Some(url.clone());
            if decision == Decision::Browser {
                open_outside(&load_app, &url);
            }
            match st.last_good.clone() {
                Some(back) => {
                    tauri::async_runtime::spawn(async move {
                        let _ = window.navigate(back);
                    });
                }
                None => {
                    drop(st);
                    close_if_blank(&load_app, &load_label, &load_state);
                }
            }
        })
        .on_new_window(move |url, features| {
            match rules::new_window(area, &url) {
                Decision::InApp => {
                    // A real window, handed back to the page (window.open returns it), so a page that
                    // opens a blank tab and fills it in works. The platform loads the address into it.
                    let n = PAGE_WINDOWS.fetch_add(1, Ordering::Relaxed) + 1;
                    let blank = WebviewUrl::External("about:blank".parse().expect("about:blank"));
                    match build_window(&win_app, area, &format!("page-{n}"), blank, Some(features))
                    {
                        Ok(window) => return NewWindowResponse::Create { window },
                        Err(e) => eprintln!("could not open a page window: {e}"),
                    }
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
        });
    if let Some(features) = features {
        // Same browser profile as the window that asked (required for a returned window), and its
        // size and position if the page gave them.
        builder = builder.window_features(features);
    }
    builder.build()
}

/// Brings the app forward: the main window, or any open window if the main one was closed.
fn focus_any<R: Runtime>(app: &AppHandle<R>) {
    let w = app
        .get_webview_window("main")
        .or_else(|| app.webview_windows().into_values().next());
    if let Some(w) = w {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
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
            focus_any(app)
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
                None,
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
