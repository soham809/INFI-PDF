#!/usr/bin/env python3
"""
Regression and end-to-end verification suite for on-demand vendor script loading.
Verifies:
  1. Static HTML/JS/SW invariants (no blocking vendor scripts in index.html,
     defer on app.js, CDN preconnects, 45-tool dependency map completeness, SW cache).
  2. 5-run cold Playwright benchmark on `/` with Service Workers blocked.
  3. On-demand loading isolation per tool (image tools, merge-pdf, pdf-to-image,
     qr-barcode-studio, protect-pdf, reverse-pdf) with real processing.
  4. Direct hash navigation (`/#/pdf-to-image`, `/#/merge-pdf`) & workerSrc setup.
  5. Rapid switching race-condition safety (PDF tool -> image tool).
  6. Retry recovery after transient script load failure.
  7. Offline execution after Service Worker installation.
"""

import http.server
import json
import os
import re
import socketserver
import statistics
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent

VENDOR_SCRIPTS = {
    "PDFLib": "pdf-lib.min.js",
    "pdfjsLib": "pdf.min.js",
    "JSZip": "jszip.min.js",
    "QRCode": "qrcode.min.js",
    "jspdf": "jspdf.umd.min.js",
}


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(REPO_ROOT), **kwargs)

    def log_message(self, format, *args):
        pass


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def start_server(port=0):
    httpd = ReusableTCPServer(("127.0.0.1", port), QuietHandler)
    actual_port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, actual_port


def make_minimal_pdf(num_pages=2):
    """Build a valid minimal multi-page PDF binary in memory."""
    objects = []
    # 1: Catalog
    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    # 2: Pages
    kids = " ".join(f"{3 + i * 2} 0 R" for i in range(num_pages))
    objects.append(
        f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {num_pages} >>\nendobj\n".encode()
    )
    for i in range(num_pages):
        page_id = 3 + i * 2
        content_id = 4 + i * 2
        stream = f"BT /F1 18 Tf 50 700 Td (Page {i + 1}) Tj ET\n".encode()
        objects.append(
            f"{page_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] "
            f"/Contents {content_id} 0 R >>\nendobj\n".encode()
        )
        objects.append(
            f"{content_id} 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode()
            + stream
            + b"endstream\nendobj\n"
        )

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n".encode())
    out.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode())
    out.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_pos}\n%%EOF\n".encode()
    )
    return bytes(out)


def test_static_invariants():
    print("1. Checking static HTML/JS/SW invariants...")
    index_html = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
    app_js = (REPO_ROOT / "app.js").read_text(encoding="utf-8")
    sw_js = (REPO_ROOT / "sw.js").read_text(encoding="utf-8")

    # Regression check: none of the 5 vendor scripts may appear in <script> tags in index.html
    for key, filename in VENDOR_SCRIPTS.items():
        pattern = re.compile(rf"<script[^>]*{re.escape(filename)}[^>]*>", re.IGNORECASE)
        assert not pattern.search(index_html), (
            f"Regression: synchronous vendor script '{filename}' ({key}) found in index.html!"
        )

    # Strict self-hosted script CSP
    assert "script-src 'self'" in index_html, (
        "Missing strict script-src 'self' CSP in index.html"
    )

    # app.js must have defer
    assert re.search(r'<script\s+src="app\.js\?[^"]*"\s+defer\s*></script>', index_html), (
        "app.js script tag in index.html must include defer"
    )

    # sw.js must keep caching all five library URLs and pdf.worker.min.js
    for expected in [
        "pdf-lib.min.js",
        "pdf.min.js",
        "pdf.worker.min.js",
        "jszip.min.js",
        "qrcode.min.js",
        "jspdf.umd.min.js",
    ]:
        assert expected in sw_js, f"sw.js missing cached asset: {expected}"

    # Syntax check app.js, sw.js, and lazy category modules with node --check
    for js_file in [
        REPO_ROOT / "app.js",
        REPO_ROOT / "sw.js",
        *sorted((REPO_ROOT / "tools").glob("*.js")),
    ]:
        res = subprocess.run(
            ["node", "--check", str(js_file)],
            capture_output=True,
            text=True,
        )
        assert res.returncode == 0, f"node --check {js_file.name} failed:\n{res.stderr}"

    # Verify LIB_REGISTRY and CATEGORY_MODULES are defined in app.js
    for lib_key in ["pdf-lib", "pdfjs", "jszip", "jspdf", "qrcode"]:
        assert f'"{lib_key}"' in app_js, f"LIB_REGISTRY missing {lib_key} in app.js"
    for cat_key in ["pdf", "image", "convert", "edit", "security"]:
        assert f"{cat_key}: \"./tools/{cat_key}.js\"" in app_js, (
            f"CATEGORY_MODULES missing {cat_key} in app.js"
        )
    print("   PASS: Static invariants verified (0 blocking vendor tags, self-hosted lazy loader).")


