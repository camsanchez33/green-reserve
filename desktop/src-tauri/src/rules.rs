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

fn is_site(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && matches!(url.host_str(), Some(h) if h == SITE_HOST || h == "www.greenreserve.app")
}

fn host_is(url: &Url, domain: &str) -> bool {
    matches!(url.host_str(), Some(h) if h == domain || (h.ends_with(domain) && h[..h.len() - domain.len()].ends_with('.')))
}

/// Stripe's hosts (and the captcha Stripe nests in its own frames). Two reasons they never go to the
/// browser from a navigation:
/// 1. Connect onboarding is a same-window navigation (window.location.href to connect.stripe.com) and
///    returns to /api/operator/stripe/callback, which needs the dashboard's sign-in cookie, so the whole
///    round trip must stay in the app's own cookie jar.
/// 2. On macOS (WKWebView) and Linux the navigation hook also sees iframe loads, and the golfer pay
///    pages and the dashboard's card screens load Stripe Elements in iframes (js.stripe.com,
///    m.stripe.network, hooks.stripe.com for 3-D Secure). Sending those to the browser would break the
///    card form and open stray browser tabs.
///
/// Stripe links the site opens with target="_blank" (the Express dashboard, the admin's "Open in
/// Stripe") are new-window requests and still go to the browser (see `new_window`).
fn is_embed_host(url: &Url) -> bool {
    url.scheme() == "https"
        && [
            "stripe.com",
            "stripe.network",
            "stripecdn.com",
            "hcaptcha.com",
        ]
        .iter()
        .any(|d| host_is(url, d))
}

/// The app's own bundled launch/offline page (tauri://localhost on macOS and Linux,
/// http(s)://tauri.localhost on Windows).
fn is_local(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// A navigation in the main frame of an app window (a link without target, a redirect,
/// window.location).
pub fn navigation(area: Area, url: &Url) -> Decision {
    if is_local(url) {
        return Decision::InApp;
    }
    match url.scheme() {
        // about:blank and blob: are produced by the page itself (blank frames, file exports).
        "about" | "blob" => return Decision::InApp,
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
    if is_embed_host(url) {
        return Decision::InApp;
    }
    Decision::Browser
}

/// A request for a new window (target="_blank", window.open). Pages of this app's own area open
/// in another app window (same sign-in); everything else, Stripe included (the Express dashboard
/// login link is a one-time link that works in any browser), opens in the system browser.
pub fn new_window(area: Area, url: &Url) -> Decision {
    if is_site(url) {
        return navigation(area, url);
    }
    match url.scheme() {
        "http" | "https" | "mailto" | "tel" | "sms" => Decision::Browser,
        _ => Decision::Block,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nav(area: Area, s: &str) -> Decision {
        navigation(area, &Url::parse(s).unwrap())
    }
    fn win(area: Area, s: &str) -> Decision {
        new_window(area, &Url::parse(s).unwrap())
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
    fn stripe_stays_in_but_its_new_windows_go_out() {
        assert_eq!(
            nav(Dashboard, "https://connect.stripe.com/setup/e/acct_1/abc"),
            InApp
        );
        assert_eq!(
            nav(
                Dashboard,
                "https://js.stripe.com/v3/elements-inner-card.html"
            ),
            InApp
        );
        assert_eq!(nav(Dashboard, "https://m.stripe.network/inner.html"), InApp);
        assert_eq!(nav(Dashboard, "https://notstripe.com/"), Browser);
        assert_eq!(nav(Dashboard, "https://evilstripe.com/"), Browser);
        assert_eq!(nav(Dashboard, "https://stripe.com.evil.com/"), Browser);
        // window.open of the Express dashboard login link: the browser.
        assert_eq!(
            win(Dashboard, "https://connect.stripe.com/express/acct_1/abc"),
            Browser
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
        assert_eq!(win(Admin, "https://dashboard.stripe.com/payouts"), Browser);
    }

    #[test]
    fn local_and_odd_schemes() {
        assert_eq!(nav(Admin, "tauri://localhost/index.html"), InApp);
        assert_eq!(nav(Admin, "http://tauri.localhost/index.html"), InApp);
        assert_eq!(nav(Dashboard, "https://tauri.localhost/index.html"), InApp);
        assert_eq!(nav(Dashboard, "about:blank"), InApp);
        assert_eq!(nav(Dashboard, "blob:https://greenreserve.app/0b1c"), InApp);
        assert_eq!(nav(Dashboard, "file:///etc/passwd"), Block);
        assert_eq!(nav(Dashboard, "javascript:alert(1)"), Block);
        assert_eq!(win(Dashboard, "file:///etc/passwd"), Block);
        assert_eq!(win(Dashboard, "tauri://localhost/index.html"), Block);
    }

    #[test]
    fn new_windows() {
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
