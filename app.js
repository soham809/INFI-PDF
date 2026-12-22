/**
 * INFIPDF — Native Client-Side Document & Image Studio
 * Inspired by Linear, Raycast, and Apple Preview
 * 100% Client-Side Privacy: No files sent to any server.
 */

(function () {
  "use strict";

  // Local PDF.js worker setup if already present
  if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.js";
  }

  // DOM Helpers
  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function rich(s) {
    return esc(s)
      .replace(/&lt;mark&gt;/g, "<mark>")
      .replace(/&lt;\/mark&gt;/g, "</mark>");
  }

  function formatBytes(bytes, decimals = 1) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
  }

  function debounce(fn, waitMs = 150) {
    let timer = null;
    function debounced(...args) {
      const ctx = this;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(ctx, args);
      }, waitMs);
    }
    debounced.cancel = () => {
      clearTimeout(timer);
      timer = null;
    };
    return debounced;
  }

  function throttle(fn, waitMs = 100) {
    let lastCall = 0;
    let trailingTimer = null;
    function throttled(...args) {
      const ctx = this;
      const now = Date.now();
      const remaining = waitMs - (now - lastCall);
      if (remaining <= 0 || remaining > waitMs) {
        if (trailingTimer) {
          clearTimeout(trailingTimer);
          trailingTimer = null;
        }
        lastCall = now;
        fn.apply(ctx, args);
      } else if (!trailingTimer) {
        trailingTimer = setTimeout(() => {
          lastCall = Date.now();
          trailingTimer = null;
          fn.apply(ctx, args);
        }, remaining);
      }
    }
    throttled.cancel = () => {
      clearTimeout(trailingTimer);
      trailingTimer = null;
    };
    return throttled;
  }

  async function canvasToBytes(canvas, mimeType = "image/png", quality) {
    const blob = await new Promise((resolve, reject) => {
      if (!canvas || typeof canvas.toBlob !== "function") {
        reject(new Error("Invalid canvas element"));
        return;
      }
      const handleBlob = (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error("Failed to encode canvas as " + mimeType));
        }
      };
      if (quality !== undefined) {
        canvas.toBlob(handleBlob, mimeType, quality);
      } else {
        canvas.toBlob(handleBlob, mimeType);
      }
    });
    const buf = await blob.arrayBuffer();
    return new Uint8Array(buf);
  }

  // =========================================================================
  // LAZY SCRIPT & MODULE LOADER
  // =========================================================================
  const LIB_REGISTRY = {
    "pdf-lib": {
      src: "./vendor/pdf-lib.min.js",
      check: () => Boolean(window.PDFLib)
    },
    "pdfjs": {
      src: "./vendor/pdf.min.js",
      check: () => Boolean(window.pdfjsLib),
      onReady: () => {
        if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.js";
        }
      }
    },
    "jszip": {
      src: "./vendor/jszip.min.js",
      check: () => Boolean(window.JSZip)
    },
    "jspdf": {
      src: "./jspdf.umd.min.js",
      check: () => Boolean(window.jspdf && window.jspdf.jsPDF)
    },
    "qrcode": {
      src: "./qrcode.min.js",
      check: () => Boolean(window.QRCode)
    }
  };

  const CATEGORY_MODULES = {
    pdf: "./tools/pdf.js",
    image: "./tools/image.js",
    convert: "./tools/convert.js",
    edit: "./tools/edit.js",
    security: "./tools/security.js"
  };

  const libLoadPromises = new Map();
  const categoryLoadPromises = new Map();
  const loadedCategories = new Set();

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        reject(new Error("Failed to load script: " + src));
      };
      document.head.appendChild(script);
    });
  }

  function ensureSingleLib(name) {
    const entry = LIB_REGISTRY[name];
    if (!entry) {
      return Promise.reject(new Error("Unknown library: " + name));
    }
    if (entry.check()) {
      if (entry.onReady) entry.onReady();
      return Promise.resolve();
    }
    if (libLoadPromises.has(name)) {
      return libLoadPromises.get(name);
    }
    const promise = loadScriptOnce(entry.src)
      .then(() => {
        if (!entry.check()) {
          throw new Error("Library loaded but expected global is missing: " + name);
        }
        if (entry.onReady) entry.onReady();
      })
      .catch((err) => {
        libLoadPromises.delete(name);
        throw err;
      });
    libLoadPromises.set(name, promise);
    return promise;
  }

  async function ensureLibs(names) {
    const list = Array.isArray(names) ? names : (names ? [names] : []);
    if (list.length === 0) return;
    await Promise.all(list.map((name) => ensureSingleLib(name)));
  }

  function ensureCategoryModule(type) {
    const src = CATEGORY_MODULES[type];
    if (!src) return Promise.resolve();
    if (loadedCategories.has(type)) return Promise.resolve();
    if (categoryLoadPromises.has(type)) {
      return categoryLoadPromises.get(type);
    }
    const promise = loadScriptOnce(src)
      .then(() => {
        loadedCategories.add(type);
      })
      .catch((err) => {
        categoryLoadPromises.delete(type);
        throw err;
      });
    categoryLoadPromises.set(type, promise);
    return promise;
  }

  // =========================================================================
  // ACTIVE TOOL CLEANUP REGISTRY
  // =========================================================================
  const activeCleanups = new Set();

  function registerCleanup(fn) {
    if (typeof fn === "function") {
      activeCleanups.add(fn);
    }
    return () => activeCleanups.delete(fn);
  }

  function runActiveCleanups() {
    if (activeCleanups.size === 0) return;
    const callbacks = Array.from(activeCleanups);
    activeCleanups.clear();
    for (const fn of callbacks) {
      try {
        fn();
      } catch (err) {
        console.warn("Cleanup callback error:", err);
      }
    }
  }

  // =========================================================================
  // INDEXEDDB RECENT EXPORTS ENGINE (InfiPDF_Exports)
  // =========================================================================
  const DB_NAME = "InfiPDF_Exports";
  const STORE_NAME = "exports";
  const MAX_EXPORT_ITEMS = 20;
  const MAX_EXPORT_BYTES = 50 * 1024 * 1024; // 50 MB

  let lastFocusedBeforeDrawer = null;
  let drawerOpenTimer = null;
  let drawerCloseTimer = null;

  function openExportsDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function recordExportInDB(filename, blob, toolSlug) {
    try {
      if (!blob) return;
      const newSize = typeof blob.size === "number" ? blob.size : 0;
      if (newSize > MAX_EXPORT_BYTES) {
        console.warn("Export exceeds MAX_EXPORT_BYTES limit; skipping IndexedDB cache.");
        return;
      }
      const db = await openExportsDB();
      if (!db) return;

      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const existingMeta = [];
        let totalBytes = 0;

        const cursorReq = store.openCursor();
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            const val = cursor.value;
            const recSize = val && typeof val.size === "number" ? val.size : 0;
            const recTime = val && typeof val.timestamp === "number" ? val.timestamp : 0;
            existingMeta.push({ id: cursor.primaryKey, size: recSize, timestamp: recTime });
            totalBytes += recSize;
            cursor.continue();
            return;
          }

          // Evict oldest records first to stay within MAX_EXPORT_ITEMS and MAX_EXPORT_BYTES
          existingMeta.sort((a, b) => a.timestamp - b.timestamp);
          let countAfterAdd = existingMeta.length + 1;
          let bytesAfterAdd = totalBytes + newSize;

          for (let i = 0; i < existingMeta.length; i++) {
            if (countAfterAdd <= MAX_EXPORT_ITEMS && bytesAfterAdd <= MAX_EXPORT_BYTES) {
              break;
            }
            const oldest = existingMeta[i];
            store.delete(oldest.id);
            countAfterAdd--;
            bytesAfterAdd -= oldest.size;
          }

          const safeName = String(filename || "export");
          const record = {
            id: "exp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
            filename: safeName,
            blob,
            type: blob.type || (safeName.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png"),
            size: newSize,
            timestamp: Date.now(),
            toolSlug: toolSlug || ""
          };
          store.put(record);
        };

        cursorReq.onerror = () => reject(cursorReq.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
      });

      updateExportsBadge();
      const drawer = $("exportsDrawer");
      if (drawer && !drawer.hidden) renderExportsDrawer();
    } catch (err) {
      console.warn("Error saving export to IndexedDB:", err);
    }
  }

  async function getExportsCount() {
    try {
      const db = await openExportsDB();
      if (!db) return 0;
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.count();
        req.onsuccess = () => resolve(typeof req.result === "number" ? req.result : 0);
        req.onerror = () => resolve(0);
      });
    } catch (e) {
      return 0;
    }
  }

  async function getAllExportRecords() {
    try {
      const db = await openExportsDB();
      if (!db) return [];
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = req.result || [];
          list.sort((a, b) => b.timestamp - a.timestamp);
          resolve(list);
        };
        req.onerror = () => resolve([]);
      });
    } catch (e) {
      return [];
    }
  }

  async function deleteExportRecord(id) {
    try {
      const db = await openExportsDB();
      if (!db) return;
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        updateExportsBadge();
        renderExportsDrawer();
      };
    } catch (e) {}
  }

  async function clearAllExportsFromDB() {
    try {
      const db = await openExportsDB();
      if (!db) return;
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        updateExportsBadge();
        renderExportsDrawer();
        showToast("Export history cleared");
      };
    } catch (e) {}
  }

  async function updateExportsBadge() {
    const badge = $("exportsBadge");
    const drawerBadge = $("drawerCountBadge");
    const count = await getExportsCount();
    if (badge) {
      if (count > 0) {
        badge.textContent = String(count);
        badge.hidden = false;
      } else {
        badge.textContent = "0";
        badge.hidden = true;
      }
    }
    if (drawerBadge) {
      drawerBadge.textContent = `${count} file${count === 1 ? "" : "s"}`;
    }
  }

  function getTimeAgo(time) {
    const diffSec = Math.floor((Date.now() - time) / 1000);
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return `${Math.floor(diffHours / 24)}d ago`;
  }

  function isElementVisibleFocusable(el) {
    if (!el || typeof el.focus !== "function") return false;
    if (el.disabled) return false;
    if (!document.contains(el)) return false;
    if (el.closest("[hidden]")) return false;
    if (typeof el.getClientRects === "function" && el.getClientRects().length === 0) return false;
    return true;
  }

  function getFocusableElements(container) {
    if (!container) return [];
    const selector = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])'
    ].join(",");
    return Array.from(container.querySelectorAll(selector)).filter((el) => isElementVisibleFocusable(el));
  }

  function isExportsDrawerOpen() {
    const drawer = $("exportsDrawer");
    return Boolean(drawer && !drawer.hidden && drawer.getAttribute("aria-hidden") === "false");
  }

  async function renderExportsDrawer() {
    const listEl = $("drawerList");
    if (!listEl) return;
    const hadFocusInList = listEl.contains(document.activeElement);
    listEl.innerHTML = "";
    const records = await getAllExportRecords();

    const drawerBadge = $("drawerCountBadge");
    if (drawerBadge) {
      drawerBadge.textContent = `${records.length} file${records.length === 1 ? "" : "s"}`;
    }

    if (records.length === 0) {
      listEl.innerHTML = `
        <div class="drawer-empty">
          <p>No recent exports yet.</p>
          <span style="font-size:12px;color:var(--muted);display:block;margin-top:6px;">
            Every PDF and image you generate is saved locally in your browser memory for 1-click re-download and tool chaining.
          </span>
        </div>
      `;
      if (hadFocusInList && isExportsDrawerOpen()) {
        const closeBtn = $("drawerCloseBtn");
        if (closeBtn) closeBtn.focus();
      }
      return;
    }

    records.forEach((rec) => {
      const card = document.createElement("div");
      card.className = "export-card";
      const safeFilename = String(rec.filename || "export");
      const isPdf = safeFilename.toLowerCase().endsWith(".pdf") || rec.type === "application/pdf";
      const timeAgo = getTimeAgo(rec.timestamp);

      card.innerHTML = `
        <div class="exp-top">
          <div class="exp-type-icon ${isPdf ? "badge-pdf" : "badge-image"}" aria-hidden="true">${isPdf ? "PDF" : "IMG"}</div>
          <div class="exp-info">
            <div class="exp-title" title="${esc(safeFilename)}">${esc(safeFilename)}</div>
            <div class="exp-meta">${esc(formatBytes(rec.size))} · ${esc(timeAgo)}</div>
          </div>
        </div>
        <div class="exp-actions">
          <button class="exp-btn exp-dl" type="button" title="Re-Download File">Download</button>
          <button class="exp-btn exp-chain" type="button" title="Open in another tool">Open in Tool &#8599;</button>
          <button class="exp-btn delete" type="button" title="Remove from history" aria-label="Remove ${esc(safeFilename)} from history">&times;</button>
        </div>
      `;

      card.querySelector(".exp-dl").addEventListener("click", () => {
        triggerDownload(rec.blob, safeFilename, false);
        showToast("Re-downloading " + safeFilename);
      });

      card.querySelector(".exp-chain").addEventListener("click", () => {
        const nextSlug = isPdf ? "compress-pdf" : "image-to-pdf";
        const targetTool = TOOLS.find((t) => t.slug === nextSlug) || TOOLS[0];
        const chainedFile = new File([rec.blob], safeFilename, { type: rec.type });
        window.__loadPendingFiles = [chainedFile];
        closeExportsDrawer({ restoreFocus: false });
        navigateToTool(targetTool);
        showToast(`Chained into ${targetTool.title}!`);
      });

      card.querySelector(".delete").addEventListener("click", () => {
        deleteExportRecord(rec.id);
      });

      listEl.appendChild(card);
    });

    if (hadFocusInList && isExportsDrawerOpen()) {
      const nextBtn = listEl.querySelector(".exp-btn.exp-dl") || $("drawerCloseBtn");
      if (nextBtn) nextBtn.focus();
    }
  }

  function openExportsDrawer() {
    const drawer = $("exportsDrawer");
    const backdrop = $("exportsBackdrop");
    if (!drawer || !backdrop) return;

    if (drawer.hidden || drawer.getAttribute("aria-hidden") === "true") {
      lastFocusedBeforeDrawer =
        document.activeElement && typeof document.activeElement.focus === "function"
          ? document.activeElement
          : $("exportsDrawerBtn");
    }

    clearTimeout(drawerCloseTimer);
    clearTimeout(drawerOpenTimer);

    drawer.hidden = false;
    backdrop.hidden = false;
    drawer.setAttribute("aria-hidden", "false");

    const closeBtn = $("drawerCloseBtn");
    if (closeBtn) {
      closeBtn.focus();
    } else {
      drawer.focus();
    }

    const prefersReducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      drawer.classList.add("open");
    } else {
      drawerOpenTimer = setTimeout(() => {
        drawer.classList.add("open");
      }, 10);
    }

    renderExportsDrawer();
  }

  function closeExportsDrawer(options) {
    const { restoreFocus = true } = options || {};
    const drawer = $("exportsDrawer");
    const backdrop = $("exportsBackdrop");
    if (!drawer || !backdrop) return;

    clearTimeout(drawerOpenTimer);
    clearTimeout(drawerCloseTimer);

    if (restoreFocus) {
      const target = isElementVisibleFocusable(lastFocusedBeforeDrawer)
        ? lastFocusedBeforeDrawer
        : $("exportsDrawerBtn");
      if (target && typeof target.focus === "function") {
        target.focus();
      }
    } else if (drawer.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    lastFocusedBeforeDrawer = null;

    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");

    const prefersReducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      drawer.hidden = true;
      backdrop.hidden = true;
    } else {
      drawerCloseTimer = setTimeout(() => {
        drawer.hidden = true;
        backdrop.hidden = true;
      }, 250);
    }
  }

  function triggerDownload(blob, filename, record = true) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    if (record) {
      recordExportInDB(filename, blob, activeTool ? activeTool.slug : "");
    }
    showChainingSuggestions(activeTool ? activeTool.slug : "");
  }

  function showChainingSuggestions(currentSlug) {
    const chainingBar = $("toolPageChainingBar") || $("wbChainingBar");
    const pillsContainer = $("toolPageChainingPills") || $("chainingPills");
    if (!chainingBar || !pillsContainer) return;

    pillsContainer.innerHTML = "";
    let suggestions = [];

    if (String(currentSlug || "").includes("pdf")) {
      suggestions = [
        { label: "⚡ Compress PDF", slug: "compress-pdf" },
        { label: "🔢 Add Page Numbers", slug: "add-page-numbers-pdf" },
        { label: "🛡️ Watermark", slug: "watermark-studio" },
        { label: "📸 Extract to Images", slug: "pdf-to-image" }
      ];
    } else {
      suggestions = [
        { label: "📑 Turn into PDF", slug: "image-to-pdf" },
        { label: "⚡ Compress Photo", slug: "compress-image" },
        { label: "✂️ Crop & Resize", slug: "crop-resize-image" },
        { label: "🎨 Color Filters", slug: "image-filters" }
      ];
    }

    suggestions
      .filter((s) => s.slug !== currentSlug)
      .slice(0, 3)
      .forEach((s) => {
        const btn = document.createElement("button");
        btn.className = "chain-btn";
        btn.type = "button";
        btn.textContent = s.label;
        btn.addEventListener("click", () => {
          const matched = TOOLS.find((t) => t.slug === s.slug);
          if (matched) navigateToTool(matched);
        });
        pillsContainer.appendChild(btn);
      });

    chainingBar.hidden = false;
  }

  function showToast(msg, duration = 2400) {
    const toast = $("wbToast");
    if (!toast) return;
    toast.textContent = String(msg == null ? "" : msg);
    toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.hidden = true;
    }, duration);
  }


  const TOOLS = [
    // --- CORE PDF & COMPARISON TOOLS ---
    {
      slug: "sign-pdf",
      keyword: "E-SIGN PDF",
      badge: "NEW",
      type: "security",
      title: "Digital Signature & e-Sign Studio",
      description: "Draw, type, or upload your signature and stamp it securely onto any PDF page with <mark>custom placement and sizing</mark>.",
      size: "Draw / Type / Upload · Flatten",
      meta: "Sign contracts, agreements & legal forms",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "compare-pdf",
      keyword: "COMPARE DIFF",
      badge: "PRO",
      type: "pdf",
      title: "Visual PDF Diff & Comparator",
      description: "Compare two versions of a contract or document side-by-side or with an interactive <mark>visual difference overlay</mark>.",
      size: "Visual Diff · Split-Slider",
      meta: "Spots paragraph edits & number changes",
      accept: ".pdf,application/pdf",
      multiple: true
    },
    {
      slug: "scan-to-pdf",
      keyword: "SCAN TO PDF",
      badge: "CAMERA",
      type: "convert",
      title: "Camera Document Scanner",
      description: "Snap photos of receipts, physical papers, or contracts using your webcam or phone camera and <mark>export directly to PDF</mark>.",
      size: "Webcam / Mobile · Multi-Page",
      meta: "Turns your device into a portable document scanner",
      accept: ".pdf,image/*",
      multiple: false
    },
    {
      slug: "qr-barcode-studio",
      keyword: "QR STUDIO",
      badge: "POPULAR",
      type: "edit",
      title: "QR Code Generator & Stamper",
      description: "Generate high-res vector QR codes for URLs, text, or Wi-Fi, and <mark>stamp them directly onto documents or download</mark>.",
      size: "URL / Wi-Fi / vCard · SVG / PNG",
      meta: "Instant client-side QR matrix generation",
      accept: ".pdf,image/*",
      multiple: false
    },
    {
      slug: "merge-pdf",
      keyword: "MERGE PDF",
      badge: "POPULAR",
      type: "pdf",
      title: "Merge PDF Documents",
      description: "Combine multiple PDF files into one clean document. Reorder files, delete unneeded pages, and merge in <mark>seconds</mark>.",
      size: "Multi-PDF · Lossless",
      meta: "Combine multiple documents into one single PDF",
      accept: ".pdf,application/pdf",
      multiple: true
    },
    {
      slug: "split-pdf",
      keyword: "SPLIT PDF",
      badge: "FLEXIBLE",
      type: "pdf",
      title: "Split & Extract PDF Pages",
      description: "Extract specific page ranges (e.g. 1-3, 5, 8) or split an entire PDF into single-page documents inside a <mark>convenient ZIP</mark>.",
      size: "Page Ranges · Split All · ZIP",
      meta: "Divide documents or save selected pages",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "rotate-organize-pdf",
      keyword: "ORGANIZE PDF",
      badge: "VISUAL GRID",
      type: "pdf",
      title: "Rotate & Organize PDF Pages",
      description: "Visually reorder pages, rotate upside-down scans by 90°, and <mark>delete unneeded pages</mark> with an interactive visual page grid.",
      size: "Rotate 90° · Delete · Reorder",
      meta: "Interactive visual thumbnails for every page",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "compress-pdf",
      keyword: "COMPRESS PDF",
      badge: "NEW",
      type: "pdf",
      title: "Compress PDF Document",
      description: "Reduce bulky PDF file sizes for email and web uploads. Choose compression presets to <mark>save up to 75% space</mark>.",
      size: "Balanced · High · Maximum",
      meta: "Downsample raster layers client-side",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "add-page-numbers-pdf",
      keyword: "PAGE NUMBERS",
      badge: "PRO",
      type: "pdf",
      title: "Add Page Numbers to PDF",
      description: "Stamp automated page numbers with customizable format (e.g. 'Page {n} of {total}'), position, font size, and <mark>margins</mark>.",
      size: "Header/Footer · Custom Format",
      meta: "Professional pagination for reports and theses",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "grayscale-pdf",
      keyword: "GRAYSCALE PDF",
      badge: "NEW",
      type: "pdf",
      title: "Black & White / Grayscale PDF",
      description: "Convert color PDF documents to clean black-and-white. Perfect for <mark>saving printer ink</mark> and scanning clarity.",
      size: "Ink Saver · Clean Scan",
      meta: "B&W rasterization filter for all pages",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "invert-pdf-darkmode",
      keyword: "DARK MODE PDF",
      badge: "NEW",
      type: "pdf",
      title: "Invert PDF (Night Reading Mode)",
      description: "Invert the colors of PDF pages to create white text on dark backgrounds. Enjoy <mark>eye-friendly night reading</mark>.",
      size: "Dark Mode · High Contrast",
      meta: "Comfortable reading for scanned books & papers",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "reverse-pdf",
      keyword: "REVERSE PDF",
      badge: "FAST",
      type: "pdf",
      title: "Reverse PDF Page Order",
      description: "Flip the order of pages from back-to-front with one click. Essential for <mark>upside-down or backwards scans</mark>.",
      size: "Instant · 1-Click Order Flip",
      meta: "Reverses page 1..N to N..1 instantly",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "nup-pdf",
      keyword: "N-UP PDF",
      badge: "PRO",
      type: "pdf",
      title: "2-Up / 4-Up Handouts per Sheet",
      description: "Tile 2 or 4 pages onto a single sheet of paper. Create compact <mark>lecture handouts, cheat sheets, and slide summaries</mark>.",
      size: "2 Pages/Sheet · 4 Pages/Sheet",
      meta: "Multi-page imposition for easy printing",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "header-footer-pdf",
      keyword: "HEADER/FOOTER",
      badge: "PRO",
      type: "pdf",
      title: "Add Headers & Footers to PDF",
      description: "Stamp document headers, dates, confidential notices, or authors across top and bottom <mark>page margins</mark>.",
      size: "Top & Bottom Margins · Timestamp",
      meta: "Consistent headers across every page",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "blank-page-remover-pdf",
      keyword: "REMOVE BLANKS",
      badge: "SMART",
      type: "pdf",
      title: "Remove Blank Pages from PDF",
      description: "Automatically scan your PDF for empty or nearly blank scanner pages and <mark>purge them cleanly</mark>.",
      size: "Auto Detection · Clean Export",
      meta: "Saves time reviewing scanned documents",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "pdf-margin-pad",
      keyword: "PDF MARGINS",
      badge: "NEW",
      type: "pdf",
      title: "Add Margins & Padding to PDF",
      description: "Expand page dimensions and insert gutter margins for <mark>spiral binding, hole punching, or handwritten notes</mark>.",
      size: "Binding Gutter · Note Margins",
      meta: "Adds extra white space around existing pages",
      accept: ".pdf,application/pdf",
      multiple: false
    },

    // --- CONVERSION TOOLS ---
    {
      slug: "image-to-pdf",
      keyword: "IMAGE TO PDF",
      badge: "ESSENTIAL",
      type: "convert",
      title: "Image to PDF Converter",
      description: "Convert JPG, PNG, WEBP, or GIF images into a polished PDF document. Customize page orientation, <mark>margins</mark>, and dimensions.",
      size: "Batch Images · Auto-Orientation",
      meta: "Turn pictures and photos into clean PDF documents",
      accept: "image/*",
      multiple: true
    },
    {
      slug: "pdf-to-image",
      keyword: "PDF TO IMAGE",
      badge: "HIGH RES",
      type: "convert",
      title: "PDF to High-Res Images",
      description: "Extract every page from a PDF as crisp PNG, JPEG, or WEBP photos. Export individual pages or download everything in a <mark>ZIP archive</mark>.",
      size: "PNG / JPG / WEBP · Batch ZIP",
      meta: "Rasterize pages with high-DPI clarity",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "convert-image",
      keyword: "CONVERT IMAGE",
      badge: "ALL FORMATS",
      type: "convert",
      title: "Universal Image Converter",
      description: "Switch smoothly between PNG, JPG, WEBP, and BMP formats. Handles transparent PNGs with customizable <mark>background fill colors</mark>.",
      size: "JPG ⇄ PNG ⇄ WEBP · Batch Support",
      meta: "Instant format conversion with transparency handling",
      accept: "image/*",
      multiple: true
    },
    {
      slug: "svg-to-png",
      keyword: "SVG TO RASTER",
      badge: "VECTOR",
      type: "convert",
      title: "SVG to High-Res PNG / JPG",
      description: "Rasterize scalable vector SVG files into ultra-crisp PNG, JPEG, or WEBP images at <mark>1K, 2K, or 4K resolutions</mark>.",
      size: "1024px · 2048px · 4096px 4K",
      meta: "Infinite vector clarity exported to raster",
      accept: ".svg,image/svg+xml",
      multiple: false
    },
    {
      slug: "favicon-generator",
      keyword: "FAVICON PACK",
      badge: "POPULAR",
      type: "convert",
      title: "Favicon & App Icon Generator",
      description: "Generate a complete website icon bundle (16x16, 32x32, 48x48, 180x180 Apple Touch, 512x512 PWA) in a <mark>single ZIP</mark>.",
      size: "Complete Web & PWA Bundle",
      meta: "Multi-size icon suite ready for production",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "extract-pdf-images",
      keyword: "EXTRACT IMAGES",
      badge: "PRO",
      type: "convert",
      title: "Extract Embedded Images from PDF",
      description: "Scan any PDF document, isolate every embedded photo and graphic, and download them all as <mark>high-quality image files in ZIP</mark>.",
      size: "Batch Image Extraction · ZIP",
      meta: "Extracts raw photos embedded inside documents",
      accept: ".pdf,application/pdf",
      multiple: false
    },

    // --- IMAGE EDITING & FILTERS ---
    {
      slug: "compress-image",
      keyword: "COMPRESS",
      badge: "SMART",
      type: "image",
      title: "Compress Image (JPG, PNG, WEBP)",
      description: "Drastically reduce image file sizes without sacrificing visual quality. Live before/after preview with <mark>instant size savings calculation</mark>.",
      size: "Up to 85% savings · Live Preview",
      meta: "Fine-tune quality slider with live visual comparison",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "crop-resize-image",
      keyword: "CROP & RESIZE",
      badge: "INTERACTIVE",
      type: "image",
      title: "Crop, Resize & Rotate Image",
      description: "Crop with preset aspect ratios (1:1 Square, 16:9, 9:16 Reel, 4:3) or freely. Scale dimensions, rotate 90°, and <mark>flip horizontally or vertically</mark>.",
      size: "Presets · Flip / Rotate · Live Canvas",
      meta: "Professional photo adjustments in your browser",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "image-filters",
      keyword: "COLOR FILTERS",
      badge: "CREATIVE",
      type: "edit",
      title: "Image Filters & Adjustments",
      description: "Fine-tune Brightness, Contrast, Saturation, Sepia, Blur, and Hue Rotate with real-time sliders and <mark>instant photo export</mark>.",
      size: "Pro Sliders · Real-Time Canvas",
      meta: "Color grading and tone adjustments",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "rounded-corners-image",
      keyword: "ROUND CORNERS",
      badge: "NEW",
      type: "image",
      title: "Rounded Corners & Circle Crop",
      description: "Give photos smooth rounded card corners or crop into a flawless circular avatar profile with <mark>transparent PNG borders</mark>.",
      size: "Pill · Avatar Circle · Custom Radius",
      meta: "Perfect for social profile pictures & UI cards",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "border-frame-image",
      keyword: "PHOTO FRAMES",
      badge: "NEW",
      type: "image",
      title: "Add Border & Polaroid Frame",
      description: "Add solid color borders, Polaroid-style vintage frames with bottom caption padding, or <mark>elevated outer drop shadows</mark>.",
      size: "Polaroid · Solid Border · Shadow",
      meta: "Aesthetic presentation for photos and designs",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "vignette-shadow-image",
      keyword: "VIGNETTE",
      badge: "CREATIVE",
      type: "edit",
      title: "Vignette & Drop Shadow Maker",
      description: "Add subtle cinematic dark vignette edges and soft outer elevation shadows to give images <mark>depth and drama</mark>.",
      size: "Cinematic Vignette · 3D Shadow",
      meta: "Depth enhancement for wallpapers and portraits",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "censor-blur-image",
      keyword: "BLUR / CENSOR",
      badge: "PRIVACY",
      type: "edit",
      title: "Censor & Blur Sensitive Areas",
      description: "Hide private data, passwords, faces, or credit card digits with <mark>Gaussian blur or privacy pixelation</mark>.",
      size: "Box Censor · Pixelate · Blur",
      meta: "Protect private information before sharing screenshots",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "text-caption-image",
      keyword: "TEXT OVERLAY",
      badge: "POPULAR",
      type: "image",
      title: "Add Text, Meme & Captions",
      description: "Overlay custom typography, subtitles, watermarks, or meme text with custom font size, pill backgrounds, and <mark>color choices</mark>.",
      size: "Meme Generator · Custom Badges",
      meta: "Header and caption overlays for social graphics",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "collage-grid-maker",
      keyword: "COLLAGE MAKER",
      badge: "POPULAR",
      type: "image",
      title: "Photo Collage & Grid Maker",
      description: "Combine 2, 3, or 4 images into side-by-side comparisons, 2x2 photo grids, or vertical story stacks with <mark>adjustable spacing</mark>.",
      size: "Side-by-Side · 2x2 Grid · Stacks",
      meta: "Instant multi-photo compilation",
      accept: "image/*",
      multiple: true
    },
    {
      slug: "color-palette-extractor",
      keyword: "PALETTE EXTRACT",
      badge: "DESIGN",
      type: "image",
      title: "Color Palette & Hex Extractor",
      description: "Extract dominant color swatches and aesthetic palettes from any photo with <mark>one-click hex color copying</mark>.",
      size: "Dominant Colors · Hex Swatches",
      meta: "Essential for designers, stylists, and creatives",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "flip-mirror-image",
      keyword: "MIRROR IMAGE",
      badge: "FAST",
      type: "image",
      title: "Flip & Mirror Reflection",
      description: "Generate horizontal mirror reflections, vertical upside-down flips, or artistic <mark>quad-kaleidoscope mirrors</mark>.",
      size: "Horizontal · Vertical · Kaleidoscope",
      meta: "Instant symmetry and reflection effects",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "dpi-converter-image",
      keyword: "DPI CHANGER",
      badge: "PRINT",
      type: "image",
      title: "Print DPI & Resolution Changer",
      description: "Set image metadata to 300 DPI for professional publishing or 72 DPI for web optimization <mark>without re-encoding pixels</mark>.",
      size: "300 DPI (Print) · 72 DPI (Web)",
      meta: "Fixes print resolution requirements",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "invert-image-colors",
      keyword: "INVERT COLORS",
      badge: "FAST",
      type: "image",
      title: "Invert Image Colors (Negative)",
      description: "Invert all color channels to produce photographic film negatives, inverted art, or <mark>X-ray style visuals</mark>.",
      size: "1-Click Photo Negative",
      meta: "Mathematical color inversion on Canvas",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "black-and-white-image",
      keyword: "MONOCHROME",
      badge: "CLASSIC",
      type: "edit",
      title: "B&W, Vintage Sepia & Duotone",
      description: "Convert photos into timeless high-contrast Black & White, warm 1920s Sepia, or <mark>fiery amber duotone</mark>.",
      size: "B&W · Vintage Sepia · Duotone",
      meta: "Artistic grayscale and color washes",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "sharpen-image",
      keyword: "SHARPEN",
      badge: "ENHANCE",
      type: "edit",
      title: "Sharpen & Clarity Enhancer",
      description: "Boost edge definition and clarity on slightly blurry photos using <mark>unsharp mask convolution filtering</mark>.",
      size: "Clarity Boost · Edge Detail",
      meta: "Restores crispness to soft digital photos",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "noise-grain-image",
      keyword: "FILM GRAIN",
      badge: "AESTHETIC",
      type: "edit",
      title: "Add Film Grain & Texture",
      description: "Add authentic analog 35mm film grain and textural noise for <mark>cinematic vintage character</mark>.",
      size: "Analog 35mm · Vintage Texture",
      meta: "Removes digital flatness with subtle organic noise",
      accept: "image/*",
      multiple: false
    },

    // --- SECURITY, WATERMARK & METADATA TOOLS ---
    {
      slug: "watermark-studio",
      keyword: "WATERMARK",
      badge: "SECURITY",
      type: "security",
      title: "Watermark PDF & Images",
      description: "Stamp copyright notices, confidential labels, or custom text onto your PDFs and images with <mark>custom opacity, rotation, and colors</mark>.",
      size: "PDF & Images · Opacity & Rotation",
      meta: "Protect your intellectual property and drafts",
      accept: ".pdf,application/pdf,image/*",
      multiple: false
    },
    {
      slug: "protect-pdf",
      keyword: "PROTECT PDF",
      badge: "ENCRYPT",
      type: "security",
      title: "Protect & Encrypt PDF",
      description: "Secure confidential PDF documents with standard password encryption to <mark>prevent unauthorized opening and printing</mark>.",
      size: "Password Protection · Client-Side",
      meta: "Locks sensitive files before sending via email",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "unlock-pdf",
      keyword: "UNLOCK PDF",
      badge: "DECRYPT",
      type: "security",
      title: "Unlock & Decrypt PDF",
      description: "Remove passwords and security restrictions from PDFs you own so you can <mark>read, print, and copy freely</mark>.",
      size: "Security Removal · Instant",
      meta: "Removes password barriers from documents",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "pdf-metadata",
      keyword: "PDF METADATA",
      badge: "PRIVACY",
      type: "security",
      title: "PDF Metadata Editor & Cleaner",
      description: "View and edit Title, Author, Subject, Keywords, or <mark>completely strip all tracking metadata</mark> for privacy.",
      size: "Strip Metadata · Edit Fields",
      meta: "Clean digital footprints before publishing documents",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "exif-metadata-stripper",
      keyword: "EXIF STRIPPER",
      badge: "PRIVACY",
      type: "security",
      title: "EXIF & Photo Metadata Stripper",
      description: "View embedded camera details, shutter speed, lens info, and <mark>GPS location</mark>, then strip all EXIF tags cleanly.",
      size: "Remove GPS & Camera Tags",
      meta: "Essential privacy protection before social sharing",
      accept: "image/*",
      multiple: false
    },
    {
      slug: "flatten-pdf",
      keyword: "FLATTEN PDF",
      badge: "PRO",
      type: "security",
      title: "Flatten PDF Forms & Layers",
      description: "Merge fillable form fields, checkboxes, digital signatures, and annotations permanently into the page so they <mark>cannot be tampered with</mark>.",
      size: "Lock Form Fields · Anti-Tamper",
      meta: "Prepares legal forms and invoices for delivery",
      accept: ".pdf,application/pdf",
      multiple: false
    },
    {
      slug: "extract-pdf-text",
      keyword: "EXTRACT TEXT",
      badge: "INSTANT",
      type: "security",
      title: "Extract Text & OCR Info",
      description: "Pull all textual content out of any PDF document in seconds. Copy to clipboard or export directly as a <mark>plain text (.txt) file</mark>.",
      size: "Plain Text (.txt) · Copy to Clipboard",
      meta: "Extract searchable text without installation",
      accept: ".pdf,application/pdf",
      multiple: false
    }
  ];


  const TOOLS_BY_SLUG = new Map();
  const TOOL_SEARCH_HAYSTACKS = new Map();
  TOOLS.forEach((t) => {
    TOOLS_BY_SLUG.set(t.slug, t);
    TOOL_SEARCH_HAYSTACKS.set(
      t.slug,
      (t.keyword + " " + t.title + " " + t.description + " " + t.type).toLowerCase()
    );
  });

  const TOOL_CARD_ENTRIES = [];
  const TOOL_CARD_MAP = new Map();
  let toolCardsMounted = false;

  let currentFilter = "all";
  let activeTool = null;
  let navigationToken = 0;

  // -------------------------------------------------------------
  // Pinned Favorites Feature (localStorage + in-memory Set cache)
  // -------------------------------------------------------------
  const FAVORITES_STORAGE_KEY = "infipdf_favs";

  function readFavoritesFromStorage() {
    try {
      const parsed = JSON.parse(localStorage.getItem(FAVORITES_STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  let favoritesSet = new Set(readFavoritesFromStorage());

  function getFavorites() {
    return Array.from(favoritesSet);
  }

  function isStarred(slug) {
    return favoritesSet.has(slug);
  }

  function toggleFavorite(slug) {
    const activeEl = document.activeElement;
    const wasCardStarFocused = Boolean(
      activeEl &&
      activeEl.classList &&
      activeEl.classList.contains("card-star-btn") &&
      activeEl.closest(".tool-card") &&
      activeEl.closest(".tool-card").id === slug
    );

    const nextStarred = !favoritesSet.has(slug);
    if (nextStarred) {
      favoritesSet.add(slug);
      showToast("⭐ Pinned to top favorites!");
    } else {
      favoritesSet.delete(slug);
      showToast("Removed from pinned tools");
    }
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(favoritesSet)));
    } catch (e) {
      // Ignore storage write errors (e.g. private browsing / quota exceeded)
    }

    const entry = TOOL_CARD_MAP.get(slug);
    if (entry && entry.starBtn) {
      entry.starBtn.classList.toggle("starred", nextStarred);
      entry.starBtn.setAttribute("aria-pressed", nextStarred ? "true" : "false");
      entry.starBtn.setAttribute(
        "aria-label",
        nextStarred ? `Unpin ${entry.tool.title}` : `Pin ${entry.tool.title}`
      );
    }

    if (activeTool && activeTool.slug === slug) {
      const pageStarBtn = $("toolPageStarBtn");
      if (pageStarBtn) {
        pageStarBtn.classList.toggle("starred", nextStarred);
        pageStarBtn.setAttribute("aria-pressed", nextStarred ? "true" : "false");
        pageStarBtn.setAttribute(
          "aria-label",
          nextStarred ? `Unpin ${activeTool.title}` : `Pin ${activeTool.title}`
        );
      }
    }

    updateCategoryCounts();
    if (currentFilter === "starred") {
      renderList();
    }

    if (wasCardStarFocused) {
      if (entry && entry.starBtn && !entry.card.hidden) {
        entry.starBtn.focus();
      } else {
        const fallbackFocus =
          document.querySelector("#toolList .tool-card:not([hidden]) .card-launch-link") ||
          $("emptyResetBtn") ||
          $("q");
        if (fallbackFocus) fallbackFocus.focus();
      }
    }
  }

  function syncFavoritesFromStorage() {
    favoritesSet = new Set(readFavoritesFromStorage());
    for (let i = 0; i < TOOL_CARD_ENTRIES.length; i++) {
      const entry = TOOL_CARD_ENTRIES[i];
      if (entry.starBtn) {
        const starred = favoritesSet.has(entry.tool.slug);
        entry.starBtn.classList.toggle("starred", starred);
        entry.starBtn.setAttribute("aria-pressed", starred ? "true" : "false");
        entry.starBtn.setAttribute(
          "aria-label",
          starred ? `Unpin ${entry.tool.title}` : `Pin ${entry.tool.title}`
        );
      }
    }
    if (activeTool) {
      const pageStarBtn = $("toolPageStarBtn");
      if (pageStarBtn) {
        const starred = favoritesSet.has(activeTool.slug);
        pageStarBtn.classList.toggle("starred", starred);
        pageStarBtn.setAttribute("aria-pressed", starred ? "true" : "false");
        pageStarBtn.setAttribute(
          "aria-label",
          starred ? `Unpin ${activeTool.title}` : `Pin ${activeTool.title}`
        );
      }
    }
    updateCategoryCounts();
    if (currentFilter === "starred") {
      renderList();
    }
  }

  function updateCategoryCounts() {
    const counts = {
      all: TOOLS.length,
      starred: favoritesSet.size,
      pdf: 0,
      image: 0,
      convert: 0,
      edit: 0,
      security: 0
    };

    TOOLS.forEach((t) => {
      if (counts[t.type] !== undefined) {
        counts[t.type]++;
      }
    });

    if ($("countAll")) $("countAll").textContent = counts.all;
    if ($("countStarred")) $("countStarred").textContent = counts.starred;
    if ($("countPdf")) $("countPdf").textContent = counts.pdf;
    if ($("countImage")) $("countImage").textContent = counts.image;
    if ($("countConvert")) $("countConvert").textContent = counts.convert;
    if ($("countEdit")) $("countEdit").textContent = counts.edit;
    if ($("countSecurity")) $("countSecurity").textContent = counts.security;
  }

  // -------------------------------------------------------------
  // Theme Toggle: Porcelain Light vs Obsidian Dark
  // -------------------------------------------------------------
  function initTheme() {
    const saved = localStorage.getItem("infipdf_theme") || "light";
    document.documentElement.setAttribute("data-theme", saved);

    const btn = $("themeToggleBtn");
    if (btn) {
      btn.setAttribute("aria-pressed", saved === "dark" ? "true" : "false");
      btn.addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme") || "light";
        const next = cur === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem("infipdf_theme", next);
        btn.setAttribute("aria-pressed", next === "dark" ? "true" : "false");
        showToast(next === "dark" ? "🌙 Obsidian Dark enabled" : "☀️ Porcelain Light enabled");
      });
    }
  }

  // -------------------------------------------------------------
  // Bespoke 24x24 Vector SVG Icon System (45 Unique Tools)
  // Linear / Raycast inspired, 1.85px stroke, rounded terminals
  // -------------------------------------------------------------
  const TOOL_ICONS = {
    // --- PDF Suite & Document Tools ---
    "sign-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/><path d="M14 6l3 3"/><path d="M3 21c2.5-1.5 5 1 8-1s4-1.5 8-0.5"/></svg>`,

    "compare-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16a1 1 0 0 0 1 1h5V3H5a1 1 0 0 0-1 1z"/><path d="M14 21h5a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1h-5v18z"/><path d="M12 3v18" stroke-dasharray="2 2"/><path d="M6.5 10h2"/><path d="M16 10h2"/><path d="M17 9v2"/><path d="M6.5 14h2"/><path d="M15.5 14h3"/></svg>`,

    "merge-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v5c0 3 6 4 6 7v6"/><path d="M18 3v5c0 3-6 4-6 7"/><path d="M9 18l3 3 3-3"/><rect x="4" y="2" width="4" height="4" rx="1"/><rect x="16" y="2" width="4" height="4" rx="1"/></svg>`,

    "split-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16" stroke-dasharray="2.5 2"/><circle cx="8" cy="8" r="2"/><circle cx="8" cy="16" r="2"/><path d="M9.5 9.5L14.5 14.5"/><path d="M9.5 14.5L14.5 9.5"/></svg>`,

    "rotate-organize-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M15 4a4.5 4.5 0 0 1 4.5 4.5v1.5"/><path d="M16.5 8.5L19.5 10l3-1.5"/></svg>`,

    "compress-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="7" width="8" height="10" rx="1.5"/><path d="M3 3l5 5M8 3v5H3"/><path d="M21 3l-5 5M16 3v5h5"/><path d="M3 21l5-5M8 21v-5H3"/><path d="M21 21l-5-5M16 21v-5h5"/></svg>`,

    "add-page-numbers-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M10 13v6"/><path d="M13 13v6"/><path d="M8.5 15h6"/><path d="M8.5 17.5h6"/></svg>`,

    "grayscale-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><circle cx="12" cy="14" r="4"/><path d="M12 10a4 4 0 0 1 0 8z" fill="currentColor"/></svg>`,

    "invert-pdf-darkmode": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/><path d="M19 4v3"/><path d="M20.5 5.5h-3"/><path d="M15 8v2"/><path d="M16 9h-2"/></svg>`,

    "reverse-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 16V8M6.5 10.5L9 8l2.5 2.5"/><path d="M15 8v8M12.5 13.5L15 16l2.5-2.5"/></svg>`,

    "nup-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/><path d="M3 12h18"/><rect x="5.5" y="6.5" width="4" height="3" rx="0.5"/><rect x="14.5" y="6.5" width="4" height="3" rx="0.5"/><rect x="5.5" y="14.5" width="4" height="3" rx="0.5"/><rect x="14.5" y="14.5" width="4" height="3" rx="0.5"/></svg>`,

    "header-footer-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16"/><path d="M4 16h16"/><path d="M8 5.5h4"/><path d="M8 18.5h8"/><path d="M8 11h8"/><path d="M8 13.5h5"/></svg>`,

    "blank-page-remover-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M5 21L19 7"/><path d="M9 10l1-2 1 2 2 1-2 1-1 2-1-2-2-1z"/></svg>`,

    "pdf-margin-pad": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="10" height="10" rx="1" stroke-dasharray="2 1.5"/><path d="M3 7h4"/><path d="M17 7h4"/><path d="M7 3v4"/><path d="M7 17v4"/></svg>`,

    "flatten-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 12l10 5 10-5"/><path d="M2 17l10 5 10-5"/><path d="M12 12v5"/></svg>`,

    "extract-pdf-text": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h7"/><path d="M8 7h4"/><path d="M8 11h3"/><path d="M8 15h4"/><path d="M16 12l4 4m0 0l-4 4m4-4H12"/><path d="M13 2v6h6"/></svg>`,

    // --- Conversion & Capture Tools ---
    "scan-to-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5a1 1 0 0 1 1-1h3"/><path d="M16 4h3a1 1 0 0 1 1 1v3"/><path d="M20 16v3a1 1 0 0 1-1 1h-3"/><path d="M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M2 12h20"/><circle cx="12" cy="12" r="3"/></svg>`,

    "image-to-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="11" height="11" rx="1.5"/><circle cx="6.5" cy="7.5" r="1"/><path d="M3 13l3.5-3 4.5 4"/><path d="M13 10h6a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2v-2"/><path d="M16 7l2 2 2-2"/></svg>`,

    "pdf-to-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h5"/><path d="M14 2v5h6"/><rect x="11" y="11" width="10" height="9" rx="1.5"/><circle cx="14" cy="14" r="0.8" fill="currentColor"/><path d="M11 18l3-2.5 3 2.5 2-1.5 2 1.5"/></svg>`,

    "convert-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h8a2 2 0 0 1 2 2v3"/><path d="M17 20H9a2 2 0 0 1-2-2v-3"/><path d="M20 9l-3-3-3 3"/><path d="M4 15l3 3 3-3"/><rect x="4" y="5" width="8" height="6" rx="1"/><rect x="12" y="13" width="8" height="6" rx="1"/></svg>`,

    "svg-to-png": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4"/><path d="M3 12h4"/><path d="M17 12h4"/><rect x="10" y="7" width="4" height="4" rx="1"/><rect x="1" y="10" width="4" height="4" rx="1"/><rect x="19" y="10" width="4" height="4" rx="1"/><path d="M5 14c1 4 4 7 7 7s6-3 7-7"/><circle cx="12" cy="21" r="1.5"/></svg>`,

    "favicon-generator": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><circle cx="6" cy="6.5" r="0.75" fill="currentColor"/><circle cx="8.5" cy="6.5" r="0.75" fill="currentColor"/><path d="M12 11l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z"/></svg>`,

    "extract-pdf-images": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="M12 3v11M8 7l4-4 4 4"/><rect x="8" y="13" width="8" height="5" rx="1"/><circle cx="10.5" cy="15" r="0.6" fill="currentColor"/></svg>`,

    // --- Image Studio & Editing Tools ---
    "qr-barcode-studio": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M6 6h.01"/><path d="M18 6h.01"/><path d="M6 18h.01"/><path d="M15 15h2v2h-2z"/><path d="M19 15v4h-2"/><path d="M11 5v4"/><path d="M11 15v4"/><path d="M5 11h4"/><path d="M15 11h4"/></svg>`,

    "compress-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/><circle cx="9.5" cy="9.5" r="1"/><path d="M6 15l3-2.5 3 2.5"/><path d="M2 7l3 3M5 7v3H2"/><path d="M22 7l-3 3M19 7v3h3"/><path d="M2 17l3-3M5 17v-3H2"/><path d="M22 17l-3-3M19 17v-3h3"/></svg>`,

    "crop-resize-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/><path d="M15 9l5-5M16 4h4v4"/></svg>`,

    "image-filters": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V14M4 10V3M12 21V16M12 12V3M20 21V8M20 4V3"/><circle cx="4" cy="12" r="2.5"/><circle cx="12" cy="14" r="2.5"/><circle cx="20" cy="6" r="2.5"/></svg>`,

    "rounded-corners-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M8 3v2a3 3 0 0 1-3 3H3"/><path d="M16 3v2a3 3 0 0 0 3 3h2"/><path d="M3 16h2a3 3 0 0 0 3 3v2"/><path d="M21 16h-2a3 3 0 0 1-3 3v2"/></svg>`,

    "border-frame-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="1.5"/><rect x="6.5" y="5.5" width="11" height="9" rx="0.5"/><circle cx="9.5" cy="8.5" r="1"/><path d="M6.5 13l2.5-2 3.5 3"/><path d="M9 18h6"/></svg>`,

    "vignette-shadow-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="2.5" stroke-dasharray="2 1.5"/></svg>`,

    "censor-blur-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><rect x="6" y="9.5" width="12" height="5" rx="1"/><path d="M9 9.5v5M12 9.5v5M15 9.5v5M6 12h12"/></svg>`,

    "text-caption-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6V4h16v2"/><path d="M12 4v14"/><path d="M9 18h6"/><path d="M3 21h18"/></svg>`,

    "collage-grid-maker": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M11 3v18"/><path d="M11 12h10"/><circle cx="7" cy="8" r="1"/><circle cx="16" cy="7.5" r="0.75"/><circle cx="16" cy="16.5" r="0.75"/></svg>`,

    "color-palette-extractor": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L16 11l-3-3 5.5-5.5z"/><path d="M13 8L6.5 14.5l-2.5 5 5-2.5L15.5 10.5"/><circle cx="5" cy="21" r="1.5" fill="currentColor"/><circle cx="12" cy="21" r="1.5"/><circle cx="19" cy="21" r="1.5"/></svg>`,

    "flip-mirror-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20" stroke-dasharray="2 2"/><path d="M10 5L3 18h7V5z"/><path d="M14 5l7 13h-7V5z"/></svg>`,

    "dpi-converter-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>`,

    "invert-image-colors": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/><path d="M6 12h.01M8.5 7.5h.01M8.5 16.5h.01"/></svg>`,

    "black-and-white-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18V3z" fill="currentColor"/><path d="M7 6l5 6-5 6"/><path d="M17 6l-5 6 5 6"/></svg>`,

    "sharpen-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2z"/><path d="M4.5 4.5l2 2M17.5 17.5l2 2M19.5 4.5l-2 2M6.5 17.5l-2 2"/></svg>`,

    "noise-grain-image": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16"/><path d="M3 8h4M3 12h4M3 16h4"/><path d="M17 8h4M17 12h4M17 16h4"/><circle cx="10" cy="8" r="0.6" fill="currentColor"/><circle cx="14" cy="10" r="0.6" fill="currentColor"/><circle cx="11" cy="13" r="0.6" fill="currentColor"/><circle cx="13" cy="16" r="0.6" fill="currentColor"/></svg>`,

    // --- Security, Watermark & Metadata ---
    "watermark-studio": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M4 14l8-8 8 8-8 8-8-8z"/><path d="M8 14h8"/></svg>`,

    "protect-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><rect x="9" y="11" width="6" height="5" rx="1"/><path d="M10 11V9a2 2 0 1 1 4 0v2"/></svg>`,

    "unlock-pdf": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8-1"/><circle cx="12" cy="16" r="1.5"/><path d="M12 17.5v2"/></svg>`,

    "pdf-metadata": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h6"/><path d="M14 2v6h6"/><circle cx="16.5" cy="16.5" r="4.5"/><path d="M19.7 19.7L22 22"/><path d="M16.5 14.5v0"/><path d="M16.5 16v2.5"/><path d="M8 9h2M8 13h3"/></svg>`,

    "exif-metadata-stripper": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="3.5"/><path d="M3 3l18 18"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/></svg>`,

    // --- Fallback Icon ---
    "default": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`
  };

  // -------------------------------------------------------------
  // Tool & Category Icon Resolution
  // -------------------------------------------------------------
  function getToolIcon(tool) {
    if (!tool) return TOOL_ICONS["default"];
    const slug = typeof tool === "string" ? tool : tool.slug;
    return TOOL_ICONS[slug] || TOOL_ICONS["default"];
  }

  function getCategoryIcon(type) {
    switch (type) {
      case "pdf": return TOOL_ICONS["merge-pdf"];
      case "image": return TOOL_ICONS["image-filters"];
      case "convert": return TOOL_ICONS["convert-image"];
      case "edit": return TOOL_ICONS["crop-resize-image"];
      case "security": return TOOL_ICONS["protect-pdf"];
      default: return TOOL_ICONS["default"];
    }
  }

  // -------------------------------------------------------------
  // High-Density Native App Card Creation
  // -------------------------------------------------------------
  function createCard(tool) {
    const el = document.createElement("article");
    el.className = "tool-card";
    el.id = tool.slug;
    el.setAttribute(
      "data-k",
      (tool.keyword + " " + tool.title + " " + tool.type + " " + tool.description).toLowerCase()
    );

    const starred = isStarred(tool.slug);
    const badgeClass = tool.badge === "NEW" ? "card-badge new" : tool.badge === "PRO" || tool.badge === "ENCRYPT" ? "card-badge pro" : "card-badge";
    const categoryBadgeClass = `badge-${esc(tool.type)}`;
    const toolIcon = getToolIcon(tool);

    el.innerHTML = `
      <div class="card-top-row">
        <div class="card-icon-badge ${categoryBadgeClass}" aria-hidden="true">${toolIcon}</div>
        <span class="card-kw-badge">${esc(tool.keyword)}</span>
        <button class="card-star-btn ${starred ? "starred" : ""}" type="button" aria-label="${starred ? `Unpin ${esc(tool.title)}` : `Pin ${esc(tool.title)}`}" aria-pressed="${starred ? "true" : "false"}" title="Pin tool to favorites">
          &#9733;
        </button>
      </div>
      <h3 class="card-title"><a href="#${esc(tool.slug)}" class="card-launch-link">${esc(tool.title)}</a></h3>
      <p class="card-desc">${rich(tool.description)}</p>
      <div class="card-footer">
        <span class="card-tag">${esc(tool.size || tool.meta)}</span>
        ${tool.badge ? `<span class="${badgeClass}">${esc(tool.badge)}</span>` : ""}
      </div>
    `;

    return el;
  }

  function mountToolCards() {
    const listEl = $("toolList");
    if (!listEl || toolCardsMounted) return;

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < TOOLS.length; i++) {
      const tool = TOOLS[i];
      const card = createCard(tool);
      const starBtn = card.querySelector(".card-star-btn");
      const entry = {
        tool,
        card,
        starBtn,
        haystack: TOOL_SEARCH_HAYSTACKS.get(tool.slug)
      };
      TOOL_CARD_ENTRIES.push(entry);
      TOOL_CARD_MAP.set(tool.slug, entry);
      fragment.appendChild(card);
    }

    listEl.innerHTML = "";
    listEl.appendChild(fragment);

    listEl.addEventListener("click", (e) => {
      // Star toggle button (independent control above stretched link)
      const starBtn = e.target.closest(".card-star-btn");
      if (starBtn && listEl.contains(starBtn)) {
        const card = starBtn.closest(".tool-card");
        if (card) {
          e.stopPropagation();
          toggleFavorite(card.id);
        }
        return;
      }

      // Stretched primary launch link inside h3 (supports Enter, click, and Cmd/Ctrl+click)
      const launchLink = e.target.closest(".card-launch-link");
      if (launchLink && listEl.contains(launchLink)) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const card = launchLink.closest(".tool-card");
        if (card) {
          e.preventDefault();
          e.stopPropagation();
          const tool = TOOLS_BY_SLUG.get(card.id);
          if (tool) navigateToTool(tool);
        }
        return;
      }

      // Fallback card click without interfering with text selection or star button
      const card = e.target.closest(".tool-card");
      if (card && listEl.contains(card)) {
        const selection = window.getSelection ? window.getSelection().toString() : "";
        if (selection) return;
        const tool = TOOLS_BY_SLUG.get(card.id);
        if (tool) navigateToTool(tool);
      }
    });

    const empty = $("empty");
    if (empty) {
      empty.addEventListener("click", (e) => {
        if (e.target.closest("#emptyResetBtn")) {
          const qInput = $("q");
          const clearBtn = $("searchClear");
          if (qInput) qInput.value = "";
          if (clearBtn) clearBtn.hidden = true;
          if (debouncedRenderList) debouncedRenderList.cancel();
          currentFilter = "all";
          syncActiveFilterState("all");
          renderList();
          if (qInput) qInput.focus();
        }
      });
    }

    toolCardsMounted = true;
  }

  let debouncedRenderList = null;

  function renderList() {
    const listEl = $("toolList");
    if (!listEl) return;
    if (!toolCardsMounted) mountToolCards();

    const q = ($("q") ? $("q").value : "").trim().toLowerCase();

    const clearBtn = $("searchClear");
    if (clearBtn) clearBtn.hidden = q.length === 0;

    let visibleCount = 0;
    for (let i = 0; i < TOOL_CARD_ENTRIES.length; i++) {
      const entry = TOOL_CARD_ENTRIES[i];
      const tool = entry.tool;
      let matchFilter = false;
      if (currentFilter === "all") matchFilter = true;
      else if (currentFilter === "starred") matchFilter = favoritesSet.has(tool.slug);
      else matchFilter = tool.type === currentFilter;

      const visible = matchFilter && (!q || entry.haystack.includes(q));
      const shouldHide = !visible;
      if (entry.card.hidden !== shouldHide) {
        entry.card.hidden = shouldHide;
      }
      if (visible) visibleCount++;
    }

    const badge = $("visibleCountBadge");
    if (badge) {
      badge.textContent = `Showing ${visibleCount} of ${TOOLS.length} tools`;
    }

    const empty = $("empty");
    if (empty) {
      if (visibleCount > 0) {
        empty.hidden = true;
        empty.setAttribute("aria-hidden", "true");
        if (empty.hasChildNodes()) empty.innerHTML = "";
      } else {
        empty.hidden = false;
        empty.removeAttribute("aria-hidden");
        if (!empty.hasChildNodes()) {
          empty.innerHTML = `
            <div class="empty-icon" aria-hidden="true">🔍</div>
            <h3>No tools found</h3>
            <p>No tool matches your current search or category filter. Try clearing your search.</p>
            <button class="btn btn-secondary" id="emptyResetBtn" type="button">Reset Filters &amp; Search</button>
          `;
        }
      }
    }
  }

  function syncActiveFilterState(filter) {
    const sidebarItems = document.querySelectorAll("#sidebarNav .sidebar-nav-item");
    const mobileTabBtns = document.querySelectorAll("#mobileTabBar .tab-btn");
    sidebarItems.forEach((i) => i.classList.toggle("active", i.getAttribute("data-filter") === filter));
    mobileTabBtns.forEach((i) => i.classList.toggle("active", i.getAttribute("data-filter") === filter));

    const titleEl = $("secTitle");
    if (titleEl) {
      switch (filter) {
        case "all": titleEl.textContent = "All Tools"; break;
        case "starred": titleEl.textContent = "Starred & Pinned Tools"; break;
        case "pdf": titleEl.textContent = "PDF Suite"; break;
        case "image": titleEl.textContent = "Image Studio"; break;
        case "convert": titleEl.textContent = "Converters"; break;
        case "edit": titleEl.textContent = "Filters & FX"; break;
        case "security": titleEl.textContent = "Security & Metadata"; break;
        default: titleEl.textContent = "All Tools"; break;
      }
    }
  }

  // -------------------------------------------------------------
  // Filter Tabs & Search
  // -------------------------------------------------------------
  function setupFilters() {
    updateCategoryCounts();
    debouncedRenderList = debounce(renderList, 120);

    // Desktop Sidebar items
    const sidebarItems = document.querySelectorAll("#sidebarNav .sidebar-nav-item");
    sidebarItems.forEach((btn) => {
      btn.addEventListener("click", () => {
        sidebarItems.forEach((i) => i.classList.remove("active"));
        btn.classList.add("active");
        currentFilter = btn.getAttribute("data-filter");
        syncActiveFilterState(currentFilter);
        renderList();
      });
    });

    // Mobile Bottom Tab Bar items
    const mobileTabBtns = document.querySelectorAll("#mobileTabBar .tab-btn");
    mobileTabBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        mobileTabBtns.forEach((i) => i.classList.remove("active"));
        btn.classList.add("active");
        currentFilter = btn.getAttribute("data-filter");
        syncActiveFilterState(currentFilter);
        renderList();
      });
    });

    // Spotlight search input (debounced 120ms, immediate clear button visibility)
    const qInput = $("q");
    const clearBtn = $("searchClear");
    if (qInput) {
      qInput.addEventListener("input", () => {
        if (clearBtn) clearBtn.hidden = qInput.value.trim().length === 0;
        debouncedRenderList();
      });
    }

    if (clearBtn && qInput) {
      clearBtn.addEventListener("click", () => {
        qInput.value = "";
        clearBtn.hidden = true;
        debouncedRenderList.cancel();
        renderList();
        qInput.focus();
      });
    }

    // Quick Launch Pills
    document.querySelectorAll(".qa-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slug = btn.getAttribute("data-launch");
        const matched = TOOLS.find((t) => t.slug === slug);
        if (matched) openWorkbench(matched);
      });
    });

    // Back to top button (throttled passive scroll listener)
    const backToTop = $("backToTop");
    if (backToTop) {
      const updateBackToTop = throttle(() => {
        backToTop.hidden = window.scrollY < 350;
      }, 100);
      window.addEventListener("scroll", updateBackToTop, { passive: true });
      updateBackToTop();
      backToTop.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    // Sidebar Quick Drop Zone
    setupSidebarDropzone();

    // Global Drag & Drop + Clipboard Paste Handlers
    setupGlobalDragDrop();
    setupGlobalPaste();

    // Exports Drawer Bindings
    const exportsBtn = $("exportsDrawerBtn");
    if (exportsBtn) exportsBtn.addEventListener("click", openExportsDrawer);

    const closeBtn = $("drawerCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", () => closeExportsDrawer());

    const backdrop = $("exportsBackdrop");
    if (backdrop) backdrop.addEventListener("click", () => closeExportsDrawer());

    const clearDrawerBtn = $("drawerClearBtn");
    if (clearDrawerBtn) clearDrawerBtn.addEventListener("click", clearAllExportsFromDB);

    updateExportsBadge();
  }

  // -------------------------------------------------------------
  // Sidebar Quick Drop Zone (Keyboard + Pointer Accessible)
  // -------------------------------------------------------------
  function setupSidebarDropzone() {
    const sdz = $("sidebarDropzone");
    const sdzInput = $("sidebarDropInput");
    if (!sdz || !sdzInput) return;

    if (!sdz.hasAttribute("tabindex")) sdz.setAttribute("tabindex", "0");
    if (!sdz.hasAttribute("role")) sdz.setAttribute("role", "button");
    if (!sdz.hasAttribute("aria-label")) {
      sdz.setAttribute("aria-label", "Quick Drop Zone: drop or press Enter to preload a PDF or image");
    }

    sdz.addEventListener("click", (e) => {
      if (e.target === sdzInput) return;
      sdzInput.click();
    });

    sdz.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        sdzInput.click();
      }
    });

    sdzInput.addEventListener("change", () => {
      if (sdzInput.files && sdzInput.files.length > 0) {
        handleGlobalFilesHandoff(Array.from(sdzInput.files));
        sdzInput.value = "";
      }
    });

    sdz.addEventListener("dragover", (e) => {
      e.preventDefault();
      sdz.classList.add("dragover");
    });

    sdz.addEventListener("dragleave", () => {
      sdz.classList.remove("dragover");
    });

    sdz.addEventListener("drop", (e) => {
      e.preventDefault();
      sdz.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files.length > 0) {
        handleGlobalFilesHandoff(Array.from(e.dataTransfer.files));
      }
    });
  }

  // -------------------------------------------------------------
  // Global Drag & Drop Everywhere (Fixed to ignore text drags)
  // -------------------------------------------------------------
  function setupGlobalDragDrop() {
    const overlay = $("globalDropOverlay");
    if (!overlay) return;

    let dragCounter = 0;

    window.addEventListener("dragenter", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
      e.preventDefault();
      dragCounter++;
      overlay.hidden = false;
    });

    window.addEventListener("dragleave", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
      e.preventDefault();
      dragCounter--;
      if (dragCounter <= 0) {
        dragCounter = 0;
        overlay.hidden = true;
      }
    });

    window.addEventListener("dragover", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
      e.preventDefault();
    });

    window.addEventListener("drop", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
      e.preventDefault();
      dragCounter = 0;
      overlay.hidden = true;

      const files = Array.from(e.dataTransfer.files || []);
      if (files.length === 0) return;
      handleGlobalFilesHandoff(files);
    });
  }

  function handleGlobalFilesHandoff(files) {
    if (!files || files.length === 0) return;

    const isToolOpen = $("toolPage") && !$("toolPage").hidden;
    if (isToolOpen && activeTool) {
      if (window.__activeToolDropHandler) {
        window.__activeToolDropHandler(files);
        showToast(`Files preloaded into ${activeTool.title}!`);
        return;
      }
    }

    const first = files[0];
    const isPdf = first.name.toLowerCase().endsWith(".pdf") || first.type === "application/pdf";
    window.__loadPendingFiles = files;

    if (isPdf) {
      const targetTool = TOOLS.find((t) => t.slug === "merge-pdf") || TOOLS[0];
      openWorkbench(targetTool);
      showToast("📑 Dropped PDF loaded into Merge PDF!");
    } else {
      const targetTool = TOOLS.find((t) => t.slug === "compress-image") || TOOLS[1];
      openWorkbench(targetTool);
      showToast("🖼️ Dropped photo loaded into Compress Image!");
    }
  }

  function setupGlobalPaste() {
    window.addEventListener("paste", (e) => {
      const items = (e.clipboardData || (e.originalEvent && e.originalEvent.clipboardData))
        ? (e.clipboardData || e.originalEvent.clipboardData).items
        : null;
      if (!items) return;
      const pastedFiles = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === "file") {
          const file = items[i].getAsFile();
          if (file) pastedFiles.push(file);
        }
      }
      if (pastedFiles.length > 0) {
        handleGlobalFilesHandoff(pastedFiles);
      }
    });
  }

  // -------------------------------------------------------------
  // Multi-Page Full-Screen Router & Workspace Navigation
  // -------------------------------------------------------------
  function resolveTool(toolOrSlug) {
    if (!toolOrSlug) return null;
    if (typeof toolOrSlug === "string") {
      const normalized = toolOrSlug.replace(/^#\/?/, "").toLowerCase().trim();
      return TOOLS.find((t) => t.slug === normalized) || null;
    }
    if (typeof toolOrSlug === "object" && toolOrSlug.slug) {
      return TOOLS.find((t) => t.slug === toolOrSlug.slug) || toolOrSlug;
    }
    return null;
  }

  function navigateToHome() {
    navigationToken++;
    runActiveCleanups();
    activeTool = null;
    window.__activeToolDropHandler = null;
    window.__loadPendingFiles = null;

    if (location.hash && location.hash !== "#/" && location.hash !== "#") {
      history.pushState(null, "", "#/");
    }

    const homePage = $("homePage");
    const toolPage = $("toolPage");
    if (homePage) homePage.hidden = false;
    if (toolPage) toolPage.hidden = true;

    const body = $("toolPageBody") || $("modalBody");
    if (body) body.innerHTML = "";

    document.title = "Private PDF Editor No Signup — Free Suite | INFIPDF";
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function navigateToTool(toolOrSlug) {
    const tool = resolveTool(toolOrSlug);
    if (!tool) return;

    const myToken = ++navigationToken;
    runActiveCleanups();
    window.__activeToolDropHandler = null;

    activeTool = tool;
    const targetHash = "#" + tool.slug;
    const curHashSlug = (location.hash || "").replace(/^#\/?/, "").toLowerCase().trim();
    if (curHashSlug !== tool.slug) {
      history.pushState(null, "", targetHash);
    }

    const homePage = $("homePage");
    const toolPage = $("toolPage");
    if (homePage) homePage.hidden = true;
    if (toolPage) toolPage.hidden = false;

    window.scrollTo({ top: 0, behavior: "instant" });
    document.title = `${tool.title} — INFIPDF Studio`;

    const heading = $("toolPageHeading");
    if (heading) heading.textContent = tool.title;

    const kw = $("toolPageKw");
    if (kw) kw.textContent = tool.keyword;

    const navIcon = $("toolPageNavIcon");
    if (navIcon) {
      navIcon.className = `tool-nav-icon-badge badge-${tool.type}`;
      navIcon.innerHTML = getToolIcon(tool);
    }

    const starBtn = $("toolPageStarBtn");
    if (starBtn) {
      const starred = isStarred(tool.slug);
      starBtn.classList.toggle("starred", starred);
      starBtn.setAttribute("aria-pressed", starred ? "true" : "false");
      starBtn.setAttribute("aria-label", starred ? `Unpin ${tool.title}` : `Pin ${tool.title}`);
      starBtn.onclick = () => {
        toggleFavorite(tool.slug);
        const nowStarred = isStarred(tool.slug);
        starBtn.classList.toggle("starred", nowStarred);
        starBtn.setAttribute("aria-pressed", nowStarred ? "true" : "false");
        starBtn.setAttribute("aria-label", nowStarred ? `Unpin ${tool.title}` : `Pin ${tool.title}`);
      };
    }

    const tipText = $("toolPageTipText");
    if (tipText) {
      if (tool.slug === "sign-pdf") {
        tipText.innerHTML = "Tip: Choose preset position or click directly on any page to place signature.";
      } else if (tool.slug === "compare-pdf") {
        tipText.innerHTML = "Tip: Upload both PDFs to visualize highlighted paragraph differences.";
      } else if (tool.type === "image" || (tool.accept && tool.accept.includes("image"))) {
        tipText.innerHTML = "Tip: Paste screenshots directly from your clipboard with <strong>Ctrl+V</strong>.";
      } else {
        tipText.innerHTML = "Tip: 100% private in-browser execution. No files are uploaded to any server.";
      }
    }

    const chainingBar = $("toolPageChainingBar") || $("wbChainingBar");
    if (chainingBar) chainingBar.hidden = true;

    const body = $("toolPageBody") || $("modalBody");
    if (!body) return;
    body.innerHTML = "";

    if (!WORKBENCH_HANDLERS[tool.slug] && CATEGORY_MODULES[tool.type] && !loadedCategories.has(tool.type)) {
      body.innerHTML = `<div class="wb-section" role="status" aria-live="polite"><p>Loading ${esc(tool.title)} workspace...</p></div>`;
      try {
        await ensureCategoryModule(tool.type);
      } catch (err) {
        if (myToken !== navigationToken || activeTool !== tool) return;
        const errBox = document.createElement("div");
        errBox.className = "wb-section";
        errBox.setAttribute("role", "alert");
        errBox.innerHTML = `
          <h4>Unable to load tool module</h4>
          <p class="wb-error-msg" style="font-size:14px;color:var(--ink2);margin-bottom:12px;"></p>
          <button class="btn btn-primary" id="toolModuleRetryBtn" type="button">Retry</button>
        `;
        errBox.querySelector(".wb-error-msg").textContent =
          err && err.message ? err.message : "Failed to load category module.";
        errBox.querySelector("#toolModuleRetryBtn").addEventListener("click", () => {
          navigateToTool(tool);
        });
        body.innerHTML = "";
        body.appendChild(errBox);
        return;
      }
    }

    if (myToken !== navigationToken || activeTool !== tool) return;
    body.innerHTML = "";

    if (WORKBENCH_HANDLERS[tool.slug]) {
      WORKBENCH_HANDLERS[tool.slug](body, tool);
    } else {
      buildGenericCanvasOrPdfView(body, tool);
    }
  }

  function openWorkbench(tool) {
    return navigateToTool(tool);
  }

  function closeWorkbench() {
    navigateToHome();
  }

  function handleRouting() {
    const rawHash = (location.hash || "").replace(/^#\/?/, "").toLowerCase().trim();
    const homePage = $("homePage");
    const toolPage = $("toolPage");
    if (!rawHash || rawHash === "home") {
      if (activeTool !== null || (toolPage && !toolPage.hidden) || (homePage && homePage.hidden)) {
        navigateToHome();
      }
    } else {
      const matched = TOOLS.find((t) => t.slug === rawHash);
      if (matched) {
        if (activeTool && activeTool.slug === matched.slug && toolPage && !toolPage.hidden) {
          return;
        }
        navigateToTool(matched);
      } else {
        navigateToHome();
      }
    }
  }

  function setupNavigationBindings() {
    const navBackHomeBtn = $("toolNavBackHome");
    if (navBackHomeBtn) navBackHomeBtn.addEventListener("click", navigateToHome);

    const navHomeAltBtn = $("toolNavHomeAlt");
    if (navHomeAltBtn) navHomeAltBtn.addEventListener("click", navigateToHome);

    const navBrandTag = document.querySelector(".nav-brand-tag");
    if (navBrandTag) navBrandTag.addEventListener("click", navigateToHome);

    const topbarBrand = document.querySelector(".topbar-brand");
    if (topbarBrand) {
      topbarBrand.addEventListener("click", (e) => {
        const toolPage = $("toolPage");
        if (toolPage && !toolPage.hidden) {
          e.preventDefault();
          navigateToHome();
        }
      });
    }

    document.addEventListener("keydown", (e) => {
      if (isExportsDrawerOpen()) {
        const drawer = $("exportsDrawer");
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeExportsDrawer();
          return;
        }
        if (e.key === "Tab" && drawer) {
          const focusables = getFocusableElements(drawer);
          if (focusables.length === 0) {
            e.preventDefault();
            drawer.focus();
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (!drawer.contains(document.activeElement)) {
            e.preventDefault();
            (e.shiftKey ? last : first).focus();
            return;
          }
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
            return;
          }
          if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
            return;
          }
        }
        return;
      }

      const toolPage = $("toolPage");
      const isToolOpen = Boolean(toolPage && !toolPage.hidden);

      if (e.key === "Escape") {
        if (isToolOpen) {
          e.preventDefault();
          navigateToHome();
          return;
        }
        const qInput = $("q");
        if (qInput && document.activeElement === qInput) {
          qInput.blur();
        }
        return;
      }

      const qInput = $("q");
      if (!isToolOpen && qInput) {
        const isCmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
        const activeEl = document.activeElement;
        const activeTag = activeEl ? activeEl.tagName : "";
        const isTypingField =
          activeTag === "INPUT" ||
          activeTag === "TEXTAREA" ||
          activeTag === "SELECT" ||
          Boolean(activeEl && activeEl.isContentEditable);
        const isSlash = e.key === "/" && !isTypingField;

        if (isCmdK || isSlash) {
          e.preventDefault();
          qInput.focus();
          qInput.select();
        }
      }
    });
  }

  // Reusable Dropzone Creator with Keyboard Accessibility & Pending Files Auto-Handoff
  function createDropzone(accept, multiple, onFiles) {
    const wrap = document.createElement("div");
    wrap.className = "dropzone";
    wrap.setAttribute("tabindex", "0");
    wrap.setAttribute("role", "button");
    wrap.setAttribute(
      "aria-label",
      multiple
        ? "Drop files here or press Enter or Space to browse files"
        : "Drop file here or press Enter or Space to browse file"
    );

    wrap.innerHTML = `
      <div class="dropzone-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="17 8 12 3 7 8"></polyline>
          <line x1="12" y1="3" x2="12" y2="15"></line>
        </svg>
      </div>
      <h4>Drag &amp; drop files here</h4>
      <p>or click to browse from your device</p>
      <span class="browse-pill">Browse ${multiple ? "Files" : "File"}</span>
      <input type="file" accept="${esc(accept || "")}" ${multiple ? "multiple" : ""} tabindex="-1" aria-hidden="true" style="display:none;">
    `;

    const input = wrap.querySelector("input");
    wrap.addEventListener("click", (e) => {
      if (e.target === input) return;
      input.click();
    });

    wrap.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        input.click();
      }
    });

    input.addEventListener("change", () => {
      if (input.files && input.files.length > 0) {
        onFiles(Array.from(input.files));
        input.value = "";
      }
    });

    wrap.addEventListener("dragover", (e) => {
      e.preventDefault();
      wrap.classList.add("dragover");
    });

    wrap.addEventListener("dragleave", () => {
      wrap.classList.remove("dragover");
    });

    wrap.addEventListener("drop", (e) => {
      e.preventDefault();
      wrap.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files.length > 0) {
        onFiles(Array.from(e.dataTransfer.files));
      }
    });

    window.__activeToolDropHandler = onFiles;

    if (window.__loadPendingFiles && window.__loadPendingFiles.length > 0) {
      const pending = window.__loadPendingFiles;
      window.__loadPendingFiles = null;
      const launchToken = navigationToken;
      setTimeout(() => {
        if (launchToken !== navigationToken) return;
        onFiles(pending);
      }, 40);
    }

    return wrap;
  }

  // =========================================================================
  // MODULAR TOOL HANDLER REGISTRY
  // =========================================================================
  const WORKBENCH_HANDLERS = {};

  function registerTool(slug, handler) {
    if (typeof slug === "string" && typeof handler === "function") {
      WORKBENCH_HANDLERS[slug] = handler;
    }
  }

  // =========================================================================
  // GENERIC FALLBACK WORKBENCH (reverse-pdf, flatten-pdf, rounded-corners-image,
  // border-frame-image, vignette-shadow-image, flip-mirror-image, invert-image-colors)
  // =========================================================================
  function buildGenericCanvasOrPdfView(container, tool) {
    const isPdfTool = tool.type === "pdf" || (tool.accept && tool.accept.includes(".pdf"));

    if (isPdfTool) {
      // PDF Processing Workbench
      let pdfArrayBuffer = null;
      let pdfDoc = null;

      registerCleanup(() => {
        pdfArrayBuffer = null;
        pdfDoc = null;
      });

      const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
        const file = files[0];
        if (!file) return;
        try {
          await ensureLibs(["pdf-lib"]);
          pdfArrayBuffer = await file.arrayBuffer();
          const { PDFDocument } = window.PDFLib;
          pdfDoc = await PDFDocument.load(pdfArrayBuffer, { ignoreEncryption: true });
          sec.style.display = "block";
          bottomBar.style.display = "flex";
          sec.querySelector("#genPdfInfo").textContent = `${file.name} (${pdfDoc.getPageCount()} pages)`;
        } catch (err) {
          console.error(err);
          showToast("Error loading PDF: " + (err && err.message ? err.message : String(err)));
        }
      });

      const sec = document.createElement("div");
      sec.className = "wb-section";
      sec.style.display = "none";
      sec.innerHTML = `
        <h4>${esc(tool.title)}</h4>
        <p id="genPdfInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
        <p style="font-size:14px;color:var(--ink2);line-height:1.5;">${rich(tool.description)}</p>
      `;

      const bottomBar = document.createElement("div");
      bottomBar.className = "wb-bottom-bar";
      bottomBar.style.display = "none";
      bottomBar.innerHTML = `
        <button class="btn btn-secondary" id="genPdfReset" type="button">Select New PDF</button>
        <button class="btn btn-primary" id="genPdfAction" type="button">Process &amp; Download ⚡</button>
      `;

      bottomBar.querySelector("#genPdfReset").addEventListener("click", () => {
        pdfArrayBuffer = null;
        pdfDoc = null;
        sec.querySelector("#genPdfInfo").textContent = "";
        sec.style.display = "none";
        bottomBar.style.display = "none";
      });

      bottomBar.querySelector("#genPdfAction").addEventListener("click", async () => {
        if (!pdfDoc) return;
        const btn = bottomBar.querySelector("#genPdfAction");
        btn.disabled = true;
        btn.textContent = "Processing PDF...";

        try {
          await ensureLibs(["pdf-lib"]);
          const { PDFDocument } = window.PDFLib;
          let outputPdf = await PDFDocument.create();

          if (tool.slug === "reverse-pdf") {
            const count = pdfDoc.getPageCount();
            const revIndices = [];
            for (let i = count - 1; i >= 0; i--) revIndices.push(i);
            const copied = await outputPdf.copyPages(pdfDoc, revIndices);
            copied.forEach((p) => outputPdf.addPage(p));
          } else if (tool.slug === "flatten-pdf") {
            const form = pdfDoc.getForm();
            try {
              form.flatten();
            } catch (e) {}
            outputPdf = pdfDoc;
          } else if (tool.slug === "pdf-margin-pad") {
            const pages = pdfDoc.getPages();
            for (const p of pages) {
              const { width, height } = p.getSize();
              p.setSize(width + 40, height + 40);
              p.translateContent(20, 20);
            }
            outputPdf = pdfDoc;
          } else {
            const copied = await outputPdf.copyPages(pdfDoc, pdfDoc.getPageIndices());
            copied.forEach((p) => outputPdf.addPage(p));
          }

          const bytes = await outputPdf.save();
          triggerDownload(new Blob([bytes], { type: "application/pdf" }), `${tool.slug}-output.pdf`);
          showToast("PDF processed and downloaded!");
        } catch (err) {
          console.error(err);
          showToast("Processing error: " + (err && err.message ? err.message : String(err)));
        } finally {
          btn.disabled = false;
          btn.textContent = "Process & Download ⚡";
        }
      });

      container.appendChild(dropzone);
      container.appendChild(sec);
      container.appendChild(bottomBar);
    } else {
      // Image Processing Workbench with Live Canvas Filters
      let sourceImage = null;
      let currentObjUrl = null;

      const sec = document.createElement("div");
      sec.className = "wb-section";
      sec.style.display = "none";
      sec.innerHTML = `
        <h4>${esc(tool.title)}</h4>
        <div class="control-grid" id="genControlGrid">
          <div class="control-field">
            <label for="genIntensity">Effect Intensity: <span class="label-val" id="genIntensityVal">100%</span></label>
            <input type="range" id="genIntensity" min="0" max="200" value="100">
          </div>
        </div>
        <div class="crop-preview-wrap" style="margin-top:14px;">
          <canvas id="genCanvas"></canvas>
        </div>
      `;

      const bottomBar = document.createElement("div");
      bottomBar.className = "wb-bottom-bar";
      bottomBar.style.display = "none";
      bottomBar.innerHTML = `
        <button class="btn btn-secondary" id="genReset" type="button">Select New Image</button>
        <button class="btn btn-primary" id="genDownload" type="button">Download Processed Image ⚡</button>
      `;

      function applyFilter() {
        if (!sourceImage) return;
        const canvas = sec.querySelector("#genCanvas");
        canvas.width = sourceImage.naturalWidth;
        canvas.height = sourceImage.naturalHeight;
        const ctx = canvas.getContext("2d");

        const intensity = parseInt(sec.querySelector("#genIntensity").value, 10);
        sec.querySelector("#genIntensityVal").textContent = intensity + "%";

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (tool.slug === "image-filters" || tool.slug === "black-and-white-image") {
          ctx.filter = `grayscale(${intensity}%) contrast(${100 + (intensity - 100) / 2}%)`;
          ctx.drawImage(sourceImage, 0, 0);
        } else if (tool.slug === "invert-image-colors") {
          ctx.filter = `invert(${intensity}%)`;
          ctx.drawImage(sourceImage, 0, 0);
        } else if (tool.slug === "rounded-corners-image") {
          const radius = Math.min(canvas.width, canvas.height) * (intensity / 400);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(radius, 0);
          ctx.arcTo(canvas.width, 0, canvas.width, canvas.height, radius);
          ctx.arcTo(canvas.width, canvas.height, 0, canvas.height, radius);
          ctx.arcTo(0, canvas.height, 0, 0, radius);
          ctx.arcTo(0, 0, canvas.width, 0, radius);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(sourceImage, 0, 0);
          ctx.restore();
        } else if (tool.slug === "border-frame-image") {
          const borderW = Math.round(20 * (intensity / 100));
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(sourceImage, borderW, borderW, canvas.width - borderW * 2, canvas.height - borderW * 2);
        } else if (tool.slug === "vignette-shadow-image") {
          ctx.drawImage(sourceImage, 0, 0);
          const grad = ctx.createRadialGradient(
            canvas.width / 2,
            canvas.height / 2,
            canvas.width * 0.3,
            canvas.width / 2,
            canvas.height / 2,
            canvas.width * 0.7
          );
          grad.addColorStop(0, "rgba(0,0,0,0)");
          grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, (intensity / 100) * 0.65)})`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        } else if (tool.slug === "flip-mirror-image") {
          ctx.save();
          ctx.translate(canvas.width, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(sourceImage, 0, 0);
          ctx.restore();
        } else {
          ctx.drawImage(sourceImage, 0, 0);
        }
      }

      const intensityInput = sec.querySelector("#genIntensity");
      const intensityVal = sec.querySelector("#genIntensityVal");
      const debouncedApply = debounce(applyFilter, 80);

      intensityInput.addEventListener("input", () => {
        intensityVal.textContent = intensityInput.value + "%";
        debouncedApply();
      });

      registerCleanup(() => {
        debouncedApply.cancel();
        sourceImage = null;
        if (currentObjUrl) {
          URL.revokeObjectURL(currentObjUrl);
          currentObjUrl = null;
        }
        const canvas = sec.querySelector("#genCanvas");
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      });

      const dropzone = createDropzone("image/*", false, (files) => {
        const file = files[0];
        if (!file) return;
        if (currentObjUrl) {
          URL.revokeObjectURL(currentObjUrl);
          currentObjUrl = null;
        }
        const objUrl = URL.createObjectURL(file);
        currentObjUrl = objUrl;
        const img = new Image();
        img.onload = () => {
          if (currentObjUrl === objUrl) {
            URL.revokeObjectURL(objUrl);
            currentObjUrl = null;
          }
          sourceImage = img;
          sec.style.display = "block";
          bottomBar.style.display = "flex";
          applyFilter();
        };
        img.onerror = () => {
          if (currentObjUrl === objUrl) {
            URL.revokeObjectURL(objUrl);
            currentObjUrl = null;
          }
          showToast("Could not decode image file");
        };
        img.src = objUrl;
      });

      bottomBar.querySelector("#genReset").addEventListener("click", () => {
        debouncedApply.cancel();
        sourceImage = null;
        if (currentObjUrl) {
          URL.revokeObjectURL(currentObjUrl);
          currentObjUrl = null;
        }
        const canvas = sec.querySelector("#genCanvas");
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        sec.style.display = "none";
        bottomBar.style.display = "none";
      });

      bottomBar.querySelector("#genDownload").addEventListener("click", () => {
        const canvas = sec.querySelector("#genCanvas");
        canvas.toBlob((blob) => {
          if (!blob) {
            showToast("Failed to export image");
            return;
          }
          triggerDownload(blob, `${tool.slug}-photo.png`);
          showToast("Image downloaded successfully!");
        }, "image/png");
      });

      container.appendChild(dropzone);
      container.appendChild(sec);
      container.appendChild(bottomBar);
    }
  }

  // =========================================================================
  // PUBLIC CORE API (window.INFIPDF) FOR MODULAR TOOL PLUGINS
  // =========================================================================
  window.INFIPDF = Object.freeze({
    registerTool,
    ensureLibs,
    registerCleanup,
    esc,
    rich,
    formatBytes,
    debounce,
    throttle,
    canvasToBytes,
    createDropzone,
    triggerDownload,
    showToast,
    navigateToTool,
    getTools: () => TOOLS.slice(),
    getActiveTool: () => activeTool
  });

  // -------------------------------------------------------------
  // Application Bootstrap
  // -------------------------------------------------------------
  function init() {
    initTheme();
    mountToolCards();
    renderList();
    setupFilters();
    setupNavigationBindings();
    handleRouting();
    window.addEventListener("hashchange", handleRouting);
    window.addEventListener("popstate", handleRouting);
    window.addEventListener("storage", (e) => {
      if (e.key === null || e.key === FAVORITES_STORAGE_KEY) {
        syncFavoritesFromStorage();
      }
    });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").then((reg) => {
        reg.update();
      }).catch(() => {});
    }

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      const pwaBtn = $("pwaInstallBtn");
      if (pwaBtn) {
        pwaBtn.hidden = false;
        pwaBtn.addEventListener("click", () => {
          pwaBtn.hidden = true;
          e.prompt();
        });
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
