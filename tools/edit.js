/**
 * INFIPDF — Creative & Edit Tools Module
 * Tools: qr-barcode-studio, image-filters, censor-blur-image,
 *        black-and-white-image, sharpen-image, noise-grain-image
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
    debounce,
    canvasToBytes,
    createPreviewScheduler,
    createPreviewProxy,
    ensureCanvasSize,
    exportFullResCanvas,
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

  function loadImageFile(file, urls, onLoad) {
    const url = urls.track(URL.createObjectURL(file));
    const img = new Image();
    img.onload = () => onLoad(img, url);
    img.onerror = () => {
      urls.revoke(url);
      showToast("Could not decode image file");
    };
    img.src = url;
  }

  function downloadCanvasBlob(canvas, filename, mime, quality, toastMsg) {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          showToast("Export failed");
          return;
        }
        triggerDownload(blob, filename);
        if (toastMsg) showToast(toastMsg);
      },
      mime || "image/png",
      quality
    );
  }

  // =============================================================
  // TOOL: QR CODE GENERATOR & STAMPER
  // =============================================================
  registerTool("qr-barcode-studio", function (container) {
    let disposed = false;
    let qrReady = false;
    let pdfArrayBuffer = null;
    let pdfFileName = "";
    let pdfPageCount = 0;

    registerCleanup(() => {
      disposed = true;
      pdfArrayBuffer = null;
      pdfFileName = "";
      pdfPageCount = 0;
    });

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>QR Code Generator &amp; Designer</h4>
        <div class="control-grid">
          <div class="control-field" style="grid-column:span 2;">
            <label for="qrText">Text, Website URL, or Wi-Fi String</label>
            <input type="text" id="qrText" value="https://infipdf.studio" placeholder="Enter URL, text, phone...">
          </div>
          <div class="control-field">
            <label for="qrDark">QR Code Color (Dark)</label>
            <input type="color" id="qrDark" value="#14120E" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
          </div>
          <div class="control-field">
            <label for="qrLight">Background Color (Light)</label>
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

      <div class="wb-section" style="margin-top:14px;">
        <h4>Stamp QR Code onto a PDF Document (Optional)</h4>
        <div id="qrPdfDropzone"></div>
        <div id="qrPdfControls" style="display:none;margin-top:12px;">
          <p id="qrPdfInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:10px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label for="qrPdfPage">Target Page</label>
              <input type="number" id="qrPdfPage" min="1" value="1">
            </div>
            <div class="control-field">
              <label for="qrPdfPos">Placement Corner</label>
              <select id="qrPdfPos">
                <option value="bottom-right" selected>Bottom Right</option>
                <option value="bottom-left">Bottom Left</option>
                <option value="top-right">Top Right</option>
                <option value="top-left">Top Left</option>
                <option value="center">Center</option>
              </select>
            </div>
            <div class="control-field">
              <label for="qrPdfSize">Stamp Size (pt)</label>
              <input type="number" id="qrPdfSize" min="36" max="300" value="96">
            </div>
          </div>
          <div class="wb-bottom-bar" style="margin-top:12px;">
            <button class="btn btn-secondary" id="qrPdfResetBtn" type="button">Remove PDF</button>
            <button class="btn btn-primary" id="qrPdfStampBtn" type="button">Stamp QR onto PDF &amp; Download ⚡</button>
          </div>
        </div>
      </div>
    `;

    container.appendChild(wrap);

    const target = wrap.querySelector("#qrRealTarget");

    function showQrStatus(msg) {
      target.innerHTML = "";
      const p = document.createElement("p");
      p.style.fontSize = "12px";
      p.style.color = "#4A4338";
      p.style.margin = "16px";
      p.textContent = msg;
      target.appendChild(p);
    }

    function generate() {
      if (!qrReady || disposed || !window.QRCode) return;
      const text = wrap.querySelector("#qrText").value.trim() || "https://infipdf.studio";
      const dark = wrap.querySelector("#qrDark").value;
      const light = wrap.querySelector("#qrLight").value;

      target.innerHTML = "";
      new window.QRCode(target, {
        text,
        width: 256,
        height: 256,
        colorDark: dark,
        colorLight: light,
        correctLevel: window.QRCode.CorrectLevel.H
      });
    }

    const debouncedGenerate = debounce(generate, 100);

    showQrStatus("Loading QR engine...");
    ensureLibs(["qrcode"])
      .then(() => {
        if (disposed) return;
        qrReady = true;
        generate();
      })
      .catch((err) => {
        if (disposed) return;
        showQrStatus("Unable to load QR library: " + (err && err.message ? err.message : String(err)));
      });

    wrap.querySelector("#qrText").addEventListener("input", debouncedGenerate);
    wrap.querySelector("#qrDark").addEventListener("input", debouncedGenerate);
    wrap.querySelector("#qrLight").addEventListener("input", debouncedGenerate);

    function getQrCanvasOrImg() {
      return target.querySelector("canvas") || target.querySelector("img");
    }

    async function getQrPngBlob() {
      const item = getQrCanvasOrImg();
      if (!item) return null;
      if (item.tagName.toLowerCase() === "canvas") {
        return await new Promise((res) => item.toBlob(res, "image/png"));
      }
      return await (await fetch(item.src)).blob();
    }

    async function getQrPngBytes() {
      const item = getQrCanvasOrImg();
      if (!item) return null;
      if (item.tagName.toLowerCase() === "canvas") {
        return await canvasToBytes(item, "image/png");
      }
      const c = document.createElement("canvas");
      c.width = item.naturalWidth || 256;
      c.height = item.naturalHeight || 256;
      c.getContext("2d").drawImage(item, 0, 0, c.width, c.height);
      try {
        return await canvasToBytes(c, "image/png");
      } finally {
        c.width = 0;
        c.height = 0;
      }
    }

    wrap.querySelector("#qrDownloadBtn").addEventListener("click", async () => {
      const blob = await getQrPngBlob();
      if (!blob) {
        showToast("QR code is not ready yet");
        return;
      }
      triggerDownload(blob, "qrcode.png");
      showToast("QR Code downloaded!");
    });

    wrap.querySelector("#qrCopyBtn").addEventListener("click", async () => {
      try {
        const blob = await getQrPngBlob();
        if (!blob) return;
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        showToast("QR Code copied to clipboard!");
      } catch (e) {
        showToast("Download instead (clipboard restricted)");
      }
    });

    const pdfDz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") {
        showToast("Please select a PDF file to stamp");
        return;
      }
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;
        const buf = await f.arrayBuffer();
        const doc = await window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
        if (disposed) return;
        pdfArrayBuffer = buf;
        pdfFileName = f.name;
        pdfPageCount = doc.getPageCount();
        const pageInput = wrap.querySelector("#qrPdfPage");
        pageInput.max = String(pdfPageCount);
        pageInput.value = "1";
        wrap.querySelector("#qrPdfInfo").textContent = `${pdfFileName} (${pdfPageCount} page${pdfPageCount === 1 ? "" : "s"})`;
        wrap.querySelector("#qrPdfControls").style.display = "block";
      } catch (err) {
        showToast("Failed to load PDF: " + (err && err.message ? err.message : String(err)));
      }
    });
    wrap.querySelector("#qrPdfDropzone").appendChild(pdfDz);

    wrap.querySelector("#qrPdfResetBtn").addEventListener("click", () => {
      pdfArrayBuffer = null;
      pdfFileName = "";
      pdfPageCount = 0;
      wrap.querySelector("#qrPdfControls").style.display = "none";
    });

    wrap.querySelector("#qrPdfStampBtn").addEventListener("click", async () => {
      if (!pdfArrayBuffer || !qrReady) return;
      const btn = wrap.querySelector("#qrPdfStampBtn");
      btn.disabled = true;
      btn.textContent = "Stamping PDF...";

      try {
        await ensureLibs(["pdf-lib", "qrcode"]);
        const qrBytes = await getQrPngBytes();
        if (!qrBytes) throw new Error("QR Code not generated yet");

        const { PDFDocument } = window.PDFLib;
        const pdfDoc = await PDFDocument.load(pdfArrayBuffer, { ignoreEncryption: true });
        const pngImg = await pdfDoc.embedPng(qrBytes);
        const total = pdfDoc.getPageCount();
        const pageNum = Math.max(1, Math.min(total, parseInt(wrap.querySelector("#qrPdfPage").value, 10) || 1));
        const page = pdfDoc.getPage(pageNum - 1);
        const { width, height } = page.getSize();

        const sizePt = Math.max(24, Math.min(Math.min(width, height) - 20, parseInt(wrap.querySelector("#qrPdfSize").value, 10) || 96));
        const pad = 24;
        const pos = wrap.querySelector("#qrPdfPos").value;

        let x = width - sizePt - pad;
        let y = pad;
        if (pos === "bottom-left") {
          x = pad;
          y = pad;
        } else if (pos === "top-right") {
          x = width - sizePt - pad;
          y = height - sizePt - pad;
        } else if (pos === "top-left") {
          x = pad;
          y = height - sizePt - pad;
        } else if (pos === "center") {
          x = (width - sizePt) / 2;
          y = (height - sizePt) / 2;
        }

        page.drawImage(pngImg, { x, y, width: sizePt, height: sizePt });
        const outBytes = await pdfDoc.save();
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "qr-stamped.pdf");
        showToast("QR code stamped onto PDF!");
      } catch (err) {
        showToast("Stamp error: " + (err && err.message ? err.message : String(err)));
      } finally {
        btn.disabled = false;
        btn.textContent = "Stamp QR onto PDF & Download ⚡";
      }
    });
  });

  // =============================================================
  // TOOL: IMAGE FILTERS & ADJUSTMENTS
  // =============================================================
  registerTool("image-filters", function (container) {
    let sourceImage = null;
    let previewProxy = null;
    let currentSourceUrl = null;
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      currentSourceUrl = null;
      sourceImage = null;
      previewProxy = null;
    });

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Pro Image Filters &amp; Studio Adjustments</h4>
        <div id="fltDropzone"></div>
        <div id="fltOptions" style="display:none;margin-top:14px;">
          <p id="fltFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:8px;"></p>
          <span style="font-size:12px;font-weight:700;color:var(--muted);display:block;margin-bottom:6px;">Instant Look Presets:</span>
          <div class="filter-preset-pills" id="fltPresets">
            <button type="button" class="filter-preset-pill active" data-preset="reset" aria-pressed="true">🔄 Default / Reset</button>
            <button type="button" class="filter-preset-pill" data-preset="vivid" aria-pressed="false">🌟 Vivid Pop</button>
            <button type="button" class="filter-preset-pill" data-preset="vintage" aria-pressed="false">☕ Warm Vintage</button>
            <button type="button" class="filter-preset-pill" data-preset="teal" aria-pressed="false">🎬 Cinema Teal &amp; Orange</button>
            <button type="button" class="filter-preset-pill" data-preset="bw" aria-pressed="false">🖤 Dramatic B&amp;W</button>
            <button type="button" class="filter-preset-pill" data-preset="pastel" aria-pressed="false">🌸 Pastel Bloom</button>
            <button type="button" class="filter-preset-pill" data-preset="arctic" aria-pressed="false">🧊 Cool Arctic</button>
            <button type="button" class="filter-preset-pill" data-preset="matte" aria-pressed="false">📷 Matte 90s Film</button>
          </div>

          <div class="filter-sliders-grid" style="margin-top:16px;">
            <div class="control-field">
              <label for="slBright">Brightness: <span id="valBright" class="label-val">100%</span></label>
              <input type="range" id="slBright" min="20" max="200" value="100">
            </div>
            <div class="control-field">
              <label for="slContrast">Contrast: <span id="valContrast" class="label-val">100%</span></label>
              <input type="range" id="slContrast" min="30" max="200" value="100">
            </div>
            <div class="control-field">
              <label for="slSat">Saturation: <span id="valSat" class="label-val">100%</span></label>
              <input type="range" id="slSat" min="0" max="250" value="100">
            </div>
            <div class="control-field">
              <label for="slSepia">Sepia / Warmth: <span id="valSepia" class="label-val">0%</span></label>
              <input type="range" id="slSepia" min="0" max="100" value="0">
            </div>
            <div class="control-field">
              <label for="slHue">Hue Shift: <span id="valHue" class="label-val">0°</span></label>
              <input type="range" id="slHue" min="0" max="360" value="0">
            </div>
            <div class="control-field">
              <label for="slBlur">Soft Blur: <span id="valBlur" class="label-val">0px</span></label>
              <input type="range" id="slBlur" min="0" max="15" value="0">
            </div>
            <div class="control-field">
              <label for="slInvert">Invert: <span id="valInvert" class="label-val">0%</span></label>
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
      loadImageFile(f, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        previewProxy = createPreviewProxy(img);
        wrap.querySelector("#fltFileInfo").textContent = `${f.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
        wrap.querySelector("#fltOptions").style.display = "block";
        wrap.querySelector("#fltBottomBar").style.display = "flex";
        syncReadouts();
        previewScheduler.flush();
      });
    });

    wrap.querySelector("#fltDropzone").appendChild(dz);

    const sliderSpecs = [
      { id: "Bright", unit: "%", def: 100 },
      { id: "Contrast", unit: "%", def: 100 },
      { id: "Sat", unit: "%", def: 100 },
      { id: "Sepia", unit: "%", def: 0 },
      { id: "Hue", unit: "°", def: 0 },
      { id: "Blur", unit: "px", def: 0 },
      { id: "Invert", unit: "%", def: 0 }
    ];

    function syncReadouts() {
      sliderSpecs.forEach((s) => {
        const val = wrap.querySelector("#sl" + s.id).value;
        wrap.querySelector("#val" + s.id).textContent = val + s.unit;
      });
    }

    function apply(targetCanvas, imgSource, scale = 1) {
      if (!imgSource || disposed) return;
      const b = wrap.querySelector("#slBright").value;
      const c = wrap.querySelector("#slContrast").value;
      const s = wrap.querySelector("#slSat").value;
      const sep = wrap.querySelector("#slSepia").value;
      const h = wrap.querySelector("#slHue").value;
      const bl = (parseFloat(wrap.querySelector("#slBlur").value) || 0) * scale;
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
      if (!sourceImage || !previewProxy || disposed) return;
      const canvas = wrap.querySelector("#fltCanvas");
      apply(canvas, previewProxy.source, previewProxy.scale);
    });

    sliderSpecs.forEach((s) => {
      wrap.querySelector("#sl" + s.id).addEventListener("input", (e) => {
        wrap.querySelector("#val" + s.id).textContent = e.target.value + s.unit;
        wrap.querySelectorAll(".filter-preset-pill").forEach((p) => {
          p.classList.remove("active");
          p.setAttribute("aria-pressed", "false");
        });
        previewScheduler.schedule();
      });
    });

    const PRESETS = {
      reset: {},
      vivid: { Bright: 110, Contrast: 125, Sat: 150 },
      vintage: { Bright: 95, Contrast: 110, Sat: 80, Sepia: 40 },
      teal: { Bright: 105, Contrast: 135, Sat: 130, Hue: 25 },
      bw: { Bright: 105, Contrast: 140, Sat: 0 },
      pastel: { Bright: 120, Contrast: 85, Sat: 120, Sepia: 10 },
      arctic: { Bright: 105, Contrast: 115, Sat: 90, Hue: 190 },
      matte: { Bright: 100, Contrast: 90, Sat: 90, Sepia: 15 }
    };

    wrap.querySelectorAll(".filter-preset-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll(".filter-preset-pill").forEach((p) => {
          p.classList.remove("active");
          p.setAttribute("aria-pressed", "false");
        });
        pill.classList.add("active");
        pill.setAttribute("aria-pressed", "true");
        const cfg = PRESETS[pill.getAttribute("data-preset")] || {};
        sliderSpecs.forEach((s) => {
          wrap.querySelector("#sl" + s.id).value = cfg[s.id] !== undefined ? cfg[s.id] : s.def;
        });
        syncReadouts();
        previewScheduler.schedule();
      });
    });

    wrap.querySelector("#fltDownloadBtn").addEventListener("click", () => {
      exportFullResCanvas(apply, sourceImage, "filtered-image.png", "Filtered image downloaded!", "image/png");
    });

    wrap.querySelector("#fltResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      urls.revokeAll();
      currentSourceUrl = null;
      wrap.querySelector("#fltOptions").style.display = "none";
      wrap.querySelector("#fltBottomBar").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: CENSOR & BLUR SENSITIVE AREAS
  // =============================================================
  registerTool("censor-blur-image", function (container) {
    let sourceImage = null;
    let currentSourceUrl = null;
    let redactionStyle = "blur";
    let strength = 16;
    let redactions = [];
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let currentDragBox = null;
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      currentSourceUrl = null;
      sourceImage = null;
      redactions = [];
    });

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
              <canvas id="censorCanvas" aria-label="Image redaction canvas; drag to blur or censor areas"></canvas>
            </div>
          </div>
        </div>
      </div>
      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Redaction Style</h4>
          <div class="radio-pill-group">
            <label for="redactBlur"><input type="radio" id="redactBlur" name="redactStyle" value="blur" checked> 🌫️ Gaussian Blur</label>
            <label for="redactPixelate"><input type="radio" id="redactPixelate" name="redactStyle" value="pixelate"> 🔲 Pixelate</label>
            <label for="redactBlack"><input type="radio" id="redactBlack" name="redactStyle" value="black"> ⬛ Solid Black</label>
          </div>
          <div class="control-field" style="margin-top:12px;">
            <label for="censorStrength">Blur / Pixel Size: <span class="label-val" id="valCensorStrength">16</span></label>
            <input type="range" id="censorStrength" min="4" max="40" value="16">
          </div>
        </div>
        <div class="inspector-section">
          <h4>Active Redactions (<span id="redactCount">0</span>)</h4>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-secondary" id="redactUndoBtn" type="button" style="flex:1;height:36px;font-size:12px;">Undo Last</button>
            <button class="btn btn-secondary" id="redactClearBtn" type="button" style="flex:1;height:36px;font-size:12px;">Clear All</button>
          </div>
          <button class="btn btn-secondary" id="censorResetBtn" type="button" style="width:100%;height:36px;font-size:12px;margin-top:8px;">Select New Image</button>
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
      loadImageFile(file, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        redactions = [];
        wrap.querySelector("#redactCount").textContent = "0";
        wrap.querySelector("#censorDropzone").style.display = "none";
        wrap.querySelector("#censorStageWrap").style.display = "block";
        wrap.querySelector("#censorExportBtn").disabled = false;
        canvas.width = sourceImage.naturalWidth;
        canvas.height = sourceImage.naturalHeight;
        redrawCanvas();
      });
    });
    wrap.querySelector("#censorDropzone").appendChild(dz);

    wrap.querySelectorAll('input[name="redactStyle"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        redactionStyle = e.target.value;
      });
    });

    function getCanvasCoords(e) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / (rect.width || 1);
      const scaleY = canvas.height / (rect.height || 1);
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
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
      if (currentDragBox && currentDragBox.w > 4 && currentDragBox.h > 4) {
        redactions.push(currentDragBox);
        wrap.querySelector("#redactCount").textContent = redactions.length;
      }
      currentDragBox = null;
      redrawCanvas();
    });

    function redrawCanvas() {
      if (!sourceImage || disposed) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(sourceImage, 0, 0);
      redactions.forEach((box) => applyRedaction(box));
    }

    function applyRedaction(box) {
      const ix = Math.max(0, Math.floor(box.x));
      const iy = Math.max(0, Math.floor(box.y));
      const iw = Math.min(canvas.width - ix, Math.ceil(box.w));
      const ih = Math.min(canvas.height - iy, Math.ceil(box.h));
      if (iw <= 0 || ih <= 0) return;

      if (box.style === "black") {
        ctx.fillStyle = "#000000";
        ctx.fillRect(ix, iy, iw, ih);
      } else if (box.style === "pixelate") {
        const blockSize = Math.max(4, Math.round((Math.min(iw, ih) / 14) * (strength / 16)));
        const imgData = ctx.getImageData(ix, iy, iw, ih);
        const data = imgData.data;

        for (let py = 0; py < ih; py += blockSize) {
          for (let px = 0; px < iw; px += blockSize) {
            const sampleIdx = (py * iw + px) * 4;
            const r = data[sampleIdx];
            const g = data[sampleIdx + 1];
            const b = data[sampleIdx + 2];
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(ix + px, iy + py, Math.min(blockSize, iw - px), Math.min(blockSize, ih - py));
          }
        }
      } else {
        const offC = document.createElement("canvas");
        offC.width = iw;
        offC.height = ih;
        const offCtx = offC.getContext("2d");
        const blurPx = Math.max(4, Math.round((Math.min(iw, ih) / 14) * (strength / 16)));
        offCtx.filter = `blur(${blurPx}px)`;
        offCtx.drawImage(canvas, ix, iy, iw, ih, 0, 0, iw, ih);
        ctx.drawImage(offC, ix, iy);
        offC.width = 0;
        offC.height = 0;
      }
    }

    const debouncedRedraw = debounce(redrawCanvas, 90);

    wrap.querySelector("#censorStrength").addEventListener("input", (e) => {
      strength = parseInt(e.target.value, 10);
      wrap.querySelector("#valCensorStrength").textContent = String(strength);
      debouncedRedraw();
    });

    wrap.querySelector("#redactUndoBtn").addEventListener("click", () => {
      redactions.pop();
      wrap.querySelector("#redactCount").textContent = redactions.length;
      redrawCanvas();
    });

    wrap.querySelector("#redactClearBtn").addEventListener("click", () => {
      redactions = [];
      wrap.querySelector("#redactCount").textContent = "0";
      redrawCanvas();
    });

    wrap.querySelector("#censorResetBtn").addEventListener("click", () => {
      sourceImage = null;
      redactions = [];
      urls.revokeAll();
      currentSourceUrl = null;
      canvas.width = 0;
      canvas.height = 0;
      wrap.querySelector("#redactCount").textContent = "0";
      wrap.querySelector("#censorDropzone").style.display = "block";
      wrap.querySelector("#censorStageWrap").style.display = "none";
      wrap.querySelector("#censorExportBtn").disabled = true;
    });

    wrap.querySelector("#censorExportBtn").addEventListener("click", () => {
      if (!canvas.width || !canvas.height) return;
      downloadCanvasBlob(canvas, "censored-image.png", "image/png", undefined, "Censored image downloaded!");
    });
  });

  // =============================================================
  // TOOL: B&W, VINTAGE SEPIA & DUOTONE
  // =============================================================
  registerTool("black-and-white-image", function (container) {
    let sourceImage = null;
    let previewProxy = null;
    let currentSourceUrl = null;
    let activeMode = "noir";
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      currentSourceUrl = null;
      sourceImage = null;
      previewProxy = null;
    });

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>B&amp;W, Vintage Sepia &amp; Duotone Studio</h4>
        <div id="bwDropzone"></div>
        <div id="bwOptions" style="display:none;margin-top:14px;">
          <p id="bwFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:8px;"></p>
          <div class="filter-preset-pills" id="bwModes">
            <button type="button" class="filter-preset-pill active" data-mode="noir" aria-pressed="true">🖤 Monochrome Noir</button>
            <button type="button" class="filter-preset-pill" data-mode="sepia" aria-pressed="false">☕ 1890s Vintage Sepia</button>
            <button type="button" class="filter-preset-pill" data-mode="duotone" aria-pressed="false">🎨 Spotify Duotone</button>
            <button type="button" class="filter-preset-pill" data-mode="cyan" aria-pressed="false">🔵 Cyanotype Blue</button>
          </div>

          <div class="control-grid" style="margin-top:14px;">
            <div class="control-field" id="duoColor1Field">
              <label for="duoDark">Shadow Tint Color</label>
              <input type="color" id="duoDark" value="#0F172A" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
            </div>
            <div class="control-field" id="duoColor2Field">
              <label for="duoLight">Highlight Tint Color</label>
              <input type="color" id="duoLight" value="#E8590C" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
            </div>
            <div class="control-field">
              <label for="bwContrast">Contrast Boost: <span id="valBwContrast" class="label-val">125%</span></label>
              <input type="range" id="bwContrast" min="50" max="200" value="125">
            </div>
            <div class="control-field">
              <label for="bwGrain">Silver Halide Grain: <span id="valBwGrain" class="label-val">20%</span></label>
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
      loadImageFile(f, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        previewProxy = createPreviewProxy(img);
        wrap.querySelector("#bwFileInfo").textContent = `${f.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
        wrap.querySelector("#bwOptions").style.display = "block";
        wrap.querySelector("#bwBottomBar").style.display = "flex";
        syncBwLabels();
        previewScheduler.flush();
      });
    });

    wrap.querySelector("#bwDropzone").appendChild(dz);

    function hexToRgb(hex) {
      const c = parseInt(hex.replace("#", ""), 16);
      return [(c >> 16) & 255, (c >> 8) & 255, c & 255];
    }

    function syncBwLabels() {
      const contrastPct = parseInt(wrap.querySelector("#bwContrast").value, 10);
      const grain = parseInt(wrap.querySelector("#bwGrain").value, 10);
      wrap.querySelector("#valBwContrast").textContent = contrastPct + "%";
      wrap.querySelector("#valBwGrain").textContent = grain + "%";
    }

    function renderBw(targetCanvas, imgSource, scale = 1) {
      if (!imgSource || disposed) return;
      const outW = imgSource.naturalWidth || imgSource.width;
      const outH = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, outW, outH);
      const ctx = targetCanvas.getContext("2d");

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(imgSource, 0, 0, outW, outH);

      const contrastPct = parseInt(wrap.querySelector("#bwContrast").value, 10);
      const contrast = contrastPct / 100;
      const grain = parseInt(wrap.querySelector("#bwGrain").value, 10);

      const imgData = ctx.getImageData(0, 0, outW, outH);
      const d = imgData.data;

      const darkCol = hexToRgb(wrap.querySelector("#duoDark").value);
      const lightCol = hexToRgb(wrap.querySelector("#duoLight").value);

      for (let i = 0; i < d.length; i += 4) {
        let gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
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
      if (!sourceImage || !previewProxy || disposed) return;
      const canvas = wrap.querySelector("#bwCanvas");
      renderBw(canvas, previewProxy.source, previewProxy.scale);
    });

    wrap.querySelectorAll("#bwModes .filter-preset-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll("#bwModes .filter-preset-pill").forEach((p) => {
          p.classList.remove("active");
          p.setAttribute("aria-pressed", "false");
        });
        pill.classList.add("active");
        pill.setAttribute("aria-pressed", "true");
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

    wrap.querySelector("#bwContrast").addEventListener("input", () => {
      syncBwLabels();
      previewScheduler.schedule();
    });
    wrap.querySelector("#bwGrain").addEventListener("input", () => {
      syncBwLabels();
      previewScheduler.schedule();
    });
    wrap.querySelector("#duoDark").addEventListener("input", previewScheduler.schedule);
    wrap.querySelector("#duoLight").addEventListener("input", previewScheduler.schedule);

    wrap.querySelector("#bwDownloadBtn").addEventListener("click", () => {
      exportFullResCanvas(renderBw, sourceImage, "bw-duotone-masterpiece.png", "Image downloaded!", "image/png");
    });

    wrap.querySelector("#bwResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      urls.revokeAll();
      currentSourceUrl = null;
      wrap.querySelector("#bwOptions").style.display = "none";
      wrap.querySelector("#bwBottomBar").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: SHARPEN & CLARITY ENHANCER
  // =============================================================
  registerTool("sharpen-image", function (container) {
    let sourceImage = null;
    let previewProxy = null;
    let currentSourceUrl = null;
    let intensity = 100;
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      currentSourceUrl = null;
      sourceImage = null;
      previewProxy = null;
    });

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
            <label for="sharpSlider">Intensity: <span class="label-val" id="valSharp">100%</span></label>
            <input type="range" id="sharpSlider" min="0" max="200" value="100">
          </div>
          <div class="radio-pill-group" style="margin-top:10px;">
            <label for="sharpPreset50"><input type="radio" id="sharpPreset50" name="sharpPreset" value="50"> 50% Soft</label>
            <label for="sharpPreset100"><input type="radio" id="sharpPreset100" name="sharpPreset" value="100" checked> 100% Normal</label>
            <label for="sharpPreset150"><input type="radio" id="sharpPreset150" name="sharpPreset" value="150"> 150% Crisp</label>
            <label for="sharpPreset200"><input type="radio" id="sharpPreset200" name="sharpPreset" value="200"> 200% Ultra</label>
          </div>
          <button class="btn btn-secondary" id="sharpResetBtn" type="button" style="width:100%;height:36px;font-size:12px;margin-top:12px;display:none;">Select New Image</button>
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
      loadImageFile(file, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        previewProxy = createPreviewProxy(img);
        wrap.querySelector("#sharpDropzone").style.display = "none";
        wrap.querySelector("#sharpStageWrap").style.display = "block";
        wrap.querySelector("#sharpResetBtn").style.display = "block";
        wrap.querySelector("#sharpExportBtn").disabled = false;
        previewScheduler.flush();
      });
    });
    wrap.querySelector("#sharpDropzone").appendChild(dz);

    function applySharpen(targetCanvas, imgSource, scale = 1) {
      if (!imgSource || disposed) return;
      const w = imgSource.naturalWidth || imgSource.width;
      const h = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, w, h);
      const ctx = targetCanvas.getContext("2d");

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(imgSource, 0, 0, w, h);
      if (intensity === 0) return;

      const imgData = ctx.getImageData(0, 0, w, h);
      const src = imgData.data;
      const output = ctx.createImageData(w, h);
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

      ctx.putImageData(output, 0, 0);
    }

    const previewScheduler = createPreviewScheduler(() => {
      if (!sourceImage || !previewProxy || disposed) return;
      applySharpen(canvas, previewProxy.source, previewProxy.scale);
    });

    wrap.querySelector("#sharpSlider").addEventListener("input", (e) => {
      intensity = parseInt(e.target.value, 10);
      wrap.querySelector("#valSharp").textContent = intensity + "%";
      wrap.querySelectorAll('input[name="sharpPreset"]').forEach((r) => {
        r.checked = parseInt(r.value, 10) === intensity;
      });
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

    wrap.querySelector("#sharpResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      urls.revokeAll();
      currentSourceUrl = null;
      canvas.width = 0;
      canvas.height = 0;
      wrap.querySelector("#sharpDropzone").style.display = "block";
      wrap.querySelector("#sharpStageWrap").style.display = "none";
      wrap.querySelector("#sharpResetBtn").style.display = "none";
      wrap.querySelector("#sharpExportBtn").disabled = true;
    });

    wrap.querySelector("#sharpExportBtn").addEventListener("click", () => {
      exportFullResCanvas(applySharpen, sourceImage, "sharpened-image.png", "Sharpened image downloaded!", "image/png");
    });
  });

  // =============================================================
  // TOOL: FILM GRAIN & ANALOG TEXTURE STUDIO
  // =============================================================
  registerTool("noise-grain-image", function (container) {
    let sourceImage = null;
    let previewProxy = null;
    let currentSourceUrl = null;
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      currentSourceUrl = null;
      sourceImage = null;
      previewProxy = null;
    });

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Film Grain &amp; Analog Texture Studio</h4>
        <div id="grainDropzone"></div>
        <div id="grainOptions" style="display:none;margin-top:14px;">
          <p id="grainFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:8px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label for="grainType">Film Stock Emulation</label>
              <select id="grainType">
                <option value="35mm" selected>Kodak Portra 35mm (Fine Grain)</option>
                <option value="16mm">Cinematic 16mm (Medium Grain)</option>
                <option value="8mm">Super 8 Vintage (Coarse / Gritty)</option>
                <option value="linen">Linen Paper Texture</option>
              </select>
            </div>
            <div class="control-field">
              <label for="grainAmount">Grain Amount: <span id="valGrainAmount" class="label-val">35%</span></label>
              <input type="range" id="grainAmount" min="5" max="100" value="35">
            </div>
            <div class="control-field" style="display:flex;align-items:center;">
              <label for="grainColor" style="cursor:pointer;font-size:13px;font-weight:700;">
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
      loadImageFile(f, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        previewProxy = createPreviewProxy(img);
        wrap.querySelector("#grainFileInfo").textContent = `${f.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
        wrap.querySelector("#grainOptions").style.display = "block";
        wrap.querySelector("#grainBottomBar").style.display = "flex";
        syncGrainLabels();
        previewScheduler.flush();
      });
    });

    wrap.querySelector("#grainDropzone").appendChild(dz);

    function syncGrainLabels() {
      const amount = parseInt(wrap.querySelector("#grainAmount").value, 10);
      wrap.querySelector("#valGrainAmount").textContent = amount + "%";
    }

    function renderGrain(targetCanvas, imgSource, scale = 1) {
      if (!imgSource || disposed) return;
      const outW = imgSource.naturalWidth || imgSource.width;
      const outH = imgSource.naturalHeight || imgSource.height;
      ensureCanvasSize(targetCanvas, outW, outH);
      const ctx = targetCanvas.getContext("2d");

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
      if (!sourceImage || !previewProxy || disposed) return;
      const canvas = wrap.querySelector("#grainCanvas");
      renderGrain(canvas, previewProxy.source, previewProxy.scale);
    });

    wrap.querySelector("#grainAmount").addEventListener("input", () => {
      syncGrainLabels();
      previewScheduler.schedule();
    });
    wrap.querySelector("#grainType").addEventListener("change", previewScheduler.schedule);
    wrap.querySelector("#grainColor").addEventListener("change", previewScheduler.schedule);

    wrap.querySelector("#grainDownloadBtn").addEventListener("click", () => {
      exportFullResCanvas(renderGrain, sourceImage, "film-grain-photo.png", "Film grain photo downloaded!", "image/png");
    });

    wrap.querySelector("#grainResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      urls.revokeAll();
      currentSourceUrl = null;
      wrap.querySelector("#grainOptions").style.display = "none";
      wrap.querySelector("#grainBottomBar").style.display = "none";
    });
  });
})();
