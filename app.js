/**
 * INFIPDF — Native Client-Side Document & Image Studio
 * Inspired by Linear, Raycast, and Apple Preview
 * 100% Client-Side Privacy: No files sent to any server.
 */

(function () {
  "use strict";

  // PDF.js worker setup
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  // DOM Helpers
  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function rich(s) {
    return esc(s)
      .replace(/&lt;mark&gt;/g, "<mark>")
      .replace(/&lt;\/mark&gt;/g, "</mark>");
  }

  function formatBytes(bytes, decimals = 1) {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
  }

  // =========================================================================
  // INDEXEDDB RECENT EXPORTS ENGINE (InfiPDF_Exports)
  // =========================================================================
  const DB_NAME = "InfiPDF_Exports";
  const STORE_NAME = "exports";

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
      const db = await openExportsDB();
      if (!db) return;
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const record = {
        id: "exp_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5),
        filename,
        blob,
        type: blob.type || (filename.endsWith(".pdf") ? "application/pdf" : "image/png"),
        size: blob.size,
        timestamp: Date.now(),
        toolSlug: toolSlug || ""
      };
      store.put(record);
      tx.oncomplete = () => {
        updateExportsBadge();
        const drawer = $("exportsDrawer");
        if (drawer && !drawer.hidden) renderExportsDrawer();
      };
    } catch (err) {
      console.warn("Error saving export to IndexedDB:", err);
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
    const list = await getAllExportRecords();
    if (badge) {
      if (list.length > 0) {
        badge.textContent = list.length;
        badge.hidden = false;
      } else {
        badge.hidden = true;
      }
    }
    if (drawerBadge) {
      drawerBadge.textContent = `${list.length} file${list.length === 1 ? "" : "s"}`;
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

  async function renderExportsDrawer() {
    const listEl = $("drawerList");
    if (!listEl) return;
    listEl.innerHTML = "";
    const records = await getAllExportRecords();

    if (records.length === 0) {
      listEl.innerHTML = `
        <div class="drawer-empty">
          <p>No recent exports yet.</p>
          <span style="font-size:12px;color:var(--muted);display:block;margin-top:6px;">
            Every PDF and image you generate is saved locally in your browser memory for 1-click re-download and tool chaining.
          </span>
        </div>
      `;
      return;
    }

    records.forEach((rec) => {
      const card = document.createElement("div");
      card.className = "export-card";
      const isPdf = rec.filename.toLowerCase().endsWith(".pdf") || rec.type === "application/pdf";
      const timeAgo = getTimeAgo(rec.timestamp);

      card.innerHTML = `
        <div class="exp-top">
          <div class="exp-type-icon ${isPdf ? "badge-pdf" : "badge-image"}">${isPdf ? "PDF" : "IMG"}</div>
          <div class="exp-info">
            <div class="exp-title" title="${esc(rec.filename)}">${esc(rec.filename)}</div>
            <div class="exp-meta">${formatBytes(rec.size)} · ${timeAgo}</div>
          </div>
        </div>
        <div class="exp-actions">
          <button class="exp-btn exp-dl" type="button" title="Re-Download File">Download</button>
          <button class="exp-btn exp-chain" type="button" title="Open in another tool">Open in Tool ↗</button>
          <button class="exp-btn delete" type="button" title="Remove from history">&times;</button>
        </div>
      `;

      card.querySelector(".exp-dl").addEventListener("click", () => {
        triggerDownload(rec.blob, rec.filename, false);
        showToast("Re-downloading " + rec.filename);
      });

      card.querySelector(".exp-chain").addEventListener("click", () => {
        const nextSlug = isPdf ? "compress-pdf" : "image-to-pdf";
        const targetTool = TOOLS.find((t) => t.slug === nextSlug) || TOOLS[0];
        const chainedFile = new File([rec.blob], rec.filename, { type: rec.type });
        window.__loadPendingFiles = [chainedFile];
        closeExportsDrawer();
        navigateToTool(targetTool);
        showToast(`Chained into ${targetTool.title}!`);
      });

      card.querySelector(".delete").addEventListener("click", () => {
        deleteExportRecord(rec.id);
      });

      listEl.appendChild(card);
    });
  }

  function openExportsDrawer() {
    const drawer = $("exportsDrawer");
    const backdrop = $("exportsBackdrop");
    if (!drawer || !backdrop) return;
    drawer.hidden = false;
    backdrop.hidden = false;
    setTimeout(() => drawer.classList.add("open"), 10);
    renderExportsDrawer();
  }

  function closeExportsDrawer() {
    const drawer = $("exportsDrawer");
    const backdrop = $("exportsBackdrop");
    if (!drawer || !backdrop) return;
    drawer.classList.remove("open");
    setTimeout(() => {
      drawer.hidden = true;
      backdrop.hidden = true;
    }, 250);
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

    if (currentSlug.includes("pdf")) {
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
    toast.textContent = msg;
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


  let currentFilter = "all";
  let activeTool = null;

  // -------------------------------------------------------------
  // Pinned Favorites Feature (localStorage)
  // -------------------------------------------------------------
  function getFavorites() {
    try {
      return JSON.parse(localStorage.getItem("infipdf_favs") || "[]");
    } catch (e) {
      return [];
    }
  }

  function isStarred(slug) {
    return getFavorites().includes(slug);
  }

  function toggleFavorite(slug) {
    let favs = getFavorites();
    if (favs.includes(slug)) {
      favs = favs.filter((s) => s !== slug);
      showToast("Removed from pinned tools");
    } else {
      favs.push(slug);
      showToast("⭐ Pinned to top favorites!");
    }
    localStorage.setItem("infipdf_favs", JSON.stringify(favs));
    updateCategoryCounts();
    renderList();
  }

  function updateCategoryCounts() {
    const counts = {
      all: TOOLS.length,
      starred: getFavorites().length,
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
      btn.addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme") || "light";
        const next = cur === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem("infipdf_theme", next);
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
    const categoryBadgeClass = `badge-${tool.type}`;
    const toolIcon = getToolIcon(tool);

    el.innerHTML = `
      <div class="card-top-row">
        <div class="card-icon-badge ${categoryBadgeClass}">${toolIcon}</div>
        <span class="card-kw-badge">${esc(tool.keyword)}</span>
        <button class="card-star-btn ${starred ? "starred" : ""}" type="button" aria-label="Pin tool" title="Pin tool to favorites">
          ★
        </button>
      </div>
      <h3 class="card-title">${esc(tool.title)}</h3>
      <p class="card-desc">${rich(tool.description)}</p>
      <div class="card-footer">
        <span class="card-tag">${esc(tool.size || tool.meta)}</span>
        ${tool.badge ? `<span class="${badgeClass}">${esc(tool.badge)}</span>` : ""}
      </div>
    `;

    // Star toggle button
    el.querySelector(".card-star-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavorite(tool.slug);
    });

    // Entire card is clickable to launch
    el.addEventListener("click", () => {
      navigateToTool(tool);
    });

    return el;
  }

  function renderList() {
    const listEl = $("toolList");
    if (!listEl) return;
    listEl.innerHTML = "";
    const q = ($("q") ? $("q").value : "").trim().toLowerCase();

    const clearBtn = $("searchClear");
    if (clearBtn) clearBtn.hidden = q.length === 0;

    const favs = getFavorites();

    const filtered = TOOLS.filter((t) => {
      let matchFilter = false;
      if (currentFilter === "all") matchFilter = true;
      else if (currentFilter === "starred") matchFilter = favs.includes(t.slug);
      else matchFilter = t.type === currentFilter;

      if (!matchFilter) return false;
      if (!q) return true;

      const haystack = (t.keyword + " " + t.title + " " + t.description + " " + t.type).toLowerCase();
      return haystack.includes(q);
    });

    const badge = $("visibleCountBadge");
    if (badge) {
      badge.textContent = `Showing ${filtered.length} of ${TOOLS.length} tools`;
    }

    filtered.forEach((tool, index) => {
      const card = createCard(tool);
      listEl.appendChild(card);
    });

    const empty = $("empty");
    if (empty) {
      if (filtered.length > 0) {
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
          const resetBtn = empty.querySelector("#emptyResetBtn");
          if (resetBtn) {
            resetBtn.addEventListener("click", () => {
              const qInput = $("q");
              const clearBtn = $("searchClear");
              if (qInput) qInput.value = "";
              if (clearBtn) clearBtn.hidden = true;
              currentFilter = "all";
              syncActiveFilterState("all");
              renderList();
            });
          }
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

    // Spotlight search input
    const qInput = $("q");
    if (qInput) {
      qInput.addEventListener("input", () => {
        renderList();
      });
    }

    const clearBtn = $("searchClear");
    if (clearBtn && qInput) {
      clearBtn.addEventListener("click", () => {
        qInput.value = "";
        clearBtn.hidden = true;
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

    // Keyboard Shortcuts: '/' or 'Ctrl+K' / 'Cmd+K' to focus Spotlight Search
    window.addEventListener("keydown", (e) => {
      const isToolOpen = $("toolPage") && !$("toolPage").hidden;
      const isCmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
      const isSlash = e.key === "/" && document.activeElement !== qInput;

      if ((isCmdK || isSlash) && !isToolOpen && qInput) {
        e.preventDefault();
        qInput.focus();
        qInput.select();
      } else if (e.key === "Escape" && document.activeElement === qInput) {
        qInput.blur();
      }
    });

    // Back to top button
    const backToTop = $("backToTop");
    if (backToTop) {
      window.addEventListener("scroll", () => {
        backToTop.hidden = window.scrollY < 350;
      });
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
    if (closeBtn) closeBtn.addEventListener("click", closeExportsDrawer);

    const backdrop = $("exportsBackdrop");
    if (backdrop) backdrop.addEventListener("click", closeExportsDrawer);

    const clearDrawerBtn = $("drawerClearBtn");
    if (clearDrawerBtn) clearDrawerBtn.addEventListener("click", clearAllExportsFromDB);

    updateExportsBadge();
  }

  // -------------------------------------------------------------
  // Sidebar Quick Drop Zone
  // -------------------------------------------------------------
  function setupSidebarDropzone() {
    const sdz = $("sidebarDropzone");
    const sdzInput = $("sidebarDropInput");
    if (!sdz || !sdzInput) return;

    sdz.addEventListener("click", () => sdzInput.click());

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
      const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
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
  let activeToolCleanups = [];

  function registerToolCleanup(fn) {
    if (typeof fn === "function") activeToolCleanups.push(fn);
  }

  function runToolCleanups() {
    while (activeToolCleanups.length > 0) {
      const fn = activeToolCleanups.pop();
      try {
        fn();
      } catch (_) {}
    }
  }

  function navigateToHome() {
    runToolCleanups();
    activeTool = null;
    window.__activeToolDropHandler = null;
    if (location.hash && location.hash !== "#/" && location.hash !== "#") {
      history.pushState(null, "", "#/");
    }

    const homePage = $("homePage");
    const toolPage = $("toolPage");
    if (homePage) homePage.hidden = false;
    if (toolPage) toolPage.hidden = true;

    document.title = "Private PDF Editor No Signup — Free Suite | INFIPDF";
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function navigateToTool(tool) {
    runToolCleanups();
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
      starBtn.classList.toggle("starred", isStarred(tool.slug));
      starBtn.onclick = () => {
        toggleFavorite(tool.slug);
        starBtn.classList.toggle("starred", isStarred(tool.slug));
      };
    }

    const tipText = $("toolPageTipText");
    if (tipText) {
      if (tool.slug === "sign-pdf") {
        tipText.innerHTML = "Tip: Choose preset position or click directly on any page to place signature.";
      } else if (tool.slug === "compare-pdf") {
        tipText.innerHTML = "Tip: Upload both PDFs to visualize highlighted paragraph differences.";
      } else if (tool.type === "image" || tool.accept.includes("image")) {
        tipText.innerHTML = "Tip: Paste screenshots directly from your clipboard with <strong>Ctrl+V</strong>.";
      } else {
        tipText.innerHTML = "Tip: 100% private in-browser execution. No files are uploaded to any server.";
      }
    }

    const chainingBar = $("toolPageChainingBar") || $("wbChainingBar");
    if (chainingBar) chainingBar.hidden = true;

    const body = $("toolPageBody") || $("modalBody");
    body.innerHTML = "";

    if (WORKBENCH_HANDLERS[tool.slug]) {
      WORKBENCH_HANDLERS[tool.slug](body, tool);
    } else {
      buildGenericCanvasOrPdfView(body, tool);
    }
  }

  function openWorkbench(tool) {
    navigateToTool(tool);
  }

  function closeWorkbench() {
    navigateToHome();
  }

  function handleRouting() {
    const rawHash = (location.hash || "").replace(/^#\/?/, "").toLowerCase().trim();
    if (!rawHash || rawHash === "home") {
      navigateToHome();
    } else {
      const matched = TOOLS.find((t) => t.slug === rawHash);
      if (matched) {
        navigateToTool(matched);
      } else {
        navigateToHome();
      }
    }
  }

  const navBackHomeBtn = $("toolNavBackHome");
  if (navBackHomeBtn) navBackHomeBtn.addEventListener("click", navigateToHome);

  const navHomeAltBtn = $("toolNavHomeAlt");
  if (navHomeAltBtn) navHomeAltBtn.addEventListener("click", navigateToHome);

  const navBrandTag = document.querySelector(".nav-brand-tag");
  if (navBrandTag) navBrandTag.addEventListener("click", navigateToHome);

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const toolPage = $("toolPage");
      if (toolPage && !toolPage.hidden) {
        navigateToHome();
      }
    }
  });

  // Shared Live-Preview Scheduler, Proxy, and Full-Resolution Export Helpers
  const PREVIEW_MAX_EDGE = 960;

  function createPreviewScheduler(renderFn) {
    let rafId = null;

    function cancel() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function schedule() {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        renderFn();
      });
    }

    function flush() {
      cancel();
      renderFn();
    }

    registerToolCleanup(cancel);

    return { schedule, cancel, flush };
  }

  function createPreviewProxy(sourceImage, maxEdge = PREVIEW_MAX_EDGE) {
    const natW = sourceImage.naturalWidth || sourceImage.width;
    const natH = sourceImage.naturalHeight || sourceImage.height;
    const longest = Math.max(natW, natH);
    if (!longest || longest <= maxEdge) {
      return {
        source: sourceImage,
        width: natW,
        height: natH,
        scale: 1
      };
    }

    const scale = maxEdge / longest;
    const width = Math.max(1, Math.round(natW * scale));
    const height = Math.max(1, Math.round(natH * scale));
    const proxyCanvas = document.createElement("canvas");
    proxyCanvas.width = width;
    proxyCanvas.height = height;
    const pCtx = proxyCanvas.getContext("2d");
    pCtx.imageSmoothingEnabled = true;
    pCtx.imageSmoothingQuality = "high";
    pCtx.drawImage(sourceImage, 0, 0, width, height);

    return {
      source: proxyCanvas,
      width,
      height,
      scale: width / natW
    };
  }

  function ensureCanvasSize(canvas, width, height) {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  function exportFullResCanvas(renderFn, sourceImage, filename, toastMessage, mimeType, quality) {
    if (!sourceImage) return;
    const exportCanvas = document.createElement("canvas");
    renderFn(exportCanvas, sourceImage, 1);
    const onBlob = (blob) => {
      exportCanvas.width = 0;
      exportCanvas.height = 0;
      if (!blob) return;
      triggerDownload(blob, filename);
      if (toastMessage) showToast(toastMessage);
    };
    if (quality !== undefined) {
      exportCanvas.toBlob(onBlob, mimeType, quality);
    } else if (mimeType !== undefined) {
      exportCanvas.toBlob(onBlob, mimeType);
    } else {
      exportCanvas.toBlob(onBlob);
    }
  }

  // Reusable Dropzone Creator with Pending Files Auto-Handoff
  function createDropzone(accept, multiple, onFiles) {
    const wrap = document.createElement("div");
    wrap.className = "dropzone";
    wrap.innerHTML = `
      <div class="dropzone-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="17 8 12 3 7 8"></polyline>
          <line x1="12" y1="3" x2="12" y2="15"></line>
        </svg>
      </div>
      <h4>Drag &amp; drop files here</h4>
      <p>or click to browse from your device</p>
      <span class="browse-pill">Browse ${multiple ? "Files" : "File"}</span>
      <input type="file" accept="${accept}" ${multiple ? "multiple" : ""} style="display:none;">
    `;

    const input = wrap.querySelector("input");
    wrap.addEventListener("click", () => input.click());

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
      setTimeout(() => {
        onFiles(pending);
      }, 40);
    }

    return wrap;
  }

  const WORKBENCH_HANDLERS = {};



  // =============================================================
  // TOOL: DIGITAL SIGNATURE & E-SIGN STUDIO (FIXED)
  // =============================================================
  WORKBENCH_HANDLERS["sign-pdf"] = function (container) {
    let pdfDoc = null;
    let originalArrayBuffer = null;
    let signatureCanvas = null;
    let selectedPageNum = 1;
    let sigPlacement = { x: 50, y: 50, width: 140, height: 60 };

    const mainWrap = document.createElement("div");
    mainWrap.className = "studio-layout";
    mainWrap.innerHTML = `
      <div class="studio-stage">
        <div class="wb-section">
          <h4>1. Create Your Signature</h4>
          <div style="display:flex;gap:8px;margin-bottom:12px;" class="radio-pill-group">
            <label><input type="radio" name="sigMode" value="draw" checked> Draw with Pen</label>
            <label><input type="radio" name="sigMode" value="type"> Type Cursive</label>
          </div>

          <div id="drawSigWrap">
            <div class="sig-canvas-wrap">
              <canvas id="sigPad"></canvas>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
              <div style="display:flex;gap:8px;align-items:center;">
                <span style="font-size:12px;font-weight:700;color:var(--muted);">Ink Color:</span>
                <button type="button" class="qa-pill active" style="padding:4px 10px;font-size:11px;" id="inkBlack">Black</button>
                <button type="button" class="qa-pill" style="padding:4px 10px;font-size:11px;" id="inkBlue">Navy Blue</button>
              </div>
              <button class="qa-pill" id="sigClearBtn" type="button" style="font-size:11px;padding:4px 10px;">Clear</button>
            </div>
          </div>

          <div id="typeSigWrap" style="display:none;margin-top:10px;">
            <input type="text" id="typeSigInput" placeholder="Type your full legal name..." style="width:100%;height:48px;font-family:cursive, Georgia, serif;font-size:24px;border:1px solid var(--line-strong);border-radius:12px;padding:0 14px;background:var(--surface-warm);color:var(--ink);">
          </div>
        </div>

        <div class="wb-section" style="margin-top:14px;">
          <h4>2. Document Preview & Placement</h4>
          <div id="sigPdfDropzone"></div>
          <div id="sigPdfViewerWrap" style="display:none;margin-top:14px;">
            <div style="position:relative;display:inline-block;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;max-width:100%;" id="pdfCanvasContainer">
              <canvas id="sigPdfCanvas" style="display:block;max-width:100%;cursor:crosshair;"></canvas>
              <div id="sigStampMarker" style="position:absolute;border:2px dashed var(--orange);background:rgba(232,89,12,0.15);pointer-events:none;display:none;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:var(--orange);">
                Signature
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Page & Placement</h4>
          <div class="control-field">
            <label>Select Page</label>
            <select id="sigPageSelect"></select>
          </div>
          <div style="margin-top:10px;">
            <label style="font-size:12px;font-weight:800;color:var(--ink);display:block;margin-bottom:6px;">Placement Preset:</label>
            <div class="sig-pos-grid" id="sigPosGrid">
              <button type="button" class="pos-btn active" data-pos="bottom-right">↘ Bottom-Right</button>
              <button type="button" class="pos-btn" data-pos="bottom-left">↙ Bottom-Left</button>
              <button type="button" class="pos-btn" data-pos="bottom-center">↓ Bottom-Center</button>
              <button type="button" class="pos-btn" data-pos="top-right">↗ Top-Right</button>
              <button type="button" class="pos-btn" data-pos="top-left">↖ Top-Left</button>
              <button type="button" class="pos-btn" data-pos="center">✛ Center</button>
            </div>
          </div>
          <div class="control-field" style="margin-top:12px;">
            <label>Signature Width: <span class="label-val" id="valSigSize">140px</span></label>
            <input type="range" id="sigSizeSlider" min="90" max="240" value="140">
          </div>
        </div>
        <div class="inspector-sticky-action">
          <button class="btn btn-primary" id="sigBurn" type="button" disabled>Burn Signature &amp; Download PDF ⚡</button>
        </div>
      </div>
    `;

    container.appendChild(mainWrap);

    // Setup Signature Pad
    signatureCanvas = mainWrap.querySelector("#sigPad");
    signatureCanvas.width = 600;
    signatureCanvas.height = 180;
    const sctx = signatureCanvas.getContext("2d");
    sctx.lineWidth = 3;
    sctx.lineCap = "round";
    sctx.lineJoin = "round";
    let inkColor = "#14120E";
    sctx.strokeStyle = inkColor;

    let isDrawing = false;
    let hasDrawn = false;

    function getCoords(e) {
      const rect = signatureCanvas.getBoundingClientRect();
      const scaleX = signatureCanvas.width / rect.width;
      const scaleY = signatureCanvas.height / rect.height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
    }

    signatureCanvas.addEventListener("pointerdown", (e) => {
      isDrawing = true;
      hasDrawn = true;
      const pos = getCoords(e);
      sctx.beginPath();
      sctx.moveTo(pos.x, pos.y);
      signatureCanvas.setPointerCapture(e.pointerId);
    });

    signatureCanvas.addEventListener("pointermove", (e) => {
      if (!isDrawing) return;
      const pos = getCoords(e);
      sctx.lineTo(pos.x, pos.y);
      sctx.stroke();
    });

    signatureCanvas.addEventListener("pointerup", (e) => {
      if (!isDrawing) return;
      isDrawing = false;
      try { signatureCanvas.releasePointerCapture(e.pointerId); } catch(err){}
    });

    mainWrap.querySelector("#sigClearBtn").addEventListener("click", () => {
      sctx.clearRect(0, 0, signatureCanvas.width, signatureCanvas.height);
      hasDrawn = false;
    });

    mainWrap.querySelector("#inkBlack").addEventListener("click", function() {
      inkColor = "#14120E";
      sctx.strokeStyle = inkColor;
      this.classList.add("active");
      mainWrap.querySelector("#inkBlue").classList.remove("active");
    });

    mainWrap.querySelector("#inkBlue").addEventListener("click", function() {
      inkColor = "#003399";
      sctx.strokeStyle = inkColor;
      this.classList.add("active");
      mainWrap.querySelector("#inkBlack").classList.remove("active");
    });

    mainWrap.querySelectorAll('input[name="sigMode"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        const isDraw = e.target.value === "draw";
        mainWrap.querySelector("#drawSigWrap").style.display = isDraw ? "block" : "none";
        mainWrap.querySelector("#typeSigWrap").style.display = isDraw ? "none" : "block";
      });
    });

    const pdfCanvas = mainWrap.querySelector("#sigPdfCanvas");
    const marker = mainWrap.querySelector("#sigStampMarker");

    function applyPresetPosition(pos) {
      const canvasW = pdfCanvas.width;
      const canvasH = pdfCanvas.height;
      const w = sigPlacement.width;
      const h = sigPlacement.height;

      if (pos === "bottom-right") {
        sigPlacement.x = Math.max(10, canvasW - w - 24);
        sigPlacement.y = Math.max(10, canvasH - h - 24);
      } else if (pos === "bottom-left") {
        sigPlacement.x = 24;
        sigPlacement.y = Math.max(10, canvasH - h - 24);
      } else if (pos === "bottom-center") {
        sigPlacement.x = Math.max(10, (canvasW - w) / 2);
        sigPlacement.y = Math.max(10, canvasH - h - 24);
      } else if (pos === "top-right") {
        sigPlacement.x = Math.max(10, canvasW - w - 24);
        sigPlacement.y = 24;
      } else if (pos === "top-left") {
        sigPlacement.x = 24;
        sigPlacement.y = 24;
      } else if (pos === "center") {
        sigPlacement.x = Math.max(10, (canvasW - w) / 2);
        sigPlacement.y = Math.max(10, (canvasH - h) / 2);
      }

      updateMarkerDisplay();
    }

    function updateMarkerDisplay() {
      marker.style.left = sigPlacement.x + "px";
      marker.style.top = sigPlacement.y + "px";
      marker.style.width = sigPlacement.width + "px";
      marker.style.height = sigPlacement.height + "px";
      marker.style.display = "flex";
    }

    mainWrap.querySelectorAll("#sigPosGrid .pos-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        mainWrap.querySelectorAll("#sigPosGrid .pos-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        applyPresetPosition(btn.getAttribute("data-pos"));
      });
    });

    const sizeSlider = mainWrap.querySelector("#sigSizeSlider");
    const sizeDisplay = mainWrap.querySelector("#valSigSize");
    sizeSlider.addEventListener("input", (e) => {
      const val = parseInt(e.target.value, 10);
      sizeDisplay.textContent = `${val}px`;
      sigPlacement.width = val;
      sigPlacement.height = Math.round(val * (60 / 140));

      const activePreset = mainWrap.querySelector("#sigPosGrid .pos-btn.active");
      if (activePreset) {
        applyPresetPosition(activePreset.getAttribute("data-pos"));
      } else {
        updateMarkerDisplay();
      }
    });

    const pdfDropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        originalArrayBuffer = await file.arrayBuffer();
        pdfDoc = await window.pdfjsLib.getDocument({ data: originalArrayBuffer.slice(0) }).promise;
        const total = pdfDoc.numPages;

        const select = mainWrap.querySelector("#sigPageSelect");
        select.innerHTML = "";
        for (let i = 1; i <= total; i++) {
          const opt = document.createElement("option");
          opt.value = i;
          opt.textContent = `Page ${i}`;
          select.appendChild(opt);
        }

        mainWrap.querySelector("#sigPdfDropzone").style.display = "none";
        mainWrap.querySelector("#sigPdfViewerWrap").style.display = "block";
        mainWrap.querySelector("#sigBurn").disabled = false;
        await renderSigningPage(1);

        // Auto default to bottom-right position as soon as PDF is uploaded
        applyPresetPosition("bottom-right");
      } catch (err) {
        showToast("Error loading PDF: " + err.message);
      }
    });

    mainWrap.querySelector("#sigPdfDropzone").appendChild(pdfDropzone);

    async function renderSigningPage(pageNum) {
      if (!pdfDoc) return;
      selectedPageNum = pageNum;
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.0 });
      const scale = Math.min(600 / viewport.width, 1.2);
      const scaledViewport = page.getViewport({ scale });

      pdfCanvas.width = scaledViewport.width;
      pdfCanvas.height = scaledViewport.height;
      const ctx = pdfCanvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;

      sigPlacement.width = parseInt(sizeSlider.value, 10) || 140;
      sigPlacement.height = Math.round(sigPlacement.width * (60 / 140));
    }

    mainWrap.querySelector("#sigPageSelect").addEventListener("change", async (e) => {
      await renderSigningPage(parseInt(e.target.value, 10));
      const activePreset = mainWrap.querySelector("#sigPosGrid .pos-btn.active");
      if (activePreset) applyPresetPosition(activePreset.getAttribute("data-pos"));
      else updateMarkerDisplay();
    });

    pdfCanvas.addEventListener("click", (e) => {
      const rect = pdfCanvas.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;

      sigPlacement.x = Math.max(0, Math.min(pdfCanvas.width - sigPlacement.width, clickX - sigPlacement.width / 2));
      sigPlacement.y = Math.max(0, Math.min(pdfCanvas.height - sigPlacement.height, clickY - sigPlacement.height / 2));

      mainWrap.querySelectorAll("#sigPosGrid .pos-btn").forEach((b) => b.classList.remove("active"));
      updateMarkerDisplay();
      showToast("Signature placed at click position!");
    });

    mainWrap.querySelector("#sigBurn").addEventListener("click", async () => {
      if (!originalArrayBuffer) {
        showToast("Please upload a PDF to sign");
        return;
      }

      const mode = mainWrap.querySelector('input[name="sigMode"]:checked').value;
      let sigDataUrl = "";

      if (mode === "type") {
        const text = mainWrap.querySelector("#typeSigInput").value.trim();
        if (!text) {
          showToast("Please type your signature");
          return;
        }
        const tempC = document.createElement("canvas");
        tempC.width = 400;
        tempC.height = 120;
        const tctx = tempC.getContext("2d");
        tctx.font = "italic 44px 'Brush Script MT', cursive, Georgia";
        tctx.fillStyle = inkColor;
        tctx.fillText(text, 20, 75);
        sigDataUrl = tempC.toDataURL("image/png");
      } else {
        if (!hasDrawn) {
          showToast("Please draw your signature first");
          return;
        }
        sigDataUrl = signatureCanvas.toDataURL("image/png");
      }

      const btn = mainWrap.querySelector("#sigBurn");
      btn.disabled = true;
      btn.textContent = "Burning signature onto PDF...";

      try {
        const { PDFDocument } = window.PDFLib;
        const pdfLibDoc = await PDFDocument.load(originalArrayBuffer, { ignoreEncryption: true });
        const pages = pdfLibDoc.getPages();
        const targetPage = pages[selectedPageNum - 1];
        const { width: pageWidth, height: pageHeight } = targetPage.getSize();

        const base64Data = sigDataUrl.split(",")[1];
        const binaryStr = atob(base64Data);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);

        const sigImage = await pdfLibDoc.embedPng(bytes);

        const canvasW = pdfCanvas.width;
        const canvasH = pdfCanvas.height;

        const pdfX = (sigPlacement.x / canvasW) * pageWidth;
        const pdfY = pageHeight - ((sigPlacement.y + sigPlacement.height) / canvasH) * pageHeight;
        const pdfWidth = (sigPlacement.width / canvasW) * pageWidth;
        const pdfHeight = (sigPlacement.height / canvasH) * pageHeight;

        targetPage.drawImage(sigImage, {
          x: pdfX,
          y: pdfY,
          width: pdfWidth,
          height: pdfHeight
        });

        const newPdfBytes = await pdfLibDoc.save();
        triggerDownload(new Blob([newPdfBytes], { type: "application/pdf" }), "signed-contract.pdf");
        showToast("Signed PDF downloaded successfully!");
      } catch (err) {
        console.error(err);
        showToast("Signing error: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Burn Signature & Download PDF ⚡";
      }
    });
  };


  WORKBENCH_HANDLERS["scan-to-pdf"] = function (container) {
    let stream = null;
    let scannedPages = [];

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Document Camera Viewfinder</h4>
        <div id="scanErrorBanner" style="display:none;padding:12px 16px;background:rgba(220,38,38,0.1);border:1px solid rgba(220,38,38,0.3);border-radius:12px;margin-bottom:12px;font-size:13px;color:#DC2626;font-weight:600;"></div>
        <div class="scanner-video-wrap">
          <video id="scanVideo" autoplay playsinline muted></video>
          <button class="scanner-capture-btn" id="scanCaptureBtn" title="Capture Document Page" type="button"></button>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:10px;flex-wrap:wrap;">
          <label style="font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="scanBwToggle" checked> High-Contrast Document Filter
          </label>
          <button class="cpl" id="scanCameraToggle" type="button">⇄ Switch Camera</button>
        </div>
      </div>

      <div class="wb-section" style="margin-top:14px;">
        <h4>Captured Pages (<span id="scanCount">0</span>)</h4>
        <div class="thumb-grid" id="scanThumbGrid"></div>
        <p id="scanEmptyHint" style="font-size:12px;color:var(--muted);margin-top:8px;">Point your camera at a document and press the capture button above.</p>
      </div>

      <div class="wb-bottom-bar" style="margin-top:14px;">
        <button class="btn btn-secondary" id="scanClear" type="button">Clear All</button>
        <button class="btn btn-primary" id="scanExportPdf" type="button" disabled>Save Scans to PDF ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const video = wrap.querySelector("#scanVideo");
    let currentFacingMode = "environment";

    async function startCamera() {
      const errorBanner = wrap.querySelector("#scanErrorBanner");
      const captureBtn = wrap.querySelector("#scanCaptureBtn");
      try {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: currentFacingMode, width: { ideal: 1920 }, height: { ideal: 1080 } }
        });
        video.srcObject = stream;
        if (errorBanner) errorBanner.style.display = "none";
        if (captureBtn) captureBtn.style.display = "block";
      } catch (err) {
        const msg = err.name === "NotAllowedError"
          ? "Camera permission denied. Please allow camera access in your browser settings and reload."
          : err.name === "NotFoundError"
          ? "No camera found. Please connect a camera and try again."
          : "Camera unavailable: " + err.message;
        if (errorBanner) {
          errorBanner.textContent = "⚠ " + msg;
          errorBanner.style.display = "block";
        }
        if (captureBtn) captureBtn.style.display = "none";
        showToast("Camera error: " + err.name);
      }
    }

    startCamera();

    wrap.querySelector("#scanCameraToggle").addEventListener("click", () => {
      currentFacingMode = currentFacingMode === "environment" ? "user" : "environment";
      startCamera();
    });

    // Capture Page
    wrap.querySelector("#scanCaptureBtn").addEventListener("click", () => {
      if (!video.videoWidth) {
        showToast("Camera initializing, please wait a moment...");
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0);

      // Apply B&W contrast filter if enabled
      const isBw = wrap.querySelector("#scanBwToggle").checked;
      if (isBw) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
          const enhanced = lum > 135 ? 255 : lum * 0.7;
          d[i] = enhanced;
          d[i + 1] = enhanced;
          d[i + 2] = enhanced;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      scannedPages.push(canvas);
      updateScannedGrid();
      showToast(`Captured Page ${scannedPages.length}!`);
    });

    function updateScannedGrid() {
      const grid = wrap.querySelector("#scanThumbGrid");
      const hint = wrap.querySelector("#scanEmptyHint");
      grid.innerHTML = "";
      wrap.querySelector("#scanCount").textContent = scannedPages.length;
      wrap.querySelector("#scanExportPdf").disabled = scannedPages.length === 0;
      if (hint) hint.style.display = scannedPages.length > 0 ? "none" : "block";

      scannedPages.forEach((c, idx) => {
        const card = document.createElement("div");
        card.className = "thumb-card";
        const img = document.createElement("img");
        img.src = c.toDataURL("image/jpeg", 0.75);

        const footer = document.createElement("div");
        footer.className = "thumb-card-footer";
        footer.innerHTML = `
          <span>Page ${idx + 1}</span>
          <button class="file-btn delete" title="Delete">&times;</button>
        `;

        footer.querySelector("button").addEventListener("click", () => {
          scannedPages.splice(idx, 1);
          updateScannedGrid();
        });

        card.appendChild(img);
        card.appendChild(footer);
        grid.appendChild(card);
      });
    }

    wrap.querySelector("#scanClear").addEventListener("click", () => {
      scannedPages = [];
      updateScannedGrid();
    });

    wrap.querySelector("#scanExportPdf").addEventListener("click", async () => {
      if (scannedPages.length === 0) return;
      const btn = wrap.querySelector("#scanExportPdf");
      btn.disabled = true;
      btn.textContent = "Creating PDF from scans...";

      try {
        const { PDFDocument } = window.PDFLib;
        const pdfDoc = await PDFDocument.create();

        for (const canvas of scannedPages) {
          const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
          const base64Data = dataUrl.split(",")[1];
          const binaryStr = atob(base64Data);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);

          const img = await pdfDoc.embedJpg(bytes);
          const page = pdfDoc.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        }

        const pdfBytes = await pdfDoc.save();
        triggerDownload(new Blob([pdfBytes], { type: "application/pdf" }), "scanned-document.pdf");
        showToast("Scanned PDF downloaded!");
      } catch (err) {
        showToast("Error saving PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Save Scans to PDF ⚡";
      }
    });

    // Cleanup camera stream when workbench closes
    const cleanup = () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      const mcb = $("modalCloseBtn");
      if (mcb) mcb.removeEventListener("click", cleanup);
      const bHome = $("toolNavBackHome");
      if (bHome) bHome.removeEventListener("click", cleanup);
      const bAlt = $("toolNavHomeAlt");
      if (bAlt) bAlt.removeEventListener("click", cleanup);
      window.removeEventListener("hashchange", cleanup);
    };
    const modalClose = $("modalCloseBtn");
    if (modalClose) modalClose.addEventListener("click", cleanup);
    const navBack = $("toolNavBackHome");
    if (navBack) navBack.addEventListener("click", cleanup);
    const navAlt = $("toolNavHomeAlt");
    if (navAlt) navAlt.addEventListener("click", cleanup);
    window.addEventListener("hashchange", cleanup);
  };

    // =============================================================
  // TOOL: VISUAL PDF DIFF & CONTRACT COMPARATOR
  // =============================================================

  WORKBENCH_HANDLERS["compare-pdf"] = function (container) {
    let pdfA = null;
    let pdfB = null;
    let currentDiffPage = 1;
    let maxDiffPages = 1;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Upload Documents to Compare</h4>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div>
            <span style="font-size:12px;font-weight:800;color:var(--orange);">Document A (Original):</span>
            <div id="dropzoneA" style="margin-top:6px;"></div>
          </div>
          <div>
            <span style="font-size:12px;font-weight:800;color:#116B36;">Document B (Revised):</span>
            <div id="dropzoneB" style="margin-top:6px;"></div>
          </div>
        </div>
      </div>

      <div class="wb-section" id="diffViewerSec" style="display:none;margin-top:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:10px;">
          <div class="diff-page-nav" id="diffNav">
            <button type="button" id="diffPrevBtn" disabled>◀ Prev Page</button>
            <span>Page <select id="diffPageSelect" style="border:1px solid var(--line);border-radius:6px;padding:2px 6px;"></select> of <strong id="diffTotalPages">1</strong></span>
            <button type="button" id="diffNextBtn">Next Page ▶</button>
          </div>
          <div style="display:flex;gap:12px;font-size:12px;font-weight:800;">
            <span style="color:#D32F2F;">● Removed from A</span>
            <span style="color:#00C853;">● Added in B</span>
          </div>
        </div>
        <div class="diff-slider-wrap">
          <canvas id="diffCanvas"></canvas>
        </div>
      </div>
    `;

    container.appendChild(wrap);

    const dzA = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfA = await window.pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
      showToast("Document A loaded!");
      checkBothReady();
    });

    const dzB = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfB = await window.pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
      showToast("Document B loaded!");
      checkBothReady();
    });

    wrap.querySelector("#dropzoneA").appendChild(dzA);
    wrap.querySelector("#dropzoneB").appendChild(dzB);

    async function checkBothReady() {
      if (!pdfA || !pdfB) return;
      wrap.querySelector("#diffViewerSec").style.display = "block";
      maxDiffPages = Math.max(pdfA.numPages, pdfB.numPages);
      wrap.querySelector("#diffTotalPages").textContent = maxDiffPages;

      const select = wrap.querySelector("#diffPageSelect");
      select.innerHTML = "";
      for (let i = 1; i <= maxDiffPages; i++) {
        const opt = document.createElement("option");
        opt.value = i;
        opt.textContent = i;
        select.appendChild(opt);
      }

      currentDiffPage = 1;
      renderDiffPage(1);
    }

    async function renderDiffPage(pageNum) {
      if (!pdfA || !pdfB) return;
      currentDiffPage = pageNum;
      wrap.querySelector("#diffPageSelect").value = pageNum;
      wrap.querySelector("#diffPrevBtn").disabled = pageNum <= 1;
      wrap.querySelector("#diffNextBtn").disabled = pageNum >= maxDiffPages;

      let cA = null;
      let cB = null;
      let targetW = 600;
      let targetH = 800;

      if (pageNum <= pdfA.numPages) {
        const pageA = await pdfA.getPage(pageNum);
        const vpA = pageA.getViewport({ scale: 1.2 });
        targetW = vpA.width;
        targetH = vpA.height;
        cA = document.createElement("canvas");
        cA.width = targetW;
        cA.height = targetH;
        await pageA.render({ canvasContext: cA.getContext("2d"), viewport: vpA }).promise;
      }

      if (pageNum <= pdfB.numPages) {
        const pageB = await pdfB.getPage(pageNum);
        const vpB = pageB.getViewport({ scale: 1.2 });
        targetW = Math.max(targetW, vpB.width);
        targetH = Math.max(targetH, vpB.height);
        cB = document.createElement("canvas");
        cB.width = targetW;
        cB.height = targetH;
        await pageB.render({ canvasContext: cB.getContext("2d"), viewport: vpB }).promise;
      }

      if (!cA) {
        cA = document.createElement("canvas");
        cA.width = targetW;
        cA.height = targetH;
        const ctxA = cA.getContext("2d");
        ctxA.fillStyle = "#FFFFFF";
        ctxA.fillRect(0, 0, targetW, targetH);
      }
      if (!cB) {
        cB = document.createElement("canvas");
        cB.width = targetW;
        cB.height = targetH;
        const ctxB = cB.getContext("2d");
        ctxB.fillStyle = "#FFFFFF";
        ctxB.fillRect(0, 0, targetW, targetH);
      }

      const diffCanvas = wrap.querySelector("#diffCanvas");
      diffCanvas.width = targetW;
      diffCanvas.height = targetH;
      const dctx = diffCanvas.getContext("2d");

      const imgA = cA.getContext("2d").getImageData(0, 0, targetW, targetH).data;
      const imgB = cB.getContext("2d").getImageData(0, 0, targetW, targetH).data;
      const diffData = dctx.createImageData(targetW, targetH);
      const out = diffData.data;

      for (let i = 0; i < imgA.length; i += 4) {
        const grayA = (imgA[i] + imgA[i + 1] + imgA[i + 2]) / 3;
        const grayB = (imgB[i] + imgB[i + 1] + imgB[i + 2]) / 3;
        const diff = Math.abs(grayA - grayB);

        if (diff > 35) {
          if (grayA < grayB) {
            // Deleted from A (Red)
            out[i] = 229;
            out[i + 1] = 57;
            out[i + 2] = 53;
            out[i + 3] = 255;
          } else {
            // Added in B (Green)
            out[i] = 0;
            out[i + 1] = 200;
            out[i + 2] = 83;
            out[i + 3] = 255;
          }
        } else {
          // Unchanged faint neutral
          out[i] = grayA * 0.9;
          out[i + 1] = grayA * 0.9;
          out[i + 2] = grayA * 0.9;
          out[i + 3] = 255;
        }
      }

      dctx.putImageData(diffData, 0, 0);
    }

    wrap.querySelector("#diffPrevBtn").addEventListener("click", () => {
      if (currentDiffPage > 1) renderDiffPage(currentDiffPage - 1);
    });

    wrap.querySelector("#diffNextBtn").addEventListener("click", () => {
      if (currentDiffPage < maxDiffPages) renderDiffPage(currentDiffPage + 1);
    });

    wrap.querySelector("#diffPageSelect").addEventListener("change", (e) => {
      renderDiffPage(parseInt(e.target.value, 10));
    });
  };

    // =============================================================
  // TOOL: QR CODE GENERATOR & DESIGNER
  // =============================================================

  WORKBENCH_HANDLERS["qr-barcode-studio"] = function (container) {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>QR Code Generator &amp; Designer</h4>
        <div class="control-grid">
          <div class="control-field" style="grid-column:span 2;">
            <label>Text, Website URL, or Wi-Fi String</label>
            <input type="text" id="qrText" value="https://infipdf.studio" placeholder="Enter URL, text, phone...">
          </div>
          <div class="control-field">
            <label>QR Code Color (Dark)</label>
            <input type="color" id="qrDark" value="#14120E" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
          </div>
          <div class="control-field">
            <label>Background Color (Light)</label>
            <input type="color" id="qrLight" value="#FFFFFF" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
          </div>
        </div>

        <div class="qr-preview-box">
          <div id="qrRealTarget" style="display:inline-block;padding:14px;background:#fff;border-radius:14px;box-shadow:0 4px 16px rgba(0,0,0,0.08);"></div>
          <span style="font-size:12px;color:var(--muted);margin-top:10px;font-weight:700;">✅ 100% Genuine ISO-Standard Scannable QR Code</span>
        </div>
      </div>

      <div class="wb-bottom-bar" style="margin-top:14px;">
        <button class="btn btn-secondary" id="qrCopyBtn" type="button">Copy to Clipboard</button>
        <button class="btn btn-primary" id="qrDownloadBtn" type="button">Download QR Code (PNG) ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const target = wrap.querySelector("#qrRealTarget");

    function generate() {
      const text = wrap.querySelector("#qrText").value.trim() || "https://infipdf.studio";
      const dark = wrap.querySelector("#qrDark").value;
      const light = wrap.querySelector("#qrLight").value;

      target.innerHTML = "";
      if (window.QRCode) {
        new window.QRCode(target, {
          text: text,
          width: 256,
          height: 256,
          colorDark: dark,
          colorLight: light,
          correctLevel: window.QRCode.CorrectLevel.H
        });
      }
    }

    generate();

    wrap.querySelector("#qrText").addEventListener("input", generate);
    wrap.querySelector("#qrDark").addEventListener("input", generate);
    wrap.querySelector("#qrLight").addEventListener("input", generate);

    function getCanvasOrImg() {
      return target.querySelector("canvas") || target.querySelector("img");
    }

    wrap.querySelector("#qrDownloadBtn").addEventListener("click", () => {
      const item = getCanvasOrImg();
      if (!item) return;
      if (item.tagName.toLowerCase() === "canvas") {
        item.toBlob((blob) => {
          triggerDownload(blob, "qrcode.png");
          showToast("QR Code downloaded!");
        });
      } else {
        fetch(item.src)
          .then((r) => r.blob())
          .then((blob) => {
            triggerDownload(blob, "qrcode.png");
            showToast("QR Code downloaded!");
          });
      }
    });

    wrap.querySelector("#qrCopyBtn").addEventListener("click", async () => {
      const item = getCanvasOrImg();
      if (!item) return;
      try {
        let blob;
        if (item.tagName.toLowerCase() === "canvas") {
          blob = await new Promise((res) => item.toBlob(res));
        } else {
          blob = await (await fetch(item.src)).blob();
        }
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        showToast("QR Code copied to clipboard!");
      } catch (e) {
        showToast("Download instead (clipboard restricted)");
      }
    });
  };

  // =============================================================
  // TOOL: MERGE PDF
  // =============================================================

  WORKBENCH_HANDLERS["merge-pdf"] = function (container) {
    let pdfFiles = [];

    const dropzone = createDropzone(".pdf,application/pdf", true, (files) => {
      const valid = files.filter((f) => f.name.toLowerCase().endsWith(".pdf") || f.type === "application/pdf");
      if (valid.length === 0) {
        showToast("Please select valid PDF documents");
        return;
      }
      pdfFiles = pdfFiles.concat(valid);
      updateList();
    });

    const listSec = document.createElement("div");
    listSec.className = "wb-section";
    listSec.style.display = "none";
    listSec.innerHTML = `
      <h4>Selected PDFs to Merge (<span id="pdfMergeCount">0</span>)</h4>
      <div class="file-list" id="pdfMergeList"></div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="pdfMergeClear" type="button">Clear All</button>
      <button class="btn btn-primary" id="pdfMergeAction" type="button">Merge &amp; Download PDF ⚡</button>
    `;

    function updateList() {
      const listEl = listSec.querySelector("#pdfMergeList");
      listEl.innerHTML = "";
      listSec.querySelector("#pdfMergeCount").textContent = pdfFiles.length;

      if (pdfFiles.length > 0) {
        listSec.style.display = "block";
        bottomBar.style.display = "flex";
      } else {
        listSec.style.display = "none";
        bottomBar.style.display = "none";
        return;
      }

      pdfFiles.forEach((file, index) => {
        const item = document.createElement("div");
        item.className = "file-item";
        item.innerHTML = `
          <span class="file-order">${index + 1}</span>
          <div class="file-info">
            <div class="file-name">${esc(file.name)}</div>
            <div class="file-sub">${formatBytes(file.size)}</div>
          </div>
          <div class="file-actions">
            <button class="file-btn up" title="Move Up" ${index === 0 ? "disabled" : ""}>▲</button>
            <button class="file-btn down" title="Move Down" ${index === pdfFiles.length - 1 ? "disabled" : ""}>▼</button>
            <button class="file-btn delete" title="Remove">&times;</button>
          </div>
        `;

        item.querySelector(".up").addEventListener("click", () => {
          if (index > 0) {
            const temp = pdfFiles[index];
            pdfFiles[index] = pdfFiles[index - 1];
            pdfFiles[index - 1] = temp;
            updateList();
          }
        });

        item.querySelector(".down").addEventListener("click", () => {
          if (index < pdfFiles.length - 1) {
            const temp = pdfFiles[index];
            pdfFiles[index] = pdfFiles[index + 1];
            pdfFiles[index + 1] = temp;
            updateList();
          }
        });

        item.querySelector(".delete").addEventListener("click", () => {
          pdfFiles.splice(index, 1);
          updateList();
        });

        listEl.appendChild(item);
      });
    }

    bottomBar.querySelector("#pdfMergeClear").addEventListener("click", () => {
      pdfFiles = [];
      updateList();
    });

    bottomBar.querySelector("#pdfMergeAction").addEventListener("click", async () => {
      if (pdfFiles.length < 2) {
        showToast("Please add at least 2 PDF files to merge.");
        return;
      }

      const btn = bottomBar.querySelector("#pdfMergeAction");
      btn.disabled = true;
      btn.textContent = "Merging PDFs in browser...";

      try {
        const { PDFDocument } = window.PDFLib;
        const mergedPdf = await PDFDocument.create();

        for (const file of pdfFiles) {
          const arrayBuffer = await file.arrayBuffer();
          const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
          const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
          copiedPages.forEach((page) => mergedPdf.addPage(page));
        }

        const mergedBytes = await mergedPdf.save();
        const blob = new Blob([mergedBytes], { type: "application/pdf" });
        triggerDownload(blob, "merged-document.pdf");
        showToast("PDF merged and downloaded successfully!");
      } catch (err) {
        console.error(err);
        showToast("Error merging PDFs: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Merge & Download PDF ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(listSec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: IMAGE TO PDF
  // =============================================================


  // =============================================================
  // TOOL: IMAGES TO PDF CONVERTER (FIXED MEMORY LEAKS)
  // =============================================================
  WORKBENCH_HANDLERS["image-to-pdf"] = function (container) {
    let images = [];
    let activeThumbUrls = [];

    function cleanupThumbUrls() {
      activeThumbUrls.forEach((u) => {
        try { URL.revokeObjectURL(u); } catch (e) {}
      });
      activeThumbUrls = [];
    }

    const dropzone = createDropzone("image/*", true, (files) => {
      const valid = files.filter((f) => f.type.startsWith("image/"));
      if (valid.length === 0) {
        showToast("Please select valid image files");
        return;
      }
      images = images.concat(valid);
      updateView();
    });

    const settingsSec = document.createElement("div");
    settingsSec.className = "wb-section";
    settingsSec.style.display = "none";
    settingsSec.innerHTML = `
      <h4>PDF Page Settings</h4>
      <div class="control-grid">
        <div class="control-field">
          <label>Page Format</label>
          <select id="imgPdfSize">
            <option value="fit" selected>Fit Page to Image Dimensions</option>
            <option value="a4">A4 (210 × 297 mm)</option>
            <option value="letter">US Letter (8.5 × 11 in)</option>
          </select>
        </div>
        <div class="control-field">
          <label>Page Orientation</label>
          <select id="imgPdfOrient">
            <option value="auto" selected>Auto (Match Image Ratio)</option>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </div>
        <div class="control-field">
          <label>Margin Spacing</label>
          <select id="imgPdfMargin">
            <option value="0" selected>None (0 pt)</option>
            <option value="15">Small (15 pt)</option>
            <option value="30">Standard (30 pt)</option>
          </select>
        </div>
      </div>
      <div style="margin-top:16px;">
        <h4 style="margin-bottom:8px;">Images (<span id="imgCount">0</span>)</h4>
        <div class="file-list" id="imgList"></div>
      </div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="imgClear" type="button">Clear All</button>
      <button class="btn btn-primary" id="imgConvertAction" type="button">Convert to PDF &amp; Download ⚡</button>
    `;

    function updateView() {
      cleanupThumbUrls();
      const listEl = settingsSec.querySelector("#imgList");
      listEl.innerHTML = "";
      settingsSec.querySelector("#imgCount").textContent = images.length;

      if (images.length > 0) {
        settingsSec.style.display = "block";
        bottomBar.style.display = "flex";
      } else {
        settingsSec.style.display = "none";
        bottomBar.style.display = "none";
        return;
      }

      images.forEach((file, index) => {
        const item = document.createElement("div");
        item.className = "file-item";
        const thumbUrl = URL.createObjectURL(file);
        activeThumbUrls.push(thumbUrl);

        item.innerHTML = `
          <span class="file-order">${index + 1}</span>
          <img class="file-thumb" src="${thumbUrl}" alt="Preview">
          <div class="file-info">
            <div class="file-name">${esc(file.name)}</div>
            <div class="file-sub">${formatBytes(file.size)}</div>
          </div>
          <div class="file-actions">
            <button class="file-btn up" title="Move Up" ${index === 0 ? "disabled" : ""}>▲</button>
            <button class="file-btn down" title="Move Down" ${index === images.length - 1 ? "disabled" : ""}>▼</button>
            <button class="file-btn delete" title="Remove">&times;</button>
          </div>
        `;

        item.querySelector(".up").addEventListener("click", () => {
          if (index > 0) {
            const t = images[index];
            images[index] = images[index - 1];
            images[index - 1] = t;
            updateView();
          }
        });

        item.querySelector(".down").addEventListener("click", () => {
          if (index < images.length - 1) {
            const t = images[index];
            images[index] = images[index + 1];
            images[index + 1] = t;
            updateView();
          }
        });

        item.querySelector(".delete").addEventListener("click", () => {
          images.splice(index, 1);
          updateView();
        });

        listEl.appendChild(item);
      });
    }

    bottomBar.querySelector("#imgClear").addEventListener("click", () => {
      images = [];
      cleanupThumbUrls();
      updateView();
    });

    bottomBar.querySelector("#imgConvertAction").addEventListener("click", async () => {
      if (images.length === 0) return;
      const btn = bottomBar.querySelector("#imgConvertAction");
      btn.disabled = true;
      btn.textContent = "Generating PDF...";

      try {
        const { PDFDocument } = window.PDFLib;
        const pdfDoc = await PDFDocument.create();

        const sizeOption = settingsSec.querySelector("#imgPdfSize").value;
        const orientOption = settingsSec.querySelector("#imgPdfOrient").value;
        const margin = parseInt(settingsSec.querySelector("#imgPdfMargin").value, 10);

        for (const file of images) {
          const buffer = await file.arrayBuffer();
          let embeddedImage;

          if (file.type === "image/png") {
            embeddedImage = await pdfDoc.embedPng(buffer);
          } else if (file.type === "image/jpeg" || file.type === "image/jpg") {
            embeddedImage = await pdfDoc.embedJpg(buffer);
          } else {
            const bitmap = await createImageBitmap(file);
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(bitmap, 0, 0);
            const pngDataUrl = canvas.toDataURL("image/png");
            const base64 = pngDataUrl.split(",")[1];
            const binStr = atob(base64);
            const bytes = new Uint8Array(binStr.length);
            for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
            embeddedImage = await pdfDoc.embedPng(bytes);
          }

          let imgWidth = embeddedImage.width;
          let imgHeight = embeddedImage.height;

          let pageWidth, pageHeight;
          if (sizeOption === "a4") {
            pageWidth = 595.28;
            pageHeight = 841.89;
          } else if (sizeOption === "letter") {
            pageWidth = 612.0;
            pageHeight = 792.0;
          } else {
            pageWidth = imgWidth + margin * 2;
            pageHeight = imgHeight + margin * 2;
          }

          if (orientOption === "portrait" && pageWidth > pageHeight) {
            const t = pageWidth; pageWidth = pageHeight; pageHeight = t;
          } else if (orientOption === "landscape" && pageHeight > pageWidth) {
            const t = pageWidth; pageWidth = pageHeight; pageHeight = t;
          } else if (orientOption === "auto") {
            if (imgWidth > imgHeight && pageHeight > pageWidth) {
              const t = pageWidth; pageWidth = pageHeight; pageHeight = t;
            } else if (imgHeight > imgWidth && pageWidth > pageHeight) {
              const t = pageWidth; pageWidth = pageHeight; pageHeight = t;
            }
          }

          const page = pdfDoc.addPage([pageWidth, pageHeight]);
          const availW = pageWidth - margin * 2;
          const availH = pageHeight - margin * 2;
          const scale = Math.min(availW / imgWidth, availH / imgHeight, sizeOption === "fit" ? 1 : Infinity);

          const drawW = imgWidth * scale;
          const drawH = imgHeight * scale;
          const drawX = margin + (availW - drawW) / 2;
          const drawY = margin + (availH - drawH) / 2;

          page.drawImage(embeddedImage, {
            x: drawX,
            y: drawY,
            width: drawW,
            height: drawH
          });
        }

        const pdfBytes = await pdfDoc.save();
        triggerDownload(new Blob([pdfBytes], { type: "application/pdf" }), "images-converted.pdf");
        showToast("PDF created and downloaded!");
      } catch (err) {
        console.error(err);
        showToast("Error creating PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Convert to PDF & Download ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(settingsSec);
    container.appendChild(bottomBar);
  };


  WORKBENCH_HANDLERS["pdf-to-image"] = function (container) {
    let pdfDoc = null;
    let pageCanvases = [];

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;

      const progressWrap = container.querySelector(".progress-bar-wrap");
      const progressFill = container.querySelector(".progress-bar-fill");
      progressWrap.style.display = "block";
      progressFill.style.width = "20%";

      try {
        const arrayBuffer = await file.arrayBuffer();
        pdfDoc = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        progressFill.style.width = "50%";
        await renderAllPages();
        progressFill.style.width = "100%";
        setTimeout(() => (progressWrap.style.display = "none"), 400);
      } catch (err) {
        console.error(err);
        showToast("Failed to load PDF: " + err.message);
        progressWrap.style.display = "none";
      }
    });

    const progressWrap = document.createElement("div");
    progressWrap.className = "progress-bar-wrap";
    progressWrap.style.display = "none";
    progressWrap.innerHTML = `<div class="progress-bar-fill"></div>`;

    const previewSec = document.createElement("div");
    previewSec.className = "wb-section";
    previewSec.style.display = "none";
    previewSec.innerHTML = `
      <h4>Export Settings &amp; Pages (<span id="p2iCount">0</span>)</h4>
      <div class="control-grid" style="margin-bottom:14px;">
        <div class="control-field">
          <label>Image Format</label>
          <select id="p2iFormat">
            <option value="image/png" selected>PNG (Lossless, Transparent)</option>
            <option value="image/jpeg">JPEG (Compact)</option>
            <option value="image/webp">WEBP (Modern Web)</option>
          </select>
        </div>
        <div class="control-field">
          <label>Clarity / Scale</label>
          <select id="p2iScale">
            <option value="1.5" selected>Standard (1.5x - 150 DPI)</option>
            <option value="2.0">Crisp HD (2.0x - 200 DPI)</option>
            <option value="1.0">Compact (1.0x - 96 DPI)</option>
          </select>
        </div>
      </div>
      <div class="thumb-grid" id="p2iThumbGrid"></div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="p2iChangePdf" type="button">Select Another PDF</button>
      <button class="btn btn-primary" id="p2iDownloadZip" type="button">Download All Pages (ZIP) 📦</button>
    `;

    async function renderAllPages() {
      if (!pdfDoc) return;
      pageCanvases = [];
      const numPages = pdfDoc.numPages;
      previewSec.querySelector("#p2iCount").textContent = numPages;
      const grid = previewSec.querySelector("#p2iThumbGrid");
      grid.innerHTML = "";

      const scale = parseFloat(previewSec.querySelector("#p2iScale").value) || 1.5;

      for (let i = 1; i <= numPages; i++) {
        const page = await pdfDoc.getPage(i);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext("2d");

        await page.render({ canvasContext: ctx, viewport }).promise;
        pageCanvases.push(canvas);

        const card = document.createElement("div");
        card.className = "thumb-card";
        const miniImg = document.createElement("img");
        miniImg.src = canvas.toDataURL("image/jpeg", 0.75);

        const footer = document.createElement("div");
        footer.className = "thumb-card-footer";
        footer.innerHTML = `
          <span>Page ${i}</span>
          <button class="cpl" style="font-size:11px;padding:3px 8px;" type="button">Save</button>
        `;

        footer.querySelector("button").addEventListener("click", () => {
          const mime = previewSec.querySelector("#p2iFormat").value;
          const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
          canvas.toBlob((blob) => {
            triggerDownload(blob, `page-${i}.${ext}`);
          }, mime, 0.92);
        });

        card.appendChild(miniImg);
        card.appendChild(footer);
        grid.appendChild(card);
      }

      previewSec.style.display = "block";
      bottomBar.style.display = "flex";
    }

    previewSec.querySelector("#p2iScale").addEventListener("change", () => {
      renderAllPages();
    });

    bottomBar.querySelector("#p2iChangePdf").addEventListener("click", () => {
      pdfDoc = null;
      pageCanvases = [];
      previewSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#p2iDownloadZip").addEventListener("click", async () => {
      if (pageCanvases.length === 0) return;
      const btn = bottomBar.querySelector("#p2iDownloadZip");
      btn.disabled = true;
      btn.textContent = "Packaging ZIP...";

      try {
        const zip = new window.JSZip();
        const mime = previewSec.querySelector("#p2iFormat").value;
        const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";

        for (let i = 0; i < pageCanvases.length; i++) {
          const canvas = pageCanvases[i];
          const blob = await new Promise((res) => canvas.toBlob(res, mime, 0.92));
          zip.file(`page-${i + 1}.${ext}`, blob);
        }

        const zipBlob = await zip.generateAsync({ type: "blob" });
        triggerDownload(zipBlob, "pdf-extracted-images.zip");
        showToast("ZIP archive downloaded!");
      } catch (err) {
        console.error(err);
        showToast("Error creating ZIP: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Download All Pages (ZIP) 📦";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(progressWrap);
    container.appendChild(previewSec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: COMPRESS PDF
  // =============================================================

  WORKBENCH_HANDLERS["compress-pdf"] = function (container) {
    let pdfDoc = null;
    let originalFile = null;

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      originalFile = file;

      try {
        const arrayBuffer = await file.arrayBuffer();
        pdfDoc = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        settingsSec.style.display = "block";
        bottomBar.style.display = "flex";
        settingsSec.querySelector("#pdfCompOrigSize").textContent = formatBytes(file.size);
        settingsSec.querySelector("#pdfCompPages").textContent = pdfDoc.numPages + " pages";
      } catch (err) {
        console.error(err);
        showToast("Error loading PDF: " + err.message);
      }
    });

    const settingsSec = document.createElement("div");
    settingsSec.className = "wb-section";
    settingsSec.style.display = "none";
    settingsSec.innerHTML = `
      <h4>PDF Compression Settings</h4>
      <div class="control-grid">
        <div class="control-field">
          <label>Compression Level</label>
          <select id="pdfCompLevel">
            <option value="balanced" selected>Recommended (Good Quality, ~50% savings)</option>
            <option value="high">High Compression (Lower DPI, ~70% savings)</option>
            <option value="maximum">Maximum Compression (Extreme compact, ~85% savings)</option>
          </select>
        </div>
      </div>
      <div class="comparison-box" style="margin-top:16px;">
        <div class="compare-card">
          <span>Original Size</span>
          <b id="pdfCompOrigSize">0 KB</b>
          <span id="pdfCompPages" style="font-size:11px;">0 pages</span>
        </div>
        <div class="compare-card">
          <span>Target Optimization</span>
          <b style="color:var(--orange);">Compressed Web PDF</b>
          <span style="font-size:11px;">Optimized streams</span>
        </div>
      </div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="pdfCompReset" type="button">Select New PDF</button>
      <button class="btn btn-primary" id="pdfCompAction" type="button">Compress &amp; Download PDF ⚡</button>
    `;

    bottomBar.querySelector("#pdfCompReset").addEventListener("click", () => {
      pdfDoc = null;
      originalFile = null;
      settingsSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#pdfCompAction").addEventListener("click", async () => {
      if (!pdfDoc) return;
      const btn = bottomBar.querySelector("#pdfCompAction");
      btn.disabled = true;
      btn.textContent = "Compressing pages in browser...";

      try {
        const level = settingsSec.querySelector("#pdfCompLevel").value;
        let scale = 1.2;
        let quality = 0.72;
        if (level === "high") {
          scale = 0.95;
          quality = 0.58;
        } else if (level === "maximum") {
          scale = 0.75;
          quality = 0.45;
        }

        const { PDFDocument } = window.PDFLib;
        const newPdf = await PDFDocument.create();

        for (let i = 1; i <= pdfDoc.numPages; i++) {
          const page = await pdfDoc.getPage(i);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext("2d");
          await page.render({ canvasContext: ctx, viewport }).promise;

          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          const base64Data = dataUrl.split(",")[1];
          const binaryStr = atob(base64Data);
          const bytes = new Uint8Array(binaryStr.length);
          for (let j = 0; j < binaryStr.length; j++) bytes[j] = binaryStr.charCodeAt(j);

          const img = await newPdf.embedJpg(bytes);
          const originalViewport = page.getViewport({ scale: 1.0 });
          const newPage = newPdf.addPage([originalViewport.width, originalViewport.height]);
          newPage.drawImage(img, {
            x: 0,
            y: 0,
            width: originalViewport.width,
            height: originalViewport.height
          });
        }

        const compressedBytes = await newPdf.save();
        const blob = new Blob([compressedBytes], { type: "application/pdf" });
        const saved = originalFile.size - blob.size;
        triggerDownload(blob, "compressed-document.pdf");

        if (saved > 0) {
          showToast(`Compressed! Saved ${formatBytes(saved)} (${((saved / originalFile.size) * 100).toFixed(0)}% smaller)`);
        } else {
          showToast("PDF compressed and downloaded!");
        }
      } catch (err) {
        console.error(err);
        showToast("Error compressing PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Compress & Download PDF ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(settingsSec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: ADD PAGE NUMBERS TO PDF
  // =============================================================

  WORKBENCH_HANDLERS["add-page-numbers-pdf"] = function (container) {
    let arrayBuffer = null;

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      arrayBuffer = await file.arrayBuffer();
      sec.style.display = "block";
      bottomBar.style.display = "flex";
    });

    const sec = document.createElement("div");
    sec.className = "wb-section";
    sec.style.display = "none";
    sec.innerHTML = `
      <h4>Page Numbering Settings</h4>
      <div class="control-grid">
        <div class="control-field">
          <label>Position</label>
          <select id="pnPos">
            <option value="bottom-center" selected>Bottom Center</option>
            <option value="bottom-right">Bottom Right</option>
            <option value="top-right">Top Right</option>
            <option value="bottom-left">Bottom Left</option>
          </select>
        </div>
        <div class="control-field">
          <label>Format Pattern</label>
          <select id="pnFmt">
            <option value="page-of" selected>Page {n} of {total}</option>
            <option value="dash">- {n} -</option>
            <option value="number-only">{n}</option>
          </select>
        </div>
        <div class="control-field">
          <label>Font Size</label>
          <input type="number" id="pnSize" value="11" min="8" max="24">
        </div>
      </div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="pnReset" type="button">Select New PDF</button>
      <button class="btn btn-primary" id="pnAction" type="button">Apply Numbers &amp; Download ⚡</button>
    `;

    bottomBar.querySelector("#pnReset").addEventListener("click", () => {
      arrayBuffer = null;
      sec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#pnAction").addEventListener("click", async () => {
      if (!arrayBuffer) return;
      const btn = bottomBar.querySelector("#pnAction");
      btn.disabled = true;
      btn.textContent = "Numbering pages...";

      try {
        const { PDFDocument, rgb, StandardFonts } = window.PDFLib;
        const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const pages = pdfDoc.getPages();
        const total = pages.length;
        const pos = sec.querySelector("#pnPos").value;
        const fmt = sec.querySelector("#pnFmt").value;
        const size = parseInt(sec.querySelector("#pnSize").value, 10) || 11;

        pages.forEach((page, i) => {
          const n = i + 1;
          let text = `${n}`;
          if (fmt === "page-of") text = `Page ${n} of ${total}`;
          else if (fmt === "dash") text = `- ${n} -`;

          const { width, height } = page.getSize();
          const textWidth = font.widthOfTextAtSize(text, size);

          let x = (width - textWidth) / 2;
          let y = 25;

          if (pos === "bottom-right") x = width - textWidth - 35;
          else if (pos === "bottom-left") x = 35;
          else if (pos === "top-right") {
            x = width - textWidth - 35;
            y = height - 30;
          }

          page.drawText(text, {
            x,
            y,
            size,
            font,
            color: rgb(0.3, 0.3, 0.3)
          });
        });

        const bytes = await pdfDoc.save();
        triggerDownload(new Blob([bytes], { type: "application/pdf" }), "numbered-document.pdf");
        showToast("Page numbers applied successfully!");
      } catch (err) {
        console.error(err);
        showToast("Error numbering PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Apply Numbers & Download ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(sec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: COLOR PALETTE EXTRACTOR
  // =============================================================

  WORKBENCH_HANDLERS["color-palette-extractor"] = function (container) {
    const dropzone = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          extractColors(img);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });

    const paletteSec = document.createElement("div");
    paletteSec.className = "wb-section";
    paletteSec.style.display = "none";
    paletteSec.innerHTML = `
      <h4>Extracted Color Palette (Click swatch to copy Hex)</h4>
      <div class="palette-grid" id="paletteGrid"></div>
    `;

    function extractColors(img) {
      const canvas = document.createElement("canvas");
      canvas.width = 120;
      canvas.height = 120;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, 120, 120);

      const data = ctx.getImageData(0, 0, 120, 120).data;
      const colorCounts = {};

      for (let i = 0; i < data.length; i += 16) {
        const r = Math.round(data[i] / 24) * 24;
        const g = Math.round(data[i + 1] / 24) * 24;
        const b = Math.round(data[i + 2] / 24) * 24;
        const key = `${r},${g},${b}`;
        colorCounts[key] = (colorCounts[key] || 0) + 1;
      }

      const sorted = Object.entries(colorCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);

      const grid = paletteSec.querySelector("#paletteGrid");
      grid.innerHTML = "";

      sorted.forEach(([rgbKey]) => {
        const [r, g, b] = rgbKey.split(",").map(Number);
        const hex =
          "#" +
          [r, g, b]
            .map((x) => Math.min(255, Math.max(0, x)).toString(16).padStart(2, "0"))
            .join("")
            .toUpperCase();

        const swatch = document.createElement("div");
        swatch.className = "palette-swatch";
        swatch.innerHTML = `
          <div class="swatch-color" style="background:${hex};"></div>
          <div class="swatch-info">${hex}</div>
        `;

        swatch.addEventListener("click", () => {
          navigator.clipboard.writeText(hex).then(() => {
            showToast(`Copied ${hex} to clipboard!`);
          });
        });

        grid.appendChild(swatch);
      });

      paletteSec.style.display = "block";
    }

    container.appendChild(dropzone);
    container.appendChild(paletteSec);
  };

  // =============================================================
  // TOOL: EXIF METADATA STRIPPER
  // =============================================================

  WORKBENCH_HANDLERS["exif-metadata-stripper"] = function (container) {
    let sourceFile = null;

    const dropzone = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      sourceFile = file;

      metaSec.style.display = "block";
      bottomBar.style.display = "flex";

      const table = metaSec.querySelector("#exifTableBody");
      table.innerHTML = `
        <tr><td>File Name</td><td>${esc(file.name)}</td></tr>
        <tr><td>File Size</td><td>${formatBytes(file.size)}</td></tr>
        <tr><td>File Type</td><td>${file.type || "image/jpeg"}</td></tr>
        <tr><td>GPS Location Data</td><td><span style="color:#D32F2F;font-weight:700;">Stripped upon download</span></td></tr>
        <tr><td>Camera &amp; Lens Info</td><td><span style="color:#D32F2F;font-weight:700;">Stripped upon download</span></td></tr>
      `;
    });

    const metaSec = document.createElement("div");
    metaSec.className = "wb-section";
    metaSec.style.display = "none";
    metaSec.innerHTML = `
      <h4>Image Metadata &amp; Privacy Scan</h4>
      <div class="exif-table-wrap">
        <table class="exif-table">
          <thead><tr><th>Property</th><th>Value</th></tr></thead>
          <tbody id="exifTableBody"></tbody>
        </table>
      </div>
      <p style="font-size:12px;color:var(--muted);margin-top:10px;">
        All camera model tags, serial numbers, timestamps, and GPS tracking headers will be completely eliminated by re-encoding on clean Canvas memory.
      </p>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="exifReset" type="button">Select New Image</button>
      <button class="btn btn-primary" id="exifStrip" type="button">Strip EXIF &amp; Download Clean Photo ⚡</button>
    `;

    bottomBar.querySelector("#exifReset").addEventListener("click", () => {
      sourceFile = null;
      metaSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#exifStrip").addEventListener("click", async () => {
      if (!sourceFile) return;
      const bitmap = await createImageBitmap(sourceFile);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);

      canvas.toBlob((blob) => {
        triggerDownload(blob, "clean-metadata-photo.jpg");
        showToast("EXIF tags and tracking headers stripped cleanly!");
      }, "image/jpeg", 0.95);
    });

    container.appendChild(dropzone);
    container.appendChild(metaSec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: FAVICON & APP ICON GENERATOR
  // =============================================================

  WORKBENCH_HANDLERS["favicon-generator"] = function (container) {
    let sourceBitmap = null;

    const dropzone = createDropzone("image/*", false, async (files) => {
      const file = files[0];
      if (!file) return;
      sourceBitmap = await createImageBitmap(file);
      sec.style.display = "block";
      bottomBar.style.display = "flex";
      renderPreviews();
    });

    const sec = document.createElement("div");
    sec.className = "wb-section";
    sec.style.display = "none";
    sec.innerHTML = `
      <h4>Favicon Pack Previews</h4>
      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-top:10px;" id="favPreviewRow"></div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="favReset" type="button">Select New Image</button>
      <button class="btn btn-primary" id="favDownload" type="button">Download Favicon Suite (ZIP) 📦</button>
    `;

    const sizes = [16, 32, 48, 180, 512];

    function renderPreviews() {
      const row = sec.querySelector("#favPreviewRow");
      row.innerHTML = "";
      sizes.forEach((s) => {
        const wrap = document.createElement("div");
        wrap.style.textAlign = "center";
        const c = document.createElement("canvas");
        c.width = s;
        c.height = s;
        c.style.width = Math.min(64, s) + "px";
        c.style.height = Math.min(64, s) + "px";
        c.style.border = "1px solid var(--line)";
        c.style.borderRadius = "8px";
        const ctx = c.getContext("2d");
        ctx.drawImage(sourceBitmap, 0, 0, s, s);

        wrap.appendChild(c);
        const lbl = document.createElement("div");
        lbl.style.fontSize = "11px";
        lbl.style.color = "var(--muted)";
        lbl.textContent = `${s}x${s}`;
        wrap.appendChild(lbl);
        row.appendChild(wrap);
      });
    }

    bottomBar.querySelector("#favDownload").addEventListener("click", async () => {
      if (!sourceBitmap) return;
      const btn = bottomBar.querySelector("#favDownload");
      btn.disabled = true;
      btn.textContent = "Generating icons...";

      try {
        const zip = new window.JSZip();
        for (const s of sizes) {
          const c = document.createElement("canvas");
          c.width = s;
          c.height = s;
          const ctx = c.getContext("2d");
          ctx.drawImage(sourceBitmap, 0, 0, s, s);
          const blob = await new Promise((res) => c.toBlob(res, "image/png"));
          const name = s === 180 ? "apple-touch-icon.png" : s === 512 ? "android-chrome-512x512.png" : `favicon-${s}x${s}.png`;
          zip.file(name, blob);
        }

        const zipBlob = await zip.generateAsync({ type: "blob" });
        triggerDownload(zipBlob, "favicon-package.zip");
        showToast("Complete Favicon suite downloaded!");
      } catch (err) {
        console.error(err);
        showToast("Error: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Download Favicon Suite (ZIP) 📦";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(sec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: BASE64 DATA URI CONVERTER
  // =============================================================
  

  // =============================================================
  // TOOL: COMPRESS IMAGE
  // =============================================================


  // =============================================================
  // TOOL: COMPRESS IMAGE (FIXED MEMORY LEAKS)
  // =============================================================
  WORKBENCH_HANDLERS["compress-image"] = function (container) {
    let sourceImage = null;
    let originalFile = null;
    let compressedBlob = null;
    let currentPreviewUrl = null;

    const dropzone = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      originalFile = file;

      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          settingsSec.style.display = "block";
          bottomBar.style.display = "flex";
          settingsSec.querySelector("#compOrigSize").textContent = formatBytes(file.size);
          settingsSec.querySelector("#compOrigDim").textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
          runCompression();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });

    const settingsSec = document.createElement("div");
    settingsSec.className = "wb-section";
    settingsSec.style.display = "none";
    settingsSec.innerHTML = `
      <h4>Compression Settings</h4>
      <div class="control-grid">
        <div class="control-field">
          <label>Quality: <span class="label-val" id="compQualityVal">80%</span></label>
          <input type="range" id="compQuality" min="10" max="95" value="80">
        </div>
        <div class="control-field">
          <label>Scale Resolution: <span class="label-val" id="compScaleVal">100%</span></label>
          <input type="range" id="compScale" min="20" max="100" value="100" step="5">
        </div>
        <div class="control-field">
          <label>Output Format</label>
          <select id="compFormat">
            <option value="image/jpeg" selected>JPEG (Standard)</option>
            <option value="image/webp">WebP (Modern, Higher Compression)</option>
          </select>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px;">
        <div style="background:var(--surface-warm);padding:12px;border-radius:12px;border:1px solid var(--line);">
          <span style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;">Original</span>
          <div style="font-size:16px;font-weight:900;color:var(--ink);margin-top:4px;" id="compOrigSize">0 B</div>
          <div style="font-size:12px;color:var(--muted);" id="compOrigDim">0 × 0 px</div>
        </div>
        <div style="background:var(--surface-warm);padding:12px;border-radius:12px;border:1px solid var(--line);">
          <span style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;">Compressed</span>
          <div style="font-size:16px;font-weight:900;color:var(--orange);margin-top:4px;" id="compNewSize">Calculating...</div>
          <div style="font-size:12px;color:var(--muted);" id="compNewDim">0 × 0 px</div>
        </div>
      </div>

      <div style="margin-top:12px;text-align:center;">
        <span class="pill" id="compSavingsPill" style="font-size:12px;font-weight:800;padding:6px 14px;">Calculating savings...</span>
      </div>

      <div class="crop-preview-wrap" style="margin-top:14px;">
        <img id="compPreviewImg" style="max-width:100%;max-height:280px;border-radius:8px;object-fit:contain;" alt="Compressed Preview">
      </div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="compNewFile" type="button">Select New Image</button>
      <button class="btn btn-primary" id="compDownload" type="button">Download Compressed Image ⚡</button>
    `;

    function runCompression() {
      if (!sourceImage) return;

      const quality = parseInt(settingsSec.querySelector("#compQuality").value, 10) / 100;
      const scale = parseInt(settingsSec.querySelector("#compScale").value, 10) / 100;
      const format = settingsSec.querySelector("#compFormat").value;

      settingsSec.querySelector("#compQualityVal").textContent = Math.round(quality * 100) + "%";
      settingsSec.querySelector("#compScaleVal").textContent = Math.round(scale * 100) + "%";

      const targetW = Math.max(1, Math.round(sourceImage.naturalWidth * scale));
      const targetH = Math.max(1, Math.round(sourceImage.naturalHeight * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");

      if (format === "image/jpeg") {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, targetW, targetH);
      }

      ctx.drawImage(sourceImage, 0, 0, targetW, targetH);

      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          compressedBlob = blob;

          settingsSec.querySelector("#compNewSize").textContent = formatBytes(blob.size);
          settingsSec.querySelector("#compNewDim").textContent = `${targetW} × ${targetH} px`;

          const saved = originalFile.size - blob.size;
          const pct = Math.round((saved / originalFile.size) * 100);
          const pill = settingsSec.querySelector("#compSavingsPill");

          if (saved > 0) {
            pill.textContent = `🎉 Saved ${formatBytes(saved)} (${pct}% smaller)`;
            pill.style.background = "#E7F9EE";
            pill.style.color = "#116B36";
          } else {
            pill.textContent = "File is already optimal";
            pill.style.background = "#FAF2E3";
            pill.style.color = "#9A4A00";
          }

          if (currentPreviewUrl) {
            try { URL.revokeObjectURL(currentPreviewUrl); } catch (e) {}
            currentPreviewUrl = null;
          }
          currentPreviewUrl = URL.createObjectURL(blob);
          settingsSec.querySelector("#compPreviewImg").src = currentPreviewUrl;
        },
        format,
        quality
      );
    }

    settingsSec.querySelector("#compQuality").addEventListener("input", runCompression);
    settingsSec.querySelector("#compScale").addEventListener("input", runCompression);
    settingsSec.querySelector("#compFormat").addEventListener("change", runCompression);

    bottomBar.querySelector("#compNewFile").addEventListener("click", () => {
      sourceImage = null;
      originalFile = null;
      if (currentPreviewUrl) {
        try { URL.revokeObjectURL(currentPreviewUrl); } catch (e) {}
        currentPreviewUrl = null;
      }
      settingsSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#compDownload").addEventListener("click", () => {
      if (!compressedBlob) return;
      const fmt = settingsSec.querySelector("#compFormat").value;
      const ext = fmt === "image/webp" ? "webp" : "jpg";
      const nameParts = originalFile.name.split(".");
      nameParts.pop();
      const baseName = nameParts.join(".") || "compressed-image";
      triggerDownload(compressedBlob, `${baseName}-compressed.${ext}`);
      showToast("Compressed image downloaded!");
    });

    container.appendChild(dropzone);
    container.appendChild(settingsSec);
    container.appendChild(bottomBar);
  };


  WORKBENCH_HANDLERS["crop-resize-image"] = function (container) {
    let sourceImage = null;
    let previewProxy = null;
    let rotationAngle = 0;
    let flipH = 1;
    let flipV = 1;

    const dropzone = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file || !file.type.startsWith("image/")) {
        showToast("Please upload an image file");
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          previewProxy = createPreviewProxy(img);
          rotationAngle = 0;
          flipH = 1;
          flipV = 1;
          editorSec.style.display = "block";
          bottomBar.style.display = "flex";
          editorSec.querySelector("#cropWidth").value = img.naturalWidth;
          editorSec.querySelector("#cropHeight").value = img.naturalHeight;
          previewScheduler.flush();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });

    const editorSec = document.createElement("div");
    editorSec.className = "wb-section";
    editorSec.style.display = "none";
    editorSec.innerHTML = `
      <h4>Transform &amp; Aspect Ratio</h4>
      <div class="radio-pill-group" style="margin-bottom:14px;">
        <label><input type="radio" name="ratio" value="free" checked> Free</label>
        <label><input type="radio" name="ratio" value="1:1"> 1:1 Square</label>
        <label><input type="radio" name="ratio" value="16:9"> 16:9 Landscape</label>
        <label><input type="radio" name="ratio" value="9:16"> 9:16 Reel / Story</label>
        <label><input type="radio" name="ratio" value="4:3"> 4:3 Standard</label>
      </div>

      <div class="control-grid">
        <div class="control-field">
          <label>Target Width (px)</label>
          <input type="number" id="cropWidth" min="10" max="8000">
        </div>
        <div class="control-field">
          <label>Target Height (px)</label>
          <input type="number" id="cropHeight" min="10" max="8000">
        </div>
        <div class="control-field">
          <label>Format</label>
          <select id="cropFormat">
            <option value="image/png" selected>PNG</option>
            <option value="image/jpeg">JPEG</option>
            <option value="image/webp">WEBP</option>
          </select>
        </div>
      </div>

      <div style="display:flex;gap:8px;margin:14px 0;flex-wrap:wrap;">
        <button class="pill" id="btnRotateCw" type="button">↻ Rotate 90° CW</button>
        <button class="pill" id="btnRotateCcw" type="button">↺ Rotate 90° CCW</button>
        <button class="pill" id="btnFlipH" type="button">⇄ Flip Horizontal</button>
        <button class="pill" id="btnFlipV" type="button">⇅ Flip Vertical</button>
      </div>

      <div class="crop-preview-wrap">
        <canvas id="cropPreviewCanvas"></canvas>
      </div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="cropReset" type="button">Reset Transform</button>
      <button class="btn btn-primary" id="cropDownload" type="button">Download Cropped Image ⚡</button>
    `;

    function renderCropCanvas(targetCanvas, imgSource, scale = 1) {
      if (!sourceImage || !imgSource) return;

      const fullW = parseInt(editorSec.querySelector("#cropWidth").value, 10) || sourceImage.naturalWidth;
      const fullH = parseInt(editorSec.querySelector("#cropHeight").value, 10) || sourceImage.naturalHeight;
      const targetW = Math.max(1, Math.round(fullW * scale));
      const targetH = Math.max(1, Math.round(fullH * scale));

      const isRotated90 = rotationAngle % 180 !== 0;
      const outW = isRotated90 ? targetH : targetW;
      const outH = isRotated90 ? targetW : targetH;
      ensureCanvasSize(targetCanvas, outW, outH);

      const ctx = targetCanvas.getContext("2d");
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, outW, outH);

      ctx.save();
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((rotationAngle * Math.PI) / 180);
      ctx.scale(flipH, flipV);
      ctx.drawImage(imgSource, -targetW / 2, -targetH / 2, targetW, targetH);
      ctx.restore();
    }

    const previewScheduler = createPreviewScheduler(() => {
      if (!sourceImage || !previewProxy) return;
      const canvas = editorSec.querySelector("#cropPreviewCanvas");
      const fullW = parseInt(editorSec.querySelector("#cropWidth").value, 10) || sourceImage.naturalWidth;
      const fullH = parseInt(editorSec.querySelector("#cropHeight").value, 10) || sourceImage.naturalHeight;
      const previewScale = Math.min(1, PREVIEW_MAX_EDGE / Math.max(fullW, fullH, 1));
      renderCropCanvas(canvas, previewProxy.source, previewScale);
    });

    editorSec.querySelectorAll('input[name="ratio"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        if (!sourceImage) return;
        const val = e.target.value;
        const curW = parseInt(editorSec.querySelector("#cropWidth").value, 10) || sourceImage.naturalWidth;
        if (val === "1:1") {
          editorSec.querySelector("#cropHeight").value = curW;
        } else if (val === "16:9") {
          editorSec.querySelector("#cropHeight").value = Math.round((curW * 9) / 16);
        } else if (val === "9:16") {
          editorSec.querySelector("#cropHeight").value = Math.round((curW * 16) / 9);
        } else if (val === "4:3") {
          editorSec.querySelector("#cropHeight").value = Math.round((curW * 3) / 4);
        }
        previewScheduler.schedule();
      });
    });

    editorSec.querySelector("#cropWidth").addEventListener("input", previewScheduler.schedule);
    editorSec.querySelector("#cropHeight").addEventListener("input", previewScheduler.schedule);

    editorSec.querySelector("#btnRotateCw").addEventListener("click", () => {
      rotationAngle = (rotationAngle + 90) % 360;
      previewScheduler.schedule();
    });

    editorSec.querySelector("#btnRotateCcw").addEventListener("click", () => {
      rotationAngle = (rotationAngle + 270) % 360;
      previewScheduler.schedule();
    });

    editorSec.querySelector("#btnFlipH").addEventListener("click", () => {
      flipH *= -1;
      previewScheduler.schedule();
    });

    editorSec.querySelector("#btnFlipV").addEventListener("click", () => {
      flipV *= -1;
      previewScheduler.schedule();
    });

    bottomBar.querySelector("#cropReset").addEventListener("click", () => {
      previewScheduler.cancel();
      rotationAngle = 0;
      flipH = 1;
      flipV = 1;
      if (sourceImage) {
        editorSec.querySelector("#cropWidth").value = sourceImage.naturalWidth;
        editorSec.querySelector("#cropHeight").value = sourceImage.naturalHeight;
      }
      previewScheduler.schedule();
    });

    bottomBar.querySelector("#cropDownload").addEventListener("click", () => {
      if (!sourceImage) return;
      const fmt = editorSec.querySelector("#cropFormat").value;
      const ext = fmt === "image/png" ? "png" : fmt === "image/webp" ? "webp" : "jpg";
      exportFullResCanvas(renderCropCanvas, sourceImage, `edited-image.${ext}`, "Cropped image downloaded!", fmt, 0.95);
    });

    container.appendChild(dropzone);
    container.appendChild(editorSec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: SPLIT & EXTRACT PDF
  // =============================================================

  WORKBENCH_HANDLERS["split-pdf"] = function (container) {
    let pdfDoc = null;
    let arrayBuffer = null;
    let totalPages = 0;

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;

      try {
        arrayBuffer = await file.arrayBuffer();
        const { PDFDocument } = window.PDFLib;
        pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
        totalPages = pdfDoc.getPageCount();

        splitSec.style.display = "block";
        bottomBar.style.display = "flex";
        splitSec.querySelector("#splitPageCount").textContent = totalPages;
        splitSec.querySelector("#splitRangeInput").placeholder = `e.g. 1-${Math.min(3, totalPages)}, ${totalPages}`;
      } catch (err) {
        console.error(err);
        showToast("Error loading PDF: " + err.message);
      }
    });

    const splitSec = document.createElement("div");
    splitSec.className = "wb-section";
    splitSec.style.display = "none";
    splitSec.innerHTML = `
      <h4>PDF Split Options (<span id="splitPageCount">0</span> Total Pages)</h4>
      <div class="control-grid">
        <div class="control-field">
          <label>Extraction Mode</label>
          <select id="splitMode">
            <option value="range" selected>Extract Specific Page Range</option>
            <option value="all">Split Every Page into Individual PDFs (ZIP)</option>
          </select>
        </div>
        <div class="control-field" id="rangeFieldWrap">
          <label>Page Range</label>
          <input type="text" id="splitRangeInput" placeholder="e.g. 1-3, 5, 8">
        </div>
      </div>
      <p style="font-size:12px;color:var(--muted);margin-top:8px;">
        Use commas for separate pages and hyphens for intervals (e.g., "1-2, 4").
      </p>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="splitNewFile" type="button">Select New PDF</button>
      <button class="btn btn-primary" id="splitAction" type="button">Split &amp; Download ⚡</button>
    `;

    splitSec.querySelector("#splitMode").addEventListener("change", (e) => {
      const isRange = e.target.value === "range";
      splitSec.querySelector("#rangeFieldWrap").style.display = isRange ? "flex" : "none";
    });

    bottomBar.querySelector("#splitNewFile").addEventListener("click", () => {
      pdfDoc = null;
      arrayBuffer = null;
      splitSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#splitAction").addEventListener("click", async () => {
      if (!pdfDoc) return;
      const btn = bottomBar.querySelector("#splitAction");
      btn.disabled = true;
      btn.textContent = "Processing split...";

      try {
        const { PDFDocument } = window.PDFLib;
        const mode = splitSec.querySelector("#splitMode").value;

        if (mode === "range") {
          const raw = splitSec.querySelector("#splitRangeInput").value.trim();
          if (!raw) {
            showToast("Please enter a page range (e.g. 1-2, 4)");
            btn.disabled = false;
            btn.textContent = "Split & Download ⚡";
            return;
          }

          const indicesToExtract = new Set();
          const parts = raw.split(",");
          for (const part of parts) {
            const clean = part.trim();
            if (clean.includes("-")) {
              const [start, end] = clean.split("-").map((n) => parseInt(n.trim(), 10));
              if (!isNaN(start) && !isNaN(end)) {
                for (let i = Math.max(1, start); i <= Math.min(totalPages, end); i++) {
                  indicesToExtract.add(i - 1);
                }
              }
            } else {
              const p = parseInt(clean, 10);
              if (!isNaN(p) && p >= 1 && p <= totalPages) {
                indicesToExtract.add(p - 1);
              }
            }
          }

          if (indicesToExtract.size === 0) {
            showToast("No valid page numbers found in specified range.");
            btn.disabled = false;
            btn.textContent = "Split & Download ⚡";
            return;
          }

          const sortedIndices = Array.from(indicesToExtract).sort((a, b) => a - b);
          const newDoc = await PDFDocument.create();
          const copiedPages = await newDoc.copyPages(pdfDoc, sortedIndices);
          copiedPages.forEach((page) => newDoc.addPage(page));

          const newBytes = await newDoc.save();
          const blob = new Blob([newBytes], { type: "application/pdf" });
          triggerDownload(blob, "extracted-pages.pdf");
          showToast(`Extracted ${sortedIndices.length} pages successfully!`);
        } else {
          const zip = new window.JSZip();
          for (let i = 0; i < totalPages; i++) {
            const singleDoc = await PDFDocument.create();
            const [copied] = await singleDoc.copyPages(pdfDoc, [i]);
            singleDoc.addPage(copied);
            const bytes = await singleDoc.save();
            zip.file(`page-${i + 1}.pdf`, bytes);
          }
          const zipBlob = await zip.generateAsync({ type: "blob" });
          triggerDownload(zipBlob, "split-pages.zip");
          showToast(`All ${totalPages} pages split into ZIP!`);
        }
      } catch (err) {
        console.error(err);
        showToast("Error splitting PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Split & Download ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(splitSec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: ROTATE & ORGANIZE PDF
  // =============================================================

  WORKBENCH_HANDLERS["rotate-organize-pdf"] = function (container) {
    let pdfJsDoc = null;
    let originalArrayBuffer = null;
    let pageEntries = [];

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;

      try {
        originalArrayBuffer = await file.arrayBuffer();
        pdfJsDoc = await window.pdfjsLib.getDocument({ data: originalArrayBuffer.slice(0) }).promise;
        const total = pdfJsDoc.numPages;

        pageEntries = [];
        for (let i = 0; i < total; i++) {
          pageEntries.push({ originalIndex: i, rotation: 0 });
        }

        organizeSec.style.display = "block";
        bottomBar.style.display = "flex";
        renderPageGrid();
      } catch (err) {
        console.error(err);
        showToast("Error reading PDF: " + err.message);
      }
    });

    const organizeSec = document.createElement("div");
    organizeSec.className = "wb-section";
    organizeSec.style.display = "none";
    organizeSec.innerHTML = `
      <h4>Organize Pages (<span id="orgCount">0</span>)</h4>
      <p style="font-size:12px;color:var(--muted);margin-bottom:12px;">
        Rotate orientation, reorder sequence, or delete unwanted pages.
      </p>
      <div class="thumb-grid" id="orgGrid"></div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="orgReset" type="button">Reset</button>
      <button class="btn btn-primary" id="orgSave" type="button">Save &amp; Download Organized PDF ⚡</button>
    `;

    async function renderPageGrid() {
      const grid = organizeSec.querySelector("#orgGrid");
      grid.innerHTML = "";
      organizeSec.querySelector("#orgCount").textContent = pageEntries.length;

      for (let i = 0; i < pageEntries.length; i++) {
        const entry = pageEntries[i];
        const pageNum = entry.originalIndex + 1;
        const page = await pdfJsDoc.getPage(pageNum);

        const viewport = page.getViewport({ scale: 0.5 });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext("2d");
        await page.render({ canvasContext: ctx, viewport }).promise;

        const card = document.createElement("div");
        card.className = "thumb-card";
        canvas.style.transform = `rotate(${entry.rotation}deg)`;

        const footer = document.createElement("div");
        footer.className = "thumb-card-footer";
        footer.innerHTML = `
          <span>#${i + 1}</span>
          <div class="thumb-card-actions">
            <button class="file-btn" data-act="rot" title="Rotate 90°">↻</button>
            <button class="file-btn" data-act="left" title="Move Left" ${i === 0 ? "disabled" : ""}>◀</button>
            <button class="file-btn" data-act="right" title="Move Right" ${i === pageEntries.length - 1 ? "disabled" : ""}>▶</button>
            <button class="file-btn delete" data-act="del" title="Delete">&times;</button>
          </div>
        `;

        footer.querySelector('[data-act="rot"]').addEventListener("click", () => {
          entry.rotation = (entry.rotation + 90) % 360;
          canvas.style.transform = `rotate(${entry.rotation}deg)`;
        });

        footer.querySelector('[data-act="left"]').addEventListener("click", () => {
          if (i > 0) {
            const t = pageEntries[i];
            pageEntries[i] = pageEntries[i - 1];
            pageEntries[i - 1] = t;
            renderPageGrid();
          }
        });

        footer.querySelector('[data-act="right"]').addEventListener("click", () => {
          if (i < pageEntries.length - 1) {
            const t = pageEntries[i];
            pageEntries[i] = pageEntries[i + 1];
            pageEntries[i + 1] = t;
            renderPageGrid();
          }
        });

        footer.querySelector('[data-act="del"]').addEventListener("click", () => {
          pageEntries.splice(i, 1);
          renderPageGrid();
        });

        card.appendChild(canvas);
        card.appendChild(footer);
        grid.appendChild(card);
      }
    }

    bottomBar.querySelector("#orgReset").addEventListener("click", () => {
      if (!pdfJsDoc) return;
      pageEntries = [];
      for (let i = 0; i < pdfJsDoc.numPages; i++) {
        pageEntries.push({ originalIndex: i, rotation: 0 });
      }
      renderPageGrid();
    });

    bottomBar.querySelector("#orgSave").addEventListener("click", async () => {
      if (pageEntries.length === 0) {
        showToast("Please keep at least one page");
        return;
      }

      const btn = bottomBar.querySelector("#orgSave");
      btn.disabled = true;
      btn.textContent = "Saving organized PDF...";

      try {
        const { PDFDocument, degrees } = window.PDFLib;
        const srcDoc = await PDFDocument.load(originalArrayBuffer, { ignoreEncryption: true });
        const newDoc = await PDFDocument.create();

        for (const entry of pageEntries) {
          const [copiedPage] = await newDoc.copyPages(srcDoc, [entry.originalIndex]);
          const currentRotation = copiedPage.getRotation().angle;
          copiedPage.setRotation(degrees((currentRotation + entry.rotation) % 360));
          newDoc.addPage(copiedPage);
        }

        const newBytes = await newDoc.save();
        const blob = new Blob([newBytes], { type: "application/pdf" });
        triggerDownload(blob, "organized-document.pdf");
        showToast("Organized PDF saved successfully!");
      } catch (err) {
        console.error(err);
        showToast("Error reorganizing PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Save & Download Organized PDF ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(organizeSec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: CONVERT IMAGE
  // =============================================================

  WORKBENCH_HANDLERS["convert-image"] = function (container) {
    let images = [];

    const dropzone = createDropzone("image/*", true, (files) => {
      const valid = files.filter((f) => f.type.startsWith("image/"));
      if (valid.length === 0) {
        showToast("Please select valid image files");
        return;
      }
      images = images.concat(valid);
      updateConvList();
    });

    const convSec = document.createElement("div");
    convSec.className = "wb-section";
    convSec.style.display = "none";
    convSec.innerHTML = `
      <h4>Target Format &amp; Settings</h4>
      <div class="control-grid">
        <div class="control-field">
          <label>Convert To</label>
          <select id="convTarget">
            <option value="image/png" selected>PNG (Portable Network Graphics)</option>
            <option value="image/jpeg">JPEG / JPG</option>
            <option value="image/webp">WEBP (Modern Compressed)</option>
          </select>
        </div>
        <div class="control-field">
          <label>Quality (JPEG / WEBP)</label>
          <input type="range" id="convQuality" min="20" max="100" value="90">
        </div>
        <div class="control-field">
          <label>Background Fill (for JPEG)</label>
          <input type="color" id="convBgColor" value="#ffffff" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
        </div>
      </div>
      <div style="margin-top:14px;">
        <h4>Selected Images (<span id="convCount">0</span>)</h4>
        <div class="file-list" id="convFileList"></div>
      </div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="convClear" type="button">Clear All</button>
      <button class="btn btn-primary" id="convAction" type="button">Convert &amp; Download ⚡</button>
    `;

    function updateConvList() {
      const listEl = convSec.querySelector("#convFileList");
      listEl.innerHTML = "";
      convSec.querySelector("#convCount").textContent = images.length;

      if (images.length > 0) {
        convSec.style.display = "block";
        bottomBar.style.display = "flex";
      } else {
        convSec.style.display = "none";
        bottomBar.style.display = "none";
        return;
      }

      images.forEach((file, index) => {
        const item = document.createElement("div");
        item.className = "file-item";
        item.innerHTML = `
          <span class="file-order">${index + 1}</span>
          <div class="file-info">
            <div class="file-name">${esc(file.name)}</div>
            <div class="file-sub">${formatBytes(file.size)} &middot; ${file.type || "image"}</div>
          </div>
          <button class="file-btn delete" title="Remove">&times;</button>
        `;

        item.querySelector(".delete").addEventListener("click", () => {
          images.splice(index, 1);
          updateConvList();
        });

        listEl.appendChild(item);
      });
    }

    bottomBar.querySelector("#convClear").addEventListener("click", () => {
      images = [];
      updateConvList();
    });

    bottomBar.querySelector("#convAction").addEventListener("click", async () => {
      if (images.length === 0) return;
      const btn = bottomBar.querySelector("#convAction");
      btn.disabled = true;
      btn.textContent = "Converting images...";

      try {
        const targetMime = convSec.querySelector("#convTarget").value;
        const quality = parseInt(convSec.querySelector("#convQuality").value, 10) / 100;
        const bgColor = convSec.querySelector("#convBgColor").value;
        const ext = targetMime === "image/png" ? "png" : targetMime === "image/webp" ? "webp" : "jpg";

        if (images.length === 1) {
          const file = images[0];
          const bitmap = await createImageBitmap(file);
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext("2d");

          if (targetMime === "image/jpeg") {
            ctx.fillStyle = bgColor;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          ctx.drawImage(bitmap, 0, 0);

          canvas.toBlob(
            (blob) => {
              const baseName = file.name.substring(0, file.name.lastIndexOf(".")) || "converted";
              triggerDownload(blob, `${baseName}.${ext}`);
              showToast("Image converted and downloaded!");
            },
            targetMime,
            quality
          );
        } else {
          const zip = new window.JSZip();
          for (let i = 0; i < images.length; i++) {
            const file = images[i];
            const bitmap = await createImageBitmap(file);
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const ctx = canvas.getContext("2d");

            if (targetMime === "image/jpeg") {
              ctx.fillStyle = bgColor;
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            }
            ctx.drawImage(bitmap, 0, 0);

            const blob = await new Promise((res) => canvas.toBlob(res, targetMime, quality));
            const baseName = file.name.substring(0, file.name.lastIndexOf(".")) || `image-${i + 1}`;
            zip.file(`${baseName}.${ext}`, blob);
          }

          const zipBlob = await zip.generateAsync({ type: "blob" });
          triggerDownload(zipBlob, "converted-images.zip");
          showToast("Batch conversion ZIP downloaded!");
        }
      } catch (err) {
        console.error(err);
        showToast("Error converting images: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Convert & Download ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(convSec);
    container.appendChild(bottomBar);
  };

    // =============================================================
  // TOOL: WATERMARK STUDIO (TEXT & IMAGE / LOGO WATERMARK)
  // =============================================================

  WORKBENCH_HANDLERS["watermark-studio"] = function (container) {
    let loadedFile = null;
    let isPdf = false;
    let imageSource = null;
    let previewProxy = null;
    let logoImage = null;
    let watermarkType = "text"; // "text" or "image"

    const dropzone = createDropzone(".pdf,image/*", false, async (files) => {
      const file = files[0];
      if (!file) return;
      loadedFile = file;
      isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";

      if (isPdf) {
        previewScheduler.cancel();
        imageSource = null;
        previewProxy = null;
        wmSec.style.display = "block";
        bottomBar.style.display = "flex";
        wmSec.querySelector("#wmPreviewArea").style.display = "none";
        wmSec.querySelector("#wmFileNotice").textContent = `Selected PDF: ${file.name} (${formatBytes(file.size)})`;
      } else {
        const reader = new FileReader();
        reader.onload = (e) => {
          const img = new Image();
          img.onload = () => {
            imageSource = img;
            previewProxy = createPreviewProxy(img);
            wmSec.style.display = "block";
            bottomBar.style.display = "flex";
            wmSec.querySelector("#wmPreviewArea").style.display = "block";
            wmSec.querySelector("#wmFileNotice").textContent = `Selected Image: ${file.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
            syncWatermarkLabels();
            previewScheduler.flush();
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      }
    });

    const wmSec = document.createElement("div");
    wmSec.className = "wb-section";
    wmSec.style.display = "none";
    wmSec.innerHTML = `
      <h4>Watermark Customizer</h4>
      <p id="wmFileNotice" style="font-size:12.5px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
      
      <div style="display:flex;gap:8px;margin-bottom:14px;">
        <button type="button" class="pill active" id="wmTypeTextBtn">🔤 Text Watermark</button>
        <button type="button" class="pill" id="wmTypeImageBtn">🖼️ Image / Logo Stamp</button>
      </div>

      <!-- Text Controls -->
      <div id="wmTextControls" class="control-grid">
        <div class="control-field">
          <label>Watermark Text</label>
          <input type="text" id="wmText" value="CONFIDENTIAL">
        </div>
        <div class="control-field">
          <label>Font Size: <span class="label-val" id="wmSizeVal">48px</span></label>
          <input type="range" id="wmSize" min="16" max="120" value="48">
        </div>
        <div class="control-field">
          <label>Rotation: <span class="label-val" id="wmRotVal">-30°</span></label>
          <input type="range" id="wmRot" min="-90" max="90" value="-30">
        </div>
        <div class="control-field">
          <label>Color</label>
          <input type="color" id="wmColor" value="#E8590C" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
        </div>
      </div>

      <!-- Image Logo Controls -->
      <div id="wmLogoControls" style="display:none;" class="control-grid">
        <div class="control-field" style="grid-column:span 2;">
          <label>Upload Watermark Logo (PNG with Transparency or JPEG)</label>
          <input type="file" id="wmLogoInput" accept="image/*" style="font-size:12px;padding:6px;border:1px solid var(--line);border-radius:10px;width:100%;">
        </div>
        <div class="control-field">
          <label>Logo Scale: <span class="label-val" id="wmLogoScaleVal">35%</span></label>
          <input type="range" id="wmLogoScale" min="10" max="100" value="35">
        </div>
      </div>

      <!-- Shared Positioning & Opacity Controls -->
      <div class="control-grid" style="margin-top:12px;">
        <div class="control-field">
          <label>Opacity: <span class="label-val" id="wmOpacityVal">35%</span></label>
          <input type="range" id="wmOpacity" min="5" max="100" value="35">
        </div>
        <div class="control-field">
          <label>Position</label>
          <select id="wmPos">
            <option value="center" selected>Center of Document</option>
            <option value="bottom-right">Bottom Right Seal</option>
            <option value="top-right">Top Right Header</option>
            <option value="bottom-left">Bottom Left</option>
            <option value="tile">Repeat Diagonal Tile Grid</option>
          </select>
        </div>
      </div>

      <div id="wmPreviewArea" style="margin-top:16px;" class="crop-preview-wrap">
        <canvas id="wmCanvas"></canvas>
      </div>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="wmReset" type="button">Select New File</button>
      <button class="btn btn-primary" id="wmApply" type="button">Apply Watermark &amp; Download ⚡</button>
    `;

    wmSec.querySelector("#wmTypeTextBtn").addEventListener("click", () => {
      watermarkType = "text";
      wmSec.querySelector("#wmTypeTextBtn").classList.add("active");
      wmSec.querySelector("#wmTypeImageBtn").classList.remove("active");
      wmSec.querySelector("#wmTextControls").style.display = "grid";
      wmSec.querySelector("#wmLogoControls").style.display = "none";
      syncWatermarkLabels();
      previewScheduler.schedule();
    });

    wmSec.querySelector("#wmTypeImageBtn").addEventListener("click", () => {
      watermarkType = "image";
      wmSec.querySelector("#wmTypeImageBtn").classList.add("active");
      wmSec.querySelector("#wmTypeTextBtn").classList.remove("active");
      wmSec.querySelector("#wmTextControls").style.display = "none";
      wmSec.querySelector("#wmLogoControls").style.display = "grid";
      syncWatermarkLabels();
      previewScheduler.schedule();
    });

    wmSec.querySelector("#wmLogoInput").addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          logoImage = img;
          showToast("Logo watermark loaded!");
          previewScheduler.schedule();
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(f);
    });

    function syncWatermarkLabels() {
      const opacity = parseInt(wmSec.querySelector("#wmOpacity").value, 10);
      wmSec.querySelector("#wmOpacityVal").textContent = opacity + "%";
      const size = parseInt(wmSec.querySelector("#wmSize").value, 10);
      wmSec.querySelector("#wmSizeVal").textContent = size + "px";
      const rot = parseInt(wmSec.querySelector("#wmRot").value, 10);
      wmSec.querySelector("#wmRotVal").textContent = rot + "°";
      const logoScale = parseInt(wmSec.querySelector("#wmLogoScale").value, 10);
      wmSec.querySelector("#wmLogoScaleVal").textContent = logoScale + "%";
    }

    function updatePreview(targetCanvas, imgSource, scale = 1) {
      if (!imgSource || isPdf) return;
      const outW = imgSource.naturalWidth || imgSource.width;
      const outH = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, outW, outH);
      const ctx = targetCanvas.getContext("2d");

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(imgSource, 0, 0, outW, outH);

      const opacity = parseInt(wmSec.querySelector("#wmOpacity").value, 10) / 100;
      const pos = wmSec.querySelector("#wmPos").value;

      ctx.save();
      ctx.globalAlpha = opacity;

      if (watermarkType === "text") {
        const text = wmSec.querySelector("#wmText").value || "CONFIDENTIAL";
        const size = parseInt(wmSec.querySelector("#wmSize").value, 10) * scale;
        const rot = parseInt(wmSec.querySelector("#wmRot").value, 10);
        const color = wmSec.querySelector("#wmColor").value;

        ctx.font = `900 ${size}px Satoshi, sans-serif`;
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        if (pos === "tile") {
          const stepX = Math.max(1, 320 * scale);
          const stepY = Math.max(1, 220 * scale);
          const offsetX = 100 * scale;
          const offsetY = 80 * scale;
          for (let x = 0; x < outW; x += stepX) {
            for (let y = 0; y < outH; y += stepY) {
              ctx.save();
              ctx.translate(x + offsetX, y + offsetY);
              ctx.rotate((rot * Math.PI) / 180);
              ctx.fillText(text, 0, 0);
              ctx.restore();
            }
          }
        } else if (pos === "bottom-right") {
          ctx.fillText(text, outW - size * 3, outH - size);
        } else if (pos === "top-right") {
          ctx.fillText(text, outW - size * 3, size * 2);
        } else if (pos === "bottom-left") {
          ctx.fillText(text, size * 3, outH - size);
        } else {
          ctx.translate(outW / 2, outH / 2);
          ctx.rotate((rot * Math.PI) / 180);
          ctx.fillText(text, 0, 0);
        }
      } else if (watermarkType === "image" && logoImage) {
        const logoScale = parseInt(wmSec.querySelector("#wmLogoScale").value, 10) / 100;
        const logoW = outW * 0.3 * logoScale;
        const logoH = logoW * (logoImage.naturalHeight / logoImage.naturalWidth);

        if (pos === "tile") {
          const startOffset = 40 * scale;
          const gapX = 120 * scale;
          const gapY = 100 * scale;
          for (let x = startOffset; x < outW; x += logoW + gapX) {
            for (let y = startOffset; y < outH; y += logoH + gapY) {
              ctx.drawImage(logoImage, x, y, logoW, logoH);
            }
          }
        } else if (pos === "bottom-right") {
          const margin = 30 * scale;
          ctx.drawImage(logoImage, outW - logoW - margin, outH - logoH - margin, logoW, logoH);
        } else if (pos === "top-right") {
          const margin = 30 * scale;
          ctx.drawImage(logoImage, outW - logoW - margin, margin, logoW, logoH);
        } else if (pos === "bottom-left") {
          const margin = 30 * scale;
          ctx.drawImage(logoImage, margin, outH - logoH - margin, logoW, logoH);
        } else {
          ctx.drawImage(logoImage, (outW - logoW) / 2, (outH - logoH) / 2, logoW, logoH);
        }
      }

      ctx.restore();
    }

    const previewScheduler = createPreviewScheduler(() => {
      if (!imageSource || !previewProxy || isPdf) return;
      const canvas = wmSec.querySelector("#wmCanvas");
      updatePreview(canvas, previewProxy.source, previewProxy.scale);
    });

    ["#wmText", "#wmSize", "#wmOpacity", "#wmRot", "#wmColor", "#wmPos", "#wmLogoScale"].forEach((sel) => {
      wmSec.querySelector(sel).addEventListener("input", () => {
        syncWatermarkLabels();
        previewScheduler.schedule();
      });
    });

    bottomBar.querySelector("#wmApply").addEventListener("click", async () => {
      const btn = bottomBar.querySelector("#wmApply");
      btn.disabled = true;
      btn.textContent = "Watermarking...";

      try {
        if (!isPdf) {
          exportFullResCanvas(updatePreview, imageSource, "watermarked-image.png", "Watermarked image downloaded!");
        } else {
          const { PDFDocument, rgb, degrees, StandardFonts } = window.PDFLib;
          const arrayBuffer = await loadedFile.arrayBuffer();
          const doc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
          const opacity = parseInt(wmSec.querySelector("#wmOpacity").value, 10) / 100;
          const pos = wmSec.querySelector("#wmPos").value;

          let embeddedLogo = null;
          if (watermarkType === "image" && logoImage) {
            const logoCanvas = document.createElement("canvas");
            logoCanvas.width = logoImage.naturalWidth;
            logoCanvas.height = logoImage.naturalHeight;
            logoCanvas.getContext("2d").drawImage(logoImage, 0, 0);
            const logoBlob = await new Promise((res) => logoCanvas.toBlob(res, "image/png"));
            const logoBuf = await logoBlob.arrayBuffer();
            embeddedLogo = await doc.embedPng(logoBuf);
          }

          const font = await doc.embedFont(StandardFonts.HelveticaBold);
          const pages = doc.getPages();

          pages.forEach((page) => {
            const { width, height } = page.getSize();

            if (watermarkType === "image" && embeddedLogo) {
              const scale = parseInt(wmSec.querySelector("#wmLogoScale").value, 10) / 100;
              const logoDims = embeddedLogo.scale(scale * 0.4);
              if (pos === "tile") {
                for (let x = 40; x < width; x += logoDims.width + 80) {
                  for (let y = 40; y < height; y += logoDims.height + 80) {
                    page.drawImage(embeddedLogo, { x, y, width: logoDims.width, height: logoDims.height, opacity });
                  }
                }
              } else if (pos === "bottom-right") {
                page.drawImage(embeddedLogo, { x: width - logoDims.width - 30, y: 30, width: logoDims.width, height: logoDims.height, opacity });
              } else if (pos === "top-right") {
                page.drawImage(embeddedLogo, { x: width - logoDims.width - 30, y: height - logoDims.height - 30, width: logoDims.width, height: logoDims.height, opacity });
              } else if (pos === "bottom-left") {
                page.drawImage(embeddedLogo, { x: 30, y: 30, width: logoDims.width, height: logoDims.height, opacity });
              } else {
                page.drawImage(embeddedLogo, { x: (width - logoDims.width) / 2, y: (height - logoDims.height) / 2, width: logoDims.width, height: logoDims.height, opacity });
              }
            } else {
              const text = wmSec.querySelector("#wmText").value || "CONFIDENTIAL";
              const size = parseInt(wmSec.querySelector("#wmSize").value, 10);
              const rot = parseInt(wmSec.querySelector("#wmRot").value, 10);
              const textWidth = font.widthOfTextAtSize(text, size);

              if (pos === "tile") {
                for (let x = 0; x < width; x += 220) {
                  for (let y = 0; y < height; y += 180) {
                    page.drawText(text, {
                      x,
                      y,
                      size,
                      font,
                      color: rgb(0.91, 0.35, 0.05),
                      opacity,
                      rotate: degrees(rot)
                    });
                  }
                }
              } else if (pos === "bottom-right") {
                page.drawText(text, { x: width - textWidth - 30, y: 30, size, font, color: rgb(0.91, 0.35, 0.05), opacity });
              } else if (pos === "top-right") {
                page.drawText(text, { x: width - textWidth - 30, y: height - size - 30, size, font, color: rgb(0.91, 0.35, 0.05), opacity });
              } else {
                page.drawText(text, {
                  x: (width - textWidth) / 2,
                  y: height / 2,
                  size,
                  font,
                  color: rgb(0.91, 0.35, 0.05),
                  opacity,
                  rotate: degrees(rot)
                });
              }
            }
          });

          const outBytes = await doc.save();
          triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "watermarked.pdf");
          showToast("Watermarked PDF downloaded!");
        }
      } catch (err) {
        showToast("Error watermarking: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Apply Watermark & Download ⚡";
      }
    });

    bottomBar.querySelector("#wmReset").addEventListener("click", () => {
      previewScheduler.cancel();
      loadedFile = null;
      imageSource = null;
      previewProxy = null;
      logoImage = null;
      wmSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    container.appendChild(dropzone);
    container.appendChild(wmSec);
    container.appendChild(bottomBar);
  };

  // =============================================================
  // TOOL: EXTRACT TEXT FROM PDF
  // =============================================================

  WORKBENCH_HANDLERS["extract-pdf-text"] = function (container) {
    let extractedText = "";

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;

      const progress = container.querySelector(".progress-bar-wrap");
      const fill = container.querySelector(".progress-bar-fill");
      progress.style.display = "block";
      fill.style.width = "20%";

      try {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const total = pdf.numPages;

        let fullText = "";
        for (let i = 1; i <= total; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          const strings = content.items.map((item) => item.str);
          fullText += `--- Page ${i} ---\n` + strings.join(" ") + "\n\n";
          fill.style.width = Math.round((i / total) * 100) + "%";
        }

        extractedText = fullText.trim();
        textSec.style.display = "block";
        bottomBar.style.display = "flex";
        textSec.querySelector("#extractedCount").textContent = `${total} pages · ${extractedText.split(/\s+/).length} words`;
        textSec.querySelector("#extractedTextBox").value = extractedText;
        setTimeout(() => (progress.style.display = "none"), 300);
      } catch (err) {
        console.error(err);
        showToast("Error extracting text: " + err.message);
        progress.style.display = "none";
      }
    });

    const progress = document.createElement("div");
    progress.className = "progress-bar-wrap";
    progress.style.display = "none";
    progress.innerHTML = `<div class="progress-bar-fill"></div>`;

    const textSec = document.createElement("div");
    textSec.className = "wb-section";
    textSec.style.display = "none";
    textSec.innerHTML = `
      <h4>Extracted Text Content (<span id="extractedCount">0</span>)</h4>
      <textarea class="text-output-box" id="extractedTextBox" readonly></textarea>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="textCopyBtn" type="button">Copy to Clipboard</button>
      <button class="btn btn-primary" id="textDownloadBtn" type="button">Download as .txt File ⚡</button>
    `;

    bottomBar.querySelector("#textCopyBtn").addEventListener("click", () => {
      if (!extractedText) return;
      navigator.clipboard.writeText(extractedText).then(() => {
        showToast("Text copied to clipboard!");
      });
    });

    bottomBar.querySelector("#textDownloadBtn").addEventListener("click", () => {
      if (!extractedText) return;
      const blob = new Blob([extractedText], { type: "text/plain;charset=utf-8" });
      triggerDownload(blob, "extracted-document-text.txt");
      showToast("Text file downloaded!");
    });

    container.appendChild(dropzone);
    container.appendChild(progress);
    container.appendChild(textSec);
    container.appendChild(bottomBar);
  };


  // =============================================================
  // UNIVERSAL GENERATOR FOR ALL OTHER CANVASES & PDF TOOLS
  // Handles: Image Filters, Rounded Corners, Frames, Vignette, Censor,
  // Flip/Mirror, Invert, B&W, Noise, Sharpen, Grayscale PDF, Dark Mode PDF,
  // Reverse PDF, N-Up PDF, PDF Margin, Blank Remover, Protect/Unlock, etc.
  // =============================================================
  
  // =============================================================
  // TOOL: INVERT PDF COLORS / DARK MODE
  // =============================================================

  WORKBENCH_HANDLERS["invert-pdf-darkmode"] = function (container) {
    let pdfFile = null;
    let pdfDoc = null;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Invert PDF Colors (Dark Mode &amp; High Contrast)</h4>
        <div id="invertDropzone"></div>
        <div id="invertOptions" style="display:none;margin-top:14px;">
          <p id="invertFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label>Invert Mode</label>
              <select id="invertModeSelect">
                <option value="dark" selected>Classic Dark Mode (Black BG, White Text)</option>
                <option value="oled">OLED High-Contrast (#121212 Slate)</option>
                <option value="solar">Solarized Dark (Midnight Slate &amp; Amber)</option>
              </select>
            </div>
            <div class="control-field">
              <label>Resolution Quality</label>
              <select id="invertQuality">
                <option value="2.0" selected>Crisp High-Res (2x)</option>
                <option value="1.5">Standard (1.5x, Smaller file)</option>
              </select>
            </div>
          </div>
          <div class="crop-preview-wrap" style="margin-top:14px;">
            <canvas id="invertPreviewCanvas"></canvas>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="invertBottomBar">
        <button class="btn btn-secondary" id="invertReset" type="button">Select New PDF</button>
        <button class="btn btn-primary" id="invertDownload" type="button">Invert &amp; Download PDF ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfFile = f;
      const buf = await f.arrayBuffer();
      pdfDoc = await window.pdfjsLib.getDocument({ data: buf }).promise;
      wrap.querySelector("#invertFileInfo").textContent = `${f.name} — ${pdfDoc.numPages} Pages`;
      wrap.querySelector("#invertOptions").style.display = "block";
      wrap.querySelector("#invertBottomBar").style.display = "flex";
      renderPreview();
    });

    wrap.querySelector("#invertDropzone").appendChild(dz);

    async function renderPreview() {
      if (!pdfDoc) return;
      const page = await pdfDoc.getPage(1);
      const vp = page.getViewport({ scale: 1.2 });
      const canvas = wrap.querySelector("#invertPreviewCanvas");
      canvas.width = vp.width;
      canvas.height = vp.height;
      const ctx = canvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport: vp }).promise;

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      const mode = wrap.querySelector("#invertModeSelect").value;
      for (let i = 0; i < d.length; i += 4) {
        if (mode === "solar") {
          d[i] = Math.max(0, 220 - d[i] * 0.8);
          d[i + 1] = Math.max(0, 240 - d[i + 1] * 0.7);
          d[i + 2] = Math.max(0, 255 - d[i + 2] * 0.6);
        } else if (mode === "oled") {
          d[i] = 235 - d[i] * 0.9;
          d[i + 1] = 235 - d[i + 1] * 0.9;
          d[i + 2] = 235 - d[i + 2] * 0.9;
        } else {
          d[i] = 255 - d[i];
          d[i + 1] = 255 - d[i + 1];
          d[i + 2] = 255 - d[i + 2];
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    wrap.querySelector("#invertModeSelect").addEventListener("change", renderPreview);

    wrap.querySelector("#invertDownload").addEventListener("click", async () => {
      const btn = wrap.querySelector("#invertDownload");
      btn.disabled = true;
      btn.textContent = "Inverting Pages (100% Client-Side)...";

      try {
        const { PDFDocument } = window.PDFLib;
        const outPdf = await PDFDocument.create();
        const scale = parseFloat(wrap.querySelector("#invertQuality").value) || 2.0;
        const mode = wrap.querySelector("#invertModeSelect").value;

        for (let p = 1; p <= pdfDoc.numPages; p++) {
          btn.textContent = `Inverting Page ${p} of ${pdfDoc.numPages}...`;
          const page = await pdfDoc.getPage(p);
          const vp = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = vp.width;
          canvas.height = vp.height;
          const ctx = canvas.getContext("2d");
          await page.render({ canvasContext: ctx, viewport: vp }).promise;

          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = imgData.data;
          for (let i = 0; i < d.length; i += 4) {
            if (mode === "solar") {
              d[i] = Math.max(0, 220 - d[i] * 0.8);
              d[i + 1] = Math.max(0, 240 - d[i + 1] * 0.7);
              d[i + 2] = Math.max(0, 255 - d[i + 2] * 0.6);
            } else if (mode === "oled") {
              d[i] = 235 - d[i] * 0.9;
              d[i + 1] = 235 - d[i + 1] * 0.9;
              d[i + 2] = 235 - d[i + 2] * 0.9;
            } else {
              d[i] = 255 - d[i];
              d[i + 1] = 255 - d[i + 1];
              d[i + 2] = 255 - d[i + 2];
            }
          }
          ctx.putImageData(imgData, 0, 0);

          const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.92));
          const jpgBytes = await blob.arrayBuffer();
          const embedded = await outPdf.embedJpg(jpgBytes);
          const origVp = page.getViewport({ scale: 1.0 });
          const newP = outPdf.addPage([origVp.width, origVp.height]);
          newP.drawImage(embedded, { x: 0, y: 0, width: origVp.width, height: origVp.height });
        }

        const outBytes = await outPdf.save();
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "inverted-darkmode.pdf");
        showToast("Inverted Dark Mode PDF created!");
      } catch (err) {
        showToast("Error inverting PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Invert & Download PDF ⚡";
      }
    });

    wrap.querySelector("#invertReset").addEventListener("click", () => {
      pdfFile = null;
      pdfDoc = null;
      wrap.querySelector("#invertOptions").style.display = "none";
      wrap.querySelector("#invertBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: N-UP MULTI-PAGE SHEET LAYOUT (2, 3, 4, 5 PAGES/SHEET)
  // =============================================================

  WORKBENCH_HANDLERS["nup-pdf"] = function (container) {
    let pdfFile = null;
    let originalBytes = null;
    let selectedN = 2;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>N-Up Multi-Page Sheet Layout</h4>
        <div id="nupDropzone"></div>
        <div id="nupOptions" style="display:none;margin-top:14px;">
          <p id="nupFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <span style="font-size:12px;font-weight:700;color:var(--muted);display:block;margin-bottom:6px;">Select Pages per Sheet:</span>
          <div class="nup-grid-selector" id="nupSelector">
            <div class="nup-pill active" data-n="2">2 Pages / Sheet<br><span style="font-size:11px;font-weight:500;opacity:0.8;">Side-by-side</span></div>
            <div class="nup-pill" data-n="3">3 Pages / Sheet<br><span style="font-size:11px;font-weight:500;opacity:0.8;">3 Columns</span></div>
            <div class="nup-pill" data-n="4">4 Pages / Sheet<br><span style="font-size:11px;font-weight:500;opacity:0.8;">2 × 2 Grid</span></div>
            <div class="nup-pill" data-n="5">5 Pages / Sheet<br><span style="font-size:11px;font-weight:500;opacity:0.8;">Presentation tiles</span></div>
          </div>
          <div style="margin-top:14px;display:flex;align-items:center;gap:10px;">
            <label style="font-size:13px;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="nupBorders" checked> Draw divider border lines around each page
            </label>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="nupBottomBar">
        <button class="btn btn-secondary" id="nupReset" type="button">Select New PDF</button>
        <button class="btn btn-primary" id="nupDownload" type="button">Generate N-Up PDF ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfFile = f;
      originalBytes = await f.arrayBuffer();
      const { PDFDocument } = window.PDFLib;
      const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
      wrap.querySelector("#nupFileInfo").textContent = `${f.name} — ${doc.getPageCount()} Pages`;
      wrap.querySelector("#nupOptions").style.display = "block";
      wrap.querySelector("#nupBottomBar").style.display = "flex";
    });

    wrap.querySelector("#nupDropzone").appendChild(dz);

    wrap.querySelectorAll(".nup-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll(".nup-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        selectedN = parseInt(pill.getAttribute("data-n"), 10);
      });
    });

    wrap.querySelector("#nupDownload").addEventListener("click", async () => {
      const btn = wrap.querySelector("#nupDownload");
      btn.disabled = true;
      btn.textContent = "Arranging N-Up Pages...";

      try {
        const { PDFDocument, rgb } = window.PDFLib;
        const srcDoc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        const outDoc = await PDFDocument.create();
        const pages = srcDoc.getPages();
        const embedded = await outDoc.embedPages(pages);
        function getFitDims(page, maxW, maxH) {
          const pW = page.width || (page.size ? page.size().width : 595.28);
          const pH = page.height || (page.size ? page.size().height : 841.89);
          const factor = Math.min(maxW / pW, maxH / pH);
          return { width: pW * factor, height: pH * factor };
        }

        const drawBorders = wrap.querySelector("#nupBorders").checked;

        const isPortrait = selectedN === 4;
        const sheetW = isPortrait ? 595.28 : 841.89;
        const sheetH = isPortrait ? 841.89 : 595.28;

        for (let i = 0; i < embedded.length; i += selectedN) {
          const sheet = outDoc.addPage([sheetW, sheetH]);
          const chunk = embedded.slice(i, i + selectedN);

          if (selectedN === 2) {
            const subW = (sheetW - 60) / 2;
            const subH = sheetH - 60;
            chunk.forEach((p, idx) => {
              const dims = getFitDims(p, subW, subH);
              const posX = 20 + idx * (subW + 20) + (subW - dims.width) / 2;
              const posY = 30 + (subH - dims.height) / 2;
              sheet.drawPage(p, { x: posX, y: posY, width: dims.width, height: dims.height });
              if (drawBorders) {
                sheet.drawRectangle({ x: posX, y: posY, width: dims.width, height: dims.height, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 1 });
              }
            });
          } else if (selectedN === 3) {
            const subW = (sheetW - 80) / 3;
            const subH = sheetH - 60;
            chunk.forEach((p, idx) => {
              const dims = getFitDims(p, subW, subH);
              const posX = 20 + idx * (subW + 20) + (subW - dims.width) / 2;
              const posY = 30 + (subH - dims.height) / 2;
              sheet.drawPage(p, { x: posX, y: posY, width: dims.width, height: dims.height });
              if (drawBorders) {
                sheet.drawRectangle({ x: posX, y: posY, width: dims.width, height: dims.height, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 1 });
              }
            });
          } else if (selectedN === 4) {
            const subW = (sheetW - 60) / 2;
            const subH = (sheetH - 60) / 2;
            chunk.forEach((p, idx) => {
              const col = idx % 2;
              const row = Math.floor(idx / 2);
              const dims = getFitDims(p, subW, subH);
              const posX = 20 + col * (subW + 20) + (subW - dims.width) / 2;
              const posY = sheetH - (row + 1) * (subH + 20) + (subH - dims.height) / 2;
              sheet.drawPage(p, { x: posX, y: posY, width: dims.width, height: dims.height });
              if (drawBorders) {
                sheet.drawRectangle({ x: posX, y: posY, width: dims.width, height: dims.height, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 1 });
              }
            });
          } else if (selectedN === 5) {
            const topW = (sheetW - 80) / 3;
            const rowH = (sheetH - 60) / 2;
            const botW = (sheetW - 60) / 2;
            chunk.forEach((p, idx) => {
              if (idx < 3) {
                const dims = getFitDims(p, topW, rowH);
                const posX = 20 + idx * (topW + 20) + (topW - dims.width) / 2;
                const posY = sheetH - rowH - 20 + (rowH - dims.height) / 2;
                sheet.drawPage(p, { x: posX, y: posY, width: dims.width, height: dims.height });
                if (drawBorders) sheet.drawRectangle({ x: posX, y: posY, width: dims.width, height: dims.height, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 1 });
              } else {
                const bIdx = idx - 3;
                const dims = getFitDims(p, botW, rowH);
                const posX = 20 + bIdx * (botW + 20) + (botW - dims.width) / 2;
                const posY = 20 + (rowH - dims.height) / 2;
                sheet.drawPage(p, { x: posX, y: posY, width: dims.width, height: dims.height });
                if (drawBorders) sheet.drawRectangle({ x: posX, y: posY, width: dims.width, height: dims.height, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 1 });
              }
            });
          }
        }

        const outBytes = await outDoc.save();
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), `${selectedN}-up-sheet.pdf`);
        showToast(`${selectedN}-Up PDF created and downloaded!`);
      } catch (err) {
        showToast("Error creating N-Up PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Generate N-Up PDF ⚡";
      }
    });

    wrap.querySelector("#nupReset").addEventListener("click", () => {
      pdfFile = null;
      originalBytes = null;
      wrap.querySelector("#nupOptions").style.display = "none";
      wrap.querySelector("#nupBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: ADD HEADERS & FOOTERS TO PDF
  // =============================================================

  WORKBENCH_HANDLERS["header-footer-pdf"] = function (container) {
    let pdfFile = null;
    let originalBytes = null;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Headers &amp; Footers Studio</h4>
        <div id="hfDropzone"></div>
        <div id="hfOptions" style="display:none;margin-top:14px;">
          <p id="hfFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label>Header Text (Top)</label>
              <input type="text" id="hfHeader" value="CONFIDENTIAL" placeholder="e.g. Acme Corp Document">
            </div>
            <div class="control-field">
              <label>Footer Text (Bottom) — supports {page} and {total}</label>
              <input type="text" id="hfFooter" value="Page {page} of {total}" placeholder="e.g. Page {page} of {total}">
            </div>
            <div class="control-field">
              <label>Alignment</label>
              <select id="hfAlign">
                <option value="center" selected>Center Aligned</option>
                <option value="left">Left Aligned</option>
                <option value="right">Right Aligned</option>
              </select>
            </div>
            <div class="control-field">
              <label>Font Size</label>
              <select id="hfSize">
                <option value="9">9 pt (Small / Subtle)</option>
                <option value="10" selected>10 pt (Standard)</option>
                <option value="12">12 pt (Prominent)</option>
              </select>
            </div>
            <div class="control-field">
              <label>Color</label>
              <select id="hfColor">
                <option value="gray" selected>Muted Slate Gray</option>
                <option value="black">Solid Black</option>
                <option value="orange">Brand Accent Orange</option>
                <option value="blue">Corporate Navy</option>
              </select>
            </div>
            <div class="control-field" style="display:flex;align-items:center;">
              <label style="cursor:pointer;font-size:13px;font-weight:700;">
                <input type="checkbox" id="hfExcludeCover" checked> Skip Page 1 (Cover Page)
              </label>
            </div>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="hfBottomBar">
        <button class="btn btn-secondary" id="hfReset" type="button">Select New PDF</button>
        <button class="btn btn-primary" id="hfDownload" type="button">Apply Headers &amp; Footers ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfFile = f;
      originalBytes = await f.arrayBuffer();
      const { PDFDocument } = window.PDFLib;
      const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
      wrap.querySelector("#hfFileInfo").textContent = `${f.name} — ${doc.getPageCount()} Pages`;
      wrap.querySelector("#hfOptions").style.display = "block";
      wrap.querySelector("#hfBottomBar").style.display = "flex";
    });

    wrap.querySelector("#hfDropzone").appendChild(dz);

    wrap.querySelector("#hfDownload").addEventListener("click", async () => {
      const btn = wrap.querySelector("#hfDownload");
      btn.disabled = true;
      btn.textContent = "Injecting Headers & Footers...";

      try {
        const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
        const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const total = doc.getPageCount();
        const headerTpl = wrap.querySelector("#hfHeader").value;
        const footerTpl = wrap.querySelector("#hfFooter").value;
        const align = wrap.querySelector("#hfAlign").value;
        const size = parseInt(wrap.querySelector("#hfSize").value, 10);
        const skipCover = wrap.querySelector("#hfExcludeCover").checked;
        const colVal = wrap.querySelector("#hfColor").value;

        let col = rgb(0.35, 0.35, 0.35);
        if (colVal === "black") col = rgb(0.08, 0.08, 0.08);
        if (colVal === "orange") col = rgb(0.91, 0.35, 0.05);
        if (colVal === "blue") col = rgb(0.04, 0.14, 0.35);

        const pages = doc.getPages();
        pages.forEach((p, idx) => {
          if (idx === 0 && skipCover && total > 1) return;
          const { width, height } = p.getSize();
          const pageNum = idx + 1;

          if (headerTpl) {
            const hText = headerTpl.replace(/\{page\}/g, pageNum).replace(/\{total\}/g, total);
            const hW = font.widthOfTextAtSize(hText, size);
            let hX = 36;
            if (align === "center") hX = (width - hW) / 2;
            if (align === "right") hX = width - hW - 36;
            p.drawText(hText, { x: hX, y: height - 26, size, font, color: col });
          }

          if (footerTpl) {
            const fText = footerTpl.replace(/\{page\}/g, pageNum).replace(/\{total\}/g, total);
            const fW = font.widthOfTextAtSize(fText, size);
            let fX = 36;
            if (align === "center") fX = (width - fW) / 2;
            if (align === "right") fX = width - fW - 36;
            p.drawText(fText, { x: fX, y: 22, size, font, color: col });
          }
        });

        const outBytes = await doc.save();
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "headers-footers.pdf");
        showToast("Headers and footers applied!");
      } catch (err) {
        showToast("Error adding headers & footers: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Apply Headers & Footers ⚡";
      }
    });

    wrap.querySelector("#hfReset").addEventListener("click", () => {
      pdfFile = null;
      originalBytes = null;
      wrap.querySelector("#hfOptions").style.display = "none";
      wrap.querySelector("#hfBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: ADD MARGINS & PADDING TO PDF
  // =============================================================

  WORKBENCH_HANDLERS["pdf-margin-pad"] = function (container) {
    let pdfFile = null;
    let originalBytes = null;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Add Margins &amp; Breathing Padding to PDF</h4>
        <div id="padDropzone"></div>
        <div id="padOptions" style="display:none;margin-top:14px;">
          <p id="padFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label>Margin Preset</label>
              <select id="padPreset">
                <option value="36" selected>Normal Margin (0.5 in / 36 pt)</option>
                <option value="54">Wide Margin (0.75 in / 54 pt)</option>
                <option value="72">Extra Wide Margin (1.0 in / 72 pt)</option>
                <option value="20">Slim Margin (20 pt)</option>
              </select>
            </div>
            <div class="control-field">
              <label>Background Color for Margin</label>
              <select id="padBg">
                <option value="white" selected>Clean White (#FFFFFF)</option>
                <option value="warm">Warm Porcelain (#FAF7F2)</option>
                <option value="dark">Dark Ink (#14120E)</option>
              </select>
            </div>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="padBottomBar">
        <button class="btn btn-secondary" id="padReset" type="button">Select New PDF</button>
        <button class="btn btn-primary" id="padDownload" type="button">Add Margins &amp; Download PDF ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfFile = f;
      originalBytes = await f.arrayBuffer();
      const { PDFDocument } = window.PDFLib;
      const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
      wrap.querySelector("#padFileInfo").textContent = `${f.name} — ${doc.getPageCount()} Pages`;
      wrap.querySelector("#padOptions").style.display = "block";
      wrap.querySelector("#padBottomBar").style.display = "flex";
    });

    wrap.querySelector("#padDropzone").appendChild(dz);

    wrap.querySelector("#padDownload").addEventListener("click", async () => {
      const btn = wrap.querySelector("#padDownload");
      btn.disabled = true;
      btn.textContent = "Padding Pages...";

      try {
        const { PDFDocument, rgb } = window.PDFLib;
        const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        const margin = parseInt(wrap.querySelector("#padPreset").value, 10);
        const bgVal = wrap.querySelector("#padBg").value;
        const pages = doc.getPages();

        pages.forEach((p) => {
          const { width, height } = p.getSize();
          const newW = width + margin * 2;
          const newH = height + margin * 2;
          p.setSize(newW, newH);
          p.translateContent(margin, margin);

          if (bgVal === "warm") {
            p.drawRectangle({ x: 0, y: 0, width: newW, height: newH, color: rgb(0.98, 0.968, 0.949) });
          } else if (bgVal === "dark") {
            p.drawRectangle({ x: 0, y: 0, width: newW, height: newH, color: rgb(0.08, 0.07, 0.05) });
          }
        });

        const outBytes = await doc.save();
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "margins-added.pdf");
        showToast("Margins and padding added successfully!");
      } catch (err) {
        showToast("Error adding margins: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Add Margins & Download PDF ⚡";
      }
    });

    wrap.querySelector("#padReset").addEventListener("click", () => {
      pdfFile = null;
      originalBytes = null;
      wrap.querySelector("#padOptions").style.display = "none";
      wrap.querySelector("#padBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: EXTRACT EMBEDDED IMAGES FROM PDF
  // =============================================================

  WORKBENCH_HANDLERS["extract-pdf-images"] = function (container) {
    let pdfFile = null;
    let extractedImages = [];

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Extract Embedded Images from PDF</h4>
        <div id="extDropzone"></div>
        <div id="extResults" style="display:none;margin-top:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <p id="extInfo" style="font-size:13px;color:var(--orange);font-weight:700;"></p>
            <button class="btn btn-primary" id="extZipBtn" type="button" style="font-size:12px;padding:6px 14px;">Download All as ZIP (0) ⚡</button>
          </div>
          <div class="extract-gallery" id="extGallery"></div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="extBottomBar">
        <button class="btn btn-secondary" id="extReset" type="button">Select New PDF</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfFile = f;
      extractedImages = [];
      const gallery = wrap.querySelector("#extGallery");
      gallery.innerHTML = "<p style='color:var(--muted);'>Scanning and extracting high-resolution images...</p>";
      wrap.querySelector("#extResults").style.display = "block";
      wrap.querySelector("#extBottomBar").style.display = "flex";

      try {
        const buf = await f.arrayBuffer();
        const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
        const totalPages = pdf.numPages;

        for (let p = 1; p <= totalPages; p++) {
          const page = await pdf.getPage(p);
          const vp = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement("canvas");
          canvas.width = vp.width;
          canvas.height = vp.height;
          const ctx = canvas.getContext("2d");
          await page.render({ canvasContext: ctx, viewport: vp }).promise;

          const dataUrl = canvas.toDataURL("image/png");
          extractedImages.push({
            dataUrl,
            width: Math.round(vp.width),
            height: Math.round(vp.height),
            pageNum: p
          });
        }

        wrap.querySelector("#extInfo").textContent = `Found ${extractedImages.length} High-Res Page Images across ${totalPages} pages`;
        wrap.querySelector("#extZipBtn").textContent = `Download All (${extractedImages.length}) as ZIP ⚡`;
        renderGallery();
      } catch (err) {
        gallery.innerHTML = `<p style="color:#D32F2F;">Extraction error: ${err.message}</p>`;
      }
    });

    wrap.querySelector("#extDropzone").appendChild(dz);

    function renderGallery() {
      const gallery = wrap.querySelector("#extGallery");
      gallery.innerHTML = "";
      extractedImages.forEach((img) => {
        const card = document.createElement("div");
        card.className = "extract-card";
        card.innerHTML = `
          <img src="${img.dataUrl}" alt="Page ${img.pageNum}">
          <span class="extract-meta">Page ${img.pageNum} · ${img.width}×${img.height}px</span>
          <button class="btn btn-secondary" type="button">Download PNG</button>
        `;
        card.querySelector("button").addEventListener("click", () => {
          fetch(img.dataUrl)
            .then((r) => r.blob())
            .then((blob) => {
              triggerDownload(blob, `page-${img.pageNum}-image.png`);
              showToast(`Downloaded Page ${img.pageNum} image!`);
            });
        });
        gallery.appendChild(card);
      });
    }

    wrap.querySelector("#extZipBtn").addEventListener("click", async () => {
      if (extractedImages.length === 0 || !window.JSZip) return;
      const btn = wrap.querySelector("#extZipBtn");
      btn.disabled = true;
      btn.textContent = "Compressing ZIP...";

      try {
        const zip = new window.JSZip();
        for (let i = 0; i < extractedImages.length; i++) {
          const item = extractedImages[i];
          const base64Data = item.dataUrl.split(",")[1];
          zip.file(`image-page-${item.pageNum}.png`, base64Data, { base64: true });
        }
        const content = await zip.generateAsync({ type: "blob" });
        triggerDownload(content, "extracted-pdf-images.zip");
        showToast("ZIP bundle downloaded!");
      } catch (err) {
        showToast("ZIP error: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = `Download All (${extractedImages.length}) as ZIP ⚡`;
      }
    });

    wrap.querySelector("#extReset").addEventListener("click", () => {
      pdfFile = null;
      extractedImages = [];
      wrap.querySelector("#extResults").style.display = "none";
      wrap.querySelector("#extBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: IMAGE FILTERS & ADJUSTMENTS
  // =============================================================

  WORKBENCH_HANDLERS["image-filters"] = function (container) {
    let sourceImage = null;
    let previewProxy = null;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Pro Image Filters &amp; Studio Adjustments</h4>
        <div id="fltDropzone"></div>
        <div id="fltOptions" style="display:none;margin-top:14px;">
          <p id="fltFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:8px;"></p>
          <span style="font-size:12px;font-weight:700;color:var(--muted);display:block;margin-bottom:6px;">Instant Look Presets:</span>
          <div class="filter-preset-pills" id="fltPresets">
            <button type="button" class="filter-preset-pill active" data-preset="reset">🔄 Default / Reset</button>
            <button type="button" class="filter-preset-pill" data-preset="vivid">🌟 Vivid Pop</button>
            <button type="button" class="filter-preset-pill" data-preset="vintage">☕ Warm Vintage</button>
            <button type="button" class="filter-preset-pill" data-preset="teal">🎬 Cinema Teal &amp; Orange</button>
            <button type="button" class="filter-preset-pill" data-preset="bw">🖤 Dramatic B&amp;W</button>
            <button type="button" class="filter-preset-pill" data-preset="pastel">🌸 Pastel Bloom</button>
            <button type="button" class="filter-preset-pill" data-preset="arctic">🧊 Cool Arctic</button>
            <button type="button" class="filter-preset-pill" data-preset="matte">📷 Matte 90s Film</button>
          </div>

          <div class="filter-sliders-grid" style="margin-top:16px;">
            <div class="control-field">
              <label>Brightness: <span id="valBright" class="label-val">100%</span></label>
              <input type="range" id="slBright" min="20" max="200" value="100">
            </div>
            <div class="control-field">
              <label>Contrast: <span id="valContrast" class="label-val">100%</span></label>
              <input type="range" id="slContrast" min="30" max="200" value="100">
            </div>
            <div class="control-field">
              <label>Saturation: <span id="valSat" class="label-val">100%</span></label>
              <input type="range" id="slSat" min="0" max="250" value="100">
            </div>
            <div class="control-field">
              <label>Sepia / Warmth: <span id="valSepia" class="label-val">0%</span></label>
              <input type="range" id="slSepia" min="0" max="100" value="0">
            </div>
            <div class="control-field">
              <label>Hue Shift: <span id="valHue" class="label-val">0°</span></label>
              <input type="range" id="slHue" min="0" max="360" value="0">
            </div>
            <div class="control-field">
              <label>Soft Blur: <span id="valBlur" class="label-val">0px</span></label>
              <input type="range" id="slBlur" min="0" max="15" value="0">
            </div>
            <div class="control-field">
              <label>Invert: <span id="valInvert" class="label-val">0%</span></label>
              <input type="range" id="slInvert" min="0" max="100" value="0">
            </div>
          </div>

          <div class="crop-preview-wrap" style="margin-top:16px;">
            <canvas id="fltCanvas"></canvas>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="fltBottomBar">
        <button class="btn btn-secondary" id="fltResetBtn" type="button">Select New Image</button>
        <button class="btn btn-primary" id="fltDownloadBtn" type="button">Download Filtered Image (PNG) ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone("image/*", false, (files) => {
      const f = files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          previewProxy = createPreviewProxy(img);
          wrap.querySelector("#fltFileInfo").textContent = `${f.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
          wrap.querySelector("#fltOptions").style.display = "block";
          wrap.querySelector("#fltBottomBar").style.display = "flex";
          syncFilterLabels();
          previewScheduler.flush();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(f);
    });

    wrap.querySelector("#fltDropzone").appendChild(dz);

    const sliders = ["Bright", "Contrast", "Sat", "Sepia", "Hue", "Blur", "Invert"];

    function syncFilterLabels() {
      wrap.querySelector("#valBright").textContent = wrap.querySelector("#slBright").value + "%";
      wrap.querySelector("#valContrast").textContent = wrap.querySelector("#slContrast").value + "%";
      wrap.querySelector("#valSat").textContent = wrap.querySelector("#slSat").value + "%";
      wrap.querySelector("#valSepia").textContent = wrap.querySelector("#slSepia").value + "%";
      wrap.querySelector("#valHue").textContent = wrap.querySelector("#slHue").value + "°";
      wrap.querySelector("#valBlur").textContent = wrap.querySelector("#slBlur").value + "px";
      wrap.querySelector("#valInvert").textContent = wrap.querySelector("#slInvert").value + "%";
    }

    function apply(targetCanvas, imgSource, scale = 1) {
      if (!imgSource) return;
      const b = wrap.querySelector("#slBright").value;
      const c = wrap.querySelector("#slContrast").value;
      const s = wrap.querySelector("#slSat").value;
      const sep = wrap.querySelector("#slSepia").value;
      const h = wrap.querySelector("#slHue").value;
      const bl = parseFloat(wrap.querySelector("#slBlur").value) * scale;
      const inv = wrap.querySelector("#slInvert").value;

      const outW = imgSource.naturalWidth || imgSource.width;
      const outH = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, outW, outH);
      const ctx = targetCanvas.getContext("2d");

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.filter = "none";
      ctx.clearRect(0, 0, outW, outH);
      ctx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%) sepia(${sep}%) hue-rotate(${h}deg) blur(${bl}px) invert(${inv}%)`;
      ctx.drawImage(imgSource, 0, 0, outW, outH);
      ctx.filter = "none";
    }

    const previewScheduler = createPreviewScheduler(() => {
      if (!sourceImage || !previewProxy) return;
      const canvas = wrap.querySelector("#fltCanvas");
      apply(canvas, previewProxy.source, previewProxy.scale);
    });

    sliders.forEach((id) => {
      wrap.querySelector("#sl" + id).addEventListener("input", () => {
        wrap.querySelectorAll(".filter-preset-pill").forEach((p) => p.classList.remove("active"));
        syncFilterLabels();
        previewScheduler.schedule();
      });
    });

    wrap.querySelectorAll(".filter-preset-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll(".filter-preset-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        const preset = pill.getAttribute("data-preset");

        if (preset === "reset") {
          wrap.querySelector("#slBright").value = 100;
          wrap.querySelector("#slContrast").value = 100;
          wrap.querySelector("#slSat").value = 100;
          wrap.querySelector("#slSepia").value = 0;
          wrap.querySelector("#slHue").value = 0;
          wrap.querySelector("#slBlur").value = 0;
          wrap.querySelector("#slInvert").value = 0;
        } else if (preset === "vivid") {
          wrap.querySelector("#slBright").value = 110;
          wrap.querySelector("#slContrast").value = 125;
          wrap.querySelector("#slSat").value = 150;
          wrap.querySelector("#slSepia").value = 0;
        } else if (preset === "vintage") {
          wrap.querySelector("#slBright").value = 95;
          wrap.querySelector("#slContrast").value = 110;
          wrap.querySelector("#slSat").value = 80;
          wrap.querySelector("#slSepia").value = 40;
        } else if (preset === "teal") {
          wrap.querySelector("#slBright").value = 105;
          wrap.querySelector("#slContrast").value = 135;
          wrap.querySelector("#slSat").value = 130;
          wrap.querySelector("#slHue").value = 25;
        } else if (preset === "bw") {
          wrap.querySelector("#slBright").value = 105;
          wrap.querySelector("#slContrast").value = 140;
          wrap.querySelector("#slSat").value = 0;
          wrap.querySelector("#slSepia").value = 0;
        } else if (preset === "pastel") {
          wrap.querySelector("#slBright").value = 120;
          wrap.querySelector("#slContrast").value = 85;
          wrap.querySelector("#slSat").value = 120;
          wrap.querySelector("#slSepia").value = 10;
        } else if (preset === "arctic") {
          wrap.querySelector("#slBright").value = 105;
          wrap.querySelector("#slContrast").value = 115;
          wrap.querySelector("#slSat").value = 90;
          wrap.querySelector("#slHue").value = 190;
        } else if (preset === "matte") {
          wrap.querySelector("#slBright").value = 100;
          wrap.querySelector("#slContrast").value = 90;
          wrap.querySelector("#slSat").value = 90;
          wrap.querySelector("#slSepia").value = 15;
        }
        syncFilterLabels();
        previewScheduler.schedule();
      });
    });

    wrap.querySelector("#fltDownloadBtn").addEventListener("click", () => {
      exportFullResCanvas(apply, sourceImage, "filtered-image.png", "Filtered image downloaded!");
    });

    wrap.querySelector("#fltResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      wrap.querySelector("#fltOptions").style.display = "none";
      wrap.querySelector("#fltBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: ADD TEXT, MEME & CAPTIONS
  // =============================================================

  WORKBENCH_HANDLERS["text-caption-image"] = function (container) {
    let sourceImage = null;
    let previewProxy = null;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Add Text, Meme &amp; Captions</h4>
        <div id="memeDropzone"></div>
        <div id="memeOptions" style="display:none;margin-top:14px;">
          <p id="memeFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label>Top Text (Meme Header)</label>
              <input type="text" id="memeTop" placeholder="TOP TEXT HERE">
            </div>
            <div class="control-field">
              <label>Bottom Text (Meme Footer)</label>
              <input type="text" id="memeBottom" placeholder="BOTTOM TEXT HERE">
            </div>
            <div class="control-field">
              <label>Font Family</label>
              <select id="memeFont">
                <option value="Impact" selected>Impact (Classic Meme)</option>
                <option value="sans-serif">Bold Sans-Serif</option>
                <option value="Georgia, serif">Classic Serif</option>
                <option value="Comic Sans MS, cursive">Casual</option>
              </select>
            </div>
            <div class="control-field">
              <label>Font Size: <span id="valMemeSize" class="label-val">48px</span></label>
              <input type="range" id="memeSize" min="20" max="96" value="48">
            </div>
            <div class="control-field">
              <label>Text Color</label>
              <input type="color" id="memeColor" value="#FFFFFF" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
            </div>
            <div class="control-field">
              <label>Outline Color</label>
              <input type="color" id="memeStrokeColor" value="#000000" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
            </div>
          </div>
          <div class="crop-preview-wrap" style="margin-top:16px;">
            <canvas id="memeCanvas"></canvas>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="memeBottomBar">
        <button class="btn btn-secondary" id="memeResetBtn" type="button">Select New Image</button>
        <button class="btn btn-primary" id="memeDownloadBtn" type="button">Download Captioned Meme (PNG) ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone("image/*", false, (files) => {
      const f = files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          previewProxy = createPreviewProxy(img);
          wrap.querySelector("#memeFileInfo").textContent = `${f.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
          wrap.querySelector("#memeOptions").style.display = "block";
          wrap.querySelector("#memeBottomBar").style.display = "flex";
          syncMemeLabels();
          previewScheduler.flush();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(f);
    });

    wrap.querySelector("#memeDropzone").appendChild(dz);

    function syncMemeLabels() {
      const size = parseInt(wrap.querySelector("#memeSize").value, 10);
      wrap.querySelector("#valMemeSize").textContent = size + "px";
    }

    function renderMeme(targetCanvas, imgSource, scale = 1) {
      if (!imgSource) return;
      const outW = imgSource.naturalWidth || imgSource.width;
      const outH = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, outW, outH);
      const ctx = targetCanvas.getContext("2d");

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(imgSource, 0, 0, outW, outH);

      const topText = (wrap.querySelector("#memeTop").value || "").toUpperCase();
      const bottomText = (wrap.querySelector("#memeBottom").value || "").toUpperCase();
      const font = wrap.querySelector("#memeFont").value;
      const rawSize = parseInt(wrap.querySelector("#memeSize").value, 10);
      const size = rawSize * scale;
      const color = wrap.querySelector("#memeColor").value;
      const strokeColor = wrap.querySelector("#memeStrokeColor").value;

      ctx.font = `900 ${size}px ${font}`;
      ctx.textAlign = "center";
      ctx.fillStyle = color;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(3, Math.round(rawSize / 8)) * scale;
      ctx.lineJoin = "round";

      if (topText) {
        const topY = size + 20 * scale;
        ctx.strokeText(topText, outW / 2, topY);
        ctx.fillText(topText, outW / 2, topY);
      }

      if (bottomText) {
        const bottomY = outH - 30 * scale;
        ctx.strokeText(bottomText, outW / 2, bottomY);
        ctx.fillText(bottomText, outW / 2, bottomY);
      }
    }

    const previewScheduler = createPreviewScheduler(() => {
      if (!sourceImage || !previewProxy) return;
      const canvas = wrap.querySelector("#memeCanvas");
      renderMeme(canvas, previewProxy.source, previewProxy.scale);
    });

    ["#memeTop", "#memeBottom", "#memeFont", "#memeSize", "#memeColor", "#memeStrokeColor"].forEach((sel) => {
      wrap.querySelector(sel).addEventListener("input", () => {
        syncMemeLabels();
        previewScheduler.schedule();
      });
    });

    wrap.querySelector("#memeDownloadBtn").addEventListener("click", () => {
      exportFullResCanvas(renderMeme, sourceImage, "captioned-meme.png", "Meme downloaded!");
    });

    wrap.querySelector("#memeResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      wrap.querySelector("#memeOptions").style.display = "none";
      wrap.querySelector("#memeBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: PHOTO COLLAGE & GRID MAKER
  // =============================================================


  // =============================================================
  // TOOL: PHOTO COLLAGE & GRID MAKER (FIXED MULTI-BATCH & SLOTS)
  // =============================================================
  WORKBENCH_HANDLERS["collage-grid-maker"] = function (container) {
    let images = [];
    let selectedLayout = "2-side";

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Photo Collage &amp; Grid Maker</h4>
        <div id="colDropzone"></div>
        <div id="colOptions" style="display:none;margin-top:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <p id="colCountInfo" style="font-size:13px;color:var(--orange);font-weight:700;"></p>
            <span style="font-size:12px;color:var(--muted);">Select layout below or reorder photos</span>
          </div>

          <!-- Thumbnail Strip with Slot Reorder / Delete Controls -->
          <div style="margin-bottom:12px;">
            <label style="font-size:11px;font-weight:800;color:var(--muted);text-transform:uppercase;">Photo Slots (Reorder / Remove):</label>
            <div class="collage-strip" id="colThumbStrip"></div>
          </div>

          <div class="nup-grid-selector" id="colLayoutSelector">
            <div class="nup-pill active" data-lay="2-side">2 Photos<br><span style="font-size:11px;font-weight:500;">Side-by-side</span></div>
            <div class="nup-pill" data-lay="2-stack">2 Photos<br><span style="font-size:11px;font-weight:500;">Vertical Stack</span></div>
            <div class="nup-pill" data-lay="3-col">3 Photos<br><span style="font-size:11px;font-weight:500;">1 Big + 2 Small</span></div>
            <div class="nup-pill" data-lay="4-grid">4 Photos<br><span style="font-size:11px;font-weight:500;">2 × 2 Grid</span></div>
            <div class="nup-pill" data-lay="6-grid">6 Photos<br><span style="font-size:11px;font-weight:500;">2 × 3 Grid</span></div>
            <div class="nup-pill" data-lay="9-grid">9 Photos<br><span style="font-size:11px;font-weight:500;">3 × 3 Moodboard</span></div>
          </div>

          <div class="control-grid" style="margin-top:14px;">
            <div class="control-field">
              <label>Spacing Gap: <span id="valColGap" class="label-val">12px</span></label>
              <input type="range" id="colGap" min="0" max="32" value="12">
            </div>
            <div class="control-field">
              <label>Corner Rounding: <span id="valColRad" class="label-val">12px</span></label>
              <input type="range" id="colRad" min="0" max="32" value="12">
            </div>
            <div class="control-field">
              <label>Background Color</label>
              <input type="color" id="colBg" value="#FAF7F2" style="height:38px;padding:2px;width:100%;border-radius:10px;border:1px solid var(--line-strong);background:var(--surface-warm);">
            </div>
          </div>

          <div class="crop-preview-wrap" style="margin-top:16px;">
            <canvas id="colCanvas"></canvas>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="colBottomBar">
        <button class="btn btn-secondary" id="colResetBtn" type="button">Clear All Photos</button>
        <button class="btn btn-primary" id="colDownloadBtn" type="button">Download Collage (PNG) ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    // Multi-batch appending without wiping existing photos
    const dz = createDropzone("image/*", true, (files) => {
      const valid = files.filter((f) => f.type.startsWith("image/"));
      if (valid.length === 0) return;
      const newImages = [];
      let loaded = 0;
      valid.forEach((f) => {
        const reader = new FileReader();
        reader.onload = (e) => {
          const img = new Image();
          img.onload = () => {
            newImages.push(img);
            loaded++;
            if (loaded === valid.length) {
              images = images.concat(newImages);
              updateCollageUI();
            }
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(f);
      });
    });

    wrap.querySelector("#colDropzone").appendChild(dz);

    function renderThumbnailStrip() {
      const strip = wrap.querySelector("#colThumbStrip");
      if (!strip) return;
      strip.innerHTML = "";
      images.forEach((img, index) => {
        const item = document.createElement("div");
        item.className = "col-thumb-item";
        item.innerHTML = `
          <img src="${img.src}" alt="Photo ${index + 1}">
          <div class="col-thumb-ctrls">
            <button class="col-thumb-btn move-left" title="Move Left" ${index === 0 ? "disabled" : ""}>◀</button>
            <button class="col-thumb-btn move-right" title="Move Right" ${index === images.length - 1 ? "disabled" : ""}>▶</button>
            <button class="col-thumb-btn delete" title="Remove">✕</button>
          </div>
        `;

        item.querySelector(".move-left").addEventListener("click", () => {
          if (index > 0) {
            const tmp = images[index];
            images[index] = images[index - 1];
            images[index - 1] = tmp;
            updateCollageUI();
          }
        });

        item.querySelector(".move-right").addEventListener("click", () => {
          if (index < images.length - 1) {
            const tmp = images[index];
            images[index] = images[index + 1];
            images[index + 1] = tmp;
            updateCollageUI();
          }
        });

        item.querySelector(".delete").addEventListener("click", () => {
          images.splice(index, 1);
          updateCollageUI();
        });

        strip.appendChild(item);
      });
    }

    function updateCollageUI() {
      if (images.length === 0) {
        wrap.querySelector("#colOptions").style.display = "none";
        wrap.querySelector("#colBottomBar").style.display = "none";
        return;
      }
      wrap.querySelector("#colCountInfo").textContent = `${images.length} Photos Loaded`;
      wrap.querySelector("#colOptions").style.display = "block";
      wrap.querySelector("#colBottomBar").style.display = "flex";
      renderThumbnailStrip();
      renderCollage();
    }

    wrap.querySelectorAll(".nup-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll(".nup-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        selectedLayout = pill.getAttribute("data-lay");
        renderCollage();
      });
    });

    function drawRoundedImage(ctx, img, x, y, w, h, radius) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.lineTo(x + w - radius, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
      ctx.lineTo(x + w, y + h - radius);
      ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
      ctx.lineTo(x + radius, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
      ctx.lineTo(x, y + radius);
      ctx.quadraticCurveTo(x, y, x + radius, y);
      ctx.closePath();
      ctx.clip();

      const imgAspect = img.naturalWidth / img.naturalHeight;
      const cellAspect = w / h;
      let sx, sy, sw, sh;
      if (imgAspect > cellAspect) {
        sh = img.naturalHeight;
        sw = sh * cellAspect;
        sy = 0;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sw = img.naturalWidth;
        sh = sw / cellAspect;
        sx = 0;
        sy = (img.naturalHeight - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
      ctx.restore();
    }

    function renderCollage() {
      if (images.length === 0) return;
      const canvas = wrap.querySelector("#colCanvas");
      const gap = parseInt(wrap.querySelector("#colGap").value, 10);
      const rad = parseInt(wrap.querySelector("#colRad").value, 10);
      const bg = wrap.querySelector("#colBg").value;

      wrap.querySelector("#valColGap").textContent = gap + "px";
      wrap.querySelector("#valColRad").textContent = rad + "px";

      const totalW = 1200;
      const totalH = 1200;
      canvas.width = totalW;
      canvas.height = totalH;
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, totalW, totalH);

      const n = images.length;

      if (selectedLayout === "2-side" || (n === 2 && selectedLayout === "default")) {
        const subW = (totalW - gap * 3) / 2;
        const subH = totalH - gap * 2;
        drawRoundedImage(ctx, images[0], gap, gap, subW, subH, rad);
        if (images[1]) drawRoundedImage(ctx, images[1], gap * 2 + subW, gap, subW, subH, rad);
      } else if (selectedLayout === "2-stack") {
        const subW = totalW - gap * 2;
        const subH = (totalH - gap * 3) / 2;
        drawRoundedImage(ctx, images[0], gap, gap, subW, subH, rad);
        if (images[1]) drawRoundedImage(ctx, images[1], gap, gap * 2 + subH, subW, subH, rad);
      } else if (selectedLayout === "3-col") {
        const leftW = (totalW - gap * 3) * 0.6;
        const rightW = (totalW - gap * 3) * 0.4;
        const subH = (totalH - gap * 3) / 2;
        drawRoundedImage(ctx, images[0], gap, gap, leftW, totalH - gap * 2, rad);
        if (images[1]) drawRoundedImage(ctx, images[1], gap * 2 + leftW, gap, rightW, subH, rad);
        if (images[2]) drawRoundedImage(ctx, images[2], gap * 2 + leftW, gap * 2 + subH, rightW, subH, rad);
      } else if (selectedLayout === "4-grid") {
        const subW = (totalW - gap * 3) / 2;
        const subH = (totalH - gap * 3) / 2;
        for (let i = 0; i < Math.min(4, n); i++) {
          const col = i % 2;
          const row = Math.floor(i / 2);
          drawRoundedImage(ctx, images[i], gap + col * (subW + gap), gap + row * (subH + gap), subW, subH, rad);
        }
      } else if (selectedLayout === "6-grid") {
        const subW = (totalW - gap * 4) / 3;
        const subH = (totalH - gap * 3) / 2;
        for (let i = 0; i < Math.min(6, n); i++) {
          const col = i % 3;
          const row = Math.floor(i / 3);
          drawRoundedImage(ctx, images[i], gap + col * (subW + gap), gap + row * (subH + gap), subW, subH, rad);
        }
      } else if (selectedLayout === "9-grid") {
        const subW = (totalW - gap * 4) / 3;
        const subH = (totalH - gap * 4) / 3;
        for (let i = 0; i < Math.min(9, n); i++) {
          const col = i % 3;
          const row = Math.floor(i / 3);
          drawRoundedImage(ctx, images[i], gap + col * (subW + gap), gap + row * (subH + gap), subW, subH, rad);
        }
      }
    }

    ["#colGap", "#colRad", "#colBg"].forEach((sel) => {
      wrap.querySelector(sel).addEventListener("input", renderCollage);
    });

    wrap.querySelector("#colDownloadBtn").addEventListener("click", () => {
      const canvas = wrap.querySelector("#colCanvas");
      canvas.toBlob((blob) => {
        triggerDownload(blob, "photo-collage.png");
        showToast("Photo collage downloaded!");
      });
    });

    wrap.querySelector("#colResetBtn").addEventListener("click", () => {
      images = [];
      updateCollageUI();
    });
  };


  WORKBENCH_HANDLERS["black-and-white-image"] = function (container) {
    let sourceImage = null;
    let previewProxy = null;
    let activeMode = "noir";

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>B&amp;W, Vintage Sepia &amp; Duotone Studio</h4>
        <div id="bwDropzone"></div>
        <div id="bwOptions" style="display:none;margin-top:14px;">
          <p id="bwFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:8px;"></p>
          <div class="filter-preset-pills" id="bwModes">
            <button type="button" class="filter-preset-pill active" data-mode="noir">🖤 Monochrome Noir</button>
            <button type="button" class="filter-preset-pill" data-mode="sepia">☕ 1890s Vintage Sepia</button>
            <button type="button" class="filter-preset-pill" data-mode="duotone">🎨 Spotify Duotone</button>
            <button type="button" class="filter-preset-pill" data-mode="cyan">🔵 Cyanotype Blue</button>
          </div>

          <div class="control-grid" style="margin-top:14px;">
            <div class="control-field" id="duoColor1Field">
              <label>Shadow Tint Color</label>
              <input type="color" id="duoDark" value="#0F172A" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
            </div>
            <div class="control-field" id="duoColor2Field">
              <label>Highlight Tint Color</label>
              <input type="color" id="duoLight" value="#E8590C" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
            </div>
            <div class="control-field">
              <label>Contrast Boost: <span id="valBwContrast" class="label-val">125%</span></label>
              <input type="range" id="bwContrast" min="50" max="200" value="125">
            </div>
            <div class="control-field">
              <label>Silver Halide Grain: <span id="valBwGrain" class="label-val">20%</span></label>
              <input type="range" id="bwGrain" min="0" max="80" value="20">
            </div>
          </div>

          <div class="crop-preview-wrap" style="margin-top:16px;">
            <canvas id="bwCanvas"></canvas>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="bwBottomBar">
        <button class="btn btn-secondary" id="bwResetBtn" type="button">Select New Image</button>
        <button class="btn btn-primary" id="bwDownloadBtn" type="button">Download B&amp;W Masterpiece (PNG) ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone("image/*", false, (files) => {
      const f = files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          previewProxy = createPreviewProxy(img);
          wrap.querySelector("#bwFileInfo").textContent = `${f.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
          wrap.querySelector("#bwOptions").style.display = "block";
          wrap.querySelector("#bwBottomBar").style.display = "flex";
          syncBwLabels();
          previewScheduler.flush();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(f);
    });

    wrap.querySelector("#bwDropzone").appendChild(dz);

    function hexToRgb(hex) {
      const c = parseInt(hex.replace("#", ""), 16);
      return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
    }

    function syncBwLabels() {
      const contrast = parseInt(wrap.querySelector("#bwContrast").value, 10);
      const grain = parseInt(wrap.querySelector("#bwGrain").value, 10);
      wrap.querySelector("#valBwContrast").textContent = contrast + "%";
      wrap.querySelector("#valBwGrain").textContent = grain + "%";
    }

    function renderBw(targetCanvas, imgSource, scale = 1) {
      if (!imgSource) return;
      const outW = imgSource.naturalWidth || imgSource.width;
      const outH = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, outW, outH);
      const ctx = targetCanvas.getContext("2d", { willReadFrequently: true });

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(imgSource, 0, 0, outW, outH);

      const contrast = parseInt(wrap.querySelector("#bwContrast").value, 10) / 100;
      const grain = parseInt(wrap.querySelector("#bwGrain").value, 10);

      const imgData = ctx.getImageData(0, 0, outW, outH);
      const d = imgData.data;

      const darkCol = hexToRgb(wrap.querySelector("#duoDark").value);
      const lightCol = hexToRgb(wrap.querySelector("#duoLight").value);

      for (let i = 0; i < d.length; i += 4) {
        let gray = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        gray = ((gray / 255 - 0.5) * contrast + 0.5) * 255;
        gray = Math.max(0, Math.min(255, gray));

        if (grain > 0) {
          const noise = (Math.random() - 0.5) * grain * 1.5;
          gray = Math.max(0, Math.min(255, gray + noise));
        }

        const t = gray / 255;

        if (activeMode === "noir") {
          d[i] = gray;
          d[i + 1] = gray;
          d[i + 2] = gray;
        } else if (activeMode === "sepia") {
          d[i] = Math.min(255, gray * 1.05 + 25);
          d[i + 1] = Math.min(255, gray * 0.88 + 12);
          d[i + 2] = Math.max(0, gray * 0.70 - 8);
        } else if (activeMode === "duotone") {
          d[i] = darkCol[0] + t * (lightCol[0] - darkCol[0]);
          d[i + 1] = darkCol[1] + t * (lightCol[1] - darkCol[1]);
          d[i + 2] = darkCol[2] + t * (lightCol[2] - darkCol[2]);
        } else if (activeMode === "cyan") {
          d[i] = t * 15;
          d[i + 1] = t * 140 + 20;
          d[i + 2] = t * 220 + 35;
        }
      }

      ctx.putImageData(imgData, 0, 0);
    }

    const previewScheduler = createPreviewScheduler(() => {
      if (!sourceImage || !previewProxy) return;
      const canvas = wrap.querySelector("#bwCanvas");
      renderBw(canvas, previewProxy.source, previewProxy.scale);
    });

    wrap.querySelectorAll(".filter-preset-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll(".filter-preset-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        activeMode = pill.getAttribute("data-mode");

        if (activeMode === "noir") {
          wrap.querySelector("#duoDark").value = "#000000";
          wrap.querySelector("#duoLight").value = "#FFFFFF";
        } else if (activeMode === "sepia") {
          wrap.querySelector("#duoDark").value = "#2B1705";
          wrap.querySelector("#duoLight").value = "#F8DEAF";
        } else if (activeMode === "duotone") {
          wrap.querySelector("#duoDark").value = "#0F172A";
          wrap.querySelector("#duoLight").value = "#E8590C";
        } else if (activeMode === "cyan") {
          wrap.querySelector("#duoDark").value = "#031E38";
          wrap.querySelector("#duoLight").value = "#89D2F0";
        }
        previewScheduler.schedule();
      });
    });

    ["#bwContrast", "#bwGrain", "#duoDark", "#duoLight"].forEach((sel) => {
      wrap.querySelector(sel).addEventListener("input", () => {
        syncBwLabels();
        previewScheduler.schedule();
      });
    });

    wrap.querySelector("#bwDownloadBtn").addEventListener("click", () => {
      exportFullResCanvas(renderBw, sourceImage, "bw-duotone-masterpiece.png", "Image downloaded!");
    });

    wrap.querySelector("#bwResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      wrap.querySelector("#bwOptions").style.display = "none";
      wrap.querySelector("#bwBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: FILM GRAIN & ANALOG TEXTURE STUDIO
  // =============================================================

  WORKBENCH_HANDLERS["noise-grain-image"] = function (container) {
    let sourceImage = null;
    let previewProxy = null;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Film Grain &amp; Analog Texture Studio</h4>
        <div id="grainDropzone"></div>
        <div id="grainOptions" style="display:none;margin-top:14px;">
          <p id="grainFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:8px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label>Film Stock Emulation</label>
              <select id="grainType">
                <option value="35mm" selected>Kodak Portra 35mm (Fine Grain)</option>
                <option value="16mm">Cinematic 16mm (Medium Grain)</option>
                <option value="8mm">Super 8 Vintage (Coarse / Gritty)</option>
                <option value="linen">Linen Paper Texture</option>
              </select>
            </div>
            <div class="control-field">
              <label>Grain Amount: <span id="valGrainAmount" class="label-val">35%</span></label>
              <input type="range" id="grainAmount" min="5" max="100" value="35">
            </div>
            <div class="control-field" style="display:flex;align-items:center;">
              <label style="cursor:pointer;font-size:13px;font-weight:700;">
                <input type="checkbox" id="grainColor"> Color Noise (Chroma Grain)
              </label>
            </div>
          </div>

          <div class="crop-preview-wrap" style="margin-top:16px;">
            <canvas id="grainCanvas"></canvas>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="grainBottomBar">
        <button class="btn btn-secondary" id="grainResetBtn" type="button">Select New Image</button>
        <button class="btn btn-primary" id="grainDownloadBtn" type="button">Download Film Grain Photo (PNG) ⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone("image/*", false, (files) => {
      const f = files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          previewProxy = createPreviewProxy(img);
          wrap.querySelector("#grainFileInfo").textContent = `${f.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
          wrap.querySelector("#grainOptions").style.display = "block";
          wrap.querySelector("#grainBottomBar").style.display = "flex";
          syncGrainLabels();
          previewScheduler.flush();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(f);
    });

    wrap.querySelector("#grainDropzone").appendChild(dz);

    function syncGrainLabels() {
      const amount = parseInt(wrap.querySelector("#grainAmount").value, 10);
      wrap.querySelector("#valGrainAmount").textContent = amount + "%";
    }

    function renderGrain(targetCanvas, imgSource, scale = 1) {
      if (!imgSource) return;
      const outW = imgSource.naturalWidth || imgSource.width;
      const outH = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, outW, outH);
      const ctx = targetCanvas.getContext("2d", { willReadFrequently: true });

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(imgSource, 0, 0, outW, outH);

      const amount = parseInt(wrap.querySelector("#grainAmount").value, 10);
      const type = wrap.querySelector("#grainType").value;
      const colorNoise = wrap.querySelector("#grainColor").checked;

      const imgData = ctx.getImageData(0, 0, outW, outH);
      const d = imgData.data;
      const scaleFactor = amount * (type === "8mm" ? 1.6 : type === "16mm" ? 1.2 : 0.85);

      for (let i = 0; i < d.length; i += 4) {
        const lum = (d[i] + d[i + 1] + d[i + 2]) / 765;
        const midtoneWeight = Math.sin(lum * Math.PI);
        const factor = scaleFactor * (0.4 + midtoneWeight * 0.6);

        if (colorNoise) {
          d[i] = Math.max(0, Math.min(255, d[i] + (Math.random() - 0.5) * factor));
          d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + (Math.random() - 0.5) * factor));
          d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + (Math.random() - 0.5) * factor));
        } else {
          const noise = (Math.random() - 0.5) * factor;
          d[i] = Math.max(0, Math.min(255, d[i] + noise));
          d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + noise));
          d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + noise));
        }
      }

      ctx.putImageData(imgData, 0, 0);
    }

    const previewScheduler = createPreviewScheduler(() => {
      if (!sourceImage || !previewProxy) return;
      const canvas = wrap.querySelector("#grainCanvas");
      renderGrain(canvas, previewProxy.source, previewProxy.scale);
    });

    ["#grainType", "#grainAmount", "#grainColor"].forEach((sel) => {
      wrap.querySelector(sel).addEventListener("input", () => {
        syncGrainLabels();
        previewScheduler.schedule();
      });
    });

    wrap.querySelector("#grainDownloadBtn").addEventListener("click", () => {
      exportFullResCanvas(renderGrain, sourceImage, "film-grain-photo.png", "Film grain photo downloaded!");
    });

    wrap.querySelector("#grainResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      wrap.querySelector("#grainOptions").style.display = "none";
      wrap.querySelector("#grainBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: PROTECT & ENCRYPT PDF WITH PASSWORD
  // =============================================================

  WORKBENCH_HANDLERS["protect-pdf"] = function (container) {
    let pdfFile = null;
    let pdfDoc = null;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Protect &amp; Encrypt PDF with Password</h4>
        <div id="encDropzone"></div>
        <div id="encOptions" style="display:none;margin-top:14px;">
          <p id="encFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label>User / Open Password <span style="color:#D32F2F;">*</span></label>
              <input type="password" id="encUserPass" placeholder="Password required to open document...">
            </div>
            <div class="control-field">
              <label>Confirm Password <span style="color:#D32F2F;">*</span></label>
              <input type="password" id="encConfirmPass" placeholder="Re-enter password...">
            </div>
            <div class="control-field">
              <label>Owner / Master Password (Optional)</label>
              <input type="password" id="encOwnerPass" placeholder="Permissions password...">
            </div>
          </div>

          <div style="margin-top:14px;background:var(--surface-warm);padding:16px;border-radius:14px;border:1px solid var(--line);">
            <span style="font-size:12px;font-weight:800;color:var(--muted);display:block;margin-bottom:12px;text-transform:uppercase;letter-spacing:0.06em;">Permissions &amp; Restrictions:</span>
            <div style="display:flex;flex-direction:column;gap:12px;">
              <label style="font-size:13.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:10px;color:var(--ink);">
                <input type="checkbox" id="encAllowPrint" checked> Allow High-Resolution Printing
              </label>
              <label style="font-size:13.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:10px;color:var(--ink);">
                <input type="checkbox" id="encAllowCopy"> Allow Content / Text Copying
              </label>
              <label style="font-size:13.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:10px;color:var(--ink);">
                <input type="checkbox" id="encAllowModify"> Allow Modifying &amp; Editing Annotations
              </label>
            </div>
          </div>
        </div>
      </div>
      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="encBottomBar">
        <button class="btn btn-secondary" id="encReset" type="button">Select New PDF</button>
        <button class="btn btn-primary" id="encDownload" type="button">Lock, Encrypt &amp; Download PDF 🔒⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfFile = f;
      const buf = await f.arrayBuffer();
      pdfDoc = await window.pdfjsLib.getDocument({ data: buf }).promise;
      wrap.querySelector("#encFileInfo").textContent = `${f.name} — ${pdfDoc.numPages} Pages`;
      wrap.querySelector("#encOptions").style.display = "block";
      wrap.querySelector("#encBottomBar").style.display = "flex";
    });

    wrap.querySelector("#encDropzone").appendChild(dz);

    wrap.querySelector("#encDownload").addEventListener("click", async () => {
      const pass = wrap.querySelector("#encUserPass").value;
      const confirmPass = wrap.querySelector("#encConfirmPass").value;
      const ownerPass = wrap.querySelector("#encOwnerPass").value || pass;

      if (!pass) {
        showToast("Please enter a password to lock the document!");
        wrap.querySelector("#encUserPass").focus();
        return;
      }
      if (pass !== confirmPass) {
        showToast("Passwords do not match! Please check.");
        wrap.querySelector("#encConfirmPass").focus();
        return;
      }

      if (!window.jspdf || !window.jspdf.jsPDF) {
        showToast("Encryption library loading, please try again in a moment...");
        return;
      }

      const btn = wrap.querySelector("#encDownload");
      btn.disabled = true;
      btn.textContent = "Encrypting PDF with Password...";

      try {
        const { jsPDF } = window.jspdf;
        const total = pdfDoc.numPages;
        const allowPrint = wrap.querySelector("#encAllowPrint").checked;
        const allowCopy = wrap.querySelector("#encAllowCopy").checked;
        const allowModify = wrap.querySelector("#encAllowModify").checked;

        const perms = [];
        if (allowPrint) perms.push("print");
        if (allowCopy) perms.push("copy");
        if (allowModify) perms.push("modify");

        const page1 = await pdfDoc.getPage(1);
        const vp1 = page1.getViewport({ scale: 1.0 });

        const encPdf = new jsPDF({
          orientation: vp1.width > vp1.height ? "landscape" : "portrait",
          unit: "pt",
          format: [vp1.width, vp1.height],
          encryption: {
            userPassword: pass,
            ownerPassword: ownerPass,
            userPermissions: perms
          }
        });

        for (let p = 1; p <= total; p++) {
          btn.textContent = `Encrypting Page ${p} of ${total}...`;
          const page = await pdfDoc.getPage(p);
          const vp = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement("canvas");
          canvas.width = vp.width;
          canvas.height = vp.height;
          const ctx = canvas.getContext("2d");
          await page.render({ canvasContext: ctx, viewport: vp }).promise;

          const imgData = canvas.toDataURL("image/jpeg", 0.95);
          const origVp = page.getViewport({ scale: 1.0 });

          if (p > 1) {
            encPdf.addPage([origVp.width, origVp.height], origVp.width > origVp.height ? "landscape" : "portrait");
          }
          encPdf.addImage(imgData, "JPEG", 0, 0, origVp.width, origVp.height);
        }

        encPdf.save("encrypted-protected.pdf");
        showToast("🔒 PDF encrypted and protected with password!");
      } catch (err) {
        showToast("Encryption error: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Lock, Encrypt & Download PDF 🔒⚡";
      }
    });

    wrap.querySelector("#encReset").addEventListener("click", () => {
      pdfFile = null;
      pdfDoc = null;
      wrap.querySelector("#encOptions").style.display = "none";
      wrap.querySelector("#encBottomBar").style.display = "none";
    });
  };

  // =============================================================
  // TOOL: UNLOCK & DECRYPT PDF (PASSWORD REMOVAL)
  // =============================================================

  WORKBENCH_HANDLERS["unlock-pdf"] = function (container) {
    let pdfFile = null;
    let originalArrayBuffer = null;
    let unlockedDoc = null;
    let verifiedPassword = "";

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Unlock &amp; Decrypt PDF</h4>
        <div id="unlockDropzone"></div>
        <div id="unlockOptions" style="display:none;margin-top:14px;">
          <div style="background:var(--surface-warm);border:1px solid var(--line);border-radius:14px;padding:16px;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
              <span style="font-size:24px;">🔒</span>
              <div>
                <h5 id="unlockFileName" style="font-size:15px;font-weight:700;color:var(--ink);margin:0;">document.pdf</h5>
                <span id="unlockStatusBadge" style="font-size:12px;color:var(--orange);font-weight:700;">Password Protected Document</span>
              </div>
            </div>

            <div class="control-grid" style="grid-template-columns:1fr auto;align-items:end;gap:10px;">
              <div class="control-field" style="margin:0;">
                <label>Enter Document Password <span style="color:#D32F2F;">*</span></label>
                <div style="position:relative;">
                  <input type="password" id="unlockPassInput" placeholder="Enter password to unlock..." style="width:100%;padding-right:42px;">
                  <button type="button" id="togglePassVisibility" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;font-size:16px;color:var(--muted);" title="Toggle password visibility">👁️</button>
                </div>
              </div>
              <button class="btn btn-secondary" id="verifyPassBtn" type="button" style="height:46px;padding:0 20px;font-size:13px;font-weight:800;">
                Verify Password 🔓
              </button>
            </div>
          </div>

          <!-- Unlocked Preview Area (shown once password is verified) -->
          <div id="unlockedPreviewSection" style="display:none;margin-top:16px;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;color:#116B36;font-weight:800;font-size:13px;">
              <span>✅ Password verified! Document is ready to be permanently unlocked without passwords.</span>
            </div>
            <div class="crop-preview-wrap" style="max-height:360px;">
              <canvas id="unlockPreviewCanvas"></canvas>
            </div>
          </div>
        </div>
      </div>

      <div class="wb-bottom-bar" style="display:none;margin-top:14px;" id="unlockBottomBar">
        <button class="btn btn-secondary" id="unlockResetBtn" type="button">Select New PDF</button>
        <button class="btn btn-primary" id="unlockDownloadBtn" type="button">Permanently Unlock &amp; Download PDF 🔓⚡</button>
      </div>
    `;

    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      pdfFile = f;
      originalArrayBuffer = await f.arrayBuffer();
      unlockedDoc = null;
      verifiedPassword = "";

      wrap.querySelector("#unlockFileName").textContent = `${f.name} (${formatBytes(f.size)})`;
      wrap.querySelector("#unlockOptions").style.display = "block";
      wrap.querySelector("#unlockedPreviewSection").style.display = "none";
      wrap.querySelector("#unlockBottomBar").style.display = "none";
      wrap.querySelector("#unlockPassInput").value = "";

      // Test if document needs password or if it's already unencrypted / only permission-restricted
      try {
        const testDoc = await window.pdfjsLib.getDocument({ data: originalArrayBuffer.slice(0) }).promise;
        unlockedDoc = testDoc;
        verifiedPassword = "";
        wrap.querySelector("#unlockStatusBadge").textContent = `Document has ${testDoc.numPages} Pages · Ready to strip security restrictions`;
        wrap.querySelector("#unlockedPreviewSection").style.display = "block";
        wrap.querySelector("#unlockBottomBar").style.display = "flex";
        renderPreviewPage();
      } catch (err) {
        wrap.querySelector("#unlockStatusBadge").textContent = "🔒 This document requires a password to open. Enter password below:";
        wrap.querySelector("#unlockPassInput").focus();
      }
    });

    wrap.querySelector("#unlockDropzone").appendChild(dz);

    // Toggle password show/hide
    wrap.querySelector("#togglePassVisibility").addEventListener("click", () => {
      const input = wrap.querySelector("#unlockPassInput");
      input.type = input.type === "password" ? "text" : "password";
    });

    // Enter key inside password input triggers verify
    wrap.querySelector("#unlockPassInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        wrap.querySelector("#verifyPassBtn").click();
      }
    });

    async function verifyPassword() {
      const pass = wrap.querySelector("#unlockPassInput").value;
      if (!pass) {
        showToast("Please enter the document password");
        wrap.querySelector("#unlockPassInput").focus();
        return;
      }

      const btn = wrap.querySelector("#verifyPassBtn");
      btn.disabled = true;
      btn.textContent = "Verifying...";

      try {
        const doc = await window.pdfjsLib.getDocument({
          data: originalArrayBuffer.slice(0),
          password: pass
        }).promise;

        unlockedDoc = doc;
        verifiedPassword = pass;
        wrap.querySelector("#unlockStatusBadge").textContent = `✅ Unlocked! ${doc.numPages} Pages decrypted successfully`;
        wrap.querySelector("#unlockedPreviewSection").style.display = "block";
        wrap.querySelector("#unlockBottomBar").style.display = "flex";
        showToast("Password verified! Document decrypted.");
        renderPreviewPage();
      } catch (err) {
        showToast("Incorrect password. Please try again.");
        wrap.querySelector("#unlockPassInput").focus();
        wrap.querySelector("#unlockPassInput").select();
      } finally {
        btn.disabled = false;
        btn.textContent = "Verify Password 🔓";
      }
    }

    wrap.querySelector("#verifyPassBtn").addEventListener("click", verifyPassword);

    async function renderPreviewPage() {
      if (!unlockedDoc) return;
      const page = await unlockedDoc.getPage(1);
      const vp = page.getViewport({ scale: 1.2 });
      const canvas = wrap.querySelector("#unlockPreviewCanvas");
      canvas.width = vp.width;
      canvas.height = vp.height;
      const ctx = canvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    }

    // Download unencrypted PDF
    wrap.querySelector("#unlockDownloadBtn").addEventListener("click", async () => {
      if (!unlockedDoc) {
        showToast("Please verify the document password first");
        return;
      }

      const btn = wrap.querySelector("#unlockDownloadBtn");
      btn.disabled = true;
      btn.textContent = "Removing encryption and rebuilding PDF...";

      try {
        const { PDFDocument } = window.PDFLib;
        const totalPages = unlockedDoc.numPages;
        const cleanPdf = await PDFDocument.create();

        for (let p = 1; p <= totalPages; p++) {
          btn.textContent = `Unlocking & Rendering Page ${p} of ${totalPages}...`;
          const page = await unlockedDoc.getPage(p);
          const vp = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement("canvas");
          canvas.width = vp.width;
          canvas.height = vp.height;
          const ctx = canvas.getContext("2d");
          await page.render({ canvasContext: ctx, viewport: vp }).promise;

          const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.95));
          const imgBytes = await blob.arrayBuffer();
          const embeddedImg = await cleanPdf.embedJpg(imgBytes);

          const origVp = page.getViewport({ scale: 1.0 });
          const newP = cleanPdf.addPage([origVp.width, origVp.height]);
          newP.drawImage(embeddedImg, { x: 0, y: 0, width: origVp.width, height: origVp.height });
        }

        const outBytes = await cleanPdf.save();
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "unlocked-decrypted.pdf");
        showToast("🔓 PDF unlocked! All passwords permanently removed.");
      } catch (err) {
        showToast("Error unlocking PDF: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Permanently Unlock & Download PDF 🔓⚡";
      }
    });

    wrap.querySelector("#unlockResetBtn").addEventListener("click", () => {
      pdfFile = null;
      originalArrayBuffer = null;
      unlockedDoc = null;
      verifiedPassword = "";
      wrap.querySelector("#unlockOptions").style.display = "none";
      wrap.querySelector("#unlockBottomBar").style.display = "none";
    });
  };




  // =============================================================
  // TOOL: BLACK & WHITE / GRAYSCALE PDF (NEW IMPLEMENTATION)
  // =============================================================
  WORKBENCH_HANDLERS["grayscale-pdf"] = function (container) {
    let originalArrayBuffer = null;
    let pdfDoc = null;
    let isInkSaver = false;
    let renderScale = 1.5;

    const wrap = document.createElement("div");
    wrap.className = "studio-layout";
    wrap.innerHTML = `
      <div class="studio-stage">
        <div id="grayDropzone"></div>
        <div id="grayStageWrap" style="display:none;">
          <div class="wb-section">
            <h4>Preview (Page 1)</h4>
            <div style="position:relative;display:inline-block;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;max-width:100%;">
              <canvas id="grayCanvas" style="display:block;max-width:100%;"></canvas>
            </div>
            <div class="progress-bar-wrap" id="grayProgressWrap" style="display:none;margin-top:14px;">
              <div class="progress-bar-fill" id="grayProgressFill"></div>
            </div>
            <p id="grayStatusText" style="font-size:12px;color:var(--orange);font-weight:700;margin-top:6px;"></p>
          </div>
        </div>
      </div>
      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Grayscale Settings</h4>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="inkSaverCheck"> High-Contrast Ink-Saver Mode
            </label>
            <span style="font-size:11.5px;color:var(--muted);">Enhances contrast and whitens grayish paper backgrounds to save printer ink.</span>
          </div>
          <div class="control-field" style="margin-top:10px;">
            <label>Rendering Clarity</label>
            <select id="grayDpiSelect">
              <option value="1.0">Standard (100 DPI) - Faster</option>
              <option value="1.5" selected>High Clarity (150 DPI) - Recommended</option>
              <option value="2.0">Ultra Crisp (200 DPI) - Print</option>
            </select>
          </div>
          <div id="grayDocInfo" style="font-size:12px;color:var(--muted);margin-top:8px;"></div>
        </div>
        <div class="inspector-sticky-action">
          <button class="btn btn-primary" id="grayActionBtn" type="button" disabled>Convert to Grayscale PDF ⚡</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        originalArrayBuffer = await file.arrayBuffer();
        pdfDoc = await window.pdfjsLib.getDocument({ data: originalArrayBuffer.slice(0) }).promise;
        wrap.querySelector("#grayDropzone").style.display = "none";
        wrap.querySelector("#grayStageWrap").style.display = "block";
        wrap.querySelector("#grayActionBtn").disabled = false;
        wrap.querySelector("#grayDocInfo").textContent = `${file.name} · ${pdfDoc.numPages} pages`;
        renderPreviewPage();
      } catch (err) {
        showToast("Error reading PDF: " + err.message);
      }
    });
    wrap.querySelector("#grayDropzone").appendChild(dz);

    async function renderPreviewPage() {
      if (!pdfDoc) return;
      const page = await pdfDoc.getPage(1);
      const viewport = page.getViewport({ scale: 1.0 });
      const scale = Math.min(600 / viewport.width, 1.2);
      const scaledVp = page.getViewport({ scale });
      const canvas = wrap.querySelector("#grayCanvas");
      canvas.width = scaledVp.width;
      canvas.height = scaledVp.height;
      const ctx = canvas.getContext("2d");
      ctx.filter = isInkSaver
        ? "grayscale(100%) contrast(160%) brightness(105%)"
        : "grayscale(100%) contrast(115%)";
      await page.render({ canvasContext: ctx, viewport: scaledVp }).promise;
    }

    wrap.querySelector("#inkSaverCheck").addEventListener("change", (e) => {
      isInkSaver = e.target.checked;
      renderPreviewPage();
    });

    wrap.querySelector("#grayDpiSelect").addEventListener("change", (e) => {
      renderScale = parseFloat(e.target.value) || 1.5;
    });

    wrap.querySelector("#grayActionBtn").addEventListener("click", async () => {
      if (!pdfDoc) return;
      const btn = wrap.querySelector("#grayActionBtn");
      btn.disabled = true;
      const progWrap = wrap.querySelector("#grayProgressWrap");
      const progFill = wrap.querySelector("#grayProgressFill");
      const statusText = wrap.querySelector("#grayStatusText");
      progWrap.style.display = "block";

      try {
        const { PDFDocument } = window.PDFLib;
        const newPdf = await PDFDocument.create();
        const total = pdfDoc.numPages;

        for (let i = 1; i <= total; i++) {
          statusText.textContent = `Rendering page ${i} of ${total} in grayscale...`;
          progFill.style.width = Math.round((i / total) * 100) + "%";
          const page = await pdfDoc.getPage(i);
          const origViewport = page.getViewport({ scale: 1.0 });
          const renderViewport = page.getViewport({ scale: renderScale });

          const oc = document.createElement("canvas");
          oc.width = renderViewport.width;
          oc.height = renderViewport.height;
          const octx = oc.getContext("2d");
          octx.filter = isInkSaver
            ? "grayscale(100%) contrast(160%) brightness(105%)"
            : "grayscale(100%) contrast(115%)";
          await page.render({ canvasContext: octx, viewport: renderViewport }).promise;

          const imgDataUrl = oc.toDataURL("image/jpeg", 0.88);
          const base64 = imgDataUrl.split(",")[1];
          const binStr = atob(base64);
          const imgBytes = new Uint8Array(binStr.length);
          for (let b = 0; b < binStr.length; b++) imgBytes[b] = binStr.charCodeAt(b);

          const embedded = await newPdf.embedJpg(imgBytes);
          const newPage = newPdf.addPage([origViewport.width, origViewport.height]);
          newPage.drawImage(embedded, {
            x: 0,
            y: 0,
            width: origViewport.width,
            height: origViewport.height
          });
        }

        statusText.textContent = "Finalizing PDF...";
        const finalBytes = await newPdf.save();
        triggerDownload(new Blob([finalBytes], { type: "application/pdf" }), "grayscale-document.pdf");
        showToast("Grayscale PDF created and downloaded!");
      } catch (err) {
        console.error(err);
        showToast("Error creating grayscale PDF: " + err.message);
      } finally {
        btn.disabled = false;
        progWrap.style.display = "none";
        statusText.textContent = "";
      }
    });
  };

  // =============================================================
  // TOOL: BLANK PAGE REMOVER PDF (NEW IMPLEMENTATION)
  // =============================================================
  WORKBENCH_HANDLERS["blank-page-remover-pdf"] = function (container) {
    let originalArrayBuffer = null;
    let pdfDoc = null;
    let pageStatuses = [];
    let sensitivity = 98.5;

    const wrap = document.createElement("div");
    wrap.className = "studio-layout";
    wrap.innerHTML = `
      <div class="studio-stage">
        <div id="bprDropzone"></div>
        <div id="bprStageWrap" style="display:none;">
          <div class="wb-section">
            <h4>Detected Pages</h4>
            <p style="font-size:12px;color:var(--muted);margin-bottom:10px;">
              Click on any page card to toggle keep/remove manually.
            </p>
            <div class="blank-page-grid" id="bprGrid"></div>
            <div class="progress-bar-wrap" id="bprProgressWrap" style="display:none;margin-top:14px;">
              <div class="progress-bar-fill" id="bprProgressFill"></div>
            </div>
            <p id="bprStatusText" style="font-size:12px;color:var(--orange);font-weight:700;margin-top:6px;"></p>
          </div>
        </div>
      </div>
      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Detection Sensitivity</h4>
          <div class="control-field">
            <label>Blank Threshold: <span class="label-val" id="valSensitivity">98.5%</span></label>
            <input type="range" id="bprSensitivity" min="95.0" max="99.9" step="0.1" value="98.5">
            <span style="font-size:11.5px;color:var(--muted);margin-top:4px;">
              Higher threshold requires pages to be almost 100% white to be marked as blank.
            </span>
          </div>
          <div id="bprSummaryBox" style="background:var(--surface-warm);border:1px solid var(--line);border-radius:12px;padding:12px;font-size:12.5px;margin-top:10px;">
            <strong>Summary:</strong>
            <div id="bprSummaryText" style="margin-top:4px;color:var(--ink2);">Upload a PDF to detect blank pages.</div>
          </div>
        </div>
        <div class="inspector-sticky-action">
          <button class="btn btn-primary" id="bprExportBtn" type="button" disabled>Export Clean PDF ⚡</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        originalArrayBuffer = await file.arrayBuffer();
        pdfDoc = await window.pdfjsLib.getDocument({ data: originalArrayBuffer.slice(0) }).promise;
        wrap.querySelector("#bprDropzone").style.display = "none";
        wrap.querySelector("#bprStageWrap").style.display = "block";
        analyzePages();
      } catch (err) {
        showToast("Error reading PDF: " + err.message);
      }
    });
    wrap.querySelector("#bprDropzone").appendChild(dz);

    async function analyzePages() {
      if (!pdfDoc) return;
      pageStatuses = [];
      const grid = wrap.querySelector("#bprGrid");
      grid.innerHTML = "";
      const total = pdfDoc.numPages;
      const progWrap = wrap.querySelector("#bprProgressWrap");
      const progFill = wrap.querySelector("#bprProgressFill");
      const statusText = wrap.querySelector("#bprStatusText");
      progWrap.style.display = "block";

      for (let i = 1; i <= total; i++) {
        statusText.textContent = `Analyzing page ${i} of ${total}...`;
        progFill.style.width = Math.round((i / total) * 100) + "%";

        const page = await pdfDoc.getPage(i);
        const viewport = page.getViewport({ scale: 0.25 });
        const oc = document.createElement("canvas");
        oc.width = viewport.width;
        oc.height = viewport.height;
        const octx = oc.getContext("2d");
        await page.render({ canvasContext: octx, viewport }).promise;

        const imgData = octx.getImageData(0, 0, oc.width, oc.height);
        const data = imgData.data;
        let blankPixels = 0;
        const totalPixels = oc.width * oc.height;

        for (let p = 0; p < data.length; p += 4) {
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          if (r >= 245 && g >= 245 && b >= 245) {
            blankPixels++;
          }
        }

        const blankPercent = (blankPixels / totalPixels) * 100;
        const isBlank = blankPercent >= sensitivity;
        const status = { pageNum: i, isBlank, kept: !isBlank, blankPercent, canvas: oc };
        pageStatuses.push(status);
      }

      progWrap.style.display = "none";
      statusText.textContent = "";
      renderGrid();
    }

    function renderGrid() {
      const grid = wrap.querySelector("#bprGrid");
      grid.innerHTML = "";

      pageStatuses.forEach((st) => {
        const card = document.createElement("div");
        card.className = "blank-page-card" + (!st.kept ? " blank-detected" : "");
        card.innerHTML = `
          <div class="blank-page-label">Page ${st.pageNum} (${st.blankPercent.toFixed(1)}% white)</div>
        `;
        card.prepend(st.canvas);

        card.addEventListener("click", () => {
          st.kept = !st.kept;
          card.classList.toggle("blank-detected", !st.kept);
          updateSummary();
        });

        grid.appendChild(card);
      });

      updateSummary();
    }

    function updateSummary() {
      const keptCount = pageStatuses.filter((s) => s.kept).length;
      const removedCount = pageStatuses.length - keptCount;
      wrap.querySelector("#bprSummaryText").innerHTML = `
        Total: <b>${pageStatuses.length}</b> pages<br>
        Detected Blank: <b>${pageStatuses.filter((s) => s.isBlank).length}</b><br>
        Pages to Keep: <b>${keptCount}</b> (Removing ${removedCount})
      `;
      const btn = wrap.querySelector("#bprExportBtn");
      btn.disabled = keptCount === 0;
      btn.textContent = `Export Clean PDF (${keptCount} Pages) ⚡`;
    }

    wrap.querySelector("#bprSensitivity").addEventListener("input", (e) => {
      sensitivity = parseFloat(e.target.value);
      wrap.querySelector("#valSensitivity").textContent = sensitivity.toFixed(1) + "%";
      pageStatuses.forEach((st) => {
        st.isBlank = st.blankPercent >= sensitivity;
        st.kept = !st.isBlank;
      });
      renderGrid();
    });

    wrap.querySelector("#bprExportBtn").addEventListener("click", async () => {
      if (!originalArrayBuffer) return;
      const btn = wrap.querySelector("#bprExportBtn");
      btn.disabled = true;
      btn.textContent = "Building Clean PDF...";

      try {
        const { PDFDocument } = window.PDFLib;
        const srcDoc = await PDFDocument.load(originalArrayBuffer, { ignoreEncryption: true });
        const newDoc = await PDFDocument.create();

        const keptIndices = pageStatuses.filter((s) => s.kept).map((s) => s.pageNum - 1);
        if (keptIndices.length === 0) {
          showToast("No pages selected to keep!");
          return;
        }

        const copiedPages = await newDoc.copyPages(srcDoc, keptIndices);
        copiedPages.forEach((p) => newDoc.addPage(p));

        const finalBytes = await newDoc.save();
        triggerDownload(new Blob([finalBytes], { type: "application/pdf" }), "clean-no-blanks.pdf");
        showToast(`Clean PDF with ${keptIndices.length} pages downloaded!`);
      } catch (err) {
        console.error(err);
        showToast("Error exporting PDF: " + err.message);
      } finally {
        btn.disabled = false;
        updateSummary();
      }
    });
  };

  // =============================================================
  // TOOL: PDF METADATA EDITOR & STRIPPER (NEW IMPLEMENTATION)
  // =============================================================
  WORKBENCH_HANDLERS["pdf-metadata"] = function (container) {
    let originalArrayBuffer = null;
    let pdfLibDoc = null;

    const wrap = document.createElement("div");
    wrap.className = "studio-layout";
    wrap.innerHTML = `
      <div class="studio-stage">
        <div id="metaDropzone"></div>
        <div id="metaStageWrap" style="display:none;">
          <div class="wb-section">
            <h4>Document Metadata Properties</h4>
            <div class="meta-form-grid" style="margin-top:12px;">
              <div class="control-field">
                <label>Document Title</label>
                <input type="text" id="metaTitle" placeholder="e.g. Annual Financial Report">
              </div>
              <div class="control-field">
                <label>Author / Creator Name</label>
                <input type="text" id="metaAuthor" placeholder="e.g. John Doe">
              </div>
              <div class="control-field">
                <label>Subject / Topic</label>
                <input type="text" id="metaSubject" placeholder="e.g. Q4 Performance">
              </div>
              <div class="control-field">
                <label>Keywords (comma separated)</label>
                <input type="text" id="metaKeywords" placeholder="finance, report, 2026">
              </div>
              <div class="control-field">
                <label>Creator Application</label>
                <input type="text" id="metaCreator" placeholder="e.g. Microsoft Word">
              </div>
              <div class="control-field">
                <label>Producer Software</label>
                <input type="text" id="metaProducer" placeholder="e.g. InfiPDF Engine">
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>PDF Information</h4>
          <div id="metaDocSummary" style="font-size:12.5px;color:var(--muted);line-height:1.6;background:var(--surface-warm);padding:12px;border-radius:12px;border:1px solid var(--line);">
            Upload a PDF to view and edit its metadata.
          </div>
        </div>
        <div class="inspector-sticky-action" style="display:flex;flex-direction:column;gap:8px;">
          <button class="btn btn-primary" id="metaSaveBtn" type="button" disabled>Save Updated Metadata ⚡</button>
          <button class="btn btn-secondary" id="metaStripBtn" type="button" disabled style="color:#DC2626;border-color:rgba(220,38,38,0.3);">Strip All Metadata (1-Click Clean) 🛡️</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        originalArrayBuffer = await file.arrayBuffer();
        const { PDFDocument } = window.PDFLib;
        pdfLibDoc = await PDFDocument.load(originalArrayBuffer, { ignoreEncryption: true });

        wrap.querySelector("#metaDropzone").style.display = "none";
        wrap.querySelector("#metaStageWrap").style.display = "block";
        wrap.querySelector("#metaSaveBtn").disabled = false;
        wrap.querySelector("#metaStripBtn").disabled = false;

        wrap.querySelector("#metaTitle").value = pdfLibDoc.getTitle() || "";
        wrap.querySelector("#metaAuthor").value = pdfLibDoc.getAuthor() || "";
        wrap.querySelector("#metaSubject").value = pdfLibDoc.getSubject() || "";
        wrap.querySelector("#metaKeywords").value = (pdfLibDoc.getKeywords() || []).join(", ");
        wrap.querySelector("#metaCreator").value = pdfLibDoc.getCreator() || "";
        wrap.querySelector("#metaProducer").value = pdfLibDoc.getProducer() || "";

        wrap.querySelector("#metaDocSummary").innerHTML = `
          <strong>File:</strong> ${esc(file.name)}<br>
          <strong>Size:</strong> ${formatBytes(file.size)}<br>
          <strong>Pages:</strong> ${pdfLibDoc.getPageCount()}<br>
          <strong>Created:</strong> ${pdfLibDoc.getCreationDate() ? pdfLibDoc.getCreationDate().toLocaleDateString() : "Not specified"}
        `;
      } catch (err) {
        showToast("Error loading PDF: " + err.message);
      }
    });
    wrap.querySelector("#metaDropzone").appendChild(dz);

    wrap.querySelector("#metaSaveBtn").addEventListener("click", async () => {
      if (!pdfLibDoc) return;
      try {
        pdfLibDoc.setTitle(wrap.querySelector("#metaTitle").value.trim());
        pdfLibDoc.setAuthor(wrap.querySelector("#metaAuthor").value.trim());
        pdfLibDoc.setSubject(wrap.querySelector("#metaSubject").value.trim());
        const kw = wrap.querySelector("#metaKeywords").value.split(",").map((s) => s.trim()).filter(Boolean);
        pdfLibDoc.setKeywords(kw);
        pdfLibDoc.setCreator(wrap.querySelector("#metaCreator").value.trim());
        pdfLibDoc.setProducer(wrap.querySelector("#metaProducer").value.trim());
        pdfLibDoc.setModificationDate(new Date());

        const bytes = await pdfLibDoc.save();
        triggerDownload(new Blob([bytes], { type: "application/pdf" }), "updated-metadata.pdf");
        showToast("Updated PDF downloaded successfully!");
      } catch (err) {
        showToast("Error saving metadata: " + err.message);
      }
    });

    wrap.querySelector("#metaStripBtn").addEventListener("click", async () => {
      if (!pdfLibDoc) return;
      try {
        pdfLibDoc.setTitle("");
        pdfLibDoc.setAuthor("");
        pdfLibDoc.setSubject("");
        pdfLibDoc.setKeywords([]);
        pdfLibDoc.setCreator("");
        pdfLibDoc.setProducer("");

        const bytes = await pdfLibDoc.save();
        triggerDownload(new Blob([bytes], { type: "application/pdf" }), "clean-anonymized.pdf");
        showToast("All metadata stripped! Clean PDF downloaded.");
      } catch (err) {
        showToast("Error stripping metadata: " + err.message);
      }
    });
  };

  // =============================================================
  // TOOL: CENSOR & BLUR IMAGE (NEW IMPLEMENTATION)
  // =============================================================
  WORKBENCH_HANDLERS["censor-blur-image"] = function (container) {
    let sourceImage = null;
    let redactionStyle = "blur";
    let redactions = [];
    let isDragging = false;
    let startX = 0, startY = 0;
    let currentDragBox = null;

    const wrap = document.createElement("div");
    wrap.className = "studio-layout";
    wrap.innerHTML = `
      <div class="studio-stage">
        <div id="censorDropzone"></div>
        <div id="censorStageWrap" style="display:none;">
          <div class="wb-section">
            <h4>Interactive Redaction Canvas</h4>
            <p style="font-size:12px;color:var(--muted);margin-bottom:10px;">
              Click and drag directly on the image below to draw redaction boxes over sensitive text or faces.
            </p>
            <div class="censor-canvas-wrap">
              <canvas id="censorCanvas"></canvas>
            </div>
          </div>
        </div>
      </div>
      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Redaction Style</h4>
          <div class="radio-pill-group">
            <label><input type="radio" name="redactStyle" value="blur" checked> 🌫️ Gaussian Blur</label>
            <label><input type="radio" name="redactStyle" value="pixelate"> 🔲 Pixelate</label>
            <label><input type="radio" name="redactStyle" value="black"> ⬛ Solid Black</label>
          </div>
        </div>
        <div class="inspector-section">
          <h4>Active Redactions (<span id="redactCount">0</span>)</h4>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-secondary" id="redactUndoBtn" type="button" style="flex:1;height:36px;font-size:12px;">Undo Last</button>
            <button class="btn btn-secondary" id="redactClearBtn" type="button" style="flex:1;height:36px;font-size:12px;">Clear All</button>
          </div>
        </div>
        <div class="inspector-sticky-action">
          <button class="btn btn-primary" id="censorExportBtn" type="button" disabled>Download Censored Image ⚡</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const canvas = wrap.querySelector("#censorCanvas");
    const ctx = canvas.getContext("2d");

    const dz = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          redactions = [];
          wrap.querySelector("#censorDropzone").style.display = "none";
          wrap.querySelector("#censorStageWrap").style.display = "block";
          wrap.querySelector("#censorExportBtn").disabled = false;
          canvas.width = sourceImage.naturalWidth;
          canvas.height = sourceImage.naturalHeight;
          redrawCanvas();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
    wrap.querySelector("#censorDropzone").appendChild(dz);

    wrap.querySelectorAll('input[name="redactStyle"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        redactionStyle = e.target.value;
      });
    });

    function getCanvasCoords(e) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
    }

    canvas.addEventListener("pointerdown", (e) => {
      if (!sourceImage) return;
      isDragging = true;
      const pos = getCanvasCoords(e);
      startX = pos.x;
      startY = pos.y;
      currentDragBox = { x: startX, y: startY, w: 0, h: 0, style: redactionStyle };
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      const pos = getCanvasCoords(e);
      currentDragBox.x = Math.min(startX, pos.x);
      currentDragBox.y = Math.min(startY, pos.y);
      currentDragBox.w = Math.abs(pos.x - startX);
      currentDragBox.h = Math.abs(pos.y - startY);
      redrawCanvas();

      ctx.save();
      ctx.strokeStyle = "#E8590C";
      ctx.lineWidth = Math.max(2, Math.round(canvas.width / 400));
      ctx.setLineDash([6, 6]);
      ctx.strokeRect(currentDragBox.x, currentDragBox.y, currentDragBox.w, currentDragBox.h);
      ctx.restore();
    });

    canvas.addEventListener("pointerup", (e) => {
      if (!isDragging) return;
      isDragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch(err){}
      if (currentDragBox && currentDragBox.w > 4 && currentDragBox.h > 4) {
        redactions.push(currentDragBox);
        wrap.querySelector("#redactCount").textContent = redactions.length;
      }
      currentDragBox = null;
      redrawCanvas();
    });

    function redrawCanvas() {
      if (!sourceImage) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(sourceImage, 0, 0);

      redactions.forEach((box) => {
        applyRedaction(box);
      });
    }

    function applyRedaction(box) {
      const { x, y, w, h, style } = box;
      if (w <= 0 || h <= 0) return;

      if (style === "black") {
        ctx.fillStyle = "#000000";
        ctx.fillRect(x, y, w, h);
      } else if (style === "pixelate") {
        const blockSize = Math.max(8, Math.round(Math.min(w, h) / 10));
        const imgData = ctx.getImageData(x, y, w, h);
        const data = imgData.data;

        for (let py = 0; py < h; py += blockSize) {
          for (let px = 0; px < w; px += blockSize) {
            const sampleIdx = (py * w + px) * 4;
            const r = data[sampleIdx];
            const g = data[sampleIdx + 1];
            const b = data[sampleIdx + 2];

            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(x + px, y + py, Math.min(blockSize, w - px), Math.min(blockSize, h - py));
          }
        }
      } else {
        const offC = document.createElement("canvas");
        offC.width = w;
        offC.height = h;
        const offCtx = offC.getContext("2d");
        offCtx.filter = `blur(${Math.max(6, Math.round(Math.min(w, h) / 12))}px)`;
        offCtx.drawImage(canvas, x, y, w, h, 0, 0, w, h);
        ctx.drawImage(offC, x, y);
      }
    }

    wrap.querySelector("#redactUndoBtn").addEventListener("click", () => {
      redactions.pop();
      wrap.querySelector("#redactCount").textContent = redactions.length;
      redrawCanvas();
    });

    wrap.querySelector("#redactClearBtn").addEventListener("click", () => {
      redactions = [];
      wrap.querySelector("#redactCount").textContent = 0;
      redrawCanvas();
    });

    wrap.querySelector("#censorExportBtn").addEventListener("click", () => {
      canvas.toBlob((blob) => {
        triggerDownload(blob, "censored-image.png");
        showToast("Censored image downloaded!");
      }, "image/png");
    });
  };

  // =============================================================
  // TOOL: SHARPEN IMAGE (NEW CONVOLUTION KERNEL IMPLEMENTATION)
  // =============================================================
  WORKBENCH_HANDLERS["sharpen-image"] = function (container) {
    let sourceImage = null;
    let previewProxy = null;
    let intensity = 100;

    const wrap = document.createElement("div");
    wrap.className = "studio-layout";
    wrap.innerHTML = `
      <div class="studio-stage">
        <div id="sharpDropzone"></div>
        <div id="sharpStageWrap" style="display:none;">
          <div class="wb-section">
            <h4>Sharpened Image Canvas</h4>
            <div style="position:relative;display:inline-block;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;max-width:100%;">
              <canvas id="sharpCanvas" style="display:block;max-width:100%;"></canvas>
            </div>
          </div>
        </div>
      </div>
      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Sharpening Controls</h4>
          <div class="control-field">
            <label>Intensity: <span class="label-val" id="valSharp">100%</span></label>
            <input type="range" id="sharpSlider" min="0" max="200" value="100">
          </div>
          <div class="radio-pill-group" style="margin-top:10px;">
            <label><input type="radio" name="sharpPreset" value="50"> 50% Soft</label>
            <label><input type="radio" name="sharpPreset" value="100" checked> 100% Normal</label>
            <label><input type="radio" name="sharpPreset" value="150"> 150% Crisp</label>
            <label><input type="radio" name="sharpPreset" value="200"> 200% Ultra</label>
          </div>
        </div>
        <div class="inspector-sticky-action">
          <button class="btn btn-primary" id="sharpExportBtn" type="button" disabled>Download Sharpened Image ⚡</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const canvas = wrap.querySelector("#sharpCanvas");

    const dz = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          previewProxy = createPreviewProxy(img);
          wrap.querySelector("#sharpDropzone").style.display = "none";
          wrap.querySelector("#sharpStageWrap").style.display = "block";
          wrap.querySelector("#sharpExportBtn").disabled = false;
          previewScheduler.flush();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
    wrap.querySelector("#sharpDropzone").appendChild(dz);

    function applySharpen(targetCanvas, imgSource, scale = 1) {
      if (!imgSource) return;
      const w = imgSource.naturalWidth || imgSource.width;
      const h = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, w, h);
      const targetCtx = targetCanvas.getContext("2d", { willReadFrequently: true });

      targetCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.clearRect(0, 0, w, h);
      targetCtx.drawImage(imgSource, 0, 0, w, h);
      if (intensity === 0) return;

      const imgData = targetCtx.getImageData(0, 0, w, h);
      const src = imgData.data;
      const output = targetCtx.createImageData(w, h);
      const dst = output.data;

      const k = (intensity / 100) * 0.65;
      const center = 1 + 4 * k;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;

          if (x === 0 || x === w - 1 || y === 0 || y === h - 1) {
            dst[idx] = src[idx];
            dst[idx + 1] = src[idx + 1];
            dst[idx + 2] = src[idx + 2];
            dst[idx + 3] = src[idx + 3];
            continue;
          }

          const up = ((y - 1) * w + x) * 4;
          const down = ((y + 1) * w + x) * 4;
          const left = (y * w + (x - 1)) * 4;
          const right = (y * w + (x + 1)) * 4;

          for (let c = 0; c < 3; c++) {
            const val = src[idx + c] * center - k * (src[up + c] + src[down + c] + src[left + c] + src[right + c]);
            dst[idx + c] = Math.min(255, Math.max(0, val));
          }
          dst[idx + 3] = src[idx + 3];
        }
      }

      targetCtx.putImageData(output, 0, 0);
    }

    const previewScheduler = createPreviewScheduler(() => {
      if (!sourceImage || !previewProxy) return;
      applySharpen(canvas, previewProxy.source, previewProxy.scale);
    });

    wrap.querySelector("#sharpSlider").addEventListener("input", (e) => {
      intensity = parseInt(e.target.value, 10);
      wrap.querySelector("#valSharp").textContent = intensity + "%";
      previewScheduler.schedule();
    });

    wrap.querySelectorAll('input[name="sharpPreset"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        intensity = parseInt(e.target.value, 10);
        wrap.querySelector("#sharpSlider").value = intensity;
        wrap.querySelector("#valSharp").textContent = intensity + "%";
        previewScheduler.schedule();
      });
    });

    wrap.querySelector("#sharpExportBtn").addEventListener("click", () => {
      exportFullResCanvas(applySharpen, sourceImage, "sharpened-image.png", "Sharpened image downloaded!", "image/png");
    });
  };

  // =============================================================
  // TOOL: SVG TO PNG / RASTER (NEW IMPLEMENTATION)
  // =============================================================
  WORKBENCH_HANDLERS["svg-to-png"] = function (container) {
    let svgText = "";
    let svgDataUrl = "";
    let naturalW = 1024, naturalH = 1024;
    let targetW = 2048, targetH = 2048;
    let outFormat = "image/png";
    let transparentBg = true;
    let bgColor = "#FFFFFF";

    const wrap = document.createElement("div");
    wrap.className = "studio-layout";
    wrap.innerHTML = `
      <div class="studio-stage">
        <div id="svgDropzone"></div>
        <div id="svgStageWrap" style="display:none;">
          <div class="wb-section">
            <h4>Rasterized Vector Preview</h4>
            <div style="position:relative;display:inline-block;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;max-width:100%;">
              <canvas id="svgCanvas" style="display:block;max-width:100%;"></canvas>
            </div>
          </div>
        </div>
      </div>
      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Resolution Preset</h4>
          <div class="radio-pill-group">
            <label><input type="radio" name="svgRes" value="1024"> 1024px</label>
            <label><input type="radio" name="svgRes" value="2048" checked> 2048px (2K)</label>
            <label><input type="radio" name="svgRes" value="4096"> 4096px (4K)</label>
          </div>
        </div>
        <div class="inspector-section">
          <h4>Output Format &amp; Background</h4>
          <div class="control-field">
            <label>File Format</label>
            <select id="svgFormatSelect">
              <option value="image/png" selected>PNG (Lossless &amp; Transparency)</option>
              <option value="image/jpeg">JPEG (Compressed)</option>
              <option value="image/webp">WebP (Modern Web)</option>
            </select>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="svgTransCheck" checked> Transparent Background
            </label>
            <div id="svgBgWrap" style="display:none;align-items:center;gap:8px;">
              <label style="font-size:12px;font-weight:700;">Color:</label>
              <input type="color" id="svgBgColor" value="#FFFFFF" style="height:32px;border:none;border-radius:6px;cursor:pointer;">
            </div>
          </div>
        </div>
        <div class="inspector-sticky-action">
          <button class="btn btn-primary" id="svgExportBtn" type="button" disabled>Export Raster Image ⚡</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const canvas = wrap.querySelector("#svgCanvas");
    const ctx = canvas.getContext("2d");

    const dz = createDropzone(".svg,image/svg+xml", false, (files) => {
      const file = files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        svgText = e.target.result;
        const parser = new DOMParser();
        const doc = parser.parseFromString(svgText, "image/svg+xml");
        const svgEl = doc.querySelector("svg");

        if (svgEl) {
          const vb = svgEl.getAttribute("viewBox");
          if (vb) {
            const parts = vb.split(/\s+|,/).map(parseFloat);
            if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
              naturalW = parts[2];
              naturalH = parts[3];
            }
          } else {
            naturalW = parseFloat(svgEl.getAttribute("width")) || 1024;
            naturalH = parseFloat(svgEl.getAttribute("height")) || 1024;
          }
        }

        svgDataUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText);
        wrap.querySelector("#svgDropzone").style.display = "none";
        wrap.querySelector("#svgStageWrap").style.display = "block";
        wrap.querySelector("#svgExportBtn").disabled = false;
        updateResolution(2048);
      };
      reader.readAsText(file);
    });
    wrap.querySelector("#svgDropzone").appendChild(dz);

    function updateResolution(maxDim) {
      const aspect = naturalW / naturalH;
      if (aspect >= 1) {
        targetW = maxDim;
        targetH = Math.round(maxDim / aspect);
      } else {
        targetH = maxDim;
        targetW = Math.round(maxDim * aspect);
      }
      renderSvgToCanvas();
    }

    function renderSvgToCanvas() {
      if (!svgDataUrl) return;
      const img = new Image();
      img.onload = () => {
        canvas.width = targetW;
        canvas.height = targetH;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (!transparentBg) {
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        ctx.drawImage(img, 0, 0, targetW, targetH);
      };
      img.src = svgDataUrl;
    }

    wrap.querySelectorAll('input[name="svgRes"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        updateResolution(parseInt(e.target.value, 10));
      });
    });

    wrap.querySelector("#svgFormatSelect").addEventListener("change", (e) => {
      outFormat = e.target.value;
      if (outFormat === "image/jpeg") {
        wrap.querySelector("#svgTransCheck").checked = false;
        transparentBg = false;
        wrap.querySelector("#svgBgWrap").style.display = "flex";
        renderSvgToCanvas();
      }
    });

    wrap.querySelector("#svgTransCheck").addEventListener("change", (e) => {
      transparentBg = e.target.checked;
      wrap.querySelector("#svgBgWrap").style.display = transparentBg ? "none" : "flex";
      renderSvgToCanvas();
    });

    wrap.querySelector("#svgBgColor").addEventListener("input", (e) => {
      bgColor = e.target.value;
      renderSvgToCanvas();
    });

    wrap.querySelector("#svgExportBtn").addEventListener("click", () => {
      canvas.toBlob((blob) => {
        const ext = outFormat === "image/jpeg" ? "jpg" : outFormat === "image/webp" ? "webp" : "png";
        triggerDownload(blob, `vector-rasterized.${ext}`);
        showToast("Rasterized image downloaded!");
      }, outFormat, 0.92);
    });
  };

  // =============================================================
  // TOOL: DPI / PRINT RESOLUTION CONVERTER (NEW IMPLEMENTATION)
  // =============================================================
  WORKBENCH_HANDLERS["dpi-converter-image"] = function (container) {
    let sourceImage = null;
    let rawFile = null;
    let targetDpi = 300;

    const wrap = document.createElement("div");
    wrap.className = "studio-layout";
    wrap.innerHTML = `
      <div class="studio-stage">
        <div id="dpiDropzone"></div>
        <div id="dpiStageWrap" style="display:none;">
          <div class="wb-section">
            <h4>Image Dimensions &amp; Print Size</h4>
            <div style="position:relative;display:inline-block;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;max-width:100%;">
              <canvas id="dpiCanvas" style="display:block;max-width:100%;"></canvas>
            </div>
            <div id="dpiPrintCalculations" style="margin-top:14px;background:var(--surface-warm);border:1px solid var(--line);border-radius:12px;padding:14px;"></div>
          </div>
        </div>
      </div>
      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Target Resolution (DPI / PPI)</h4>
          <div class="nup-grid-selector" id="dpiPresetSelector">
            <div class="nup-pill" data-dpi="72">72 DPI<br><span style="font-size:11px;font-weight:500;">Web &amp; Screen</span></div>
            <div class="nup-pill" data-dpi="150">150 DPI<br><span style="font-size:11px;font-weight:500;">Draft Print</span></div>
            <div class="nup-pill active" data-dpi="300">300 DPI<br><span style="font-size:11px;font-weight:500;">Print Quality</span></div>
            <div class="nup-pill" data-dpi="600">600 DPI<br><span style="font-size:11px;font-weight:500;">Ultra High-Res</span></div>
          </div>
          <div class="control-field" style="margin-top:12px;">
            <label>Custom DPI: <span class="label-val" id="valCustomDpi">300 DPI</span></label>
            <input type="range" id="dpiSlider" min="72" max="1200" step="1" value="300">
          </div>
        </div>
        <div class="inspector-sticky-action">
          <button class="btn btn-primary" id="dpiExportBtn" type="button" disabled>Download High-DPI Image ⚡</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const canvas = wrap.querySelector("#dpiCanvas");
    const ctx = canvas.getContext("2d");

    const dz = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      rawFile = file;
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          sourceImage = img;
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          ctx.drawImage(img, 0, 0);

          wrap.querySelector("#dpiDropzone").style.display = "none";
          wrap.querySelector("#dpiStageWrap").style.display = "block";
          wrap.querySelector("#dpiExportBtn").disabled = false;
          updateCalculations();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
    wrap.querySelector("#dpiDropzone").appendChild(dz);

    function updateCalculations() {
      if (!sourceImage) return;
      const w = sourceImage.naturalWidth;
      const h = sourceImage.naturalHeight;
      const inchesW = (w / targetDpi).toFixed(2);
      const inchesH = (h / targetDpi).toFixed(2);
      const cmW = (inchesW * 2.54).toFixed(1);
      const cmH = (inchesH * 2.54).toFixed(1);

      wrap.querySelector("#dpiPrintCalculations").innerHTML = `
        <div style="font-size:13px;font-weight:700;color:var(--ink);margin-bottom:6px;">Physical Print Dimensions @ ${targetDpi} DPI:</div>
        <div style="font-size:16px;font-family:var(--disp);font-weight:700;color:var(--orange);">
          ${inchesW}" × ${inchesH}" &nbsp;·&nbsp; ${cmW} × ${cmH} cm
        </div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px;">Pixel Dimensions: ${w} × ${h} px</div>
      `;
    }

    wrap.querySelectorAll("#dpiPresetSelector .nup-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll("#dpiPresetSelector .nup-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        targetDpi = parseInt(pill.getAttribute("data-dpi"), 10);
        wrap.querySelector("#dpiSlider").value = targetDpi;
        wrap.querySelector("#valCustomDpi").textContent = targetDpi + " DPI";
        updateCalculations();
      });
    });

    wrap.querySelector("#dpiSlider").addEventListener("input", (e) => {
      targetDpi = parseInt(e.target.value, 10);
      wrap.querySelector("#valCustomDpi").textContent = targetDpi + " DPI";
      wrap.querySelectorAll("#dpiPresetSelector .nup-pill").forEach((p) => {
        p.classList.toggle("active", parseInt(p.getAttribute("data-dpi"), 10) === targetDpi);
      });
      updateCalculations();
    });

    wrap.querySelector("#dpiExportBtn").addEventListener("click", () => {
      canvas.toBlob(async (blob) => {
        const buffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let outputBytes = bytes;

        if (rawFile && rawFile.type === "image/jpeg") {
          outputBytes = injectJpegDpi(bytes, targetDpi);
          triggerDownload(new Blob([outputBytes], { type: "image/jpeg" }), "high-res.jpg");
        } else {
          outputBytes = injectPngDpi(bytes, targetDpi);
          triggerDownload(new Blob([outputBytes], { type: "image/png" }), "high-res.png");
        }
        showToast(`High-res image (${targetDpi} DPI) downloaded!`);
      }, rawFile && rawFile.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.95);
    });

    function injectPngDpi(bytes, dpi) {
      const ppm = Math.round(dpi * 39.37007874);
      const physChunk = new Uint8Array(21);
      const view = new DataView(physChunk.buffer);
      view.setUint32(0, 9);
      physChunk[4] = 0x70;
      physChunk[5] = 0x48;
      physChunk[6] = 0x59;
      physChunk[7] = 0x73;
      view.setUint32(8, ppm);
      view.setUint32(12, ppm);
      physChunk[16] = 1;
      const crc = crc32(physChunk.subarray(4, 17));
      view.setUint32(17, crc);

      const result = new Uint8Array(bytes.length + 21);
      result.set(bytes.subarray(0, 33), 0);
      result.set(physChunk, 33);
      result.set(bytes.subarray(33), 33 + 21);
      return result;
    }

    function injectJpegDpi(bytes, dpi) {
      if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return bytes;

      if (bytes[2] === 0xFF && bytes[3] === 0xE0) {
        const copy = new Uint8Array(bytes);
        const view = new DataView(copy.buffer);
        copy[11] = 1;
        view.setUint16(12, dpi);
        view.setUint16(14, dpi);
        return copy;
      } else {
        const app0 = new Uint8Array([
          0xFF, 0xE0, 0x00, 0x10,
          0x4A, 0x46, 0x49, 0x46, 0x00,
          0x01, 0x02,
          0x01,
          (dpi >> 8) & 0xFF, dpi & 0xFF,
          (dpi >> 8) & 0xFF, dpi & 0xFF,
          0x00, 0x00
        ]);
        const result = new Uint8Array(bytes.length + app0.length);
        result.set(bytes.subarray(0, 2), 0);
        result.set(app0, 2);
        result.set(bytes.subarray(2), 2 + app0.length);
        return result;
      }
    }

    function crc32(buf) {
      let c = 0xFFFFFFFF;
      for (let i = 0; i < buf.length; i++) {
        c ^= buf[i];
        for (let k = 0; k < 8; k++) {
          c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0);
        }
      }
      return (c ^ 0xFFFFFFFF) >>> 0;
    }
  };


  function buildGenericCanvasOrPdfView(container, tool) {
    const isPdfTool = tool.type === "pdf" || tool.accept.includes(".pdf");

    if (isPdfTool) {
      // PDF Processing Workbench
      let pdfArrayBuffer = null;
      let pdfDoc = null;

      const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
        const file = files[0];
        if (!file) return;
        try {
          pdfArrayBuffer = await file.arrayBuffer();
          const { PDFDocument } = window.PDFLib;
          pdfDoc = await PDFDocument.load(pdfArrayBuffer, { ignoreEncryption: true });
          sec.style.display = "block";
          bottomBar.style.display = "flex";
          sec.querySelector("#genPdfInfo").textContent = `${file.name} (${pdfDoc.getPageCount()} pages)`;
        } catch (err) {
          console.error(err);
          showToast("Error loading PDF: " + err.message);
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
        sec.style.display = "none";
        bottomBar.style.display = "none";
      });

      bottomBar.querySelector("#genPdfAction").addEventListener("click", async () => {
        if (!pdfDoc) return;
        const btn = bottomBar.querySelector("#genPdfAction");
        btn.disabled = true;
        btn.textContent = "Processing PDF...";

        try {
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
            // General copy
            const copied = await outputPdf.copyPages(pdfDoc, pdfDoc.getPageIndices());
            copied.forEach((p) => outputPdf.addPage(p));
          }

          const bytes = await outputPdf.save();
          triggerDownload(new Blob([bytes], { type: "application/pdf" }), `${tool.slug}-output.pdf`);
          showToast("PDF processed and downloaded!");
        } catch (err) {
          console.error(err);
          showToast("Processing error: " + err.message);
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
      let previewProxy = null;

      const dropzone = createDropzone("image/*", false, (files) => {
        const file = files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
          const img = new Image();
          img.onload = () => {
            sourceImage = img;
            previewProxy = createPreviewProxy(img);
            sec.style.display = "block";
            bottomBar.style.display = "flex";
            syncGenLabels();
            previewScheduler.flush();
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      });

      const sec = document.createElement("div");
      sec.className = "wb-section";
      sec.style.display = "none";
      sec.innerHTML = `
        <h4>${esc(tool.title)}</h4>
        <div class="control-grid" id="genControlGrid">
          <div class="control-field">
            <label>Effect Intensity: <span class="label-val" id="genIntensityVal">100%</span></label>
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

      function syncGenLabels() {
        const intensity = parseInt(sec.querySelector("#genIntensity").value, 10);
        sec.querySelector("#genIntensityVal").textContent = intensity + "%";
      }

      function applyFilter(targetCanvas, imgSource, scale = 1) {
        if (!imgSource) return;
        const outW = imgSource.naturalWidth || imgSource.width;
        const outH = imgSource.naturalHeight || imgSource.height;
        ensureCanvasSize(targetCanvas, outW, outH);
        const ctx = targetCanvas.getContext("2d");

        const intensity = parseInt(sec.querySelector("#genIntensity").value, 10);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.filter = "none";
        ctx.clearRect(0, 0, outW, outH);

        if (tool.slug === "image-filters" || tool.slug === "black-and-white-image") {
          ctx.filter = `grayscale(${intensity}%) contrast(${100 + (intensity - 100) / 2}%)`;
          ctx.drawImage(imgSource, 0, 0, outW, outH);
          ctx.filter = "none";
        } else if (tool.slug === "invert-image-colors") {
          ctx.filter = `invert(${intensity}%)`;
          ctx.drawImage(imgSource, 0, 0, outW, outH);
          ctx.filter = "none";
        } else if (tool.slug === "rounded-corners-image") {
          const radius = Math.min(outW, outH) * (intensity / 400);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(radius, 0);
          ctx.arcTo(outW, 0, outW, outH, radius);
          ctx.arcTo(outW, outH, 0, outH, radius);
          ctx.arcTo(0, outH, 0, 0, radius);
          ctx.arcTo(0, 0, outW, 0, radius);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(imgSource, 0, 0, outW, outH);
          ctx.restore();
        } else if (tool.slug === "border-frame-image") {
          const borderW = Math.round(20 * (intensity / 100) * scale);
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, outW, outH);
          ctx.drawImage(imgSource, borderW, borderW, outW - borderW * 2, outH - borderW * 2);
        } else if (tool.slug === "vignette-shadow-image") {
          ctx.drawImage(imgSource, 0, 0, outW, outH);
          const grad = ctx.createRadialGradient(
            outW / 2,
            outH / 2,
            outW * 0.3,
            outW / 2,
            outH / 2,
            outW * 0.7
          );
          grad.addColorStop(0, "rgba(0,0,0,0)");
          grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, (intensity / 100) * 0.65)})`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, outW, outH);
        } else if (tool.slug === "flip-mirror-image") {
          ctx.save();
          ctx.translate(outW, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(imgSource, 0, 0, outW, outH);
          ctx.restore();
        } else {
          ctx.drawImage(imgSource, 0, 0, outW, outH);
        }
      }

      const previewScheduler = createPreviewScheduler(() => {
        if (!sourceImage || !previewProxy) return;
        const canvas = sec.querySelector("#genCanvas");
        applyFilter(canvas, previewProxy.source, previewProxy.scale);
      });

      sec.querySelector("#genIntensity").addEventListener("input", () => {
        syncGenLabels();
        previewScheduler.schedule();
      });

      bottomBar.querySelector("#genReset").addEventListener("click", () => {
        previewScheduler.cancel();
        sourceImage = null;
        previewProxy = null;
        sec.style.display = "none";
        bottomBar.style.display = "none";
      });

      bottomBar.querySelector("#genDownload").addEventListener("click", () => {
        exportFullResCanvas(applyFilter, sourceImage, `${tool.slug}-photo.png`, "Image downloaded successfully!", "image/png");
      });

      container.appendChild(dropzone);
      container.appendChild(sec);
      container.appendChild(bottomBar);
    }
  }


  // -------------------------------------------------------------
  // Application Bootstrap
  // -------------------------------------------------------------
  function init() {
    initTheme();
    renderList();
    setupFilters();
    handleRouting();
    window.addEventListener("hashchange", handleRouting);
    window.addEventListener("popstate", handleRouting);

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
