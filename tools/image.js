/**
 * INFIPDF — Image Tools Module
 * Tools: compress-image, crop-resize-image, text-caption-image,
 *        collage-grid-maker, color-palette-extractor, dpi-converter-image
 */
(function () {
  "use strict";

  const INFIPDF = window.INFIPDF;
  if (!INFIPDF) return;

  const {
    registerTool,
    registerCleanup,
    esc,
    formatBytes,
    debounce,
    PREVIEW_MAX_EDGE,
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
  // TOOL: COMPRESS IMAGE
  // =============================================================
  registerTool("compress-image", function (container) {
    let sourceImage = null;
    let originalFile = null;
    let compressedBlob = null;
    let currentSourceUrl = null;
    let currentPreviewUrl = null;
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      currentSourceUrl = null;
      currentPreviewUrl = null;
      sourceImage = null;
      originalFile = null;
      compressedBlob = null;
    });

    const settingsSec = document.createElement("div");
    settingsSec.className = "wb-section";
    settingsSec.style.display = "none";
    settingsSec.innerHTML = `
      <h4>Compression Settings</h4>
      <div class="control-grid">
        <div class="control-field">
          <label for="compQuality">Quality: <span class="label-val" id="compQualityVal">80%</span></label>
          <input type="range" id="compQuality" min="10" max="95" value="80">
        </div>
        <div class="control-field">
          <label for="compScale">Scale Resolution: <span class="label-val" id="compScaleVal">100%</span></label>
          <input type="range" id="compScale" min="20" max="100" value="100" step="5">
        </div>
        <div class="control-field">
          <label for="compFormat">Output Format</label>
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

    const dropzone = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      originalFile = file;
      loadImageFile(file, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        settingsSec.style.display = "block";
        bottomBar.style.display = "flex";
        settingsSec.querySelector("#compOrigSize").textContent = formatBytes(file.size);
        settingsSec.querySelector("#compOrigDim").textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
        runCompression();
      });
    });

    function runCompression() {
      if (!sourceImage || disposed) return;

      const qualityPct = parseInt(settingsSec.querySelector("#compQuality").value, 10);
      const scalePct = parseInt(settingsSec.querySelector("#compScale").value, 10);
      const format = settingsSec.querySelector("#compFormat").value;

      settingsSec.querySelector("#compQualityVal").textContent = qualityPct + "%";
      settingsSec.querySelector("#compScaleVal").textContent = scalePct + "%";

      const targetW = Math.max(1, Math.round(sourceImage.naturalWidth * (scalePct / 100)));
      const targetH = Math.max(1, Math.round(sourceImage.naturalHeight * (scalePct / 100)));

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
          canvas.width = 0;
          canvas.height = 0;
          if (!blob || disposed || !originalFile) return;
          compressedBlob = blob;

          settingsSec.querySelector("#compNewSize").textContent = formatBytes(blob.size);
          settingsSec.querySelector("#compNewDim").textContent = `${targetW} × ${targetH} px`;

          const saved = originalFile.size - blob.size;
          const pct = originalFile.size > 0 ? Math.round((saved / originalFile.size) * 100) : 0;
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

          urls.revoke(currentPreviewUrl);
          currentPreviewUrl = urls.track(URL.createObjectURL(blob));
          settingsSec.querySelector("#compPreviewImg").src = currentPreviewUrl;
        },
        format,
        qualityPct / 100
      );
    }

    const debouncedCompress = debounce(runCompression, 90);

    settingsSec.querySelector("#compQuality").addEventListener("input", (e) => {
      settingsSec.querySelector("#compQualityVal").textContent = e.target.value + "%";
      debouncedCompress();
    });
    settingsSec.querySelector("#compScale").addEventListener("input", (e) => {
      settingsSec.querySelector("#compScaleVal").textContent = e.target.value + "%";
      debouncedCompress();
    });
    settingsSec.querySelector("#compFormat").addEventListener("change", runCompression);

    bottomBar.querySelector("#compNewFile").addEventListener("click", () => {
      sourceImage = null;
      originalFile = null;
      compressedBlob = null;
      urls.revokeAll();
      currentSourceUrl = null;
      currentPreviewUrl = null;
      settingsSec.querySelector("#compPreviewImg").removeAttribute("src");
      settingsSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#compDownload").addEventListener("click", () => {
      if (!compressedBlob || !originalFile) return;
      const fmt = settingsSec.querySelector("#compFormat").value;
      const ext = fmt === "image/webp" ? "webp" : "jpg";
      const nameParts = originalFile.name.split(".");
      if (nameParts.length > 1) nameParts.pop();
      const baseName = nameParts.join(".") || "compressed-image";
      triggerDownload(compressedBlob, `${baseName}-compressed.${ext}`);
      showToast("Compressed image downloaded!");
    });

    container.appendChild(dropzone);
    container.appendChild(settingsSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: CROP, RESIZE & ROTATE IMAGE
  // =============================================================
  registerTool("crop-resize-image", function (container) {
    let sourceImage = null;
    let previewProxy = null;
    let currentSourceUrl = null;
    let rotationAngle = 0;
    let flipH = 1;
    let flipV = 1;
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      currentSourceUrl = null;
      sourceImage = null;
      previewProxy = null;
    });

    const editorSec = document.createElement("div");
    editorSec.className = "wb-section";
    editorSec.style.display = "none";
    editorSec.innerHTML = `
      <h4>Transform &amp; Aspect Ratio</h4>
      <div class="radio-pill-group" style="margin-bottom:14px;">
        <label for="cropRatioFree"><input type="radio" id="cropRatioFree" name="ratio" value="free" checked> Free</label>
        <label for="cropRatio11"><input type="radio" id="cropRatio11" name="ratio" value="1:1"> 1:1 Square</label>
        <label for="cropRatio169"><input type="radio" id="cropRatio169" name="ratio" value="16:9"> 16:9 Landscape</label>
        <label for="cropRatio916"><input type="radio" id="cropRatio916" name="ratio" value="9:16"> 9:16 Reel / Story</label>
        <label for="cropRatio43"><input type="radio" id="cropRatio43" name="ratio" value="4:3"> 4:3 Standard</label>
      </div>

      <div class="control-grid">
        <div class="control-field">
          <label for="cropWidth">Target Width (px)</label>
          <input type="number" id="cropWidth" min="10" max="8000">
        </div>
        <div class="control-field">
          <label for="cropHeight">Target Height (px)</label>
          <input type="number" id="cropHeight" min="10" max="8000">
        </div>
        <div class="control-field">
          <label for="cropFormat">Format</label>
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

    const dropzone = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file || (file.type && !file.type.startsWith("image/"))) {
        showToast("Please upload an image file");
        return;
      }
      loadImageFile(file, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        previewProxy = createPreviewProxy(img);
        rotationAngle = 0;
        flipH = 1;
        flipV = 1;
        const freeRadio = editorSec.querySelector("#cropRatioFree");
        if (freeRadio) freeRadio.checked = true;
        editorSec.style.display = "block";
        bottomBar.style.display = "flex";
        editorSec.querySelector("#cropWidth").value = img.naturalWidth;
        editorSec.querySelector("#cropHeight").value = img.naturalHeight;
        previewScheduler.flush();
      });
    });

    function clampDim(val, fallback) {
      const n = parseInt(val, 10);
      if (!Number.isFinite(n) || n <= 0) return fallback;
      return Math.max(1, Math.min(8000, n));
    }

    function renderCropCanvas(targetCanvas, imgSource, scale = 1) {
      if (!imgSource || disposed) return;

      const fullW = clampDim(editorSec.querySelector("#cropWidth").value, sourceImage ? sourceImage.naturalWidth : imgSource.width);
      const fullH = clampDim(editorSec.querySelector("#cropHeight").value, sourceImage ? sourceImage.naturalHeight : imgSource.height);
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
      if (!sourceImage || !previewProxy || disposed) return;
      const fullW = clampDim(editorSec.querySelector("#cropWidth").value, sourceImage.naturalWidth);
      const fullH = clampDim(editorSec.querySelector("#cropHeight").value, sourceImage.naturalHeight);
      const previewScale = Math.min(1, PREVIEW_MAX_EDGE / Math.max(fullW, fullH, 1));
      const imgSource = previewScale <= previewProxy.scale ? previewProxy.source : sourceImage;
      renderCropCanvas(editorSec.querySelector("#cropPreviewCanvas"), imgSource, previewScale);
    });

    editorSec.querySelectorAll('input[name="ratio"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        if (!sourceImage) return;
        const val = e.target.value;
        const curW = clampDim(editorSec.querySelector("#cropWidth").value, sourceImage.naturalWidth);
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
      exportFullResCanvas(
        (exportCanvas, img, scale) => {
          renderCropCanvas(exportCanvas, img, scale);
          if (fmt === "image/jpeg") {
            const ctx = exportCanvas.getContext("2d");
            ctx.save();
            ctx.globalCompositeOperation = "destination-over";
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
            ctx.restore();
          }
        },
        sourceImage,
        `edited-image.${ext}`,
        "Cropped image downloaded!",
        fmt,
        0.95
      );
    });

    container.appendChild(dropzone);
    container.appendChild(editorSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: ADD TEXT, MEME & CAPTIONS
  // =============================================================
  registerTool("text-caption-image", function (container) {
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
        <h4>Add Text, Meme &amp; Captions</h4>
        <div id="memeDropzone"></div>
        <div id="memeOptions" style="display:none;margin-top:14px;">
          <p id="memeFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            <div class="control-field">
              <label for="memeTop">Top Text (Meme Header)</label>
              <input type="text" id="memeTop" placeholder="TOP TEXT HERE">
            </div>
            <div class="control-field">
              <label for="memeBottom">Bottom Text (Meme Footer)</label>
              <input type="text" id="memeBottom" placeholder="BOTTOM TEXT HERE">
            </div>
            <div class="control-field">
              <label for="memeFont">Font Family</label>
              <select id="memeFont">
                <option value="Impact" selected>Impact (Classic Meme)</option>
                <option value="sans-serif">Bold Sans-Serif</option>
                <option value="Georgia, serif">Classic Serif</option>
                <option value="Comic Sans MS, cursive">Casual</option>
              </select>
            </div>
            <div class="control-field">
              <label for="memeSize">Font Size: <span id="valMemeSize" class="label-val">48px</span></label>
              <input type="range" id="memeSize" min="20" max="96" value="48">
            </div>
            <div class="control-field">
              <label for="memeColor">Text Color</label>
              <input type="color" id="memeColor" value="#FFFFFF" style="height:44px;padding:4px;width:100%;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface-warm);">
            </div>
            <div class="control-field">
              <label for="memeStrokeColor">Outline Color</label>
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
      loadImageFile(f, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        previewProxy = createPreviewProxy(img);
        wrap.querySelector("#memeFileInfo").textContent = `${f.name} (${img.naturalWidth} × ${img.naturalHeight}px)`;
        wrap.querySelector("#memeOptions").style.display = "block";
        wrap.querySelector("#memeBottomBar").style.display = "flex";
        syncMemeLabels();
        previewScheduler.flush();
      });
    });

    wrap.querySelector("#memeDropzone").appendChild(dz);

    function syncMemeLabels() {
      const size = parseInt(wrap.querySelector("#memeSize").value, 10);
      wrap.querySelector("#valMemeSize").textContent = size + "px";
    }

    function renderMeme(targetCanvas, imgSource, scale = 1) {
      if (!imgSource || disposed) return;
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
      const baseSize = parseInt(wrap.querySelector("#memeSize").value, 10);
      const size = Math.max(1, baseSize * scale);
      const color = wrap.querySelector("#memeColor").value;
      const strokeColor = wrap.querySelector("#memeStrokeColor").value;

      ctx.font = `900 ${size}px ${font}`;
      ctx.textAlign = "center";
      ctx.fillStyle = color;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(1, Math.max(3, Math.round(baseSize / 8)) * scale);
      ctx.lineJoin = "round";

      if (topText) {
        const topY = (baseSize + 20) * scale;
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
      if (!sourceImage || !previewProxy || disposed) return;
      const canvas = wrap.querySelector("#memeCanvas");
      renderMeme(canvas, previewProxy.source, previewProxy.scale);
    });

    wrap.querySelector("#memeSize").addEventListener("input", () => {
      syncMemeLabels();
      previewScheduler.schedule();
    });

    ["#memeTop", "#memeBottom", "#memeColor", "#memeStrokeColor"].forEach((sel) => {
      wrap.querySelector(sel).addEventListener("input", previewScheduler.schedule);
    });
    wrap.querySelector("#memeFont").addEventListener("change", previewScheduler.schedule);

    wrap.querySelector("#memeDownloadBtn").addEventListener("click", () => {
      exportFullResCanvas(renderMeme, sourceImage, "captioned-meme.png", "Meme downloaded!", "image/png");
    });

    wrap.querySelector("#memeResetBtn").addEventListener("click", () => {
      previewScheduler.cancel();
      sourceImage = null;
      previewProxy = null;
      urls.revokeAll();
      currentSourceUrl = null;
      wrap.querySelector("#memeOptions").style.display = "none";
      wrap.querySelector("#memeBottomBar").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: PHOTO COLLAGE & GRID MAKER
  // =============================================================
  registerTool("collage-grid-maker", function (container) {
    let images = [];
    let selectedLayout = "2-side";
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      images = [];
    });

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

          <div style="margin-bottom:12px;">
            <span style="display:block;font-size:11px;font-weight:800;color:var(--muted);text-transform:uppercase;">Photo Slots (Reorder / Remove):</span>
            <div class="collage-strip" id="colThumbStrip"></div>
          </div>

          <div class="nup-grid-selector" id="colLayoutSelector" role="group" aria-label="Collage layouts">
            <button type="button" class="nup-pill active" data-lay="2-side" aria-pressed="true">2 Photos<br><span style="font-size:11px;font-weight:500;">Side-by-side</span></button>
            <button type="button" class="nup-pill" data-lay="2-stack" aria-pressed="false">2 Photos<br><span style="font-size:11px;font-weight:500;">Vertical Stack</span></button>
            <button type="button" class="nup-pill" data-lay="3-col" aria-pressed="false">3 Photos<br><span style="font-size:11px;font-weight:500;">1 Big + 2 Small</span></button>
            <button type="button" class="nup-pill" data-lay="4-grid" aria-pressed="false">4 Photos<br><span style="font-size:11px;font-weight:500;">2 × 2 Grid</span></button>
            <button type="button" class="nup-pill" data-lay="6-grid" aria-pressed="false">6 Photos<br><span style="font-size:11px;font-weight:500;">2 × 3 Grid</span></button>
            <button type="button" class="nup-pill" data-lay="9-grid" aria-pressed="false">9 Photos<br><span style="font-size:11px;font-weight:500;">3 × 3 Moodboard</span></button>
          </div>

          <div class="control-grid" style="margin-top:14px;">
            <div class="control-field">
              <label for="colGap">Spacing Gap: <span id="valColGap" class="label-val">12px</span></label>
              <input type="range" id="colGap" min="0" max="32" value="12">
            </div>
            <div class="control-field">
              <label for="colRad">Corner Rounding: <span id="valColRad" class="label-val">12px</span></label>
              <input type="range" id="colRad" min="0" max="32" value="12">
            </div>
            <div class="control-field">
              <label for="colBg">Background Color</label>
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

    const dz = createDropzone("image/*", true, (files) => {
      const valid = files.filter((f) => !f.type || f.type.startsWith("image/"));
      if (valid.length === 0) return;
      Promise.all(
        valid.map(
          (f) =>
            new Promise((resolve) => {
              const url = urls.track(URL.createObjectURL(f));
              const img = new Image();
              img.onload = () => resolve({ img, url });
              img.onerror = () => {
                urls.revoke(url);
                resolve(null);
              };
              img.src = url;
            })
        )
      ).then((loaded) => {
        const items = loaded.filter(Boolean);
        if (disposed) {
          items.forEach((it) => urls.revoke(it.url));
          return;
        }
        if (items.length === 0) {
          showToast("Could not decode selected images");
          return;
        }
        images = images.concat(items);
        updateCollageUI();
      });
    });

    wrap.querySelector("#colDropzone").appendChild(dz);

    function renderThumbnailStrip() {
      const strip = wrap.querySelector("#colThumbStrip");
      if (!strip) return;
      strip.innerHTML = "";
      images.forEach((entry, index) => {
        const item = document.createElement("div");
        item.className = "col-thumb-item";
        item.innerHTML = `
          <img src="${entry.url}" alt="Photo ${index + 1}">
          <div class="col-thumb-ctrls">
            <button type="button" class="col-thumb-btn move-left" title="Move Left" aria-label="Move photo ${index + 1} left" ${index === 0 ? "disabled" : ""}>◀</button>
            <button type="button" class="col-thumb-btn move-right" title="Move Right" aria-label="Move photo ${index + 1} right" ${index === images.length - 1 ? "disabled" : ""}>▶</button>
            <button type="button" class="col-thumb-btn delete" title="Remove" aria-label="Remove photo ${index + 1}">✕</button>
          </div>
        `;

        const ctrls = item.querySelector(".col-thumb-ctrls");
        item.addEventListener("focusin", () => {
          ctrls.style.opacity = "1";
        });
        item.addEventListener("focusout", (e) => {
          if (!item.contains(e.relatedTarget)) ctrls.style.opacity = "";
        });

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
          const removed = images.splice(index, 1)[0];
          if (removed) urls.revoke(removed.url);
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

    wrap.querySelectorAll("#colLayoutSelector .nup-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll("#colLayoutSelector .nup-pill").forEach((p) => {
          p.classList.remove("active");
          p.setAttribute("aria-pressed", "false");
        });
        pill.classList.add("active");
        pill.setAttribute("aria-pressed", "true");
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
      if (images.length === 0 || disposed) return;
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
        drawRoundedImage(ctx, images[0].img, gap, gap, subW, subH, rad);
        if (images[1]) drawRoundedImage(ctx, images[1].img, gap * 2 + subW, gap, subW, subH, rad);
      } else if (selectedLayout === "2-stack") {
        const subW = totalW - gap * 2;
        const subH = (totalH - gap * 3) / 2;
        drawRoundedImage(ctx, images[0].img, gap, gap, subW, subH, rad);
        if (images[1]) drawRoundedImage(ctx, images[1].img, gap, gap * 2 + subH, subW, subH, rad);
      } else if (selectedLayout === "3-col") {
        const leftW = (totalW - gap * 3) * 0.6;
        const rightW = (totalW - gap * 3) * 0.4;
        const subH = (totalH - gap * 3) / 2;
        drawRoundedImage(ctx, images[0].img, gap, gap, leftW, totalH - gap * 2, rad);
        if (images[1]) drawRoundedImage(ctx, images[1].img, gap * 2 + leftW, gap, rightW, subH, rad);
        if (images[2]) drawRoundedImage(ctx, images[2].img, gap * 2 + leftW, gap * 2 + subH, rightW, subH, rad);
      } else if (selectedLayout === "4-grid") {
        const subW = (totalW - gap * 3) / 2;
        const subH = (totalH - gap * 3) / 2;
        for (let i = 0; i < Math.min(4, n); i++) {
          const col = i % 2;
          const row = Math.floor(i / 2);
          drawRoundedImage(ctx, images[i].img, gap + col * (subW + gap), gap + row * (subH + gap), subW, subH, rad);
        }
      } else if (selectedLayout === "6-grid") {
        const subW = (totalW - gap * 4) / 3;
        const subH = (totalH - gap * 3) / 2;
        for (let i = 0; i < Math.min(6, n); i++) {
          const col = i % 3;
          const row = Math.floor(i / 3);
          drawRoundedImage(ctx, images[i].img, gap + col * (subW + gap), gap + row * (subH + gap), subW, subH, rad);
        }
      } else if (selectedLayout === "9-grid") {
        const subW = (totalW - gap * 4) / 3;
        const subH = (totalH - gap * 4) / 3;
        for (let i = 0; i < Math.min(9, n); i++) {
          const col = i % 3;
          const row = Math.floor(i / 3);
          drawRoundedImage(ctx, images[i].img, gap + col * (subW + gap), gap + row * (subH + gap), subW, subH, rad);
        }
      }
    }

    const debouncedCollage = debounce(renderCollage, 90);

    wrap.querySelector("#colGap").addEventListener("input", (e) => {
      wrap.querySelector("#valColGap").textContent = e.target.value + "px";
      debouncedCollage();
    });
    wrap.querySelector("#colRad").addEventListener("input", (e) => {
      wrap.querySelector("#valColRad").textContent = e.target.value + "px";
      debouncedCollage();
    });
    wrap.querySelector("#colBg").addEventListener("input", debouncedCollage);

    wrap.querySelector("#colDownloadBtn").addEventListener("click", () => {
      const canvas = wrap.querySelector("#colCanvas");
      if (!canvas.width || !canvas.height) return;
      downloadCanvasBlob(canvas, "photo-collage.png", "image/png", undefined, "Photo collage downloaded!");
    });

    wrap.querySelector("#colResetBtn").addEventListener("click", () => {
      urls.revokeAll();
      images = [];
      updateCollageUI();
    });
  });

  // =============================================================
  // TOOL: COLOR PALETTE & HEX EXTRACTOR
  // =============================================================
  registerTool("color-palette-extractor", function (container) {
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
    });

    const paletteSec = document.createElement("div");
    paletteSec.className = "wb-section";
    paletteSec.style.display = "none";
    paletteSec.innerHTML = `
      <h4>Extracted Color Palette (Click swatch to copy Hex)</h4>
      <div class="palette-grid" id="paletteGrid"></div>
    `;

    const dropzone = createDropzone("image/*", false, (files) => {
      const file = files[0];
      if (!file) return;
      loadImageFile(file, urls, (img, url) => {
        if (!disposed) extractColors(img);
        urls.revoke(url);
      });
    });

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

        const swatch = document.createElement("button");
        swatch.type = "button";
        swatch.className = "palette-swatch";
        swatch.style.padding = "0";
        swatch.style.width = "100%";
        swatch.setAttribute("aria-label", `Copy color ${hex}`);
        swatch.innerHTML = `
          <div class="swatch-color" style="background:${esc(hex)};"></div>
          <div class="swatch-info">${esc(hex)}</div>
        `;

        swatch.addEventListener("click", () => {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard
              .writeText(hex)
              .then(() => showToast(`Copied ${hex} to clipboard!`))
              .catch(() => showToast(`Hex color: ${hex}`));
          } else {
            showToast(`Hex color: ${hex}`);
          }
        });

        grid.appendChild(swatch);
      });

      paletteSec.style.display = "block";
    }

    container.appendChild(dropzone);
    container.appendChild(paletteSec);
  });

  // =============================================================
  // TOOL: DPI / PRINT RESOLUTION CONVERTER
  // =============================================================
  registerTool("dpi-converter-image", function (container) {
    let sourceImage = null;
    let rawFile = null;
    let currentSourceUrl = null;
    let targetDpi = 300;
    let disposed = false;
    const urls = createUrlTracker();

    registerCleanup(() => {
      disposed = true;
      urls.revokeAll();
      currentSourceUrl = null;
      sourceImage = null;
      rawFile = null;
    });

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
          <div class="nup-grid-selector" id="dpiPresetSelector" role="group" aria-label="DPI presets">
            <button type="button" class="nup-pill" data-dpi="72" aria-pressed="false">72 DPI<br><span style="font-size:11px;font-weight:500;">Web &amp; Screen</span></button>
            <button type="button" class="nup-pill" data-dpi="150" aria-pressed="false">150 DPI<br><span style="font-size:11px;font-weight:500;">Draft Print</span></button>
            <button type="button" class="nup-pill active" data-dpi="300" aria-pressed="true">300 DPI<br><span style="font-size:11px;font-weight:500;">Print Quality</span></button>
            <button type="button" class="nup-pill" data-dpi="600" aria-pressed="false">600 DPI<br><span style="font-size:11px;font-weight:500;">Ultra High-Res</span></button>
          </div>
          <div class="control-field" style="margin-top:12px;">
            <label for="dpiSlider">Custom DPI: <span class="label-val" id="valCustomDpi">300 DPI</span></label>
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
      loadImageFile(file, urls, (img, url) => {
        if (disposed) {
          urls.revoke(url);
          return;
        }
        urls.revoke(currentSourceUrl);
        currentSourceUrl = url;
        sourceImage = img;
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        ctx.drawImage(img, 0, 0);

        wrap.querySelector("#dpiDropzone").style.display = "none";
        wrap.querySelector("#dpiStageWrap").style.display = "block";
        wrap.querySelector("#dpiExportBtn").disabled = false;
        updateCalculations();
      });
    });
    wrap.querySelector("#dpiDropzone").appendChild(dz);

    function updateCalculations() {
      if (!sourceImage || disposed) return;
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

    const debouncedCalc = debounce(updateCalculations, 80);

    wrap.querySelectorAll("#dpiPresetSelector .nup-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll("#dpiPresetSelector .nup-pill").forEach((p) => {
          p.classList.remove("active");
          p.setAttribute("aria-pressed", "false");
        });
        pill.classList.add("active");
        pill.setAttribute("aria-pressed", "true");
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
        const match = parseInt(p.getAttribute("data-dpi"), 10) === targetDpi;
        p.classList.toggle("active", match);
        p.setAttribute("aria-pressed", match ? "true" : "false");
      });
      debouncedCalc();
    });

    wrap.querySelector("#dpiExportBtn").addEventListener("click", () => {
      if (!canvas.width || !canvas.height) return;
      const isJpeg = rawFile && (rawFile.type === "image/jpeg" || rawFile.type === "image/jpg" || /\.jpe?g$/i.test(rawFile.name));
      canvas.toBlob(
        async (blob) => {
          if (!blob) {
            showToast("Export failed");
            return;
          }
          const buffer = await blob.arrayBuffer();
          const bytes = new Uint8Array(buffer);

          if (isJpeg) {
            const outputBytes = injectJpegDpi(bytes, targetDpi);
            triggerDownload(new Blob([outputBytes], { type: "image/jpeg" }), "high-res.jpg");
          } else {
            const outputBytes = injectPngDpi(bytes, targetDpi);
            triggerDownload(new Blob([outputBytes], { type: "image/png" }), "high-res.png");
          }
          showToast(`High-res image (${targetDpi} DPI) downloaded!`);
        },
        isJpeg ? "image/jpeg" : "image/png",
        0.95
      );
    });

    function injectPngDpi(bytes, dpi) {
      if (bytes.length < 33) return bytes;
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
      if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;

      if (bytes[2] === 0xff && bytes[3] === 0xe0 && bytes.length >= 16) {
        const copy = new Uint8Array(bytes);
        const view = new DataView(copy.buffer);
        copy[11] = 1;
        view.setUint16(12, dpi);
        view.setUint16(14, dpi);
        return copy;
      }

      const app0 = new Uint8Array([
        0xff, 0xe0, 0x00, 0x10,
        0x4a, 0x46, 0x49, 0x46, 0x00,
        0x01, 0x02,
        0x01,
        (dpi >> 8) & 0xff, dpi & 0xff,
        (dpi >> 8) & 0xff, dpi & 0xff,
        0x00, 0x00
      ]);
      const result = new Uint8Array(bytes.length + app0.length);
      result.set(bytes.subarray(0, 2), 0);
      result.set(app0, 2);
      result.set(bytes.subarray(2), 2 + app0.length);
      return result;
    }

    function crc32(buf) {
      let c = 0xffffffff;
      for (let i = 0; i < buf.length; i++) {
        c ^= buf[i];
        for (let k = 0; k < 8; k++) {
          c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
        }
      }
      return (c ^ 0xffffffff) >>> 0;
    }
  });
})();
