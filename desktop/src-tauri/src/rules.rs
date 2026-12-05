//! Which addresses stay inside each app's window and which open in the system browser.
//!
//! Pure functions, no Tauri types, so `cargo test` covers them on any machine.
//! The website is the source of truth for sign-in and permissions; this only decides
//! where a page is shown. Nothing here grants access to anything.

use url::Url;

/// The site both apps show.
pub const SITE_HOST: &str = "greenreserve.app";

/// Which of the two apps this binary is (chosen by the bundle identifier in its config).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Area {
    /// "GreenReserve" (app.greenreserve.dashboard): the course dashboard.
    Dashboard,
    /// "GreenReserve Admin" (app.greenreserve.admin): the admin and the owner's door.
    Admin,
}

impl Area {
    pub fn from_identifier(identifier: &str) -> Area {
        if identifier == "app.greenreserve.admin" {
            Area::Admin
        } else {
            Area::Dashboard
        }
    }

    /// Where the window opens. The admin opens /admin, which sends an approved owner device to
    /// /admin/cam and everyone else to /admin/login (OWNER-DOOR-IN-APP), so the employee door
    /// stays reachable.
    pub fn start_url(self) -> &'static str {
        match self {
            Area::Dashboard => "https://greenreserve.app/dashboard",
            Area::Admin => "https://greenreserve.app/admin",
        }
    }

    /// Paths on greenreserve.app shown inside this app's window. Each entry matches the path
    /// itself or anything below it ("/admin" matches "/admin" and "/admin/cam", not "/administer").
    fn site_paths(self) -> &'static [&'static str] {
        match self {
            Area::Dashboard => &[
                "/dashboard",
                // The setup-link landing (onboarding v2); its next page is the dashboard.
                "/setup",
                // The golfer pages the dashboard links to (Your booking page = /courses/<slug>) and
                // the booking flow that continues from them, so staff can book a golfer in the app.
                "/courses",
                "/book",
                "/b",
                "/g",
                "/manage",
                "/pay",
                "/receipt",
                "/checkin",
                "/events",
                "/membership",
                "/statement",
                "/preview",
            ],
            Area::Admin => &["/admin", "/cam"],
        }
    }
}

/// What to do with a URL the window is about to show.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Decision {
    /// Show it in the app window.
    InApp,
    /// Cancel it in the app and hand it to the system browser / mail / phone app.
    Browser,
    /// Cancel it and do nothing (schemes nobody should be sent to from the site).
    Block,
}

fn path_matches(path: &str, prefix: &str) -> bool {
    path == prefix || (path.starts_with(prefix) && path.as_bytes().get(prefix.len()) == Some(&b'/'))
}

/// A blob: address whose origin is the site's own (https, greenreserve.app or www, default port).
fn is_site_origin(url: &Url) -> bool {
    match url.origin() {
        url::Origin::Tuple(scheme, url::Host::Domain(host), port) => {
            scheme == "https"
                && port == 443
                && (host == SITE_HOST || host == "www.greenreserve.app")
        }
        _ => false,
    }
}

fn is_site(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && matches!(url.host_str(), Some(h) if h == SITE_HOST || h == "www.greenreserve.app")
}

/// Connect onboarding. Get paid / Connect Stripe sends the dashboard window itself to
/// connect.stripe.com (window.location.href), and Stripe returns to /api/operator/stripe/callback,
/// which needs the dashboard's sign-in cookie, so the round trip has to stay in the app's own cookie
/// jar. Only that exact host, https, no port, and only in the dashboard app. Every other Stripe page
/// (the Express dashboard, the admin's "Open in Stripe") opens in the browser.
fn is_connect_onboarding(url: &Url) -> bool {
    url.scheme() == "https" && url.port().is_none() && url.host_str() == Some("connect.stripe.com")
}

