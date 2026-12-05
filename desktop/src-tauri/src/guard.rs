//! Keeps each app window on its own pages: what to do when a page the window must not show starts or
//! finishes loading, when a check comes due, and when the navigation hook refused a page.
//!
//! Pure (no Tauri types, time passed in as milliseconds), so every sequence is unit-tested. lib.rs feeds
//! it the webview's events and carries out the actions.
//!
//! Containment never depends on the page's cooperation. The bounce back is a native load of the last
//! good page; by the time the window reports the disallowed page it may already have loaded and run
//! script, so the bounce is not trusted to work. Only an allowed page finishing ends it. If a
//! disallowed page loads again while it is pending, or it is still pending when the grace runs out
//! (whatever the window's address reads, or if it can't be read), the window is closed (the main
//! window is rebuilt at the app's launch page). A page can cancel a navigation; it can't cancel that.

use url::Url;

use crate::rules::Decision;

/// How long a bounce may take before the window is closed instead.
pub const BOUNCE_GRACE_MS: u64 = 3_000;
/// How long a page window may sit at about:blank (window.open('') that the page never filled in, or a
/// tab the site tried to close) before it is closed.
pub const BLANK_TIMEOUT_MS: u64 = 5_000;
/// At most one browser hand-off per window in this time...
pub const HANDOFF_GAP_MS: u64 = 1_500;
/// ...and the same address not twice in this time (a real second click a few seconds later still works).
pub const HANDOFF_SAME_URL_MS: u64 = 3_000;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Action {
    /// Hand the address to the system browser / mail / phone app.
    OpenOutside(Url),
    /// Load this page in the window (a native load; the page being replaced may already have run script).
    ReplaceWith(Url),
    /// Close the window; for the main window, rebuild it at the launch page.
    Contain,
    /// Call `check` again after this many milliseconds.
    CheckAfter(u64),
}

#[derive(Debug)]
pub struct Guard {
    is_main: bool,
    created_ms: u64,
    /// The last page of this app the window finished showing (never about:blank).
    last_good: Option<Url>,
    /// The page the window last started or finished loading, allowed or not.
    current: Option<Url>,
    /// An allowed real page (not about:/blob:) has started loading in this window at least once.
    had_real_page: bool,
    /// When a bounce back to `last_good` was started, until an allowed page finishes loading.
    bounce_since: Option<u64>,
    last_handoff: Option<(Url, u64)>,
    /// Contained: this guard's window is gone, ignore anything still in flight for it.
    closed: bool,
}

/// A page a window may return to: a real page, never about: or blob:.
fn can_return_to(url: &Url) -> bool {
    !matches!(url.scheme(), "about" | "blob")
}

impl Guard {
    /// The window the app opens with (it starts at the launch page).
    pub fn main(now: u64) -> Guard {
        Guard::new(true, now)
    }

    /// A window the site opened. It gets a check at BLANK_TIMEOUT_MS in case it stays blank.
    pub fn page(now: u64) -> (Guard, Vec<Action>) {
        (
            Guard::new(false, now),
            vec![Action::CheckAfter(BLANK_TIMEOUT_MS)],
        )
    }

    fn new(is_main: bool, now: u64) -> Guard {
        Guard {
            is_main,
            created_ms: now,
            last_good: None,
            current: None,
            had_real_page: false,
            bounce_since: None,
            last_handoff: None,
            closed: false,
        }
    }

    pub fn is_main(&self) -> bool {
        self.is_main
    }

    pub fn is_closed(&self) -> bool {
        self.closed
    }

    /// The page this window last started or finished loading (the opener check for new windows).
    pub fn current(&self) -> Option<&Url> {
        self.current.as_ref()
    }

    /// Whether to hand `url` to the browser now (dedupe and rate limit per window).
    fn handoff(&mut self, url: &Url, now: u64) -> bool {
        if let Some((last, at)) = &self.last_handoff {
            let since = now.saturating_sub(*at);
            if since < HANDOFF_GAP_MS || (last == url && since < HANDOFF_SAME_URL_MS) {
                return false;
            }
        }
        self.last_handoff = Some((url.clone(), now));
        true
    }

