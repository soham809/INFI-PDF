/**
 * INFIPDF — Security, Watermark & Metadata Tools Module
 * Handles: sign-pdf, watermark-studio, protect-pdf, unlock-pdf,
 * pdf-metadata, exif-metadata-stripper, flatten-pdf, extract-pdf-text.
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
    rich,
    formatBytes,
    debounce,
    canvasToBytes,
    createDropzone,
    triggerDownload,
    showToast
  } = INFIPDF;

  function safeDestroyPdf(doc) {
    if (doc && typeof doc.destroy === "function") {
      try {
        Promise.resolve(doc.destroy()).catch(() => {});
      } catch (e) {}
    }
  }

  function safeCleanupPage(page) {
    if (page && typeof page.cleanup === "function") {
      try {
        page.cleanup();
      } catch (e) {}
    }
  }

  function hexToPdfLibRgb(hex, rgbFn) {
    const clean = String(hex || "").replace(/^#/, "");
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      const r = parseInt(clean.slice(0, 2), 16) / 255;
      const g = parseInt(clean.slice(2, 4), 16) / 255;
      const b = parseInt(clean.slice(4, 6), 16) / 255;
      return rgbFn(r, g, b);
    }
    return rgbFn(0.91, 0.35, 0.05);
  }

  // =============================================================
  // TOOL: DIGITAL SIGNATURE & E-SIGN STUDIO
  // =============================================================
  registerTool("sign-pdf", function (container) {
    let pdfDoc = null;
    let originalArrayBuffer = null;
    let signatureCanvas = null;
    let selectedPageNum = 1;
    let sigPlacement = { x: 50, y: 50, width: 140, height: 60 };
    let disposed = false;

    ensureLibs(["pdfjs"]).catch(() => {});

    function releaseDoc() {
      safeDestroyPdf(pdfDoc);
      pdfDoc = null;
    }

    registerCleanup(() => {
      disposed = true;
      releaseDoc();
      originalArrayBuffer = null;
    });

    const mainWrap = document.createElement("div");
    mainWrap.className = "studio-layout";
    mainWrap.innerHTML = `
      <div class="studio-stage">
        <div class="wb-section">
          <h4>1. Create Your Signature</h4>
          <div style="display:flex;gap:8px;margin-bottom:12px;" class="radio-pill-group">
            <label for="sigModeDraw"><input type="radio" id="sigModeDraw" name="sigMode" value="draw" checked> Draw with Pen</label>
            <label for="sigModeType"><input type="radio" id="sigModeType" name="sigMode" value="type"> Type Cursive</label>
          </div>

          <div id="drawSigWrap">
            <div class="sig-canvas-wrap">
              <canvas id="sigPad" aria-label="Signature drawing pad"></canvas>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
              <div style="display:flex;gap:8px;align-items:center;">
                <span style="font-size:12px;font-weight:700;color:var(--muted);">Ink Color:</span>
                <button type="button" class="qa-pill active" style="padding:4px 10px;font-size:11px;" id="inkBlack" aria-pressed="true">Black</button>
                <button type="button" class="qa-pill" style="padding:4px 10px;font-size:11px;" id="inkBlue" aria-pressed="false">Navy Blue</button>
              </div>
              <button class="qa-pill" id="sigClearBtn" type="button" style="font-size:11px;padding:4px 10px;">Clear</button>
            </div>
          </div>

          <div id="typeSigWrap" style="display:none;margin-top:10px;">
            <label for="typeSigInput" class="sr-only">Type your full legal name</label>
            <input type="text" id="typeSigInput" placeholder="Type your full legal name..." style="width:100%;height:48px;font-family:cursive, Georgia, serif;font-size:24px;border:1px solid var(--line-strong);border-radius:12px;padding:0 14px;background:var(--surface-warm);color:var(--ink);">
          </div>
        </div>

        <div class="wb-section" style="margin-top:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
            <h4 style="margin-bottom:0;">2. Document Preview &amp; Placement</h4>
            <button type="button" class="btn btn-secondary" id="sigResetPdfBtn" style="display:none;height:32px;padding:0 12px;font-size:12px;">Change PDF</button>
          </div>
          <div id="sigPdfDropzone"></div>
          <div id="sigPdfViewerWrap" style="display:none;margin-top:14px;">
            <div style="position:relative;display:inline-block;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;max-width:100%;" id="pdfCanvasContainer">
              <canvas id="sigPdfCanvas" style="display:block;max-width:100%;cursor:crosshair;" aria-label="PDF page preview; click to position signature"></canvas>
              <div id="sigStampMarker" style="position:absolute;border:2px dashed var(--orange);background:rgba(232,89,12,0.15);pointer-events:none;display:none;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:var(--orange);">
                Signature
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="studio-inspector">
        <div class="inspector-section">
          <h4>Page &amp; Placement</h4>
          <div class="control-field">
            <label for="sigPageSelect">Select Page</label>
            <select id="sigPageSelect"></select>
          </div>
          <div style="margin-top:10px;">
            <span id="sigPosLabel" style="font-size:12px;font-weight:800;color:var(--ink);display:block;margin-bottom:6px;">Placement Preset:</span>
            <div class="sig-pos-grid" id="sigPosGrid" role="group" aria-labelledby="sigPosLabel">
              <button type="button" class="pos-btn active" data-pos="bottom-right">↘ Bottom-Right</button>
              <button type="button" class="pos-btn" data-pos="bottom-left">↙ Bottom-Left</button>
              <button type="button" class="pos-btn" data-pos="bottom-center">↓ Bottom-Center</button>
              <button type="button" class="pos-btn" data-pos="top-right">↗ Top-Right</button>
              <button type="button" class="pos-btn" data-pos="top-left">↖ Top-Left</button>
              <button type="button" class="pos-btn" data-pos="center">✛ Center</button>
            </div>
          </div>
          <div class="control-field" style="margin-top:12px;">
            <label for="sigSizeSlider">Signature Width: <span class="label-val" id="valSigSize">140px</span></label>
            <input type="range" id="sigSizeSlider" min="90" max="240" value="140">
          </div>
        </div>
        <div class="inspector-sticky-action">
          <button class="btn btn-primary" id="sigBurn" type="button" disabled>Burn Signature &amp; Download PDF ⚡</button>
        </div>
      </div>
    `;

    container.appendChild(mainWrap);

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
      try {
        signatureCanvas.releasePointerCapture(e.pointerId);
      } catch (err) {}
    });

    mainWrap.querySelector("#sigClearBtn").addEventListener("click", () => {
      sctx.clearRect(0, 0, signatureCanvas.width, signatureCanvas.height);
      hasDrawn = false;
    });

    mainWrap.querySelector("#inkBlack").addEventListener("click", function () {
      inkColor = "#14120E";
      sctx.strokeStyle = inkColor;
      this.classList.add("active");
      this.setAttribute("aria-pressed", "true");
      const blueBtn = mainWrap.querySelector("#inkBlue");
      blueBtn.classList.remove("active");
      blueBtn.setAttribute("aria-pressed", "false");
    });

    mainWrap.querySelector("#inkBlue").addEventListener("click", function () {
      inkColor = "#003399";
      sctx.strokeStyle = inkColor;
      this.classList.add("active");
      this.setAttribute("aria-pressed", "true");
      const blackBtn = mainWrap.querySelector("#inkBlack");
      blackBtn.classList.remove("active");
      blackBtn.setAttribute("aria-pressed", "false");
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
      if (!pdfDoc) return;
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

    const debouncedSizeUpdate = debounce((val) => {
      if (disposed) return;
      sigPlacement.width = val;
      sigPlacement.height = Math.round(val * (60 / 140));
      const activePreset = mainWrap.querySelector("#sigPosGrid .pos-btn.active");
      if (activePreset) {
        applyPresetPosition(activePreset.getAttribute("data-pos"));
      } else {
        updateMarkerDisplay();
      }
    }, 120);

    sizeSlider.addEventListener("input", (e) => {
      const val = parseInt(e.target.value, 10);
      sizeDisplay.textContent = `${val}px`;
      debouncedSizeUpdate(val);
    });

    const pdfDropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        await ensureLibs(["pdfjs"]);
        if (disposed) return;

        releaseDoc();
        originalArrayBuffer = await file.arrayBuffer();
        if (disposed) return;

        const doc = await window.pdfjsLib.getDocument({ data: originalArrayBuffer.slice(0) }).promise;
        if (disposed) {
          safeDestroyPdf(doc);
          return;
        }
        pdfDoc = doc;
        const total = doc.numPages;

        const select = mainWrap.querySelector("#sigPageSelect");
        select.innerHTML = "";
        for (let i = 1; i <= total; i++) {
          const opt = document.createElement("option");
          opt.value = String(i);
          opt.textContent = `Page ${i}`;
          select.appendChild(opt);
        }

        mainWrap.querySelector("#sigPdfDropzone").style.display = "none";
        mainWrap.querySelector("#sigPdfViewerWrap").style.display = "block";
        mainWrap.querySelector("#sigResetPdfBtn").style.display = "inline-flex";
        mainWrap.querySelector("#sigBurn").disabled = false;
        await renderSigningPage(1);
        applyPresetPosition("bottom-right");
      } catch (err) {
        releaseDoc();
        showToast("Error loading PDF: " + err.message);
      }
    });

    mainWrap.querySelector("#sigPdfDropzone").appendChild(pdfDropzone);

    mainWrap.querySelector("#sigResetPdfBtn").addEventListener("click", () => {
      releaseDoc();
      originalArrayBuffer = null;
      mainWrap.querySelector("#sigPdfDropzone").style.display = "block";
      mainWrap.querySelector("#sigPdfViewerWrap").style.display = "none";
      mainWrap.querySelector("#sigResetPdfBtn").style.display = "none";
      mainWrap.querySelector("#sigPageSelect").innerHTML = "";
      marker.style.display = "none";
      mainWrap.querySelector("#sigBurn").disabled = true;
    });

    async function renderSigningPage(pageNum) {
      if (!pdfDoc || disposed) return;
      selectedPageNum = pageNum;
      const page = await pdfDoc.getPage(pageNum);
      try {
        const viewport = page.getViewport({ scale: 1.0 });
        const scale = Math.min(600 / viewport.width, 1.2);
        const scaledViewport = page.getViewport({ scale });

        pdfCanvas.width = scaledViewport.width;
        pdfCanvas.height = scaledViewport.height;
        await page.render({ canvasContext: pdfCanvas.getContext("2d"), viewport: scaledViewport }).promise;

        sigPlacement.width = parseInt(sizeSlider.value, 10) || 140;
        sigPlacement.height = Math.round(sigPlacement.width * (60 / 140));
      } finally {
        safeCleanupPage(page);
      }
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
      let sourceCanvas = null;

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
        sourceCanvas = tempC;
      } else {
        if (!hasDrawn) {
          showToast("Please draw your signature first");
          return;
        }
        sourceCanvas = signatureCanvas;
      }

      const btn = mainWrap.querySelector("#sigBurn");
      btn.disabled = true;
      btn.textContent = "Burning signature onto PDF...";

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !originalArrayBuffer) return;

        const { PDFDocument } = window.PDFLib;
        const pdfLibDoc = await PDFDocument.load(originalArrayBuffer, { ignoreEncryption: true });
        const pages = pdfLibDoc.getPages();
        const targetPage = pages[selectedPageNum - 1];
        const { width: pageWidth, height: pageHeight } = targetPage.getSize();

        const bytes = await canvasToBytes(sourceCanvas, "image/png");
        if (disposed) return;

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
        if (disposed) return;
        triggerDownload(new Blob([newPdfBytes], { type: "application/pdf" }), "signed-contract.pdf");
        showToast("Signed PDF downloaded successfully!");
      } catch (err) {
        console.error(err);
        showToast("Signing error: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Burn Signature & Download PDF ⚡";
        }
      }
    });
  });

  // =============================================================
  // TOOL: WATERMARK STUDIO (TEXT & IMAGE / LOGO WATERMARK)
  // =============================================================
  registerTool("watermark-studio", function (container) {
    let loadedFile = null;
    let isPdf = false;
    let imageSource = null;
    let logoImage = null;
    let watermarkType = "text";
    let disposed = false;

    registerCleanup(() => {
      disposed = true;
      loadedFile = null;
      imageSource = null;
      logoImage = null;
    });

    const dropzone = createDropzone(".pdf,image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      loadedFile = file;
      isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";

      if (isPdf) {
        imageSource = null;
        wmSec.style.display = "block";
        bottomBar.style.display = "flex";
        wmSec.querySelector("#wmPreviewArea").style.display = "none";
        wmSec.querySelector("#wmFileNotice").textContent = `Selected PDF: ${file.name} (${formatBytes(file.size)})`;
      } else {
        const reader = new FileReader();
        reader.onload = (e) => {
          if (disposed) return;
          const img = new Image();
          img.onload = () => {
            if (disposed) return;
            imageSource = img;
            wmSec.style.display = "block";
            bottomBar.style.display = "flex";
            wmSec.querySelector("#wmPreviewArea").style.display = "block";
            wmSec.querySelector("#wmFileNotice").textContent = `Selected Image: ${file.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
            updatePreview();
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
        <button type="button" class="pill active" id="wmTypeTextBtn" aria-pressed="true">🔤 Text Watermark</button>
        <button type="button" class="pill" id="wmTypeImageBtn" aria-pressed="false">🖼️ Image / Logo Stamp</button>
      </div>

      <div id="wmTextControls" class="control-grid">
        <div class="control-field">
          <label for="wmText">Watermark Text</label>
          <input type="text" id="wmText" value="CONFIDENTIAL">
        </div>
        <div class="control-field">
          <label for="wmSize">Font Size: <span class="label-val" id="wmSizeVal">48px</span></label>
          <input type="range" id="wmSize" min="16" max="120" value="48">
        </div>
        <div class="control-field">
          <label for="wmRot">Rotation: <span class="label-val" id="wmRotVal">-30°</span></label>
          <input type="range" id="wmRot" min="-90" max="90" value="-30">
        </div>
        <div class="control-field">
          <label for="wmColor">Color</label>
          <input type="color" id="wmColor" value="#E8590C" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
        </div>
      </div>

      <div id="wmLogoControls" style="display:none;" class="control-grid">
        <div class="control-field" style="grid-column:span 2;">
          <label for="wmLogoInput">Upload Watermark Logo (PNG with Transparency or JPEG)</label>
          <input type="file" id="wmLogoInput" accept="image/*" style="font-size:12px;padding:6px;border:1px solid var(--line);border-radius:10px;width:100%;">
        </div>
        <div class="control-field">
          <label for="wmLogoScale">Logo Scale: <span class="label-val" id="wmLogoScaleVal">35%</span></label>
          <input type="range" id="wmLogoScale" min="10" max="100" value="35">
        </div>
      </div>

      <div class="control-grid" style="margin-top:12px;">
        <div class="control-field">
          <label for="wmOpacity">Opacity: <span class="label-val" id="wmOpacityVal">35%</span></label>
          <input type="range" id="wmOpacity" min="5" max="100" value="35">
        </div>
        <div class="control-field">
          <label for="wmPos">Position</label>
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

    function syncReadouts() {
      wmSec.querySelector("#wmSizeVal").textContent = `${wmSec.querySelector("#wmSize").value}px`;
      wmSec.querySelector("#wmRotVal").textContent = `${wmSec.querySelector("#wmRot").value}°`;
      wmSec.querySelector("#wmLogoScaleVal").textContent = `${wmSec.querySelector("#wmLogoScale").value}%`;
      wmSec.querySelector("#wmOpacityVal").textContent = `${wmSec.querySelector("#wmOpacity").value}%`;
    }

    wmSec.querySelector("#wmTypeTextBtn").addEventListener("click", () => {
      watermarkType = "text";
      wmSec.querySelector("#wmTypeTextBtn").classList.add("active");
      wmSec.querySelector("#wmTypeTextBtn").setAttribute("aria-pressed", "true");
      wmSec.querySelector("#wmTypeImageBtn").classList.remove("active");
      wmSec.querySelector("#wmTypeImageBtn").setAttribute("aria-pressed", "false");
      wmSec.querySelector("#wmTextControls").style.display = "grid";
      wmSec.querySelector("#wmLogoControls").style.display = "none";
      updatePreview();
    });

    wmSec.querySelector("#wmTypeImageBtn").addEventListener("click", () => {
      watermarkType = "image";
      wmSec.querySelector("#wmTypeImageBtn").classList.add("active");
      wmSec.querySelector("#wmTypeImageBtn").setAttribute("aria-pressed", "true");
      wmSec.querySelector("#wmTypeTextBtn").classList.remove("active");
      wmSec.querySelector("#wmTypeTextBtn").setAttribute("aria-pressed", "false");
      wmSec.querySelector("#wmTextControls").style.display = "none";
      wmSec.querySelector("#wmLogoControls").style.display = "grid";
      updatePreview();
    });

    wmSec.querySelector("#wmLogoInput").addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (disposed) return;
        const img = new Image();
        img.onload = () => {
          if (disposed) return;
          logoImage = img;
          showToast("Logo watermark loaded!");
          updatePreview();
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(f);
    });

    function updatePreview() {
      syncReadouts();
      if (!imageSource || isPdf || disposed) return;
      const canvas = wmSec.querySelector("#wmCanvas");
      canvas.width = imageSource.naturalWidth;
      canvas.height = imageSource.naturalHeight;
      const ctx = canvas.getContext("2d");

      ctx.drawImage(imageSource, 0, 0);

      const opacity = parseInt(wmSec.querySelector("#wmOpacity").value, 10) / 100;
      const pos = wmSec.querySelector("#wmPos").value;

      ctx.save();
      ctx.globalAlpha = opacity;

      if (watermarkType === "text") {
        const text = wmSec.querySelector("#wmText").value || "CONFIDENTIAL";
        const size = parseInt(wmSec.querySelector("#wmSize").value, 10);
        const rot = parseInt(wmSec.querySelector("#wmRot").value, 10);
        const color = wmSec.querySelector("#wmColor").value;

        ctx.font = `900 ${size}px Satoshi, sans-serif`;
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        if (pos === "tile") {
          for (let x = 0; x < canvas.width; x += 320) {
            for (let y = 0; y < canvas.height; y += 220) {
              ctx.save();
              ctx.translate(x + 100, y + 80);
              ctx.rotate((rot * Math.PI) / 180);
              ctx.fillText(text, 0, 0);
              ctx.restore();
            }
          }
        } else if (pos === "bottom-right") {
          ctx.fillText(text, canvas.width - size * 3, canvas.height - size);
        } else if (pos === "top-right") {
          ctx.fillText(text, canvas.width - size * 3, size * 2);
        } else if (pos === "bottom-left") {
          ctx.fillText(text, size * 3, canvas.height - size);
        } else {
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate((rot * Math.PI) / 180);
          ctx.fillText(text, 0, 0);
        }
      } else if (watermarkType === "image" && logoImage) {
        const scale = parseInt(wmSec.querySelector("#wmLogoScale").value, 10) / 100;
        const logoW = canvas.width * 0.3 * scale;
        const logoH = logoW * (logoImage.naturalHeight / logoImage.naturalWidth);

        if (pos === "tile") {
          for (let x = 40; x < canvas.width; x += logoW + 120) {
            for (let y = 40; y < canvas.height; y += logoH + 100) {
              ctx.drawImage(logoImage, x, y, logoW, logoH);
            }
          }
        } else if (pos === "bottom-right") {
          ctx.drawImage(logoImage, canvas.width - logoW - 30, canvas.height - logoH - 30, logoW, logoH);
        } else if (pos === "top-right") {
          ctx.drawImage(logoImage, canvas.width - logoW - 30, 30, logoW, logoH);
        } else if (pos === "bottom-left") {
          ctx.drawImage(logoImage, 30, canvas.height - logoH - 30, logoW, logoH);
        } else {
          ctx.drawImage(logoImage, (canvas.width - logoW) / 2, (canvas.height - logoH) / 2, logoW, logoH);
        }
      }

      ctx.restore();
    }

    const debouncedPreview = debounce(updatePreview, 120);

    ["#wmText", "#wmSize", "#wmOpacity", "#wmRot", "#wmColor", "#wmLogoScale"].forEach((sel) => {
      wmSec.querySelector(sel).addEventListener("input", () => {
        syncReadouts();
        debouncedPreview();
      });
    });

    wmSec.querySelector("#wmPos").addEventListener("change", updatePreview);

    bottomBar.querySelector("#wmApply").addEventListener("click", async () => {
      if (!loadedFile) return;
      const btn = bottomBar.querySelector("#wmApply");
      btn.disabled = true;
      btn.textContent = "Watermarking...";

      try {
        if (!isPdf) {
          const canvas = wmSec.querySelector("#wmCanvas");
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
          if (disposed || !blob) return;
          triggerDownload(blob, "watermarked-image.png");
          showToast("Watermarked image downloaded!");
        } else {
          await ensureLibs(["pdf-lib"]);
          if (disposed || !loadedFile) return;

          const { PDFDocument, rgb, degrees, StandardFonts } = window.PDFLib;
          const arrayBuffer = await loadedFile.arrayBuffer();
          if (disposed) return;

          const doc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
          const opacity = parseInt(wmSec.querySelector("#wmOpacity").value, 10) / 100;
          const pos = wmSec.querySelector("#wmPos").value;

          let embeddedLogo = null;
          if (watermarkType === "image" && logoImage) {
            const logoCanvas = document.createElement("canvas");
            logoCanvas.width = logoImage.naturalWidth;
            logoCanvas.height = logoImage.naturalHeight;
            logoCanvas.getContext("2d").drawImage(logoImage, 0, 0);
            const logoBytes = await canvasToBytes(logoCanvas, "image/png");
            if (disposed) return;
            embeddedLogo = await doc.embedPng(logoBytes);
          }

          const font = await doc.embedFont(StandardFonts.HelveticaBold);
          const textColor = hexToPdfLibRgb(wmSec.querySelector("#wmColor").value, rgb);
          const pages = doc.getPages();

          pages.forEach((page) => {
            const { width, height } = page.getSize();

            if (watermarkType === "image" && embeddedLogo) {
              const scale = parseInt(wmSec.querySelector("#wmLogoScale").value, 10) / 100;
              const logoDims = embeddedLogo.scale(scale * 0.4);
              if (pos === "tile") {
                for (let x = 40; x < width; x += logoDims.width + 80) {
                  for (let y = 40; y < height; y += logoDims.height + 80) {
                    page.drawImage(embeddedLogo, {
                      x,
                      y,
                      width: logoDims.width,
                      height: logoDims.height,
                      opacity
                    });
                  }
                }
              } else if (pos === "bottom-right") {
                page.drawImage(embeddedLogo, {
                  x: width - logoDims.width - 30,
                  y: 30,
                  width: logoDims.width,
                  height: logoDims.height,
                  opacity
                });
              } else if (pos === "top-right") {
                page.drawImage(embeddedLogo, {
                  x: width - logoDims.width - 30,
                  y: height - logoDims.height - 30,
                  width: logoDims.width,
                  height: logoDims.height,
                  opacity
                });
              } else if (pos === "bottom-left") {
                page.drawImage(embeddedLogo, {
                  x: 30,
                  y: 30,
                  width: logoDims.width,
                  height: logoDims.height,
                  opacity
                });
              } else {
                page.drawImage(embeddedLogo, {
                  x: (width - logoDims.width) / 2,
                  y: (height - logoDims.height) / 2,
                  width: logoDims.width,
                  height: logoDims.height,
                  opacity
                });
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
                      color: textColor,
                      opacity,
                      rotate: degrees(rot)
                    });
                  }
                }
              } else if (pos === "bottom-right") {
                page.drawText(text, {
                  x: width - textWidth - 30,
                  y: 30,
                  size,
                  font,
                  color: textColor,
                  opacity
                });
              } else if (pos === "top-right") {
                page.drawText(text, {
                  x: width - textWidth - 30,
                  y: height - size - 30,
                  size,
                  font,
                  color: textColor,
                  opacity
                });
              } else if (pos === "bottom-left") {
                page.drawText(text, {
                  x: 30,
                  y: 30,
                  size,
                  font,
                  color: textColor,
                  opacity
                });
              } else {
                page.drawText(text, {
                  x: (width - textWidth) / 2,
                  y: height / 2,
                  size,
                  font,
                  color: textColor,
                  opacity,
                  rotate: degrees(rot)
                });
              }
            }
          });

          const outBytes = await doc.save();
          if (disposed) return;
          triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "watermarked.pdf");
          showToast("Watermarked PDF downloaded!");
        }
      } catch (err) {
        showToast("Error watermarking: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Apply Watermark & Download ⚡";
        }
      }
    });

    bottomBar.querySelector("#wmReset").addEventListener("click", () => {
      loadedFile = null;
      imageSource = null;
      logoImage = null;
      wmSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    container.appendChild(dropzone);
    container.appendChild(wmSec);
    container.appendChild(bottomBar);
  });

  function createSecurityWorkerClient() {
    let worker = null;
    let unavailable = typeof Worker === "undefined";
    let nextJobId = 1;
    const pendingJobs = new Map();

    function terminate() {
      if (worker) {
        try {
          worker.terminate();
        } catch (e) {}
        worker = null;
      }
      for (const [, job] of pendingJobs) {
        const err = new Error("Worker terminated");
        err.terminated = true;
        job.reject(err);
      }
      pendingJobs.clear();
    }

    function ensureWorker() {
      if (unavailable || typeof Worker === "undefined") return null;
      if (!worker) {
        try {
          worker = new Worker("./workers/compute-worker.js");
          worker.onmessage = (e) => {
            const msg = e.data || {};
            const job = pendingJobs.get(msg.id);
            if (!job) return;
            if (msg.type === "rasterize-page" && msg.ok) {
              job.onPageMessage(msg);
              return;
            }
            pendingJobs.delete(msg.id);
            if (msg.ok) {
              job.resolve(msg);
            } else {
              const err = new Error(msg.error || "Worker task failed");
              err.fallback = msg.fallback !== false;
              err.errorName = msg.errorName;
              job.reject(err);
            }
          };
          worker.onerror = () => {
            unavailable = true;
            terminate();
          };
        } catch (e) {
          unavailable = true;
          return null;
        }
      }
      return worker;
    }

    async function rasterizePdf({ pdfBuffer, password, scale, quality, onPage }) {
      const w = ensureWorker();
      if (!w || typeof OffscreenCanvas === "undefined") {
        const err = new Error("Worker PDF rasterization unavailable");
        err.fallback = true;
        throw err;
      }
      const jobId = nextJobId++;
      const transferCopy = pdfBuffer.slice(0);
      let pageChain = Promise.resolve();

      await new Promise((resolve, reject) => {
        pendingJobs.set(jobId, {
          onPageMessage: (msg) => {
            pageChain = pageChain.then(() =>
              onPage({
                page: msg.page,
                total: msg.total,
                width: msg.width,
                height: msg.height,
                jpgBytes: new Uint8Array(msg.jpgBuffer)
              })
            );
          },
          resolve: (doneMsg) => {
            pageChain.then(() => resolve(doneMsg), reject);
          },
          reject: (err) => {
            pageChain.catch(() => {}).finally(() => reject(err));
          }
        });
        w.postMessage(
          {
            id: jobId,
            type: "rasterize-pdf",
            data: transferCopy,
            password: password || undefined,
            scale,
            quality
          },
          [transferCopy]
        );
      });
    }

    async function encodeSurfaceToJpeg(surface, quality = 0.95) {
      if (typeof OffscreenCanvas !== "undefined" && surface instanceof OffscreenCanvas) {
        const blob = await surface.convertToBlob({ type: "image/jpeg", quality });
        return new Uint8Array(await blob.arrayBuffer());
      }
      const w = ensureWorker();
      if (w && typeof OffscreenCanvas !== "undefined" && typeof createImageBitmap === "function") {
        try {
          const bitmap = await createImageBitmap(surface);
          const jobId = nextJobId++;
          const res = await new Promise((resolve, reject) => {
            pendingJobs.set(jobId, {
              onPageMessage: () => {},
              resolve,
              reject
            });
            w.postMessage({ id: jobId, type: "encode-jpeg", bitmap, quality }, [bitmap]);
          });
          return new Uint8Array(res.buffer);
        } catch (e) {
          if (e && e.terminated) throw e;
        }
      }
      return canvasToBytes(surface, "image/jpeg", quality);
    }

    return {
      rasterizePdf,
      encodeSurfaceToJpeg,
      terminate
    };
  }

  async function renderPdfPagesMainThread({ doc, scale, quality, workerClient, isDisposed, onPage }) {
    const total = doc.numPages;
    for (let p = 1; p <= total; p++) {
      if (isDisposed()) return;
      const page = await doc.getPage(p);
      let surface = null;
      try {
        const vp = page.getViewport({ scale });
        const origVp = page.getViewport({ scale: 1.0 });
        const w = Math.max(1, Math.ceil(vp.width));
        const h = Math.max(1, Math.ceil(vp.height));

        const renderToSurface = async (preferOffscreen) => {
          let s;
          if (preferOffscreen && typeof OffscreenCanvas !== "undefined") {
            s = new OffscreenCanvas(w, h);
          } else {
            s = document.createElement("canvas");
            s.width = w;
            s.height = h;
          }
          const ctx = s.getContext("2d");
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, w, h);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          return s;
        };

        try {
          surface = await renderToSurface(true);
        } catch (offscreenErr) {
          surface = await renderToSurface(false);
        }
        if (isDisposed()) return;

        const jpgBytes = await workerClient.encodeSurfaceToJpeg(surface, quality);
        if (isDisposed()) return;

        await onPage({
          page: p,
          total,
          width: origVp.width,
          height: origVp.height,
          jpgBytes
        });
      } finally {
        if (surface) {
          surface.width = 0;
          surface.height = 0;
          surface = null;
        }
        safeCleanupPage(page);
      }
    }
  }

  // =============================================================
  // TOOL: PROTECT & ENCRYPT PDF WITH PASSWORD
  // =============================================================
  registerTool("protect-pdf", function (container) {
    let pdfFile = null;
    let pdfDoc = null;
    let disposed = false;
    const workerClient = createSecurityWorkerClient();

    ensureLibs(["pdfjs"]).catch(() => {});

    function releaseDoc() {
      safeDestroyPdf(pdfDoc);
      pdfDoc = null;
    }

    registerCleanup(() => {
      disposed = true;
      workerClient.terminate();
      releaseDoc();
      pdfFile = null;
    });

    async function ensureOpenedDoc() {
      if (pdfDoc) return pdfDoc;
      if (!pdfFile) return null;
      await ensureLibs(["pdfjs"]);
      if (disposed) return null;
      const buf = await pdfFile.arrayBuffer();
      if (disposed) return null;
      const doc = await window.pdfjsLib.getDocument({ data: buf }).promise;
      if (disposed) {
        safeDestroyPdf(doc);
        return null;
      }
      pdfDoc = doc;
      return pdfDoc;
    }

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Protect &amp; Encrypt PDF with Password</h4>
        <div class="wb-security-notice" role="note" aria-label="Browser encryption limitations">
          <span aria-hidden="true">⚠️</span>
          <p>
            <strong>Security Scope Notice:</strong> Browser-based PDF encryption uses jsPDF’s legacy
            <strong>40-bit RC4 encryption</strong> and <strong>rasterizes pages as JPEG images</strong>
            (flattening selectable text and vector graphics). It is intended for basic casual deterrence
            and sharing convenience rather than high-security confidentiality.
          </p>
        </div>
        <div id="encDropzone" style="margin-top:12px;"></div>
        <div id="encOptions" style="display:none;margin-top:14px;">
          <p id="encFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label for="encUserPass">User / Open Password <span aria-hidden="true" style="color:var(--status-danger, #B91C1C);">*</span></label>
              <input type="password" id="encUserPass" required aria-required="true" placeholder="Password required to open document...">
            </div>
            <div class="control-field">
              <label for="encConfirmPass">Confirm Password <span aria-hidden="true" style="color:var(--status-danger, #B91C1C);">*</span></label>
              <input type="password" id="encConfirmPass" required aria-required="true" placeholder="Re-enter password...">
            </div>
            <div class="control-field">
              <label for="encOwnerPass">Owner / Master Password (Optional)</label>
              <input type="password" id="encOwnerPass" placeholder="Permissions password...">
            </div>
          </div>

          <div style="margin-top:14px;background:var(--surface-warm);padding:16px;border-radius:14px;border:1px solid var(--line);">
            <span style="font-size:12px;font-weight:800;color:var(--muted);display:block;margin-bottom:12px;text-transform:uppercase;letter-spacing:0.06em;">Permissions &amp; Restrictions:</span>
            <div style="display:flex;flex-direction:column;gap:12px;">
              <label for="encAllowPrint" style="font-size:13.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:10px;color:var(--ink);">
                <input type="checkbox" id="encAllowPrint" checked> Allow High-Resolution Printing
              </label>
              <label for="encAllowCopy" style="font-size:13.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:10px;color:var(--ink);">
                <input type="checkbox" id="encAllowCopy"> Allow Content / Text Copying
              </label>
              <label for="encAllowModify" style="font-size:13.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:10px;color:var(--ink);">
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
      releaseDoc();
      pdfFile = f;

      try {
        const doc = await ensureOpenedDoc();
        if (!doc || disposed) return;
        wrap.querySelector("#encFileInfo").textContent = `${f.name} — ${doc.numPages} Pages`;
        wrap.querySelector("#encOptions").style.display = "block";
        wrap.querySelector("#encBottomBar").style.display = "flex";
      } catch (err) {
        releaseDoc();
        showToast("Error loading PDF: " + err.message);
      }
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
      if (!pdfFile) return;

      const btn = wrap.querySelector("#encDownload");
      btn.disabled = true;
      btn.textContent = "Encrypting PDF with Password...";

      try {
        await ensureLibs(["jspdf"]);
        if (disposed) return;

        if (!window.jspdf || !window.jspdf.jsPDF) {
          throw new Error("Encryption library failed to initialize.");
        }

        const { jsPDF } = window.jspdf;
        const allowPrint = wrap.querySelector("#encAllowPrint").checked;
        const allowCopy = wrap.querySelector("#encAllowCopy").checked;
        const allowModify = wrap.querySelector("#encAllowModify").checked;

        const perms = [];
        if (allowPrint) perms.push("print");
        if (allowCopy) perms.push("copy");
        if (allowModify) perms.push("modify");

        const pdfBuffer = await pdfFile.arrayBuffer();
        if (disposed) return;

        let encPdf = null;
        const appendEncryptedPage = ({ page, total, width, height, jpgBytes }) => {
          if (disposed) return;
          btn.textContent = `Encrypting Page ${page} of ${total}...`;
          const orient = width > height ? "landscape" : "portrait";
          if (!encPdf) {
            encPdf = new jsPDF({
              orientation: orient,
              unit: "pt",
              format: [width, height],
              encryption: {
                userPassword: pass,
                ownerPassword: ownerPass,
                userPermissions: perms
              }
            });
          } else {
            encPdf.addPage([width, height], orient);
          }
          encPdf.addImage(jpgBytes, "JPEG", 0, 0, width, height);
        };

        let usedWorker = false;
        try {
          await workerClient.rasterizePdf({
            pdfBuffer,
            scale: 2.0,
            quality: 0.95,
            onPage: appendEncryptedPage
          });
          usedWorker = true;
        } catch (workerErr) {
          if (disposed || (workerErr && workerErr.terminated)) return;
          encPdf = null;
        }

        if (!usedWorker) {
          const doc = await ensureOpenedDoc();
          if (!doc || disposed) return;
          await renderPdfPagesMainThread({
            doc,
            scale: 2.0,
            quality: 0.95,
            workerClient,
            isDisposed: () => disposed,
            onPage: appendEncryptedPage
          });
        }

        if (disposed || !encPdf) return;
        triggerDownload(encPdf.output("blob"), "encrypted-protected.pdf");
        showToast("🔒 PDF encrypted and protected with password!");
      } catch (err) {
        showToast("Encryption error: " + err.message);
      } finally {
        releaseDoc();
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Lock, Encrypt & Download PDF 🔒⚡";
        }
      }
    });

    wrap.querySelector("#encReset").addEventListener("click", () => {
      workerClient.terminate();
      releaseDoc();
      pdfFile = null;
      wrap.querySelector("#encUserPass").value = "";
      wrap.querySelector("#encConfirmPass").value = "";
      wrap.querySelector("#encOwnerPass").value = "";
      wrap.querySelector("#encOptions").style.display = "none";
      wrap.querySelector("#encBottomBar").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: UNLOCK & DECRYPT PDF (PASSWORD REMOVAL)
  // =============================================================
  registerTool("unlock-pdf", function (container) {
    let originalArrayBuffer = null;
    let unlockedDoc = null;
    let verifiedPassword = "";
    let isVerified = false;
    let disposed = false;
    const workerClient = createSecurityWorkerClient();

    ensureLibs(["pdfjs"]).catch(() => {});

    function releaseDoc() {
      safeDestroyPdf(unlockedDoc);
      unlockedDoc = null;
    }

    registerCleanup(() => {
      disposed = true;
      workerClient.terminate();
      releaseDoc();
      originalArrayBuffer = null;
      verifiedPassword = "";
      isVerified = false;
    });

    async function ensureUnlockedDoc() {
      if (unlockedDoc) return unlockedDoc;
      if (!originalArrayBuffer || !isVerified) return null;
      await ensureLibs(["pdfjs"]);
      if (disposed) return null;
      const opts = { data: originalArrayBuffer.slice(0) };
      if (verifiedPassword) opts.password = verifiedPassword;
      const doc = await window.pdfjsLib.getDocument(opts).promise;
      if (disposed) {
        safeDestroyPdf(doc);
        return null;
      }
      unlockedDoc = doc;
      return unlockedDoc;
    }

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Unlock &amp; Decrypt PDF</h4>
        <div class="wb-security-notice" role="note" aria-label="PDF rasterization notice">
          <span aria-hidden="true">⚠️</span>
          <p>
            <strong>Rasterization Notice:</strong> Unlocking a protected PDF in the browser re-renders
            every page and <strong>rasterizes pages as JPEG images</strong>, which permanently flattens
            selectable text, vector paths, and interactive form fields into static page images.
          </p>
        </div>
        <div id="unlockDropzone" style="margin-top:12px;"></div>
        <div id="unlockOptions" style="display:none;margin-top:14px;">
          <div style="background:var(--surface-warm);border:1px solid var(--line);border-radius:14px;padding:16px;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
              <span style="font-size:24px;" aria-hidden="true">🔒</span>
              <div>
                <h5 id="unlockFileName" style="font-size:15px;font-weight:700;color:var(--ink);margin:0;">document.pdf</h5>
                <span id="unlockStatusBadge" style="font-size:12px;color:var(--orange);font-weight:700;">Password Protected Document</span>
              </div>
            </div>

            <div class="control-grid" style="grid-template-columns:1fr auto;align-items:end;gap:10px;">
              <div class="control-field" style="margin:0;">
                <label for="unlockPassInput">Enter Document Password <span aria-hidden="true" style="color:var(--status-danger, #B91C1C);">*</span></label>
                <div style="position:relative;">
                  <input type="password" id="unlockPassInput" placeholder="Enter password to unlock..." style="width:100%;padding-right:42px;">
                  <button type="button" id="togglePassVisibility" aria-label="Toggle password visibility" aria-pressed="false" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;font-size:16px;color:var(--muted);" title="Toggle password visibility">👁️</button>
                </div>
              </div>
              <button class="btn btn-secondary" id="verifyPassBtn" type="button" style="height:46px;padding:0 20px;font-size:13px;font-weight:800;">
                Verify Password 🔓
              </button>
            </div>
          </div>

          <div id="unlockedPreviewSection" style="display:none;margin-top:16px;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;color:var(--status-success, #116B36);font-weight:800;font-size:13px;">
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

      try {
        await ensureLibs(["pdfjs"]);
        if (disposed) return;

        releaseDoc();
        originalArrayBuffer = await f.arrayBuffer();
        if (disposed) return;
        verifiedPassword = "";
        isVerified = false;

        wrap.querySelector("#unlockFileName").textContent = `${f.name} (${formatBytes(f.size)})`;
        wrap.querySelector("#unlockOptions").style.display = "block";
        wrap.querySelector("#unlockedPreviewSection").style.display = "none";
        wrap.querySelector("#unlockBottomBar").style.display = "none";
        wrap.querySelector("#unlockPassInput").value = "";

        try {
          const testDoc = await window.pdfjsLib.getDocument({ data: originalArrayBuffer.slice(0) }).promise;
          if (disposed) {
            safeDestroyPdf(testDoc);
            return;
          }
          unlockedDoc = testDoc;
          verifiedPassword = "";
          isVerified = true;
          wrap.querySelector("#unlockStatusBadge").textContent =
            `Document has ${testDoc.numPages} Pages · Ready to strip security restrictions`;
          wrap.querySelector("#unlockedPreviewSection").style.display = "block";
          wrap.querySelector("#unlockBottomBar").style.display = "flex";
          await renderPreviewPage();
        } catch (err) {
          wrap.querySelector("#unlockStatusBadge").textContent =
            "🔒 This document requires a password to open. Enter password below:";
          wrap.querySelector("#unlockPassInput").focus();
        }
      } catch (err) {
        showToast("Error reading PDF: " + err.message);
      }
    });

    wrap.querySelector("#unlockDropzone").appendChild(dz);

    wrap.querySelector("#togglePassVisibility").addEventListener("click", function () {
      const input = wrap.querySelector("#unlockPassInput");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      this.setAttribute("aria-pressed", show ? "true" : "false");
    });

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
      if (!originalArrayBuffer) return;

      const btn = wrap.querySelector("#verifyPassBtn");
      btn.disabled = true;
      btn.textContent = "Verifying...";

      try {
        await ensureLibs(["pdfjs"]);
        if (disposed) return;

        releaseDoc();
        const doc = await window.pdfjsLib.getDocument({
          data: originalArrayBuffer.slice(0),
          password: pass
        }).promise;
        if (disposed) {
          safeDestroyPdf(doc);
          return;
        }

        unlockedDoc = doc;
        verifiedPassword = pass;
        isVerified = true;
        wrap.querySelector("#unlockStatusBadge").textContent =
          `✅ Unlocked! ${doc.numPages} Pages decrypted successfully`;
        wrap.querySelector("#unlockedPreviewSection").style.display = "block";
        wrap.querySelector("#unlockBottomBar").style.display = "flex";
        showToast("Password verified! Document decrypted.");
        await renderPreviewPage();
      } catch (err) {
        showToast("Incorrect password. Please try again.");
        wrap.querySelector("#unlockPassInput").focus();
        wrap.querySelector("#unlockPassInput").select();
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Verify Password 🔓";
        }
      }
    }

    wrap.querySelector("#verifyPassBtn").addEventListener("click", verifyPassword);

    async function renderPreviewPage() {
      const doc = await ensureUnlockedDoc();
      if (!doc || disposed) return;
      const page = await doc.getPage(1);
      try {
        const vp = page.getViewport({ scale: 1.2 });
        const canvas = wrap.querySelector("#unlockPreviewCanvas");
        canvas.width = vp.width;
        canvas.height = vp.height;
        await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
      } finally {
        safeCleanupPage(page);
      }
    }

    wrap.querySelector("#unlockDownloadBtn").addEventListener("click", async () => {
      if (!isVerified || !originalArrayBuffer) {
        showToast("Please verify the document password first");
        return;
      }

      const btn = wrap.querySelector("#unlockDownloadBtn");
      btn.disabled = true;
      btn.textContent = "Removing encryption and rebuilding PDF...";

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;

        const { PDFDocument } = window.PDFLib;
        let cleanPdf = await PDFDocument.create();

        const appendUnlockedPage = async ({ page, total, width, height, jpgBytes }) => {
          if (disposed) return;
          btn.textContent = `Unlocking & Rendering Page ${page} of ${total}...`;
          const embeddedImg = await cleanPdf.embedJpg(jpgBytes);
          const newP = cleanPdf.addPage([width, height]);
          newP.drawImage(embeddedImg, { x: 0, y: 0, width, height });
        };

        let usedWorker = false;
        try {
          await workerClient.rasterizePdf({
            pdfBuffer: originalArrayBuffer,
            password: verifiedPassword || undefined,
            scale: 2.0,
            quality: 0.95,
            onPage: appendUnlockedPage
          });
          usedWorker = true;
        } catch (workerErr) {
          if (disposed || (workerErr && workerErr.terminated)) return;
          cleanPdf = await PDFDocument.create();
        }

        if (!usedWorker) {
          const doc = await ensureUnlockedDoc();
          if (!doc || disposed) return;
          await renderPdfPagesMainThread({
            doc,
            scale: 2.0,
            quality: 0.95,
            workerClient,
            isDisposed: () => disposed,
            onPage: appendUnlockedPage
          });
        }

        const outBytes = await cleanPdf.save();
        if (disposed) return;
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "unlocked-decrypted.pdf");
        showToast("🔓 PDF unlocked! All passwords permanently removed.");
      } catch (err) {
        showToast("Error unlocking PDF: " + err.message);
      } finally {
        releaseDoc();
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Permanently Unlock & Download PDF 🔓⚡";
        }
      }
    });

    wrap.querySelector("#unlockResetBtn").addEventListener("click", () => {
      workerClient.terminate();
      releaseDoc();
      originalArrayBuffer = null;
      verifiedPassword = "";
      isVerified = false;
      wrap.querySelector("#unlockPassInput").value = "";
      wrap.querySelector("#unlockOptions").style.display = "none";
      wrap.querySelector("#unlockBottomBar").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: PDF METADATA EDITOR & STRIPPER
  // =============================================================
  registerTool("pdf-metadata", function (container) {
    let originalArrayBuffer = null;
    let pdfLibDoc = null;
    let currentFileName = "";
    let currentFileSize = 0;
    let disposed = false;

    ensureLibs(["pdf-lib"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      originalArrayBuffer = null;
      pdfLibDoc = null;
      currentFileName = "";
      currentFileSize = 0;
    });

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
                <label for="metaTitle">Document Title</label>
                <input type="text" id="metaTitle" placeholder="e.g. Annual Financial Report">
              </div>
              <div class="control-field">
                <label for="metaAuthor">Author / Creator Name</label>
                <input type="text" id="metaAuthor" placeholder="e.g. John Doe">
              </div>
              <div class="control-field">
                <label for="metaSubject">Subject / Topic</label>
                <input type="text" id="metaSubject" placeholder="e.g. Q4 Performance">
              </div>
              <div class="control-field">
                <label for="metaKeywords">Keywords (comma separated)</label>
                <input type="text" id="metaKeywords" placeholder="finance, report, 2026">
              </div>
              <div class="control-field">
                <label for="metaCreator">Creator Application</label>
                <input type="text" id="metaCreator" placeholder="e.g. Microsoft Word">
              </div>
              <div class="control-field">
                <label for="metaProducer">Producer Software</label>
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
          <button class="btn btn-secondary" id="metaStripBtn" type="button" disabled style="color:var(--status-danger, #B91C1C);border-color:var(--status-danger, #B91C1C);">Strip All Metadata (1-Click Clean) 🛡️</button>
          <button class="btn btn-secondary" id="metaResetBtn" type="button" style="display:none;">Select New PDF</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const renderDocSummary = (fileName, fileSize) => {
      const hasInfo = Boolean(pdfLibDoc && pdfLibDoc.context && pdfLibDoc.context.trailerInfo && pdfLibDoc.context.trailerInfo.Info);
      const createdDate = hasInfo ? pdfLibDoc.getCreationDate() : undefined;
      wrap.querySelector("#metaDocSummary").innerHTML = `
        <strong>File:</strong> ${esc(fileName)}<br>
        <strong>Size:</strong> ${esc(formatBytes(fileSize))}<br>
        <strong>Pages:</strong> ${pdfLibDoc.getPageCount()}<br>
        <strong>Created:</strong> ${esc(createdDate ? createdDate.toLocaleDateString() : "Not specified")}
      `;
    };

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;

        originalArrayBuffer = await file.arrayBuffer();
        if (disposed) return;

        currentFileName = file.name;
        currentFileSize = file.size;

        const { PDFDocument } = window.PDFLib;
        pdfLibDoc = await PDFDocument.load(originalArrayBuffer, {
          ignoreEncryption: true,
          updateMetadata: false
        });
        if (disposed) return;

        wrap.querySelector("#metaDropzone").style.display = "none";
        wrap.querySelector("#metaStageWrap").style.display = "block";
        wrap.querySelector("#metaSaveBtn").disabled = false;
        wrap.querySelector("#metaStripBtn").disabled = false;
        wrap.querySelector("#metaResetBtn").style.display = "inline-flex";

        const hasInfo = Boolean(pdfLibDoc.context && pdfLibDoc.context.trailerInfo && pdfLibDoc.context.trailerInfo.Info);
        const rawKw = hasInfo ? pdfLibDoc.getKeywords() : "";
        wrap.querySelector("#metaTitle").value = (hasInfo ? pdfLibDoc.getTitle() : "") || "";
        wrap.querySelector("#metaAuthor").value = (hasInfo ? pdfLibDoc.getAuthor() : "") || "";
        wrap.querySelector("#metaSubject").value = (hasInfo ? pdfLibDoc.getSubject() : "") || "";
        wrap.querySelector("#metaKeywords").value = Array.isArray(rawKw) ? rawKw.join(", ") : (rawKw || "");
        wrap.querySelector("#metaCreator").value = (hasInfo ? pdfLibDoc.getCreator() : "") || "";
        wrap.querySelector("#metaProducer").value = (hasInfo ? pdfLibDoc.getProducer() : "") || "";

        renderDocSummary(currentFileName, currentFileSize);
      } catch (err) {
        showToast("Error loading PDF: " + err.message);
      }
    });
    wrap.querySelector("#metaDropzone").appendChild(dz);

    wrap.querySelector("#metaResetBtn").addEventListener("click", () => {
      originalArrayBuffer = null;
      pdfLibDoc = null;
      currentFileName = "";
      currentFileSize = 0;
      wrap.querySelector("#metaDropzone").style.display = "block";
      wrap.querySelector("#metaStageWrap").style.display = "none";
      wrap.querySelector("#metaSaveBtn").disabled = true;
      wrap.querySelector("#metaStripBtn").disabled = true;
      wrap.querySelector("#metaResetBtn").style.display = "none";
      wrap.querySelector("#metaDocSummary").textContent = "Upload a PDF to view and edit its metadata.";
    });

    wrap.querySelector("#metaSaveBtn").addEventListener("click", async () => {
      if (!pdfLibDoc) return;
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !pdfLibDoc) return;

        pdfLibDoc.setTitle(wrap.querySelector("#metaTitle").value.trim());
        pdfLibDoc.setAuthor(wrap.querySelector("#metaAuthor").value.trim());
        pdfLibDoc.setSubject(wrap.querySelector("#metaSubject").value.trim());
        const kw = wrap.querySelector("#metaKeywords").value
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        pdfLibDoc.setKeywords(kw);
        pdfLibDoc.setCreator(wrap.querySelector("#metaCreator").value.trim());
        pdfLibDoc.setProducer(wrap.querySelector("#metaProducer").value.trim());
        pdfLibDoc.setModificationDate(new Date());

        const bytes = await pdfLibDoc.save();
        if (disposed) return;
        triggerDownload(new Blob([bytes], { type: "application/pdf" }), "updated-metadata.pdf");
        showToast("Updated PDF downloaded successfully!");
      } catch (err) {
        showToast("Error saving metadata: " + err.message);
      }
    });

    wrap.querySelector("#metaStripBtn").addEventListener("click", async () => {
      if (!pdfLibDoc) return;
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !pdfLibDoc) return;

        const { PDFName, PDFRef } = window.PDFLib;
        const deleteDictEntry = (dict, keyName) => {
          if (!dict) return;
          const key = PDFName.of(keyName);
          const val = dict.get(key);
          if (val instanceof PDFRef) {
            pdfLibDoc.context.delete(val);
          }
          dict.delete(key);
        };

        deleteDictEntry(pdfLibDoc.catalog, "Metadata");
        deleteDictEntry(pdfLibDoc.catalog, "PieceInfo");

        for (const page of pdfLibDoc.getPages()) {
          deleteDictEntry(page.node, "Metadata");
          deleteDictEntry(page.node, "PieceInfo");
        }

        if (pdfLibDoc.context && pdfLibDoc.context.trailerInfo && pdfLibDoc.context.trailerInfo.Info) {
          const infoRef = pdfLibDoc.context.trailerInfo.Info;
          if (infoRef instanceof PDFRef) {
            pdfLibDoc.context.delete(infoRef);
          }
          delete pdfLibDoc.context.trailerInfo.Info;
        }

        const bytes = await pdfLibDoc.save();
        if (disposed) return;
        currentFileSize = bytes.byteLength;

        wrap.querySelector("#metaTitle").value = "";
        wrap.querySelector("#metaAuthor").value = "";
        wrap.querySelector("#metaSubject").value = "";
        wrap.querySelector("#metaKeywords").value = "";
        wrap.querySelector("#metaCreator").value = "";
        wrap.querySelector("#metaProducer").value = "";
        renderDocSummary(currentFileName, currentFileSize);

        triggerDownload(new Blob([bytes], { type: "application/pdf" }), "clean-anonymized.pdf");
        showToast("All metadata stripped! Clean PDF downloaded.");
      } catch (err) {
        showToast("Error stripping metadata: " + err.message);
      }
    });
  });

  // =============================================================
  // TOOL: EXIF METADATA STRIPPER
  // =============================================================
  registerTool("exif-metadata-stripper", function (container) {
    let sourceFile = null;
    let disposed = false;

    registerCleanup(() => {
      disposed = true;
      sourceFile = null;
    });

    const dropzone = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      sourceFile = file;

      metaSec.style.display = "block";
      bottomBar.style.display = "flex";

      const table = metaSec.querySelector("#exifTableBody");
      table.innerHTML = `
        <tr><td>File Name</td><td>${esc(file.name)}</td></tr>
        <tr><td>File Size</td><td>${esc(formatBytes(file.size))}</td></tr>
        <tr><td>File Type</td><td>${esc(file.type || "image/jpeg")}</td></tr>
        <tr><td>GPS Location Data</td><td><span style="color:var(--status-danger, #B91C1C);font-weight:700;">Stripped upon download</span></td></tr>
        <tr><td>Camera &amp; Lens Info</td><td><span style="color:var(--status-danger, #B91C1C);font-weight:700;">Stripped upon download</span></td></tr>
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
      const btn = bottomBar.querySelector("#exifStrip");
      btn.disabled = true;
      btn.textContent = "Stripping metadata...";

      let bitmap = null;
      try {
        bitmap = await createImageBitmap(sourceFile);
        if (disposed) return;

        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(bitmap, 0, 0);

        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
        if (disposed || !blob) return;
        triggerDownload(blob, "clean-metadata-photo.jpg");
        showToast("EXIF tags and tracking headers stripped cleanly!");
      } catch (err) {
        showToast("Error stripping EXIF metadata: " + err.message);
      } finally {
        if (bitmap && typeof bitmap.close === "function") {
          try {
            bitmap.close();
          } catch (e) {}
        }
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Strip EXIF & Download Clean Photo ⚡";
        }
      }
    });

    container.appendChild(dropzone);
    container.appendChild(metaSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: FLATTEN PDF FORMS & LAYERS
  // =============================================================
  registerTool("flatten-pdf", function (container, tool) {
    let originalBytes = null;
    let disposed = false;

    ensureLibs(["pdf-lib"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      originalBytes = null;
    });

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;

        originalBytes = await file.arrayBuffer();
        if (disposed) return;

        const { PDFDocument } = window.PDFLib;
        const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        let fieldCount = 0;
        try {
          fieldCount = doc.getForm().getFields().length;
        } catch (e) {}

        sec.querySelector("#flatPdfInfo").textContent =
          `${file.name} (${doc.getPageCount()} pages · ${fieldCount} interactive form field${fieldCount === 1 ? "" : "s"} · ${formatBytes(file.size)})`;
        sec.style.display = "block";
        bottomBar.style.display = "flex";
      } catch (err) {
        console.error(err);
        showToast("Error loading PDF: " + err.message);
      }
    });

    const sec = document.createElement("div");
    sec.className = "wb-section";
    sec.style.display = "none";
    sec.innerHTML = `
      <h4>${esc(tool ? tool.title : "Flatten PDF Forms & Layers")}</h4>
      <p id="flatPdfInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:10px;"></p>
      <p style="font-size:14px;color:var(--ink2);line-height:1.5;">
        ${rich(tool ? tool.description : "Merge fillable form fields and annotations permanently into page content.")}
      </p>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="flatReset" type="button">Select New PDF</button>
      <button class="btn btn-primary" id="flatAction" type="button">Flatten &amp; Download PDF ⚡</button>
    `;

    bottomBar.querySelector("#flatReset").addEventListener("click", () => {
      originalBytes = null;
      sec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#flatAction").addEventListener("click", async () => {
      if (!originalBytes) return;
      const btn = bottomBar.querySelector("#flatAction");
      btn.disabled = true;
      btn.textContent = "Flattening PDF...";

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !originalBytes) return;

        const { PDFDocument } = window.PDFLib;
        const pdfDoc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        try {
          const form = pdfDoc.getForm();
          form.flatten();
        } catch (e) {}

        const bytes = await pdfDoc.save();
        if (disposed) return;
        triggerDownload(new Blob([bytes], { type: "application/pdf" }), "flattened-document.pdf");
        showToast("PDF flattened and downloaded!");
      } catch (err) {
        console.error(err);
        showToast("Error flattening PDF: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Flatten & Download PDF ⚡";
        }
      }
    });

    container.appendChild(dropzone);
    container.appendChild(sec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: EXTRACT TEXT FROM PDF
  // =============================================================
  registerTool("extract-pdf-text", function (container) {
    let extractedText = "";
    let activePdfDoc = null;
    let disposed = false;

    ensureLibs(["pdfjs"]).catch(() => {});

    function releaseDoc() {
      safeDestroyPdf(activePdfDoc);
      activePdfDoc = null;
    }

    registerCleanup(() => {
      disposed = true;
      releaseDoc();
      extractedText = "";
    });

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;

      const progress = container.querySelector(".progress-bar-wrap");
      const fill = container.querySelector(".progress-bar-fill");
      progress.style.display = "block";
      fill.style.width = "10%";

      try {
        await ensureLibs(["pdfjs"]);
        if (disposed) return;

        releaseDoc();
        const arrayBuffer = await file.arrayBuffer();
        if (disposed) return;

        const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        if (disposed) {
          safeDestroyPdf(pdf);
          return;
        }
        activePdfDoc = pdf;

        const total = pdf.numPages;
        let fullText = "";
        for (let i = 1; i <= total; i++) {
          if (disposed) return;
          const page = await pdf.getPage(i);
          try {
            const content = await page.getTextContent();
            const strings = content.items.map((item) => item.str);
            fullText += `--- Page ${i} ---\n` + strings.join(" ") + "\n\n";
          } finally {
            safeCleanupPage(page);
          }
          fill.style.width = Math.round((i / total) * 100) + "%";
        }

        if (disposed) return;
        extractedText = fullText.trim();
        textSec.style.display = "block";
        bottomBar.style.display = "flex";
        const wordCount = extractedText ? extractedText.split(/\s+/).length : 0;
        textSec.querySelector("#extractedCount").textContent = `${total} pages · ${wordCount} words`;
        textSec.querySelector("#extractedTextBox").value = extractedText;
        setTimeout(() => {
          if (!disposed) progress.style.display = "none";
        }, 300);
      } catch (err) {
        console.error(err);
        showToast("Error extracting text: " + err.message);
        progress.style.display = "none";
      } finally {
        releaseDoc();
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
      <label for="extractedTextBox" class="sr-only">Extracted PDF text content</label>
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
  });
})();