/// The app's own bundled launch/offline page (tauri://localhost on macOS and Linux,
/// http(s)://tauri.localhost on Windows). Never with a port.
fn is_local(url: &Url) -> bool {
    if url.port().is_some() {
        return false;
    }
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// The page shown in the MAIN frame of an app window (a link without target, a redirect,
/// window.location). This is the allowlist.
pub fn main_frame(area: Area, url: &Url) -> Decision {
    if is_local(url) {
        return Decision::InApp;
    }
    match url.scheme() {
        // about:blank is a window.open('') tab before the page fills it in. Any other about: page is
        // never the window's page.
        "about" => {
            return if url.path() == "blank" {
                Decision::InApp
            } else {
                Decision::Block
            }
        }
        // blob: only from the site's own origin (a file export); a blob made by any other origin is not
        // shown. (Neither ever becomes the page a window returns to: guard.rs.)
        "blob" => {
            return if is_site_origin(url) {
                Decision::InApp
            } else {
                Decision::Block
            }
        }
        "mailto" | "tel" | "sms" => return Decision::Browser,
        "http" | "https" => {}
        _ => return Decision::Block,
    }
    if is_site(url) {
        let path = url.path();
        // Route handlers (sign-out, the Stripe callback, redirects) answer for whichever page
        // called them, and the offline page belongs to every area.
        if path_matches(path, "/api") || path == "/gr-offline.html" {
            return Decision::InApp;
        }
        if area.site_paths().iter().any(|p| path_matches(path, p)) {
            return Decision::InApp;
        }
        return Decision::Browser;
    }
    if area == Area::Dashboard && is_connect_onboarding(url) {
        return Decision::InApp;
    }
    Decision::Browser
}

/// The webview's navigation hook. On Windows (WebView2) it only sees the main frame, so it applies
/// the allowlist. On macOS (WKWebView) and Linux it also sees every iframe and cannot tell which
/// frame it is: the card fields (js.stripe.com), Stripe's helper frame (m.stripe.network) and the
/// card issuer's 3-D Secure page (any bank's host, inside Stripe's frame) must load, so there web
/// pages always pass here and the allowlist is applied to the main frame when its page starts
/// loading (`main_frame`, from the page-load hook in lib.rs).
pub fn navigation_hook(area: Area, url: &Url, hook_sees_frames: bool) -> Decision {
    // Frames also load about:srcdoc (the email previews), about:blank and blob: documents; as the
    // window's own page they are still checked by main_frame at page load.
    if hook_sees_frames && matches!(url.scheme(), "http" | "https" | "about" | "blob") {
        return Decision::InApp;
    }
    main_frame(area, url)
}

/// A request for a new window (target="_blank", window.open). `opener` is the page the asking window
/// is on (the last page it started or finished loading). This app's own pages open in another app window with
/// the same sign-in. A blank window (window.open('') that the page fills in a moment later) does too,
/// but only when the opener is one of this app's own greenreserve.app pages: no other page gets an
/// app window to script. Those windows follow `main_frame` from their first real page on (guard.rs).
/// Everything else, Stripe included, opens in the system browser.
pub fn new_window(area: Area, url: &Url, opener: Option<&Url>) -> Decision {
    if url.scheme() == "about" && url.path() == "blank" {
        let opener_ok =
            matches!(opener, Some(o) if is_site(o) && main_frame(area, o) == Decision::InApp);
        return if opener_ok {
            Decision::InApp
        } else {
            Decision::Block
        };
    }
    if is_site(url) {
        return main_frame(area, url);
    }
    match url.scheme() {
        "http" | "https" | "mailto" | "tel" | "sms" => Decision::Browser,
        _ => Decision::Block,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }
    fn nav(area: Area, s: &str) -> Decision {
        main_frame(area, &u(s))
    }
    fn win(area: Area, s: &str) -> Decision {
        let opener = match area {
            Dashboard => u("https://greenreserve.app/dashboard/setup"),
            Admin => u("https://greenreserve.app/admin/onboarding"),
        };
        new_window(area, &u(s), Some(&opener))
    }
    use Area::*;
    use Decision::*;

    #[test]
    fn identifiers() {
        assert_eq!(Area::from_identifier("app.greenreserve.admin"), Admin);
        assert_eq!(
            Area::from_identifier("app.greenreserve.dashboard"),
            Dashboard
        );
        assert_eq!(Admin.start_url(), "https://greenreserve.app/admin");
        assert_eq!(Dashboard.start_url(), "https://greenreserve.app/dashboard");
    }

    #[test]
    fn dashboard_stays_on_its_pages() {
        assert_eq!(nav(Dashboard, "https://greenreserve.app/dashboard"), InApp);
        assert_eq!(
            nav(
                Dashboard,
                "https://greenreserve.app/dashboard/money?tab=payouts&stripe=success"
            ),
            InApp
        );
        assert_eq!(
            nav(Dashboard, "https://greenreserve.app/dashboard/login"),
            InApp
        );
        assert_eq!(
            nav(Dashboard, "https://greenreserve.app/courses/pine-hills"),
            InApp
        );
        assert_eq!(
            nav(Dashboard, "https://greenreserve.app/receipt/abc"),
            InApp
        );
        assert_eq!(nav(Dashboard, "https://greenreserve.app/setup?t=x"), InApp);
        assert_eq!(
            nav(Dashboard, "https://www.greenreserve.app/dashboard"),
            InApp
        );
        assert_eq!(
            nav(
                Dashboard,
                "https://greenreserve.app/api/operator/stripe/callback?accountId=acct_1&from=setup"
            ),
            InApp
        );
    }

    #[test]
    fn dashboard_sends_the_rest_to_the_browser() {
        assert_eq!(nav(Dashboard, "https://greenreserve.app/"), Browser);
        assert_eq!(
            nav(Dashboard, "https://greenreserve.app/for-courses"),
            Browser
        );
        assert_eq!(nav(Dashboard, "https://greenreserve.app/privacy"), Browser);
        assert_eq!(
            nav(Dashboard, "https://greenreserve.app/operator-agreement"),
            Browser
        );
        assert_eq!(nav(Dashboard, "https://greenreserve.app/admin"), Browser);
        assert_eq!(
            nav(Dashboard, "https://greenreserve.app/dashboardx"),
            Browser
        );
        assert_eq!(nav(Dashboard, "https://greenreserve.app/booking"), Browser);
        assert_eq!(nav(Dashboard, "https://example.com/"), Browser);
        assert_eq!(nav(Dashboard, "http://greenreserve.app/dashboard"), Browser);
        assert_eq!(
            nav(Dashboard, "https://greenreserve.app:8443/dashboard"),
            Browser
        );
        assert_eq!(
            nav(Dashboard, "https://greenreserve.app.evil.com/dashboard"),
            Browser
        );
        assert_eq!(nav(Dashboard, "mailto:help@example.com"), Browser);
        assert_eq!(nav(Dashboard, "tel:+15555550100"), Browser);
    }

    #[test]
    fn only_connect_onboarding_stays_in_and_only_in_the_dashboard() {
        assert_eq!(
            nav(Dashboard, "https://connect.stripe.com/setup/e/acct_1/abc"),
            InApp
        );
        assert_eq!(
            nav(
                Dashboard,
                "https://connect.stripe.com:8443/setup/e/acct_1/abc"
            ),
            Browser
        );
        assert_eq!(
            nav(Dashboard, "http://connect.stripe.com/setup/e/acct_1/abc"),
            Browser
        );
        assert_eq!(
            nav(Admin, "https://connect.stripe.com/setup/e/acct_1/abc"),
            Browser
        );
        assert_eq!(nav(Dashboard, "https://dashboard.stripe.com/"), Browser);
        assert_eq!(
            nav(
                Dashboard,
                "https://js.stripe.com/v3/elements-inner-card.html"
            ),
            Browser
        );
        assert_eq!(
            nav(Dashboard, "https://connect.stripe.com.evil.com/"),
            Browser
        );
        // window.open of the Express dashboard login link: the browser.
        assert_eq!(
            win(Dashboard, "https://connect.stripe.com/express/acct_1/abc"),
            Browser
        );
        assert_eq!(win(Admin, "https://dashboard.stripe.com/payouts"), Browser);
    }

    #[test]
    fn frames_load_where_the_hook_sees_them_and_the_main_frame_is_still_checked() {
        // macOS / Linux: an issuer's 3-D Secure page inside Stripe's frame, and Stripe's own frames.
        for s in [
            "https://acs.somebank.com/3ds/challenge",
            "https://js.stripe.com/v3/elements-inner-card.html",
            "https://m.stripe.network/inner.html",
            "https://hooks.stripe.com/3d_secure_2/hosted",
        ] {
            assert_eq!(navigation_hook(Dashboard, &u(s), true), InApp, "{s}");
            assert_eq!(navigation_hook(Admin, &u(s), true), InApp, "{s}");
            // ...but as the page of the window it is bounced to the browser.
            assert_eq!(main_frame(Dashboard, &u(s)), Browser, "{s}");
        }
        // Windows: the hook sees only the main frame and is the allowlist.
        assert_eq!(
            navigation_hook(Dashboard, &u("https://acs.somebank.com/3ds"), false),
            Browser
        );
        assert_eq!(
            navigation_hook(Dashboard, &u("https://greenreserve.app/dashboard"), false),
            InApp
        );
        // Non-web schemes are decided in the hook on every platform.
        assert_eq!(
            navigation_hook(Dashboard, &u("mailto:a@b.c"), true),
            Browser
        );
        assert_eq!(
            navigation_hook(Dashboard, &u("file:///etc/passwd"), true),
            Block
        );
    }

    #[test]
    fn admin_stays_on_its_pages() {
        assert_eq!(nav(Admin, "https://greenreserve.app/admin"), InApp);
        assert_eq!(nav(Admin, "https://greenreserve.app/admin/login"), InApp);
        assert_eq!(
            nav(Admin, "https://greenreserve.app/admin/cam?source=app"),
            InApp
        );
        assert_eq!(nav(Admin, "https://greenreserve.app/cam"), InApp);
        assert_eq!(
            nav(Admin, "https://greenreserve.app/api/admin/logout"),
            InApp
        );
        assert_eq!(nav(Admin, "https://greenreserve.app/dashboard"), Browser);
        assert_eq!(
            nav(Admin, "https://greenreserve.app/courses/pine-hills"),
            Browser
        );
        assert_eq!(nav(Admin, "https://greenreserve.app/"), Browser);
    }

    #[test]
    fn local_and_odd_schemes() {
        assert_eq!(nav(Admin, "tauri://localhost/index.html"), InApp);
        assert_eq!(nav(Admin, "http://tauri.localhost/index.html"), InApp);
        assert_eq!(nav(Dashboard, "https://tauri.localhost/index.html"), InApp);
        assert_eq!(
            nav(Dashboard, "http://tauri.localhost:8080/index.html"),
            Browser
        );
        assert_eq!(nav(Dashboard, "tauri://localhost:1/index.html"), Block);
        assert_eq!(nav(Dashboard, "about:blank"), InApp);
        assert_eq!(nav(Dashboard, "blob:https://greenreserve.app/0b1c"), InApp);
        assert_eq!(nav(Admin, "blob:https://www.greenreserve.app/0b1c"), InApp);
        // blob: from anywhere else, or the site on another port or over http: not shown.
        assert_eq!(nav(Dashboard, "blob:https://example.com/0b1c"), Block);
        assert_eq!(
            nav(Dashboard, "blob:https://greenreserve.app:8443/0b1c"),
            Block
        );
        assert_eq!(nav(Dashboard, "blob:http://greenreserve.app/0b1c"), Block);
        assert_eq!(
            nav(Dashboard, "blob:https://greenreserve.app.evil.com/0b1c"),
            Block
        );
        assert_eq!(nav(Dashboard, "blob:null/0b1c"), Block);
        // Only about:blank among about: pages.
        assert_eq!(nav(Dashboard, "about:srcdoc"), Block);
        assert_eq!(nav(Dashboard, "about:config"), Block);
        // ...but frames may load them where the hook sees frames (the email preview is about:srcdoc).
        assert_eq!(navigation_hook(Dashboard, &u("about:srcdoc"), true), InApp);
        assert_eq!(navigation_hook(Dashboard, &u("about:srcdoc"), false), Block);
        assert_eq!(nav(Dashboard, "file:///etc/passwd"), Block);
        assert_eq!(nav(Dashboard, "javascript:alert(1)"), Block);
        assert_eq!(win(Dashboard, "file:///etc/passwd"), Block);
        assert_eq!(win(Dashboard, "tauri://localhost/index.html"), Block);
    }

    #[test]
    fn new_windows() {
        // window.open('', '_blank') then tab.location = ... (PageReviewStep, the receipt print, the
        // admin's call cards): a real window, so the page doesn't think it was blocked.
        assert_eq!(win(Dashboard, "about:blank"), InApp);
        assert_eq!(win(Admin, "about:blank"), InApp);
        assert_eq!(win(Dashboard, "about:srcdoc"), Block);
        // ...but only for this app's own pages: a blank window from a disallowed opener (a page that
        // slipped into the window, the other app's pages, the launch page, nothing loaded yet) is refused.
        let blank = u("about:blank");
        for opener in [
            "https://example.com/",
            "https://connect.stripe.com/setup/e/acct_1/abc",
            "https://greenreserve.app/for-courses",
            "https://greenreserve.app/admin",
            "tauri://localhost/index.html",
            "about:blank",
        ] {
            assert_eq!(
                new_window(Dashboard, &blank, Some(&u(opener))),
                Block,
                "{opener}"
            );
        }
        assert_eq!(new_window(Dashboard, &blank, None), Block);
        assert_eq!(
            new_window(
                Admin,
                &blank,
                Some(&u("https://greenreserve.app/dashboard"))
            ),
            Block
        );
        assert_eq!(
            win(Dashboard, "https://greenreserve.app/courses/pine-hills"),
            InApp
        );
        assert_eq!(
            win(Dashboard, "https://greenreserve.app/for-courses"),
            Browser
        );
        assert_eq!(
            win(Admin, "https://greenreserve.app/courses/pine-hills"),
            Browser
        );
        assert_eq!(
            win(Admin, "https://greenreserve.app/admin/courses/1"),
            InApp
        );
        assert_eq!(win(Admin, "mailto:a@b.c"), Browser);
    }
}