    fn contain(&mut self, mut actions: Vec<Action>) -> Vec<Action> {
        self.closed = true;
        actions.push(Action::Contain);
        actions
    }

    /// The navigation hook refused `url` (Windows, and non-web schemes everywhere).
    pub fn on_hook_refused(&mut self, url: &Url, decision: Decision, now: u64) -> Vec<Action> {
        if self.closed {
            return vec![];
        }
        let mut actions = vec![];
        if decision == Decision::Browser && self.handoff(url, now) {
            actions.push(Action::OpenOutside(url.clone()));
        }
        // A blank page window whose first real page went elsewhere has nothing to show.
        if !self.is_main && self.last_good.is_none() {
            return self.contain(actions);
        }
        actions
    }

    /// The page asked for a new window that belongs in the browser (target="_blank", window.open):
    /// handed off, within the same per-window limit.
    pub fn on_new_window_refused(&mut self, url: &Url, now: u64) -> Vec<Action> {
        if !self.closed && self.handoff(url, now) {
            return vec![Action::OpenOutside(url.clone())];
        }
        vec![]
    }

    /// The window's own page (main frame) started or finished loading `url`; `decision` is
    /// rules::main_frame for it.
    pub fn on_page(
        &mut self,
        url: &Url,
        decision: Decision,
        finished: bool,
        now: u64,
    ) -> Vec<Action> {
        if self.closed {
            return vec![];
        }
        // The opener check for new windows uses this, so it moves as soon as a page starts loading.
        self.current = Some(url.clone());
        if decision == Decision::InApp {
            if can_return_to(url) {
                self.had_real_page = true;
            }
            // Only an allowed real page that finished loading ends a pending bounce (a check reading the
            // window's address never does: guard against a page that only looks right).
            if finished && can_return_to(url) {
                self.last_good = Some(url.clone());
                self.bounce_since = None;
            }
            return vec![];
        }
        let mut actions = vec![];
        if decision == Decision::Browser && self.handoff(url, now) {
            actions.push(Action::OpenOutside(url.clone()));
        }
        // A disallowed page loading while a bounce is pending: the bounce failed or was cancelled.
        if self.bounce_since.is_some() {
            return self.contain(actions);
        }
        match self.last_good.clone() {
            Some(back) => {
                self.bounce_since = Some(now);
                actions.push(Action::ReplaceWith(back));
                actions.push(Action::CheckAfter(BOUNCE_GRACE_MS));
                actions
            }
            None => self.contain(actions),
        }
    }

