/**
 * INFIPDF — Conversion Tools Module
 * Tools: scan-to-pdf, image-to-pdf, pdf-to-image, convert-image,
 *        svg-to-png, favicon-generator, extract-pdf-images
 */
(function () {
  "use strict";

  const INFIPDF = window.INFIPDF;
  if (!INFIPDF) return;

  const {
    registerTool,
    ensureLibs,
    registerCleanup,
    esc,
    formatBytes,
    renderControlField,
    debounce,
    canvasToBytes,
    createDropzone,
    triggerDownload,
    showToast
  } = INFIPDF;

  function createUrlTracker() {
    let urls = [];
    return {
      track(url) {
        if (url) urls.push(url);
        return url;
      },
      revoke(url) {
        if (!url) return;
        urls = urls.filter((u) => u !== url);
        try { URL.revokeObjectURL(url); } catch (e) {}
      },
      revokeAll() {
        urls.forEach((u) => {
          try { URL.revokeObjectURL(u); } catch (e) {}
        });
        urls = [];
      }
    };
  }

  // =============================================================
  // TOOL: CAMERA DOCUMENT SCANNER (SCAN TO PDF)
  // =============================================================
  registerTool("scan-to-pdf", function (container) {
    let activeStream = null;
    let scannedPages = [];
    let currentFacingMode = "environment";
    let disposed = false;
    const urls = createUrlTracker();

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Document Camera Viewfinder</h4>
        <div id="scanErrorBanner" style="display:none;padding:12px 16px;background:var(--status-danger-bg, rgba(185,28,28,0.10));border:1px solid var(--status-danger, #B91C1C);border-radius:12px;margin-bottom:12px;font-size:13px;color:var(--status-danger, #B91C1C);font-weight:600;"></div>
        <div class="scanner-video-wrap">
          <video id="scanVideo" autoplay playsinline muted></video>
          <button class="scanner-capture-btn" id="scanCaptureBtn" title="Capture Document Page" aria-label="Capture document page" type="button"></button>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:10px;flex-wrap:wrap;">
          <label for="scanBwToggle" style="font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px;cursor:pointer;">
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

    function stopActiveStream() {
      if (activeStream) {
        try {
          activeStream.getTracks().forEach((t) => t.stop());
        } catch (e) {}
        activeStream = null;
      }
      if (video) {
        try { video.pause(); } catch (e) {}
        video.srcObject = null;
      }
    }

    registerCleanup(() => {
      disposed = true;
      stopActiveStream();
      urls.revokeAll();
      scannedPages = [];
    });

    async function startCamera() {
      if (disposed) return;
      const errorBanner = wrap.querySelector("#scanErrorBanner");
      const captureBtn = wrap.querySelector("#scanCaptureBtn");
      try {
        stopActiveStream();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error("Camera access is not supported in this browser or context.");
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: currentFacingMode, width: { ideal: 1920 }, height: { ideal: 1080 } }
        });
        if (disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        activeStream = stream;
        video.srcObject = activeStream;
        if (errorBanner) errorBanner.style.display = "none";
        if (captureBtn) captureBtn.style.display = "block";
      } catch (err) {
        if (disposed) return;
        const msg = err.name === "NotAllowedError"
          ? "Camera permission denied. Please allow camera access in your browser settings and reload."
          : err.name === "NotFoundError"
          ? "No camera found. Please connect a camera and try again."
          : "Camera unavailable: " + (err && err.message ? err.message : String(err));
        if (errorBanner) {
          errorBanner.textContent = "⚠ " + msg;
          errorBanner.style.display = "block";
        }
        if (captureBtn) captureBtn.style.display = "none";
        showToast("Camera error: " + (err && err.name ? err.name : "Unavailable"));
      }
    }

    startCamera();

    wrap.querySelector("#scanCameraToggle").addEventListener("click", () => {
      currentFacingMode = currentFacingMode === "environment" ? "user" : "environment";
      startCamera();
    });

    wrap.querySelector("#scanCaptureBtn").addEventListener("click", async () => {
      if (!video.videoWidth || disposed) {
        showToast("Camera initializing, please wait a moment...");
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0);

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

      try {
        const bytes = await canvasToBytes(canvas, "image/jpeg", 0.9);
        canvas.width = 0;
        canvas.height = 0;
        const blob = new Blob([bytes], { type: "image/jpeg" });
        const url = urls.track(URL.createObjectURL(blob));
        if (disposed) {
          urls.revoke(url);
          return;
        }
        scannedPages.push({ bytes, url });
        updateScannedGrid();
        showToast(`Captured Page ${scannedPages.length}!`);
      } catch (err) {
        canvas.width = 0;
        canvas.height = 0;
        showToast("Capture failed: " + (err && err.message ? err.message : String(err)));
      }
    });

    function updateScannedGrid() {
      const grid = wrap.querySelector("#scanThumbGrid");
      const hint = wrap.querySelector("#scanEmptyHint");
      grid.innerHTML = "";
      wrap.querySelector("#scanCount").textContent = scannedPages.length;
      wrap.querySelector("#scanExportPdf").disabled = scannedPages.length === 0;
      if (hint) hint.style.display = scannedPages.length > 0 ? "none" : "block";

      scannedPages.forEach((item, idx) => {
        const card = document.createElement("div");
        card.className = "thumb-card";
        const img = document.createElement("img");
        img.src = item.url;
        img.alt = `Captured page ${idx + 1}`;

        const footer = document.createElement("div");
        footer.className = "thumb-card-footer";
        footer.innerHTML = `
          <span>Page ${idx + 1}</span>
          <button type="button" class="file-btn delete" title="Delete" aria-label="Delete captured page ${idx + 1}">&times;</button>
        `;

        footer.querySelector("button").addEventListener("click", () => {
          const removed = scannedPages.splice(idx, 1)[0];
          if (removed) urls.revoke(removed.url);
          updateScannedGrid();
        });

        card.appendChild(img);
        card.appendChild(footer);
        grid.appendChild(card);
      });
    }

    wrap.querySelector("#scanClear").addEventListener("click", () => {
      urls.revokeAll();
      scannedPages = [];
      updateScannedGrid();
    });

    wrap.querySelector("#scanExportPdf").addEventListener("click", async () => {
      if (scannedPages.length === 0) return;
      const btn = wrap.querySelector("#scanExportPdf");
      btn.disabled = true;
      btn.textContent = "Creating PDF from scans...";

      try {
        await ensureLibs(["pdf-lib"]);
        const { PDFDocument } = window.PDFLib;
        const pdfDoc = await PDFDocument.create();

        for (const item of scannedPages) {
          const img = await pdfDoc.embedJpg(item.bytes);
          const page = pdfDoc.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        }

        const pdfBytes = await pdfDoc.save();
        triggerDownload(new Blob([pdfBytes], { type: "application/pdf" }), "scanned-document.pdf");
        showToast("Scanned PDF downloaded!");
      } catch (err) {
        showToast("Error saving PDF: " + (err && err.message ? err.message : String(err)));
      } finally {
        if (!disposed) {
          btn.disabled = scannedPages.length === 0;
          btn.textContent = "Save Scans to PDF ⚡";
        }
      }
    });
  });

  // =============================================================
  // TOOL: IMAGE TO PDF CONVERTER
  // =============================================================
  registerTool("image-to-pdf", function (container) {
    let images = [];
    const urls = createUrlTracker();

    registerCleanup(() => {
      urls.revokeAll();
      images = [];
    });

    const settingsSec = document.createElement("div");
    settingsSec.className = "wb-section";
    settingsSec.style.display = "none";
    settingsSec.innerHTML = `
      <h4>PDF Page Settings</h4>
      <div class="control-grid">
        ${renderControlField({
          id: "imgPdfSize",
          label: "Page Format",
          controlHtml: `<select id="imgPdfSize">
            <option value="fit" selected>Fit Page to Image Dimensions</option>
            <option value="a4">A4 (210 × 297 mm)</option>
            <option value="letter">US Letter (8.5 × 11 in)</option>
          </select>`
        })}
        ${renderControlField({
          id: "imgPdfOrient",
          label: "Page Orientation",
          controlHtml: `<select id="imgPdfOrient">
            <option value="auto" selected>Auto (Match Image Ratio)</option>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>`
        })}
        ${renderControlField({
          id: "imgPdfMargin",
          label: "Margin Spacing",
          controlHtml: `<select id="imgPdfMargin">
            <option value="0" selected>None (0 pt)</option>
            <option value="15">Small (15 pt)</option>
            <option value="30">Standard (30 pt)</option>
          </select>`
        })}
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

    const dropzone = createDropzone("image/*", true, (files) => {
      const valid = files.filter((f) => !f.type || f.type.startsWith("image/"));
      if (valid.length === 0) {
        showToast("Please select valid image files");
        return;
      }
      images = images.concat(valid);
      updateView();
    });

    function updateView() {
      urls.revokeAll();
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
        const thumbUrl = urls.track(URL.createObjectURL(file));

        item.innerHTML = `
          <span class="file-order">${index + 1}</span>
          <img class="file-thumb" src="${thumbUrl}" alt="Preview of ${esc(file.name)}">
          <div class="file-info">
            <div class="file-name">${esc(file.name)}</div>
            <div class="file-sub">${formatBytes(file.size)}</div>
          </div>
          <div class="file-actions">
            <button type="button" class="file-btn up" title="Move Up" aria-label="Move ${esc(file.name)} up" ${index === 0 ? "disabled" : ""}>▲</button>
            <button type="button" class="file-btn down" title="Move Down" aria-label="Move ${esc(file.name)} down" ${index === images.length - 1 ? "disabled" : ""}>▼</button>
            <button type="button" class="file-btn delete" title="Remove" aria-label="Remove ${esc(file.name)}">&times;</button>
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
      urls.revokeAll();
      updateView();
    });

    bottomBar.querySelector("#imgConvertAction").addEventListener("click", async () => {
      if (images.length === 0) return;
      const btn = bottomBar.querySelector("#imgConvertAction");
      btn.disabled = true;
      btn.textContent = "Generating PDF...";

      try {
        await ensureLibs(["pdf-lib"]);
        const { PDFDocument } = window.PDFLib;
        const pdfDoc = await PDFDocument.create();

        const sizeOption = settingsSec.querySelector("#imgPdfSize").value;
        const orientOption = settingsSec.querySelector("#imgPdfOrient").value;
        const margin = parseInt(settingsSec.querySelector("#imgPdfMargin").value, 10);

        for (const file of images) {
          let embeddedImage = null;

          if (file.type === "image/png") {
            try {
              embeddedImage = await pdfDoc.embedPng(await file.arrayBuffer());
            } catch (e) {}
          } else if (file.type === "image/jpeg" || file.type === "image/jpg") {
            try {
              embeddedImage = await pdfDoc.embedJpg(await file.arrayBuffer());
            } catch (e) {}
          }
          if (!embeddedImage) {
            const bitmap = await createImageBitmap(file);
            const canvas = document.createElement("canvas");
            try {
              canvas.width = bitmap.width;
              canvas.height = bitmap.height;
              const ctx = canvas.getContext("2d");
              ctx.drawImage(bitmap, 0, 0);
              const bytes = await canvasToBytes(canvas, "image/png");
              embeddedImage = await pdfDoc.embedPng(bytes);
            } finally {
              canvas.width = 0;
              canvas.height = 0;
              if (bitmap.close) bitmap.close();
            }
          }

          const imgWidth = embeddedImage.width;
          const imgHeight = embeddedImage.height;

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
        showToast("Error creating PDF: " + (err && err.message ? err.message : String(err)));
      } finally {
        btn.disabled = false;
        btn.textContent = "Convert to PDF & Download ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(settingsSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: PDF TO HIGH-RES IMAGES
  // =============================================================
  registerTool("pdf-to-image", function (container) {
    let pdfDoc = null;
    let pageCanvases = [];
    let renderToken = 0;
    let disposed = false;
    const urls = createUrlTracker();

    function clearCanvasesAndThumbs() {
      urls.revokeAll();
      pageCanvases.forEach((c) => {
        c.width = 0;
        c.height = 0;
      });
      pageCanvases = [];
    }

    async function destroyPdfDoc() {
      if (pdfDoc) {
        const doc = pdfDoc;
        pdfDoc = null;
        try { await doc.destroy(); } catch (e) {}
      }
    }

    registerCleanup(() => {
      disposed = true;
      renderToken++;
      clearCanvasesAndThumbs();
      destroyPdfDoc();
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
        ${renderControlField({
          id: "p2iFormat",
          label: "Image Format",
          controlHtml: `<select id="p2iFormat">
            <option value="image/png" selected>PNG (Lossless, Transparent)</option>
            <option value="image/jpeg">JPEG (Compact)</option>
            <option value="image/webp">WEBP (Modern Web)</option>
          </select>`
        })}
        ${renderControlField({
          id: "p2iScale",
          label: "Clarity / Scale",
          controlHtml: `<select id="p2iScale">
            <option value="1.5" selected>Standard (1.5x - 150 DPI)</option>
            <option value="2.0">Crisp HD (2.0x - 200 DPI)</option>
            <option value="1.0">Compact (1.0x - 96 DPI)</option>
          </select>`
        })}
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

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;

      const progressFill = progressWrap.querySelector(".progress-bar-fill");
      progressWrap.style.display = "block";
      progressFill.style.width = "20%";

      try {
        renderToken++;
        clearCanvasesAndThumbs();
        await destroyPdfDoc();
        await ensureLibs(["pdfjs"]);
        if (disposed) return;

        const arrayBuffer = await file.arrayBuffer();
        const doc = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        if (disposed) {
          try { await doc.destroy(); } catch (e) {}
          return;
        }
        pdfDoc = doc;
        progressFill.style.width = "50%";
        await renderAllPages();
        progressFill.style.width = "100%";
        setTimeout(() => {
          if (!disposed) progressWrap.style.display = "none";
        }, 400);
      } catch (err) {
        console.error(err);
        await destroyPdfDoc();
        showToast("Failed to load PDF: " + (err && err.message ? err.message : String(err)));
        progressWrap.style.display = "none";
      }
    });

    async function renderAllPages() {
      if (!pdfDoc || disposed) return;
      const myToken = ++renderToken;
      clearCanvasesAndThumbs();

      const numPages = pdfDoc.numPages;
      previewSec.querySelector("#p2iCount").textContent = numPages;
      const grid = previewSec.querySelector("#p2iThumbGrid");
      grid.innerHTML = "";

      const scale = parseFloat(previewSec.querySelector("#p2iScale").value) || 1.5;

      for (let i = 1; i <= numPages; i++) {
        if (myToken !== renderToken || disposed || !pdfDoc) return;
        const page = await pdfDoc.getPage(i);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext("2d");

        await page.render({ canvasContext: ctx, viewport }).promise;
        if (typeof page.cleanup === "function") page.cleanup();

        if (myToken !== renderToken || disposed) {
          canvas.width = 0;
          canvas.height = 0;
          return;
        }

        const thumbBlob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.75));
        if (myToken !== renderToken || disposed) {
          canvas.width = 0;
          canvas.height = 0;
          return;
        }

        pageCanvases.push(canvas);

        const card = document.createElement("div");
        card.className = "thumb-card";
        const miniImg = document.createElement("img");
        miniImg.alt = `Page ${i} preview`;
        if (thumbBlob) {
          miniImg.src = urls.track(URL.createObjectURL(thumbBlob));
        }

        const footer = document.createElement("div");
        footer.className = "thumb-card-footer";
        footer.innerHTML = `
          <span>Page ${i}</span>
          <button class="cpl" style="font-size:11px;padding:3px 8px;" type="button" aria-label="Save page ${i} as image">Save</button>
        `;

        footer.querySelector("button").addEventListener("click", () => {
          const mime = previewSec.querySelector("#p2iFormat").value;
          const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
          canvas.toBlob((blob) => {
            if (!blob) {
              showToast("Export failed");
              return;
            }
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

    bottomBar.querySelector("#p2iChangePdf").addEventListener("click", async () => {
      renderToken++;
      clearCanvasesAndThumbs();
      await destroyPdfDoc();
      previewSec.querySelector("#p2iThumbGrid").innerHTML = "";
      previewSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#p2iDownloadZip").addEventListener("click", async () => {
      if (pageCanvases.length === 0) return;
      const btn = bottomBar.querySelector("#p2iDownloadZip");
      btn.disabled = true;
      btn.textContent = "Packaging ZIP...";

      try {
        await ensureLibs(["jszip"]);
        const zip = new window.JSZip();
        const mime = previewSec.querySelector("#p2iFormat").value;
        const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";

        for (let i = 0; i < pageCanvases.length; i++) {
          const canvas = pageCanvases[i];
          const blob = await new Promise((res) => canvas.toBlob(res, mime, 0.92));
          if (blob) zip.file(`page-${i + 1}.${ext}`, blob);
        }

        const zipBlob = await zip.generateAsync({ type: "blob" });
        triggerDownload(zipBlob, "pdf-extracted-images.zip");
        showToast("ZIP archive downloaded!");
      } catch (err) {
        console.error(err);
        showToast("Error creating ZIP: " + (err && err.message ? err.message : String(err)));
      } finally {
        btn.disabled = false;
        btn.textContent = "Download All Pages (ZIP) 📦";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(progressWrap);
    container.appendChild(previewSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: UNIVERSAL IMAGE CONVERTER
  // =============================================================
  registerTool("convert-image", function (container) {
    let images = [];

    registerCleanup(() => {
      images = [];
    });

    const convSec = document.createElement("div");
    convSec.className = "wb-section";
    convSec.style.display = "none";
    convSec.innerHTML = `
      <h4>Target Format &amp; Settings</h4>
      <div class="control-grid">
        ${renderControlField({
          id: "convTarget",
          label: "Convert To",
          controlHtml: `<select id="convTarget">
            <option value="image/png" selected>PNG (Portable Network Graphics)</option>
            <option value="image/jpeg">JPEG / JPG</option>
            <option value="image/webp">WEBP (Modern Compressed)</option>
          </select>`
        })}
        ${renderControlField({
          id: "convQuality",
          label: "Quality (JPEG / WEBP)",
          valueId: "convQualityVal",
          valueText: "90%",
          controlHtml: `<input type="range" id="convQuality" min="20" max="100" value="90">`
        })}
        ${renderControlField({
          id: "convBgColor",
          label: "Background Fill (for JPEG)",
          controlHtml: `<input type="color" id="convBgColor" value="#ffffff" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">`
        })}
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

    const dropzone = createDropzone("image/*", true, (files) => {
      const valid = files.filter((f) => !f.type || f.type.startsWith("image/"));
      if (valid.length === 0) {
        showToast("Please select valid image files");
        return;
      }
      images = images.concat(valid);
      updateConvList();
    });

    convSec.querySelector("#convQuality").addEventListener("input", (e) => {
      convSec.querySelector("#convQualityVal").textContent = e.target.value + "%";
    });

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
            <div class="file-sub">${formatBytes(file.size)} &middot; ${esc(file.type || "image")}</div>
          </div>
          <button type="button" class="file-btn delete" title="Remove" aria-label="Remove ${esc(file.name)}">&times;</button>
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

    async function rasterizeFile(file, targetMime, quality, bgColor) {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      try {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        if (targetMime === "image/jpeg") {
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(bitmap, 0, 0);
        return await new Promise((res) => canvas.toBlob(res, targetMime, quality));
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        if (bitmap.close) bitmap.close();
      }
    }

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
          const blob = await rasterizeFile(file, targetMime, quality, bgColor);
          if (!blob) throw new Error("Failed to encode image");
          const dotIdx = file.name.lastIndexOf(".");
          const baseName = dotIdx > 0 ? file.name.substring(0, dotIdx) : "converted";
          triggerDownload(blob, `${baseName}.${ext}`);
          showToast("Image converted and downloaded!");
        } else {
          await ensureLibs(["jszip"]);
          const zip = new window.JSZip();
          for (let i = 0; i < images.length; i++) {
            const file = images[i];
            const blob = await rasterizeFile(file, targetMime, quality, bgColor);
            const dotIdx = file.name.lastIndexOf(".");
            const baseName = dotIdx > 0 ? file.name.substring(0, dotIdx) : `image-${i + 1}`;
            if (blob) zip.file(`${baseName}.${ext}`, blob);
          }

          const zipBlob = await zip.generateAsync({ type: "blob" });
          triggerDownload(zipBlob, "converted-images.zip");
          showToast("Batch conversion ZIP downloaded!");
        }
      } catch (err) {
        console.error(err);
        showToast("Error converting images: " + (err && err.message ? err.message : String(err)));
      } finally {
        btn.disabled = false;
        btn.textContent = "Convert & Download ⚡";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(convSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: SVG TO PNG / RASTER
  // =============================================================
  registerTool("svg-to-png", function (container) {
    let svgObjectUrl = null;
    let naturalW = 1024;
    let naturalH = 1024;
    let targetW = 2048;
    let targetH = 2048;
    let outFormat = "image/png";
    let transparentBg = true;
    let bgColor = "#FFFFFF";
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      svgObjectUrl = null;
    });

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
            <label for="svgRes1024"><input type="radio" id="svgRes1024" name="svgRes" value="1024"> 1024px</label>
            <label for="svgRes2048"><input type="radio" id="svgRes2048" name="svgRes" value="2048" checked> 2048px (2K)</label>
            <label for="svgRes4096"><input type="radio" id="svgRes4096" name="svgRes" value="4096"> 4096px (4K)</label>
          </div>
        </div>
        <div class="inspector-section">
          <h4>Output Format &amp; Background</h4>
          ${renderControlField({
            id: "svgFormatSelect",
            label: "File Format",
            controlHtml: `<select id="svgFormatSelect">
              <option value="image/png" selected>PNG (Lossless &amp; Transparency)</option>
              <option value="image/jpeg">JPEG (Compressed)</option>
              <option value="image/webp">WebP (Modern Web)</option>
            </select>`
          })}
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">
            <label for="svgTransCheck" style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="svgTransCheck" checked> Transparent Background
            </label>
            <div id="svgBgWrap" style="display:none;align-items:center;gap:8px;">
              <label for="svgBgColor" style="font-size:12px;font-weight:700;">Color:</label>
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

    const dz = createDropzone(".svg,image/svg+xml", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        const svgText = await file.text();
        if (disposed) return;

        const parser = new DOMParser();
        const doc = parser.parseFromString(svgText, "image/svg+xml");
        const svgEl = doc.querySelector("svg");

        if (svgEl) {
          const vb = svgEl.getAttribute("viewBox");
          if (vb) {
            const parts = vb.trim().split(/\s+|,/).map(parseFloat);
            if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
              naturalW = parts[2];
              naturalH = parts[3];
            }
          } else {
            naturalW = parseFloat(svgEl.getAttribute("width")) || 1024;
            naturalH = parseFloat(svgEl.getAttribute("height")) || 1024;
          }
        }

        urls.revoke(svgObjectUrl);
        svgObjectUrl = urls.track(URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" })));
        wrap.querySelector("#svgDropzone").style.display = "none";
        wrap.querySelector("#svgStageWrap").style.display = "block";
        wrap.querySelector("#svgExportBtn").disabled = false;
        const checkedRes = wrap.querySelector('input[name="svgRes"]:checked');
        updateResolution(parseInt(checkedRes ? checkedRes.value : "2048", 10));
      } catch (err) {
        showToast("Failed to read SVG: " + (err && err.message ? err.message : String(err)));
      }
    });
    wrap.querySelector("#svgDropzone").appendChild(dz);

    function updateResolution(maxDim) {
      const aspect = naturalW / (naturalH || 1);
      if (aspect >= 1) {
        targetW = maxDim;
        targetH = Math.max(1, Math.round(maxDim / aspect));
      } else {
        targetH = maxDim;
        targetW = Math.max(1, Math.round(maxDim * aspect));
      }
      renderSvgToCanvas();
    }

    function renderSvgToCanvas() {
      if (!svgObjectUrl || disposed) return;
      const img = new Image();
      img.onload = () => {
        if (disposed) return;
        canvas.width = targetW;
        canvas.height = targetH;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (!transparentBg) {
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        ctx.drawImage(img, 0, 0, targetW, targetH);
      };
      img.onerror = () => {
        showToast("Could not render SVG file");
      };
      img.src = svgObjectUrl;
    }

    const debouncedRenderSvg = debounce(renderSvgToCanvas, 80);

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
      debouncedRenderSvg();
    });

    wrap.querySelector("#svgExportBtn").addEventListener("click", () => {
      if (!canvas.width || !canvas.height) return;
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            showToast("Export failed");
            return;
          }
          const ext = outFormat === "image/jpeg" ? "jpg" : outFormat === "image/webp" ? "webp" : "png";
          triggerDownload(blob, `vector-rasterized.${ext}`);
          showToast("Rasterized image downloaded!");
        },
        outFormat,
        0.92
      );
    });
  });

  // =============================================================
  // TOOL: FAVICON & APP ICON GENERATOR
  // =============================================================
  registerTool("favicon-generator", function (container) {
    let sourceBitmap = null;
    let disposed = false;

    function closeBitmap() {
      if (sourceBitmap && sourceBitmap.close) {
        try { sourceBitmap.close(); } catch (e) {}
      }
      sourceBitmap = null;
    }

    registerCleanup(() => {
      disposed = true;
      closeBitmap();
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

    const dropzone = createDropzone("image/*", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        const bitmap = await createImageBitmap(file);
        if (disposed) {
          if (bitmap.close) bitmap.close();
          return;
        }
        closeBitmap();
        sourceBitmap = bitmap;
        sec.style.display = "block";
        bottomBar.style.display = "flex";
        renderPreviews();
      } catch (err) {
        showToast("Could not decode image: " + (err && err.message ? err.message : String(err)));
      }
    });

    const sizes = [16, 32, 48, 180, 512];

    function renderPreviews() {
      if (!sourceBitmap) return;
      const row = sec.querySelector("#favPreviewRow");
      row.innerHTML = "";
      sizes.forEach((s) => {
        const itemWrap = document.createElement("div");
        itemWrap.style.textAlign = "center";
        const c = document.createElement("canvas");
        c.width = s;
        c.height = s;
        c.style.width = Math.min(64, s) + "px";
        c.style.height = Math.min(64, s) + "px";
        c.style.border = "1px solid var(--line)";
        c.style.borderRadius = "8px";
        const ctx = c.getContext("2d");
        ctx.drawImage(sourceBitmap, 0, 0, s, s);

        itemWrap.appendChild(c);
        const lbl = document.createElement("div");
        lbl.style.fontSize = "11px";
        lbl.style.color = "var(--muted)";
        lbl.textContent = `${s}x${s}`;
        itemWrap.appendChild(lbl);
        row.appendChild(itemWrap);
      });
    }

    bottomBar.querySelector("#favReset").addEventListener("click", () => {
      closeBitmap();
      sec.querySelector("#favPreviewRow").innerHTML = "";
      sec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#favDownload").addEventListener("click", async () => {
      if (!sourceBitmap) return;
      const btn = bottomBar.querySelector("#favDownload");
      btn.disabled = true;
      btn.textContent = "Generating icons...";

      try {
        await ensureLibs(["jszip"]);
        const zip = new window.JSZip();
        for (const s of sizes) {
          const c = document.createElement("canvas");
          c.width = s;
          c.height = s;
          const ctx = c.getContext("2d");
          ctx.drawImage(sourceBitmap, 0, 0, s, s);
          const blob = await new Promise((res) => c.toBlob(res, "image/png"));
          c.width = 0;
          c.height = 0;
          const name = s === 180 ? "apple-touch-icon.png" : s === 512 ? "android-chrome-512x512.png" : `favicon-${s}x${s}.png`;
          if (blob) zip.file(name, blob);
        }

        const zipBlob = await zip.generateAsync({ type: "blob" });
        triggerDownload(zipBlob, "favicon-package.zip");
        showToast("Complete Favicon suite downloaded!");
      } catch (err) {
        console.error(err);
        showToast("Error: " + (err && err.message ? err.message : String(err)));
      } finally {
        btn.disabled = false;
        btn.textContent = "Download Favicon Suite (ZIP) 📦";
      }
    });

    container.appendChild(dropzone);
    container.appendChild(sec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: EXTRACT EMBEDDED IMAGES FROM PDF
  // =============================================================
  registerTool("extract-pdf-images", function (container) {
    let activePdf = null;
    let extractedPages = [];
    let scanToken = 0;
    let disposed = false;
    const urls = createUrlTracker();

    async function destroyPdf() {
      if (activePdf) {
        const doc = activePdf;
        activePdf = null;
        try { await doc.destroy(); } catch (e) {}
      }
    }

    registerCleanup(() => {
      disposed = true;
      scanToken++;
      urls.revokeAll();
      extractedPages = [];
      destroyPdf();
    });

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

    function showGalleryMessage(text, color) {
      const gallery = wrap.querySelector("#extGallery");
      gallery.innerHTML = "";
      const p = document.createElement("p");
      p.style.color = color || "var(--muted)";
      p.textContent = text;
      gallery.appendChild(p);
    }

    async function renderFullPagePngBlob(pageNum) {
      if (!activePdf) throw new Error("PDF is no longer loaded");
      const page = await activePdf.getPage(pageNum);
      const vp = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      try {
        const ctx = canvas.getContext("2d");
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
        if (!blob) throw new Error("Failed to encode page image");
        return blob;
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        if (typeof page.cleanup === "function") page.cleanup();
      }
    }

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      const myToken = ++scanToken;

      urls.revokeAll();
      extractedPages = [];
      await destroyPdf();

      wrap.querySelector("#extInfo").textContent = "";
      wrap.querySelector("#extZipBtn").textContent = "Download All as ZIP (0) ⚡";
      wrap.querySelector("#extZipBtn").disabled = true;
      showGalleryMessage("Scanning PDF pages and generating previews...", "var(--muted)");
      wrap.querySelector("#extResults").style.display = "block";
      wrap.querySelector("#extBottomBar").style.display = "flex";

      try {
        await ensureLibs(["pdfjs"]);
        if (disposed || myToken !== scanToken) return;

        const buf = await f.arrayBuffer();
        const doc = await window.pdfjsLib.getDocument({ data: buf }).promise;
        if (disposed || myToken !== scanToken) {
          try { await doc.destroy(); } catch (e) {}
          return;
        }
        activePdf = doc;
        const totalPages = doc.numPages;

        for (let p = 1; p <= totalPages; p++) {
          if (disposed || myToken !== scanToken) return;
          const page = await doc.getPage(p);
          const fullVp = page.getViewport({ scale: 2.0 });
          const baseVp = page.getViewport({ scale: 1.0 });
          const maxDim = Math.max(baseVp.width, baseVp.height, 1);
          const thumbScale = Math.min(1, 320 / maxDim);
          const thumbVp = page.getViewport({ scale: thumbScale });

          const thumbCanvas = document.createElement("canvas");
          thumbCanvas.width = Math.max(1, Math.round(thumbVp.width));
          thumbCanvas.height = Math.max(1, Math.round(thumbVp.height));
          let thumbBlob = null;
          try {
            const ctx = thumbCanvas.getContext("2d");
            await page.render({ canvasContext: ctx, viewport: thumbVp }).promise;
            thumbBlob = await new Promise((res) => thumbCanvas.toBlob(res, "image/jpeg", 0.8));
          } finally {
            thumbCanvas.width = 0;
            thumbCanvas.height = 0;
            if (typeof page.cleanup === "function") page.cleanup();
          }

          if (disposed || myToken !== scanToken) return;
          const thumbUrl = thumbBlob ? urls.track(URL.createObjectURL(thumbBlob)) : "";
          extractedPages.push({
            pageNum: p,
            width: Math.round(fullVp.width),
            height: Math.round(fullVp.height),
            thumbUrl
          });
        }

        if (disposed || myToken !== scanToken) return;
        wrap.querySelector("#extInfo").textContent = `Found ${extractedPages.length} High-Res Page Images across ${totalPages} pages`;
        wrap.querySelector("#extZipBtn").textContent = `Download All (${extractedPages.length}) as ZIP ⚡`;
        wrap.querySelector("#extZipBtn").disabled = extractedPages.length === 0;
        renderGallery();
      } catch (err) {
        await destroyPdf();
        if (disposed || myToken !== scanToken) return;
        const msg = err && err.message ? err.message : String(err);
        showGalleryMessage("Extraction error: " + msg, "var(--status-danger, #B91C1C)");
      }
    });

    wrap.querySelector("#extDropzone").appendChild(dz);

    function renderGallery() {
      const gallery = wrap.querySelector("#extGallery");
      gallery.innerHTML = "";
      extractedPages.forEach((item) => {
        const card = document.createElement("div");
        card.className = "extract-card";

        const img = document.createElement("img");
        if (item.thumbUrl) img.src = item.thumbUrl;
        img.alt = `Page ${item.pageNum}`;

        const meta = document.createElement("span");
        meta.className = "extract-meta";
        meta.textContent = `Page ${item.pageNum} · ${item.width}×${item.height}px`;

        const dlBtn = document.createElement("button");
        dlBtn.className = "btn btn-secondary";
        dlBtn.type = "button";
        dlBtn.textContent = "Download PNG";
        dlBtn.setAttribute("aria-label", `Download Page ${item.pageNum} PNG`);

        dlBtn.addEventListener("click", async () => {
          dlBtn.disabled = true;
          dlBtn.textContent = "Rendering...";
          try {
            const blob = await renderFullPagePngBlob(item.pageNum);
            triggerDownload(blob, `page-${item.pageNum}-image.png`);
            showToast(`Downloaded Page ${item.pageNum} image!`);
          } catch (err) {
            showToast("Download error: " + (err && err.message ? err.message : String(err)));
          } finally {
            dlBtn.disabled = false;
            dlBtn.textContent = "Download PNG";
          }
        });

        card.appendChild(img);
        card.appendChild(meta);
        card.appendChild(dlBtn);
        gallery.appendChild(card);
      });
    }

    wrap.querySelector("#extZipBtn").addEventListener("click", async () => {
      if (extractedPages.length === 0 || !activePdf) return;
      const btn = wrap.querySelector("#extZipBtn");
      btn.disabled = true;
      btn.textContent = "Compressing ZIP...";

      try {
        await ensureLibs(["jszip"]);
        const zip = new window.JSZip();
        for (let i = 0; i < extractedPages.length; i++) {
          if (disposed || !activePdf) return;
          const item = extractedPages[i];
          const blob = await renderFullPagePngBlob(item.pageNum);
          zip.file(`image-page-${item.pageNum}.png`, blob);
        }
        const content = await zip.generateAsync({ type: "blob" });
        triggerDownload(content, "extracted-pdf-images.zip");
        showToast("ZIP bundle downloaded!");
      } catch (err) {
        showToast("ZIP error: " + (err && err.message ? err.message : String(err)));
      } finally {
        if (!disposed) {
          btn.disabled = extractedPages.length === 0;
          btn.textContent = `Download All (${extractedPages.length}) as ZIP ⚡`;
        }
      }
    });

    wrap.querySelector("#extReset").addEventListener("click", async () => {
      scanToken++;
      urls.revokeAll();
      extractedPages = [];
      await destroyPdf();
      wrap.querySelector("#extGallery").innerHTML = "";
      wrap.querySelector("#extResults").style.display = "none";
      wrap.querySelector("#extBottomBar").style.display = "none";
    });
  });
})();
