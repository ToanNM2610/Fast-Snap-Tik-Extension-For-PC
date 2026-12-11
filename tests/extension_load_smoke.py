"""Real Microsoft Edge MV3 extension load & popup UI smoke test."""

from __future__ import annotations

import json
import shutil
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

EXT_DIR = Path(__file__).resolve().parent.parent
EXPECTED_VERSION = json.loads((EXT_DIR / "manifest.json").read_text(encoding="utf-8"))["version"]
PROFILE_DIR = Path(r"F:\Work with AI\SnapTIK\TEST\For PC\data\tmp\ext_smoke_profile")


def wait_for_service_worker_id(context, expected_id: str | None = None, timeout_sec: float = 15.0) -> str:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        for sw in context.service_workers:
            if sw.url.startswith("chrome-extension://"):
                sw_id = sw.url.split("/")[2]
                if expected_id is None or sw_id == expected_id:
                    return sw_id
        time.sleep(0.2)
    try:
        sw = context.wait_for_event("serviceworker", timeout=3000)
        if sw.url.startswith("chrome-extension://"):
            return sw.url.split("/")[2]
    except Exception:
        pass
    raise RuntimeError("MV3 Service Worker did not register within timeout")


def launch_edge_and_load_extension(playwright):
    """Launch Edge (headless=new) and load the unpacked MV3 extension.

    Chromium/Edge 137+ removed --load-extension from branded builds and replaced it
    with --enable-unsafe-extension-debugging + CDP Extensions.loadUnpacked.
    Falls back to --load-extension for older builds.
    """
    # Strategy 1: Edge 137+ CDP Extensions.loadUnpacked
    try:
        if PROFILE_DIR.exists():
            shutil.rmtree(PROFILE_DIR, ignore_errors=True)
        print("[STEP] Launching Edge (--headless=new + Extensions.loadUnpacked)...", flush=True)
        context = playwright.chromium.launch_persistent_context(
            user_data_dir=str(PROFILE_DIR),
            channel="msedge",
            headless=False,
            ignore_default_args=["--disable-extensions"],
            args=[
                "--headless=new",
                "--enable-unsafe-extension-debugging",
                "--no-first-run",
                "--no-default-browser-check",
            ],
            timeout=20000,
        )
        b_cdp = context.browser.new_browser_cdp_session()
        res = b_cdp.send("Extensions.loadUnpacked", {"path": str(EXT_DIR)})
        loaded_id = res.get("id")
        if not loaded_id:
            raise RuntimeError(f"Extensions.loadUnpacked returned no id: {res}")
        ext_id = wait_for_service_worker_id(context, expected_id=loaded_id, timeout_sec=12.0)
        print(f"[OK] Unpacked MV3 extension loaded via CDP, Service Worker active, id={ext_id}", flush=True)
        return context, ext_id
    except Exception as exc:
        err_msg = str(exc)
        # Re-raise real manifest/extension validation errors immediately!
        if "Protocol error (Extensions.loadUnpacked)" in err_msg:
            try:
                context.close()
            except Exception:
                pass
            raise
        print(f"[INFO] CDP Extensions.loadUnpacked unavailable ({err_msg}); trying --load-extension...", flush=True)
        try:
            context.close()
        except Exception:
            pass

    # Strategy 2: Legacy --load-extension
    if PROFILE_DIR.exists():
        shutil.rmtree(PROFILE_DIR, ignore_errors=True)
    context = playwright.chromium.launch_persistent_context(
        user_data_dir=str(PROFILE_DIR),
        channel="msedge",
        headless=False,
        ignore_default_args=["--disable-extensions"],
        args=[
            "--headless=new",
            f"--disable-extensions-except={EXT_DIR}",
            f"--load-extension={EXT_DIR}",
            "--no-first-run",
            "--no-default-browser-check",
        ],
        timeout=20000,
    )
    ext_id = wait_for_service_worker_id(context, timeout_sec=12.0)
    print(f"[OK] Unpacked MV3 extension loaded via --load-extension, id={ext_id}", flush=True)
    return context, ext_id