    /// A check came due. `url` is the window's page now (None if it couldn't be read), `decision` is
    /// rules::main_frame for it.
    pub fn check(&mut self, url: Option<&Url>, decision: Decision, now: u64) -> Vec<Action> {
        if self.closed {
            return vec![];
        }
        if let Some(since) = self.bounce_since {
            // Still pending: only an allowed page finishing (on_page) ends it. At the grace, close the
            // window whatever the address reads, or if it can't be read.
            let waited = now.saturating_sub(since);
            if waited >= BOUNCE_GRACE_MS {
                return self.contain(vec![]);
            }
            return vec![Action::CheckAfter(BOUNCE_GRACE_MS - waited)];
        }
        // A page window that no allowed real page has started in by the timeout is closed, whatever its
        // address reads (blank, a page that only looks allowed, or unreadable).
        if !self.is_main && !self.had_real_page {
            let age = now.saturating_sub(self.created_ms);
            if age >= BLANK_TIMEOUT_MS {
                return self.contain(vec![]);
            }
            return vec![Action::CheckAfter(BLANK_TIMEOUT_MS - age)];
        }
        match url {
            // Sitting on a disallowed page with no bounce in flight: treat it as just loaded.
            Some(url) if decision != Decision::InApp => self.on_page(url, decision, true, now),
            _ => vec![],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Action::*;
    use Decision::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }
    const GOOD: &str = "https://greenreserve.app/dashboard";
    const BAD: &str = "https://greenreserve.app/for-courses";

    fn main_on_good() -> Guard {
        let mut g = Guard::main(0);
        assert_eq!(g.on_page(&u(GOOD), InApp, true, 0), vec![]);
        g
    }

    #[test]
    fn a_disallowed_page_is_handed_off_and_bounced_back() {
        let mut g = main_on_good();
        assert_eq!(
            g.on_page(&u(BAD), Browser, false, 100),
            vec![
                OpenOutside(u(BAD)),
                ReplaceWith(u(GOOD)),
                CheckAfter(BOUNCE_GRACE_MS)
            ]
        );
        // The bounce lands: the good page finishes, the check finds it, nothing more happens.
        assert_eq!(g.on_page(&u(GOOD), InApp, false, 150), vec![]);
        assert_eq!(g.on_page(&u(GOOD), InApp, true, 300), vec![]);
        assert_eq!(g.check(Some(&u(GOOD)), InApp, 2_100), vec![]);
        assert!(!g.is_closed());
    }

    #[test]
    fn same_url_twice_is_handed_off_once() {
        let mut g = main_on_good();
        g.on_page(&u(BAD), Browser, false, 0);
        g.on_page(&u(GOOD), InApp, true, 100);
        // Clicked again two seconds later: bounced again, but no second browser tab.
        assert_eq!(
            g.on_page(&u(BAD), Browser, false, 2_000),
            vec![ReplaceWith(u(GOOD)), CheckAfter(BOUNCE_GRACE_MS)]
        );
        g.on_page(&u(GOOD), InApp, true, 2_100);
        // A real second click a little later (past the short same-URL window) opens it again.
        assert_eq!(
            g.on_page(&u(BAD), Browser, false, 3_200)[0],
            OpenOutside(u(BAD))
        );
    }

    #[test]
    fn hand_offs_are_rate_limited_even_with_changing_addresses() {
        let mut g = main_on_good();
        let mut opened = 0;
        for i in 0..20u64 {
            let bad = u(&format!("{BAD}?n={i}"));
            let actions = g.on_page(&bad, Browser, false, i * 100);
            opened += actions
                .iter()
                .filter(|a| matches!(a, OpenOutside(_)))
                .count();
            if g.is_closed() {
                break;
            }
            g.on_page(&u(GOOD), InApp, true, i * 100 + 50);
        }
        assert_eq!(opened, 2, "one per {HANDOFF_GAP_MS} ms over 2 s");
    }

    #[test]
    fn a_disallowed_page_committing_while_the_bounce_is_pending_closes_the_window() {
        let mut g = main_on_good();
        g.on_page(&u(BAD), Browser, false, 0);
        // The page cancelled our navigation and finished loading anyway.
        assert_eq!(g.on_page(&u(BAD), Browser, true, 400), vec![Contain]);
        assert!(g.is_closed());
        // Nothing in flight for the old window acts any more.
        assert_eq!(g.check(Some(&u(BAD)), Browser, 3_000), vec![]);
        assert_eq!(g.on_page(&u(BAD), Browser, true, 3_000), vec![]);
    }

    #[test]
    fn a_bounce_that_never_completes_closes_the_window_at_the_check() {
        let mut g = main_on_good();
        g.on_page(&u("https://example.com/"), Browser, false, 0);
        // An early check (still within the grace) waits for the rest of it.
        assert_eq!(
            g.check(Some(&u(GOOD)), Browser, 500),
            vec![CheckAfter(2_500)]
        );
        // Still not back on an allowed page when the grace is over.
        assert_eq!(
            g.check(Some(&u("https://example.com/")), Browser, 3_000),
            vec![Contain]
        );
    }

    #[test]
    fn only_an_allowed_page_finishing_ends_a_bounce() {
        // The address reads as allowed at the grace, but no allowed page finished loading: closed.
        let mut g = main_on_good();
        g.on_page(&u(BAD), Browser, false, 0);
        assert_eq!(g.check(Some(&u(GOOD)), InApp, 3_000), vec![Contain]);
        // An allowed page only starting doesn't end it either.
        let mut g = main_on_good();
        g.on_page(&u(BAD), Browser, false, 0);
        g.on_page(&u(GOOD), InApp, false, 100);
        assert_eq!(g.check(Some(&u(GOOD)), InApp, 3_000), vec![Contain]);
        // Nor does about:blank or a blob finishing.
        let mut g = main_on_good();
        g.on_page(&u(BAD), Browser, false, 0);
        g.on_page(&u("about:blank"), InApp, true, 100);
        g.on_page(&u("blob:https://greenreserve.app/1"), InApp, true, 200);
        assert_eq!(g.check(Some(&u(GOOD)), InApp, 3_000), vec![Contain]);
    }

    #[test]
    fn an_unreadable_address_at_the_grace_closes_the_window() {
        let mut g = main_on_good();
        g.on_page(&u(BAD), Browser, false, 0);
        assert_eq!(g.check(None, InApp, 1_000), vec![CheckAfter(2_000)]);
        assert_eq!(g.check(None, InApp, 3_000), vec![Contain]);
        // A page window that never had a page, address unreadable: closed at the blank timeout.
        let (mut g, _) = Guard::page(0);
        assert_eq!(g.check(None, InApp, BLANK_TIMEOUT_MS), vec![Contain]);
        // With no bounce pending and a good page shown, an unreadable address changes nothing.
        let mut g = main_on_good();
        assert_eq!(g.check(None, InApp, 10_000), vec![]);
    }

    #[test]
    fn blob_and_about_pages_are_never_returned_to() {
        let mut g = main_on_good();
        g.on_page(&u("blob:https://greenreserve.app/export"), InApp, true, 10);
        g.on_page(&u("about:blank"), InApp, true, 20);
        assert_eq!(
            g.on_page(&u(BAD), Browser, false, 100),
            vec![
                OpenOutside(u(BAD)),
                ReplaceWith(u(GOOD)),
                CheckAfter(BOUNCE_GRACE_MS)
            ]
        );
    }

    #[test]
    fn the_current_page_moves_when_a_page_starts() {
        // The opener check sees a disallowed page as soon as it starts loading.
        let mut g = main_on_good();
        g.on_page(&u(BAD), Browser, false, 0);
        assert_eq!(g.current(), Some(&u(BAD)));
        let (mut g, _) = Guard::page(0);
        g.on_page(&u("https://greenreserve.app/receipt/1"), InApp, false, 10);
        assert_eq!(g.current(), Some(&u("https://greenreserve.app/receipt/1")));
    }

    #[test]
    fn a_window_sitting_on_a_disallowed_page_without_a_bounce_is_bounced() {
        let mut g = main_on_good();
        assert_eq!(
            g.check(Some(&u(BAD)), Browser, 10_000),
            vec![
                OpenOutside(u(BAD)),
                ReplaceWith(u(GOOD)),
                CheckAfter(BOUNCE_GRACE_MS)
            ]
        );
    }

    #[test]
    fn no_last_good_page_closes_the_window() {
        // The main window before its launch page finished: contained (lib.rs rebuilds it at the launch page).
        let mut g = Guard::main(0);
        assert_eq!(
            g.on_page(&u(BAD), Browser, false, 0),
            vec![OpenOutside(u(BAD)), Contain]
        );
        let mut g = Guard::main(0);
        assert_eq!(
            g.on_page(&u("file:///etc/passwd"), Block, false, 0),
            vec![Contain]
        );
    }

    #[test]
    fn a_blank_window_whose_first_page_goes_elsewhere_closes() {
        let (mut g, first) = Guard::page(0);
        assert_eq!(first, vec![CheckAfter(BLANK_TIMEOUT_MS)]);
        assert_eq!(g.on_page(&u("about:blank"), InApp, true, 10), vec![]);
        // Mac / Linux: the page starts loading and is reported here.
        assert_eq!(
            g.on_page(&u("https://cal.com/x"), Browser, false, 50),
            vec![OpenOutside(u("https://cal.com/x")), Contain]
        );
        // Windows: the hook refused it.
        let (mut g, _) = Guard::page(0);
        assert_eq!(
            g.on_hook_refused(&u("https://cal.com/x"), Browser, 50),
            vec![OpenOutside(u("https://cal.com/x")), Contain]
        );
        // The main window is never closed by a refused link.
        let mut g = main_on_good();
        assert_eq!(
            g.on_hook_refused(&u(BAD), Browser, 50),
            vec![OpenOutside(u(BAD))]
        );
    }

    #[test]
    fn new_window_hand_offs_share_the_limit() {
        let mut g = main_on_good();
        let x = u("https://dashboard.stripe.com/payouts");
        assert_eq!(g.on_new_window_refused(&x, 0), vec![OpenOutside(x.clone())]);
        assert_eq!(
            g.on_new_window_refused(&u("https://example.com/"), 200),
            vec![]
        );
        assert_eq!(g.on_new_window_refused(&x, 2_000), vec![]);
        assert_eq!(
            g.on_new_window_refused(&u("https://example.com/"), 2_000),
            vec![OpenOutside(u("https://example.com/"))]
        );
    }

    #[test]
    fn a_blank_window_that_never_navigates_closes_after_the_timeout() {
        let (mut g, _) = Guard::page(1_000);
        g.on_page(&u("about:blank"), InApp, true, 1_010);
        assert_eq!(
            g.check(Some(&u("about:blank")), InApp, 3_000),
            vec![CheckAfter(3_000)]
        );
        assert_eq!(
            g.check(Some(&u("about:blank")), InApp, 6_000),
            vec![Contain]
        );
    }

    #[test]
    fn a_page_window_with_no_allowed_page_started_closes_whatever_it_reads() {
        // The address reads like an allowed page, but no allowed page ever started loading in it.
        let (mut g, _) = Guard::page(0);
        g.on_page(&u("about:blank"), InApp, true, 10);
        assert_eq!(
            g.check(Some(&u("https://greenreserve.app/receipt/1")), InApp, 2_000),
            vec![CheckAfter(3_000)]
        );
        assert_eq!(
            g.check(Some(&u("https://greenreserve.app/receipt/1")), InApp, 5_000),
            vec![Contain]
        );
        // A blob that started doesn't count as a real page either.
        let (mut g, _) = Guard::page(0);
        g.on_page(&u("blob:https://greenreserve.app/x"), InApp, false, 10);
        assert_eq!(g.check(None, InApp, 5_000), vec![Contain]);
        // An allowed page that has started (still loading) keeps the window.
        let (mut g, _) = Guard::page(0);
        g.on_page(
            &u("https://greenreserve.app/receipt/1"),
            InApp,
            false,
            4_000,
        );
        assert_eq!(
            g.check(Some(&u("https://greenreserve.app/receipt/1")), InApp, 5_000),
            vec![]
        );
    }

    #[test]
    fn a_page_window_that_got_its_page_stays() {
        let (mut g, _) = Guard::page(0);
        g.on_page(&u("about:blank"), InApp, true, 10);
        g.on_page(&u("https://greenreserve.app/receipt/1"), InApp, true, 900);
        assert_eq!(
            g.check(Some(&u("https://greenreserve.app/receipt/1")), InApp, 5_000),
            vec![]
        );
        assert!(!g.is_closed());
        assert_eq!(g.current(), Some(&u("https://greenreserve.app/receipt/1")));
    }
}