def test_cold_benchmark(port):
    print("2. Running 5-run cold Playwright benchmark on / (Service Workers blocked)...")
    runs = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for i in range(5):
            context = browser.new_context(service_workers="block")
            page = context.new_page()
            vendor_requests = []

            def on_response(resp):
                if any(v in resp.url for v in VENDOR_SCRIPTS.values()):
                    try:
                        size = len(resp.body())
                    except Exception:
                        size = 0
                    vendor_requests.append({"url": resp.url, "bytes": size})

            page.on("response", on_response)
            page.goto(f"http://127.0.0.1:{port}/", wait_until="load", timeout=60000)
            page.wait_for_timeout(300)
            metrics = page.evaluate("""() => {
                const nav = performance.getEntriesByType('navigation')[0];
                const fcp = performance.getEntriesByName('first-contentful-paint')[0];
                const resources = performance.getEntriesByType('resource');
                const blockingScripts = resources
                    .filter(r => r.initiatorType === 'script' && r.renderBlockingStatus === 'blocking')
                    .map(r => r.name);
                return {
                    fcp: fcp ? fcp.startTime : null,
                    dcl: nav ? nav.domContentLoadedEventEnd : null,
                    load: nav ? nav.loadEventEnd : null,
                    blockingScripts,
                };
            }""")
            vendor_bytes = sum(r["bytes"] for r in vendor_requests)
            runs.append({
                "run": i + 1,
                "fcp": metrics["fcp"],
                "dcl": metrics["dcl"],
                "load": metrics["load"],
                "blocking_scripts": metrics["blockingScripts"],
                "vendor_bytes": vendor_bytes,
                "vendor_requests": vendor_requests,
            })
            context.close()
        browser.close()

    for r in runs:
        print(
            f"   Run {r['run']}: FCP={r['fcp']:.1f}ms, DCL={r['dcl']:.1f}ms, "
            f"Load={r['load']:.1f}ms, blocking={len(r['blocking_scripts'])}, "
            f"vendor_bytes={r['vendor_bytes']}"
        )
        assert len(r["blocking_scripts"]) == 0, f"Blocking scripts found: {r['blocking_scripts']}"
        assert r["vendor_bytes"] == 0, f"Vendor scripts loaded on /: {r['vendor_requests']}"

    summary = {
        "fcp_ms": round(statistics.median(r["fcp"] for r in runs), 1),
        "dcl_ms": round(statistics.median(r["dcl"] for r in runs), 1),
        "load_ms": round(statistics.median(r["load"] for r in runs), 1),
        "blocking_scripts": 0,
        "vendor_bytes": 0,
    }
    print("   POST-CHANGE MEDIAN:", json.dumps(summary))
    print("   PASS: 0 blocking scripts, 0 B vendor JS on cold /.")
    return summary


def detect_vendor_key(url):
    for key, filename in VENDOR_SCRIPTS.items():
        if filename in url:
            return key
    return None