def run_smoke() -> None:
    if PROFILE_DIR.exists():
        shutil.rmtree(PROFILE_DIR, ignore_errors=True)
    PROFILE_DIR.parent.mkdir(parents=True, exist_ok=True)

    page_errors: list[str] = []
    console_errors: list[str] = []

    try:
        with sync_playwright() as p:
            context, ext_id = launch_edge_and_load_extension(p)
            try:
                page = context.new_page()
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.on(
                    "console",
                    lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
                )

                popup_url = f"chrome-extension://{ext_id}/src/popup/popup.html"
                page.goto(popup_url, wait_until="domcontentloaded", timeout=15000)
                page.wait_for_timeout(600)

                title_text = page.locator("#app-title").inner_text().strip()
                assert title_text == "Fast Snap Tik", f"Unexpected app title: {title_text!r}"
                assert page.locator("#link-input").is_visible(), "Link input not visible"
                print("[OK] Home screen rendered cleanly", flush=True)

                # Open Settings
                page.locator("#btn-open-settings").click()
                page.wait_for_selector("#screen-settings.active", timeout=3000)
                print("[OK] Opened Settings screen", flush=True)

                # Theme: Black -> White
                page.locator("#nav-theme").click()
                page.wait_for_selector("#screen-theme.active", timeout=3000)
                page.locator("label[for='theme-black']").click()
                page.wait_for_timeout(200)
                assert page.evaluate("document.documentElement.dataset.theme") == "black"
                page.locator("label[for='theme-white']").click()
                page.wait_for_timeout(200)
                assert page.evaluate("document.documentElement.dataset.theme") == "white"
                page.locator("#screen-theme [data-back='settings']").click()
                page.wait_for_selector("#screen-settings.active", timeout=3000)
                print("[OK] Theme (Black/White) switching verified", flush=True)

                # Language: VI -> EN
                page.locator("#nav-language").click()
                page.wait_for_selector("#screen-language.active", timeout=3000)
                page.locator("label[for='lang-vi']").click()
                page.wait_for_timeout(200)
                assert page.evaluate("document.documentElement.lang") == "vi"
                vi_title = page.locator("#language-title").inner_text().strip()
                page.locator("label[for='lang-en']").click()
                page.wait_for_timeout(200)
                assert page.evaluate("document.documentElement.lang") == "en"
                en_title = page.locator("#language-title").inner_text().strip()
                assert vi_title != en_title, f"Expected localized titles to differ: {vi_title!r} vs {en_title!r}"
                page.locator("#screen-language [data-back='settings']").click()
                page.wait_for_selector("#screen-settings.active", timeout=3000)
                print(f"[OK] Language switching verified ({vi_title} <-> {en_title})", flush=True)

                # History
                page.locator("#nav-history").click()
                page.wait_for_selector("#screen-history.active", timeout=3000)
                page.wait_for_timeout(200)
                page.locator("#screen-history [data-back='settings']").click()
                page.wait_for_selector("#screen-settings.active", timeout=3000)
                print("[OK] History screen verified", flush=True)

                # Log (filters + toggle)
                page.locator("#nav-log").click()
                page.wait_for_selector("#screen-log.active", timeout=3000)
                page.wait_for_timeout(200)
                for chip in ("#filter-error", "#filter-warn", "#filter-info", "#filter-all"):
                    page.locator(chip).click()
                    page.wait_for_timeout(100)
                page.locator("#screen-log [data-back='settings']").click()
                page.wait_for_selector("#screen-settings.active", timeout=3000)
                print("[OK] Log screen & filters verified", flush=True)

                # Updates (loads changelog.en.md)
                page.locator("#nav-updates").click()
                page.wait_for_selector("#screen-updates.active", timeout=3000)
                page.wait_for_timeout(400)
                updates_text = page.locator("#updates-list").inner_text()
                assert EXPECTED_VERSION in updates_text, f"Changelog {EXPECTED_VERSION} missing in Updates: {updates_text[:200]}"
                page.locator("#screen-updates [data-back='settings']").click()
                page.wait_for_selector("#screen-settings.active", timeout=3000)
                print("[OK] Updates changelog verified", flush=True)

                # About
                page.locator("#nav-about").click()
                page.wait_for_selector("#screen-about.active", timeout=3000)
                about_text = page.locator("#screen-about").inner_text()
                assert "Fast Snap Tik" in about_text and EXPECTED_VERSION in about_text and "Stone" in about_text, (
                    f"About card missing expected info: {about_text[:200]}"
                )
                page.locator("#screen-about [data-back='settings']").click()
                page.wait_for_selector("#screen-settings.active", timeout=3000)
                print("[OK] About screen verified", flush=True)

                # Back to Home
                page.locator("#btn-settings-back").click()
                page.wait_for_selector("#screen-home.active", timeout=3000)
                print("[OK] Returned to Home screen", flush=True)

                assert not page_errors, f"Uncaught page errors: {page_errors}"
                assert not console_errors, f"Console errors: {console_errors}"
                print("[PASS] Edge MV3 extension load & popup smoke test passed with 0 errors!", flush=True)
            finally:
                context.close()
    finally:
        shutil.rmtree(PROFILE_DIR, ignore_errors=True)


if __name__ == "__main__":
    try:
        run_smoke()
    except Exception as exc:
        print(f"[FAIL] {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