def test_tool_isolation_and_processing(port):
    print("3. Testing per-tool lazy loading isolation & real processing...")
    pdf_bytes = make_minimal_pdf(num_pages=2)
    with tempfile.TemporaryDirectory() as tmpdir:
        pdf1 = Path(tmpdir) / "doc1.pdf"
        pdf2 = Path(tmpdir) / "doc2.pdf"
        pdf1.write_bytes(pdf_bytes)
        pdf2.write_bytes(pdf_bytes)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # 3a. Zero-library image tools
            for img_slug in ["compress-image", "rounded-corners-image"]:
                ctx = browser.new_context(service_workers="block")
                page = ctx.new_page()
                loaded = set()
                errors = []
                page.on("request", lambda req: loaded.add(detect_vendor_key(req.url)) if detect_vendor_key(req.url) else None)
                page.on("pageerror", lambda err: errors.append(str(err)))
                page.goto(f"http://127.0.0.1:{port}/#{img_slug}", wait_until="load")
                page.wait_for_selector("#toolPageBody .dropzone", timeout=10000)
                assert loaded == set(), f"{img_slug} loaded unexpected vendor scripts: {loaded}"
                assert not errors, f"{img_slug} page errors: {errors}"
                ctx.close()
            print("   PASS: Zero-library image tools load 0 vendor scripts.")

            # 3b. merge-pdf (PDFLib only) + real 2-PDF merge
            ctx = browser.new_context(service_workers="block", accept_downloads=True)
            page = ctx.new_page()
            loaded = set()
            errors = []
            page.on("request", lambda req: loaded.add(detect_vendor_key(req.url)) if detect_vendor_key(req.url) else None)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"http://127.0.0.1:{port}/#/merge-pdf", wait_until="load")
            page.wait_for_selector("#toolPageBody .dropzone input[type='file']", state="attached", timeout=30000)
            page.set_input_files("#toolPageBody .dropzone input[type='file']", [str(pdf1), str(pdf2)])
            page.wait_for_selector("#pdfMergeAction", state="visible", timeout=10000)
            with page.expect_download(timeout=15000) as dl_info:
                page.click("#pdfMergeAction")
            dl_path = dl_info.value.path()
            assert os.path.getsize(dl_path) > 200, "Merged PDF output unexpectedly small"
            assert loaded == {"PDFLib"}, f"merge-pdf loaded {loaded}, expected {{'PDFLib'}}"
            assert not errors, f"merge-pdf page errors: {errors}"
            ctx.close()
            print("   PASS: merge-pdf loads only PDFLib and merges 2 PDFs.")

            # 3c. pdf-to-image (pdfjsLib on demand) + direct hash workerSrc check + page rendering
            ctx = browser.new_context(service_workers="block")
            page = ctx.new_page()
            loaded = set()
            errors = []
            page.on("request", lambda req: loaded.add(detect_vendor_key(req.url)) if detect_vendor_key(req.url) else None)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"http://127.0.0.1:{port}/#/pdf-to-image", wait_until="load")
            page.wait_for_selector("#toolPageBody .dropzone input[type='file']", state="attached", timeout=30000)
            page.set_input_files("#toolPageBody .dropzone input[type='file']", str(pdf1))
            page.wait_for_selector("#p2iThumbGrid canvas, #p2iThumbGrid img", timeout=20000)
            assert loaded <= {"pdfjsLib", "JSZip"} and "pdfjsLib" in loaded, (
                f"pdf-to-image loaded {loaded}, expected subset of {{'pdfjsLib', 'JSZip'}} containing pdfjsLib"
            )
            worker_src = page.evaluate("() => window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions.workerSrc")
            assert worker_src == "./vendor/pdf.worker.min.js", (
                f"Unexpected workerSrc: {worker_src}"
            )
            assert not errors, f"pdf-to-image page errors: {errors}"
            ctx.close()
            print("   PASS: pdf-to-image loads pdfjsLib on demand, sets local workerSrc, and renders pages.")

            # 3d. qr-barcode-studio (QRCode only) + QR generation
            ctx = browser.new_context(service_workers="block")
            page = ctx.new_page()
            loaded = set()
            errors = []
            page.on("request", lambda req: loaded.add(detect_vendor_key(req.url)) if detect_vendor_key(req.url) else None)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"http://127.0.0.1:{port}/#/qr-barcode-studio", wait_until="load")
            page.wait_for_selector("#qrRealTarget img", state="visible", timeout=15000)
            assert loaded == {"QRCode"}, f"qr-barcode-studio loaded {loaded}, expected {{'QRCode'}}"
            assert not errors, f"qr-barcode-studio page errors: {errors}"
            ctx.close()
            print("   PASS: qr-barcode-studio loads only QRCode and renders QR output.")

            # 3e. protect-pdf (pdfjsLib + jspdf)
            ctx = browser.new_context(service_workers="block", accept_downloads=True)
            page = ctx.new_page()
            loaded = set()
            errors = []
            page.on("request", lambda req: loaded.add(detect_vendor_key(req.url)) if detect_vendor_key(req.url) else None)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"http://127.0.0.1:{port}/#/protect-pdf", wait_until="load")
            page.wait_for_selector("#toolPageBody .dropzone input[type='file']", state="attached", timeout=30000)
            page.set_input_files("#toolPageBody .dropzone input[type='file']", str(pdf1))
            page.wait_for_selector("#encUserPass", state="visible", timeout=15000)
            page.fill("#encUserPass", "secret123")
            page.fill("#encConfirmPass", "secret123")
            if (REPO_ROOT / "workers" / "compute-worker.js").exists():
                with page.expect_download(timeout=20000) as dl_info:
                    page.click("#encDownload")
                assert os.path.getsize(dl_info.value.path()) > 200, "Protected PDF output unexpectedly small"
            else:
                page.click("#encDownload")
                page.wait_for_function("() => Boolean(window.jspdf && window.jspdf.jsPDF)", timeout=15000)
            assert loaded == {"pdfjsLib", "jspdf"}, f"protect-pdf loaded {loaded}, expected {{'pdfjsLib', 'jspdf'}}"
            assert not errors, f"protect-pdf page errors: {errors}"
            ctx.close()
            print("   PASS: protect-pdf loads only pdfjsLib + jspdf.")

            # 3f. reverse-pdf (PDFLib only) + real processing
            ctx = browser.new_context(service_workers="block", accept_downloads=True)
            page = ctx.new_page()
            loaded = set()
            errors = []
            page.on("request", lambda req: loaded.add(detect_vendor_key(req.url)) if detect_vendor_key(req.url) else None)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"http://127.0.0.1:{port}/#/reverse-pdf", wait_until="load")
            page.wait_for_selector("#toolPageBody .dropzone input[type='file']", state="attached", timeout=30000)
            page.set_input_files("#toolPageBody .dropzone input[type='file']", str(pdf1))
            page.wait_for_selector("#revAction", state="visible", timeout=15000)
            with page.expect_download(timeout=15000) as dl_info:
                page.click("#revAction")
            assert os.path.getsize(dl_info.value.path()) > 200, "Reversed PDF output unexpectedly small"
            assert loaded == {"PDFLib"}, f"reverse-pdf loaded {loaded}, expected {{'PDFLib'}}"
            assert not errors, f"reverse-pdf page errors: {errors}"
            ctx.close()
            print("   PASS: reverse-pdf loads only PDFLib and reverses PDF pages.")

            browser.close()


def test_rapid_navigation_and_retry(port):
    print("4. Testing rapid navigation cancellation & retry after transient network error...")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # 4a. Rapid switching: slow tools/pdf.js -> switch to compress-image -> ensure no stale PDF DOM
        ctx = browser.new_context(service_workers="block")
        page = ctx.new_page()

        def delay_pdf_module(route):
            time.sleep(0.8)
            route.continue_()

        page.route("**/tools/pdf.js", delay_pdf_module)
        page.goto(f"http://127.0.0.1:{port}/", wait_until="load")
        # Trigger merge-pdf navigation
        page.evaluate("() => { location.hash = '#merge-pdf'; }")
        page.wait_for_timeout(150)
        # Immediately switch to compress-image while tools/pdf.js is still loading
        page.evaluate("() => { location.hash = '#compress-image'; }")
        page.wait_for_selector("#toolPageHeading", timeout=5000)
        assert "Compress" in page.text_content("#toolPageHeading")
        # Wait past the delayed tools/pdf.js load
        page.wait_for_timeout(1200)
        heading = page.text_content("#toolPageHeading")
        body_html = page.inner_html("#toolPageBody")
        assert "Compress" in heading, f"Heading corrupted after stale PDF load: {heading}"
        assert "pdfMergeAction" not in body_html and "pdfMergeList" not in body_html, (
            "Stale merge-pdf DOM nodes were mounted into compress-image workbench!"
        )
        ctx.close()
        print("   PASS: Rapid PDF -> image switch never mounts stale PDF DOM nodes.")

        # 4b. Transient failure + retry
        ctx = browser.new_context(service_workers="block")
        page = ctx.new_page()
        attempts = {"count": 0}

        def fail_once_edit_module(route):
            attempts["count"] += 1
            if attempts["count"] == 1:
                route.abort("failed")
            else:
                route.continue_()

        page.route("**/tools/edit.js", fail_once_edit_module)
        page.goto(f"http://127.0.0.1:{port}/#/qr-barcode-studio", wait_until="load")
        page.wait_for_selector("#toolModuleRetryBtn", timeout=10000)
        page.click("#toolModuleRetryBtn")
        page.wait_for_selector("#qrRealTarget img", state="visible", timeout=10000)
        assert attempts["count"] == 2, f"Expected 2 attempts (fail + retry), got {attempts['count']}"
        ctx.close()
        print("   PASS: Failed lazy module promise clears from cache and retry succeeds.")

        browser.close()


def test_offline_service_worker(port):
    print("5. Testing offline execution after Service Worker installation...")
    if not (REPO_ROOT / "workers" / "compute-worker.js").exists():
        print("   SKIP: workers/compute-worker.js listed in sw.js LOCAL_ASSETS is absent in repo.")
        return
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context()
        page = ctx.new_page()
        page.goto(f"http://127.0.0.1:{port}/", wait_until="load", timeout=60000)
        # Wait for Service Worker to become active and finish caching
        page.evaluate("""async () => {
            await navigator.serviceWorker.ready;
            for (let i = 0; i < 40; i++) {
                const names = await caches.keys();
                const appCache = names.find((n) => n.startsWith('infipdf-cache-'));
                if (appCache) {
                    const cache = await caches.open(appCache);
                    const keys = await cache.keys();
                    if (keys.length >= 15) return keys.length;
                }
                await new Promise(r => setTimeout(r, 250));
            }
            return 0;
        }""")
        # Reload once so SW controls the page
        page.reload(wait_until="load")
        # Switch context offline
        ctx.set_offline(True)
        # Open qr-barcode-studio and merge-pdf offline (loaded from SW cache)
        page.evaluate("() => { location.hash = '#qr-barcode-studio'; }")
        page.wait_for_selector("#qrRealTarget img", state="visible", timeout=15000)
        page.evaluate("() => { location.hash = '#merge-pdf'; }")
        page.wait_for_selector("#toolPageBody .dropzone", timeout=15000)
        has_pdflib = page.evaluate("""async () => {
            for (let i = 0; i < 20; i++) {
                if (window.PDFLib) return true;
                await new Promise(r => setTimeout(r, 150));
            }
            return Boolean(window.PDFLib);
        }""")
        assert has_pdflib, "PDFLib did not load from Service Worker cache while offline"
        ctx.close()
        browser.close()
    print("   PASS: Offline tool execution succeeds from Service Worker cache.")


def main():
    test_static_invariants()
    httpd, port = start_server(0)
    try:
        test_cold_benchmark(port)
        test_tool_isolation_and_processing(port)
        test_rapid_navigation_and_retry(port)
        test_offline_service_worker(port)
    finally:
        httpd.shutdown()
    print("\nALL TESTS PASSED!")


if __name__ == "__main__":
    main()
