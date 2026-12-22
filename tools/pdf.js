/**
 * INFIPDF — PDF Suite Tools Module
 * Handles: compare-pdf, merge-pdf, split-pdf, rotate-organize-pdf, compress-pdf,
 * add-page-numbers-pdf, grayscale-pdf, invert-pdf-darkmode, reverse-pdf,
 * nup-pdf, header-footer-pdf, blank-page-remover-pdf, pdf-margin-pad.
 */
(function () {
  "use strict";

  const INFIPDF = window.INFIPDF;
  if (!INFIPDF) return;

  const {
    registerTool,
    renderControlField,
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

  function parsePageRanges(raw, totalPages) {
    const indices = new Set();
    const parts = String(raw || "").split(",");
    for (const part of parts) {
      const clean = part.trim();
      if (!clean) continue;
      if (clean.includes("-")) {
        const bounds = clean.split("-").map((n) => parseInt(n.trim(), 10));
        if (bounds.length === 2 && !isNaN(bounds[0]) && !isNaN(bounds[1])) {
          const start = Math.min(bounds[0], bounds[1]);
          const end = Math.max(bounds[0], bounds[1]);
          for (let i = Math.max(1, start); i <= Math.min(totalPages, end); i++) {
            indices.add(i - 1);
          }
        }
      } else {
        const p = parseInt(clean, 10);
        if (!isNaN(p) && p >= 1 && p <= totalPages) {
          indices.add(p - 1);
        }
      }
    }
    return Array.from(indices).sort((a, b) => a - b);
  }

  // =============================================================
  // TOOL: VISUAL PDF DIFF & CONTRACT COMPARATOR
  // =============================================================
  registerTool("compare-pdf", function (container) {
    let pdfA = null;
    let pdfB = null;
    let currentDiffPage = 1;
    let maxDiffPages = 1;
    let renderToken = 0;
    let disposed = false;

    let computeWorker = null;
    let workerUnavailable = typeof Worker === "undefined";
    let nextWorkerJobId = 1;
    const pendingWorkerJobs = new Map();

    function terminateComputeWorker() {
      if (computeWorker) {
        try {
          computeWorker.terminate();
        } catch (e) {}
        computeWorker = null;
      }
      for (const [, job] of pendingWorkerJobs) {
        job.reject(new Error("Worker terminated"));
      }
      pendingWorkerJobs.clear();
    }

    function getComputeWorker() {
      if (workerUnavailable || disposed || typeof Worker === "undefined") return null;
      if (!computeWorker) {
        try {
          computeWorker = new Worker("./workers/compute-worker.js");
          computeWorker.onmessage = (e) => {
            const msg = e.data || {};
            const job = pendingWorkerJobs.get(msg.id);
            if (!job) return;
            pendingWorkerJobs.delete(msg.id);
            if (msg.ok) {
              job.resolve(msg);
            } else {
              job.reject(new Error(msg.error || "Worker pixel diff failed"));
            }
          };
          computeWorker.onerror = () => {
            workerUnavailable = true;
            terminateComputeWorker();
          };
        } catch (e) {
          workerUnavailable = true;
          return null;
        }
      }
      return computeWorker;
    }

    function createWorkCanvas(width, height, preferOffscreen = true) {
      if (preferOffscreen && typeof OffscreenCanvas !== "undefined") {
        try {
          return new OffscreenCanvas(width, height);
        } catch (e) {}
      }
      const c = document.createElement("canvas");
      c.width = width;
      c.height = height;
      return c;
    }

    function computeDiffPixelsMainThread(imgA, imgB) {
      const out = new Uint8ClampedArray(imgA.length);
      for (let i = 0; i < imgA.length; i += 4) {
        const grayA = (imgA[i] + imgA[i + 1] + imgA[i + 2]) / 3;
        const grayB = (imgB[i] + imgB[i + 1] + imgB[i + 2]) / 3;
        const diff = Math.abs(grayA - grayB);

        if (diff > 35) {
          if (grayA < grayB) {
            out[i] = 229;
            out[i + 1] = 57;
            out[i + 2] = 53;
            out[i + 3] = 255;
          } else {
            out[i] = 0;
            out[i + 1] = 200;
            out[i + 2] = 83;
            out[i + 3] = 255;
          }
        } else {
          const neutral = grayA * 0.9;
          out[i] = neutral;
          out[i + 1] = neutral;
          out[i + 2] = neutral;
          out[i + 3] = 255;
        }
      }
      return out;
    }

    ensureLibs(["pdfjs"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      renderToken++;
      terminateComputeWorker();
      safeDestroyPdf(pdfA);
      pdfA = null;
      safeDestroyPdf(pdfB);
      pdfB = null;
    });

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Upload Documents to Compare</h4>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;">
          <div>
            <span style="font-size:12px;font-weight:800;color:var(--orange);">Document A (Original):</span>
            <p id="diffFileAName" style="font-size:12px;color:var(--muted);margin:4px 0 0;"></p>
            <div id="dropzoneA" style="margin-top:6px;"></div>
          </div>
          <div>
            <span style="font-size:12px;font-weight:800;color:var(--status-success, #116B36);">Document B (Revised):</span>
            <p id="diffFileBName" style="font-size:12px;color:var(--muted);margin:4px 0 0;"></p>
            <div id="dropzoneB" style="margin-top:6px;"></div>
          </div>
        </div>
      </div>

      <div class="wb-section" id="diffViewerSec" style="display:none;margin-top:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:10px;">
          <div class="diff-page-nav" id="diffNav">
            <button type="button" id="diffPrevBtn" disabled>◀ Prev Page</button>
            <span>
              <label for="diffPageSelect">Page</label>
              <select id="diffPageSelect" style="border:1px solid var(--line);border-radius:6px;padding:2px 6px;"></select>
              of <strong id="diffTotalPages">1</strong>
            </span>
            <button type="button" id="diffNextBtn">Next Page ▶</button>
          </div>
          <div style="display:flex;gap:12px;font-size:12px;font-weight:800;align-items:center;flex-wrap:wrap;">
            <span style="color:var(--status-danger, #B91C1C);">● Removed from A</span>
            <span style="color:var(--status-success, #116B36);">● Added in B</span>
            <button type="button" class="btn btn-secondary" id="diffResetBtn" style="height:32px;padding:0 12px;font-size:12px;">Reset</button>
          </div>
        </div>
        <div class="diff-slider-wrap">
          <canvas id="diffCanvas" aria-label="Visual comparison output between Document A and Document B"></canvas>
        </div>
      </div>
    `;

    container.appendChild(wrap);

    async function loadDocSide(file, side) {
      await ensureLibs(["pdfjs"]);
      if (disposed) return;
      const buf = await file.arrayBuffer();
      if (disposed) return;

      const doc = await window.pdfjsLib.getDocument({ data: buf }).promise;
      if (disposed) {
        safeDestroyPdf(doc);
        return;
      }

      if (side === "A") {
        safeDestroyPdf(pdfA);
        pdfA = doc;
        wrap.querySelector("#diffFileAName").textContent = `${file.name} (${doc.numPages} pages)`;
        showToast("Document A loaded!");
      } else {
        safeDestroyPdf(pdfB);
        pdfB = doc;
        wrap.querySelector("#diffFileBName").textContent = `${file.name} (${doc.numPages} pages)`;
        showToast("Document B loaded!");
      }
      checkBothReady();
    }

    const dzA = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      try {
        await loadDocSide(f, "A");
      } catch (err) {
        showToast("Error loading Document A: " + err.message);
      }
    });

    const dzB = createDropzone(".pdf,application/pdf", false, async (files) => {
      const f = files[0];
      if (!f) return;
      try {
        await loadDocSide(f, "B");
      } catch (err) {
        showToast("Error loading Document B: " + err.message);
      }
    });

    wrap.querySelector("#dropzoneA").appendChild(dzA);
    wrap.querySelector("#dropzoneB").appendChild(dzB);

    function checkBothReady() {
      if (!pdfA || !pdfB || disposed) return;
      wrap.querySelector("#diffViewerSec").style.display = "block";
      maxDiffPages = Math.max(pdfA.numPages, pdfB.numPages);
      wrap.querySelector("#diffTotalPages").textContent = maxDiffPages;

      const select = wrap.querySelector("#diffPageSelect");
      select.innerHTML = "";
      for (let i = 1; i <= maxDiffPages; i++) {
        const opt = document.createElement("option");
        opt.value = i;
        opt.textContent = String(i);
        select.appendChild(opt);
      }

      currentDiffPage = 1;
      renderDiffPage(1);
    }

    async function renderPageToCanvas(doc, pageNum, targetW, targetH) {
      let canvas = null;
      let width = targetW;
      let height = targetH;

      if (doc && pageNum <= doc.numPages) {
        const page = await doc.getPage(pageNum);
        try {
          const vp = page.getViewport({ scale: 1.2 });
          const w = Math.max(1, Math.ceil(vp.width));
          const h = Math.max(1, Math.ceil(vp.height));
          width = Math.max(width, w);
          height = Math.max(height, h);

          canvas = createWorkCanvas(w, h, true);
          try {
            await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
          } catch (offscreenErr) {
            canvas = createWorkCanvas(w, h, false);
            await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
          }
        } finally {
          safeCleanupPage(page);
        }
      }

      return { canvas, width, height };
    }

    function normalizeCanvasSize(sourceCanvas, width, height) {
      const out = createWorkCanvas(width, height, true);
      const ctx = out.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, width, height);
      if (sourceCanvas) {
        ctx.drawImage(sourceCanvas, 0, 0);
      }
      return out;
    }

    async function renderDiffPage(pageNum) {
      if (!pdfA || !pdfB || disposed) return;
      const myToken = ++renderToken;
      currentDiffPage = pageNum;
      wrap.querySelector("#diffPageSelect").value = String(pageNum);
      wrap.querySelector("#diffPrevBtn").disabled = pageNum <= 1;
      wrap.querySelector("#diffNextBtn").disabled = pageNum >= maxDiffPages;

      const resA = await renderPageToCanvas(pdfA, pageNum, 600, 800);
      if (disposed || myToken !== renderToken) return;
      const resB = await renderPageToCanvas(pdfB, pageNum, resA.width, resA.height);
      if (disposed || myToken !== renderToken) return;

      const targetW = Math.max(resA.width, resB.width);
      const targetH = Math.max(resA.height, resB.height);
      const cA = normalizeCanvasSize(resA.canvas, targetW, targetH);
      const cB = normalizeCanvasSize(resB.canvas, targetW, targetH);

      const ctxA = cA.getContext("2d");
      const ctxB = cB.getContext("2d");
      let imgA = ctxA.getImageData(0, 0, targetW, targetH).data;
      let imgB = ctxB.getImageData(0, 0, targetW, targetH).data;

      let outPixels = null;
      const worker = getComputeWorker();
      if (worker) {
        try {
          const jobId = nextWorkerJobId++;
          const bufA = imgA.buffer;
          const bufB = imgB.buffer;
          const res = await new Promise((resolve, reject) => {
            pendingWorkerJobs.set(jobId, { resolve, reject });
            worker.postMessage(
              {
                id: jobId,
                type: "diff-pixels",
                bufferA: bufA,
                bufferB: bufB,
                width: targetW,
                height: targetH
              },
              [bufA, bufB]
            );
          });
          if (disposed || myToken !== renderToken) return;
          outPixels = new Uint8ClampedArray(res.buffer);
        } catch (err) {
          if (disposed || myToken !== renderToken) return;
          outPixels = null;
        }
      }

      if (!outPixels) {
        if (imgA.buffer.byteLength === 0) {
          imgA = ctxA.getImageData(0, 0, targetW, targetH).data;
        }
        if (imgB.buffer.byteLength === 0) {
          imgB = ctxB.getImageData(0, 0, targetW, targetH).data;
        }
        outPixels = computeDiffPixelsMainThread(imgA, imgB);
      }

      const diffCanvas = wrap.querySelector("#diffCanvas");
      diffCanvas.width = targetW;
      diffCanvas.height = targetH;
      const dctx = diffCanvas.getContext("2d");
      const diffData = new ImageData(outPixels, targetW, targetH);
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

    wrap.querySelector("#diffResetBtn").addEventListener("click", () => {
      renderToken++;
      terminateComputeWorker();
      safeDestroyPdf(pdfA);
      pdfA = null;
      safeDestroyPdf(pdfB);
      pdfB = null;
      wrap.querySelector("#diffFileAName").textContent = "";
      wrap.querySelector("#diffFileBName").textContent = "";
      wrap.querySelector("#diffViewerSec").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: MERGE PDF
  // =============================================================
  registerTool("merge-pdf", function (container) {
    let pdfFiles = [];
    let disposed = false;

    ensureLibs(["pdf-lib"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      pdfFiles = [];
    });

    const dropzone = createDropzone(".pdf,application/pdf", true, (files) => {
      const valid = files.filter(
        (f) => f.name.toLowerCase().endsWith(".pdf") || f.type === "application/pdf"
      );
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
      listSec.querySelector("#pdfMergeCount").textContent = String(pdfFiles.length);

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
        const safeName = esc(file.name);
        item.innerHTML = `
          <span class="file-order">${index + 1}</span>
          <div class="file-info">
            <div class="file-name">${safeName}</div>
            <div class="file-sub">${esc(formatBytes(file.size))}</div>
          </div>
          <div class="file-actions">
            <button type="button" class="file-btn up" title="Move Up" aria-label="Move ${safeName} up" ${index === 0 ? "disabled" : ""}>▲</button>
            <button type="button" class="file-btn down" title="Move Down" aria-label="Move ${safeName} down" ${index === pdfFiles.length - 1 ? "disabled" : ""}>▼</button>
            <button type="button" class="file-btn delete" title="Remove" aria-label="Remove ${safeName}">&times;</button>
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
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;

        const { PDFDocument } = window.PDFLib;
        const mergedPdf = await PDFDocument.create();

        for (const file of pdfFiles) {
          const arrayBuffer = await file.arrayBuffer();
          if (disposed) return;
          const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
          const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
          copiedPages.forEach((page) => mergedPdf.addPage(page));
        }

        const mergedBytes = await mergedPdf.save();
        if (disposed) return;
        const blob = new Blob([mergedBytes], { type: "application/pdf" });
        triggerDownload(blob, "merged-document.pdf");
        showToast("PDF merged and downloaded successfully!");
      } catch (err) {
        console.error(err);
        showToast("Error merging PDFs: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Merge & Download PDF ⚡";
        }
      }
    });

    container.appendChild(dropzone);
    container.appendChild(listSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: SPLIT & EXTRACT PDF PAGES
  // =============================================================
  registerTool("split-pdf", function (container) {
    let pdfDoc = null;
    let arrayBuffer = null;
    let totalPages = 0;
    let disposed = false;

    ensureLibs(["pdf-lib"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      pdfDoc = null;
      arrayBuffer = null;
    });

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;

        arrayBuffer = await file.arrayBuffer();
        if (disposed) return;

        const { PDFDocument } = window.PDFLib;
        pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
        totalPages = pdfDoc.getPageCount();

        splitSec.style.display = "block";
        bottomBar.style.display = "flex";
        splitSec.querySelector("#splitPageCount").textContent = String(totalPages);
        splitSec.querySelector("#splitFileNotice").textContent = `${file.name} (${formatBytes(file.size)})`;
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
      <p id="splitFileNotice" style="font-size:12.5px;color:var(--orange);font-weight:700;margin-bottom:10px;"></p>
      <div class="control-grid">
        ${renderControlField({
          id: "splitMode",
          label: "Extraction Mode",
          controlHtml: `<select id="splitMode">
            <option value="range" selected>Extract Specific Page Range</option>
            <option value="all">Split Every Page into Individual PDFs (ZIP)</option>
          </select>`
        })}
        ${renderControlField({
          id: "splitRangeInput",
          label: "Page Range",
          fieldId: "rangeFieldWrap",
          controlHtml: `<input type="text" id="splitRangeInput" placeholder="e.g. 1-3, 5, 8">`
        })}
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
      const mode = splitSec.querySelector("#splitMode").value;

      if (mode === "range") {
        const raw = splitSec.querySelector("#splitRangeInput").value.trim();
        if (!raw) {
          showToast("Please enter a page range (e.g. 1-2, 4)");
          return;
        }
        const sortedIndices = parsePageRanges(raw, totalPages);
        if (sortedIndices.length === 0) {
          showToast("No valid page numbers found in specified range.");
          return;
        }

        btn.disabled = true;
        btn.textContent = "Processing split...";
        try {
          await ensureLibs(["pdf-lib"]);
          if (disposed) return;

          const { PDFDocument } = window.PDFLib;
          const newDoc = await PDFDocument.create();
          const copiedPages = await newDoc.copyPages(pdfDoc, sortedIndices);
          copiedPages.forEach((page) => newDoc.addPage(page));

          const newBytes = await newDoc.save();
          if (disposed) return;
          triggerDownload(new Blob([newBytes], { type: "application/pdf" }), "extracted-pages.pdf");
          showToast(`Extracted ${sortedIndices.length} pages successfully!`);
        } catch (err) {
          console.error(err);
          showToast("Error splitting PDF: " + err.message);
        } finally {
          if (!disposed) {
            btn.disabled = false;
            btn.textContent = "Split & Download ⚡";
          }
        }
        return;
      }

      btn.disabled = true;
      btn.textContent = "Splitting pages into ZIP...";
      try {
        await ensureLibs(["pdf-lib", "jszip"]);
        if (disposed) return;

        const { PDFDocument } = window.PDFLib;
        const zip = new window.JSZip();
        for (let i = 0; i < totalPages; i++) {
          if (disposed) return;
          const singleDoc = await PDFDocument.create();
          const [copied] = await singleDoc.copyPages(pdfDoc, [i]);
          singleDoc.addPage(copied);
          const bytes = await singleDoc.save();
          zip.file(`page-${i + 1}.pdf`, bytes);
        }
        const zipBlob = await zip.generateAsync({ type: "blob" });
        if (disposed) return;
        triggerDownload(zipBlob, "split-pages.zip");
        showToast(`All ${totalPages} pages split into ZIP!`);
      } catch (err) {
        console.error(err);
        showToast("Error splitting PDF: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Split & Download ⚡";
        }
      }
    });

    container.appendChild(dropzone);
    container.appendChild(splitSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: ROTATE & ORGANIZE PDF
  // =============================================================
  registerTool("rotate-organize-pdf", function (container) {
    let pdfJsDoc = null;
    let originalArrayBuffer = null;
    let pageEntries = [];
    let initialCanvases = [];
    let disposed = false;

    ensureLibs(["pdfjs"]).catch(() => {});

    function clearState() {
      safeDestroyPdf(pdfJsDoc);
      pdfJsDoc = null;
      originalArrayBuffer = null;
      pageEntries = [];
      initialCanvases = [];
    }

    registerCleanup(() => {
      disposed = true;
      clearState();
    });

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;

      try {
        await ensureLibs(["pdfjs"]);
        if (disposed) return;

        clearState();
        originalArrayBuffer = await file.arrayBuffer();
        if (disposed) return;

        const doc = await window.pdfjsLib.getDocument({ data: originalArrayBuffer.slice(0) }).promise;
        if (disposed) {
          safeDestroyPdf(doc);
          return;
        }
        pdfJsDoc = doc;

        const total = doc.numPages;
        pageEntries = [];
        initialCanvases = [];

        for (let i = 0; i < total; i++) {
          const page = await doc.getPage(i + 1);
          try {
            const viewport = page.getViewport({ scale: 0.5 });
            const canvas = document.createElement("canvas");
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
            if (disposed) return;
            initialCanvases.push(canvas);
            pageEntries.push({ originalIndex: i, rotation: 0, canvas });
          } finally {
            safeCleanupPage(page);
          }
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
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-secondary" id="orgNewFile" type="button">Select New PDF</button>
        <button class="btn btn-secondary" id="orgReset" type="button">Reset Order</button>
      </div>
      <button class="btn btn-primary" id="orgSave" type="button">Save &amp; Download Organized PDF ⚡</button>
    `;

    function renderPageGrid() {
      const grid = organizeSec.querySelector("#orgGrid");
      grid.innerHTML = "";
      organizeSec.querySelector("#orgCount").textContent = String(pageEntries.length);

      pageEntries.forEach((entry, i) => {
        const card = document.createElement("div");
        card.className = "thumb-card";
        entry.canvas.style.transform = `rotate(${entry.rotation}deg)`;

        const footer = document.createElement("div");
        footer.className = "thumb-card-footer";
        const displayNum = i + 1;
        footer.innerHTML = `
          <span>#${displayNum}</span>
          <div class="thumb-card-actions">
            <button type="button" class="file-btn" data-act="rot" title="Rotate 90°" aria-label="Rotate page ${displayNum} 90 degrees">↻</button>
            <button type="button" class="file-btn" data-act="left" title="Move Left" aria-label="Move page ${displayNum} left" ${i === 0 ? "disabled" : ""}>◀</button>
            <button type="button" class="file-btn" data-act="right" title="Move Right" aria-label="Move page ${displayNum} right" ${i === pageEntries.length - 1 ? "disabled" : ""}>▶</button>
            <button type="button" class="file-btn delete" data-act="del" title="Delete" aria-label="Delete page ${displayNum}">&times;</button>
          </div>
        `;

        footer.querySelector('[data-act="rot"]').addEventListener("click", () => {
          entry.rotation = (entry.rotation + 90) % 360;
          entry.canvas.style.transform = `rotate(${entry.rotation}deg)`;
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

        card.appendChild(entry.canvas);
        card.appendChild(footer);
        grid.appendChild(card);
      });
    }

    bottomBar.querySelector("#orgReset").addEventListener("click", () => {
      if (initialCanvases.length === 0) return;
      pageEntries = initialCanvases.map((canvas, idx) => ({
        originalIndex: idx,
        rotation: 0,
        canvas
      }));
      renderPageGrid();
    });

    bottomBar.querySelector("#orgNewFile").addEventListener("click", () => {
      clearState();
      organizeSec.querySelector("#orgGrid").innerHTML = "";
      organizeSec.style.display = "none";
      bottomBar.style.display = "none";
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
        await ensureLibs(["pdf-lib"]);
        if (disposed || !originalArrayBuffer) return;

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
        if (disposed) return;
        triggerDownload(new Blob([newBytes], { type: "application/pdf" }), "organized-document.pdf");
        showToast("Organized PDF saved successfully!");
      } catch (err) {
        console.error(err);
        showToast("Error reorganizing PDF: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Save & Download Organized PDF ⚡";
        }
      }
    });

    container.appendChild(dropzone);
    container.appendChild(organizeSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: COMPRESS PDF
  // =============================================================
  registerTool("compress-pdf", function (container) {
    let pdfDoc = null;
    let originalFile = null;
    let disposed = false;

    ensureLibs(["pdfjs"]).catch(() => {});

    function releaseDoc() {
      safeDestroyPdf(pdfDoc);
      pdfDoc = null;
    }

    registerCleanup(() => {
      disposed = true;
      releaseDoc();
      originalFile = null;
    });

    async function ensureOpenedDoc() {
      if (pdfDoc) return pdfDoc;
      if (!originalFile) return null;
      await ensureLibs(["pdfjs"]);
      if (disposed) return null;
      const arrayBuffer = await originalFile.arrayBuffer();
      if (disposed) return null;
      const doc = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      if (disposed) {
        safeDestroyPdf(doc);
        return null;
      }
      pdfDoc = doc;
      return pdfDoc;
    }

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      releaseDoc();
      originalFile = file;

      try {
        const doc = await ensureOpenedDoc();
        if (!doc || disposed) return;
        settingsSec.style.display = "block";
        bottomBar.style.display = "flex";
        settingsSec.querySelector("#pdfCompOrigSize").textContent = formatBytes(file.size);
        settingsSec.querySelector("#pdfCompPages").textContent = `${doc.numPages} pages`;
      } catch (err) {
        console.error(err);
        releaseDoc();
        showToast("Error loading PDF: " + err.message);
      }
    });

    const settingsSec = document.createElement("div");
    settingsSec.className = "wb-section";
    settingsSec.style.display = "none";
    settingsSec.innerHTML = `
      <h4>PDF Compression Settings</h4>
      <div class="control-grid">
        ${renderControlField({
          id: "pdfCompLevel",
          label: "Compression Level",
          controlHtml: `<select id="pdfCompLevel">
            <option value="balanced" selected>Recommended (Good Quality, ~50% savings)</option>
            <option value="high">High Compression (Lower DPI, ~70% savings)</option>
            <option value="maximum">Maximum Compression (Extreme compact, ~85% savings)</option>
          </select>`
        })}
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
      releaseDoc();
      originalFile = null;
      settingsSec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#pdfCompAction").addEventListener("click", async () => {
      if (!originalFile) return;
      const btn = bottomBar.querySelector("#pdfCompAction");
      btn.disabled = true;
      btn.textContent = "Compressing pages in browser...";

      try {
        await ensureLibs(["pdfjs", "pdf-lib"]);
        const doc = await ensureOpenedDoc();
        if (!doc || disposed) return;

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

        for (let i = 1; i <= doc.numPages; i++) {
          if (disposed) return;
          const page = await doc.getPage(i);
          try {
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement("canvas");
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
            if (disposed) return;

            const bytes = await canvasToBytes(canvas, "image/jpeg", quality);
            if (disposed) return;

            const img = await newPdf.embedJpg(bytes);
            const originalViewport = page.getViewport({ scale: 1.0 });
            const newPage = newPdf.addPage([originalViewport.width, originalViewport.height]);
            newPage.drawImage(img, {
              x: 0,
              y: 0,
              width: originalViewport.width,
              height: originalViewport.height
            });
          } finally {
            safeCleanupPage(page);
          }
        }

        const compressedBytes = await newPdf.save();
        if (disposed) return;
        const blob = new Blob([compressedBytes], { type: "application/pdf" });
        const saved = originalFile.size - blob.size;
        triggerDownload(blob, "compressed-document.pdf");

        if (saved > 0) {
          showToast(
            `Compressed! Saved ${formatBytes(saved)} (${((saved / originalFile.size) * 100).toFixed(0)}% smaller)`
          );
        } else {
          showToast("PDF compressed and downloaded!");
        }
      } catch (err) {
        console.error(err);
        showToast("Error compressing PDF: " + err.message);
      } finally {
        releaseDoc();
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Compress & Download PDF ⚡";
        }
      }
    });

    container.appendChild(dropzone);
    container.appendChild(settingsSec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: ADD PAGE NUMBERS TO PDF
  // =============================================================
  registerTool("add-page-numbers-pdf", function (container) {
    let arrayBuffer = null;
    let disposed = false;

    ensureLibs(["pdf-lib"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      arrayBuffer = null;
    });

    const dropzone = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;
        arrayBuffer = await file.arrayBuffer();
        if (disposed) return;
        const { PDFDocument } = window.PDFLib;
        const doc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
        sec.querySelector("#pnFileInfo").textContent = `${file.name} — ${doc.getPageCount()} Pages`;
        sec.style.display = "block";
        bottomBar.style.display = "flex";
      } catch (err) {
        showToast("Error loading PDF: " + err.message);
      }
    });

    const sec = document.createElement("div");
    sec.className = "wb-section";
    sec.style.display = "none";
    sec.innerHTML = `
      <h4>Page Numbering Settings</h4>
      <p id="pnFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
      <div class="control-grid">
        ${renderControlField({
          id: "pnPos",
          label: "Position",
          controlHtml: `<select id="pnPos">
            <option value="bottom-center" selected>Bottom Center</option>
            <option value="bottom-right">Bottom Right</option>
            <option value="top-right">Top Right</option>
            <option value="bottom-left">Bottom Left</option>
          </select>`
        })}
        ${renderControlField({
          id: "pnFmt",
          label: "Format Pattern",
          controlHtml: `<select id="pnFmt">
            <option value="page-of" selected>Page {n} of {total}</option>
            <option value="dash">- {n} -</option>
            <option value="number-only">{n}</option>
          </select>`
        })}
        ${renderControlField({
          id: "pnSize",
          label: "Font Size",
          controlHtml: `<input type="number" id="pnSize" value="11" min="8" max="24">`
        })}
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
        await ensureLibs(["pdf-lib"]);
        if (disposed || !arrayBuffer) return;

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
        if (disposed) return;
        triggerDownload(new Blob([bytes], { type: "application/pdf" }), "numbered-document.pdf");
        showToast("Page numbers applied successfully!");
      } catch (err) {
        console.error(err);
        showToast("Error numbering PDF: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Apply Numbers & Download ⚡";
        }
      }
    });

    container.appendChild(dropzone);
    container.appendChild(sec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: BLACK & WHITE / GRAYSCALE PDF
  // =============================================================
  registerTool("grayscale-pdf", function (container) {
    let originalFile = null;
    let pdfDoc = null;
    let isInkSaver = false;
    let renderScale = 1.5;
    let disposed = false;

    ensureLibs(["pdfjs"]).catch(() => {});

    function releaseDoc() {
      safeDestroyPdf(pdfDoc);
      pdfDoc = null;
    }

    registerCleanup(() => {
      disposed = true;
      releaseDoc();
      originalFile = null;
    });

    async function ensureOpenedDoc() {
      if (pdfDoc) return pdfDoc;
      if (!originalFile) return null;
      await ensureLibs(["pdfjs"]);
      if (disposed) return null;
      const buf = await originalFile.arrayBuffer();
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
            <label for="inkSaverCheck" style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="inkSaverCheck"> High-Contrast Ink-Saver Mode
            </label>
            <span style="font-size:11.5px;color:var(--muted);">Enhances contrast and whitens grayish paper backgrounds to save printer ink.</span>
          </div>
          ${renderControlField({
            id: "grayDpiSelect",
            label: "Rendering Clarity",
            fieldStyle: "margin-top:10px;",
            controlHtml: `<select id="grayDpiSelect">
              <option value="1.0">Standard (100 DPI) - Faster</option>
              <option value="1.5" selected>High Clarity (150 DPI) - Recommended</option>
              <option value="2.0">Ultra Crisp (200 DPI) - Print</option>
            </select>`
          })}
          <div id="grayDocInfo" style="font-size:12px;color:var(--muted);margin-top:8px;"></div>
        </div>
        <div class="inspector-sticky-action" style="display:flex;flex-direction:column;gap:8px;">
          <button class="btn btn-primary" id="grayActionBtn" type="button" disabled>Convert to Grayscale PDF ⚡</button>
          <button class="btn btn-secondary" id="grayResetBtn" type="button" style="display:none;">Select New PDF</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
      const file = files[0];
      if (!file) return;
      releaseDoc();
      originalFile = file;

      try {
        const doc = await ensureOpenedDoc();
        if (!doc || disposed) return;
        wrap.querySelector("#grayDropzone").style.display = "none";
        wrap.querySelector("#grayStageWrap").style.display = "block";
        wrap.querySelector("#grayActionBtn").disabled = false;
        wrap.querySelector("#grayResetBtn").style.display = "inline-flex";
        wrap.querySelector("#grayDocInfo").textContent = `${file.name} · ${doc.numPages} pages`;
        await renderPreviewPage();
      } catch (err) {
        releaseDoc();
        showToast("Error reading PDF: " + err.message);
      }
    });
    wrap.querySelector("#grayDropzone").appendChild(dz);

    async function renderPreviewPage() {
      const doc = await ensureOpenedDoc();
      if (!doc || disposed) return;
      const page = await doc.getPage(1);
      try {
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
      } finally {
        safeCleanupPage(page);
      }
    }

    wrap.querySelector("#inkSaverCheck").addEventListener("change", (e) => {
      isInkSaver = e.target.checked;
      renderPreviewPage();
    });

    wrap.querySelector("#grayDpiSelect").addEventListener("change", (e) => {
      renderScale = parseFloat(e.target.value) || 1.5;
    });

    wrap.querySelector("#grayResetBtn").addEventListener("click", () => {
      releaseDoc();
      originalFile = null;
      wrap.querySelector("#grayDropzone").style.display = "block";
      wrap.querySelector("#grayStageWrap").style.display = "none";
      wrap.querySelector("#grayActionBtn").disabled = true;
      wrap.querySelector("#grayResetBtn").style.display = "none";
      wrap.querySelector("#grayDocInfo").textContent = "";
    });

    wrap.querySelector("#grayActionBtn").addEventListener("click", async () => {
      if (!originalFile) return;
      const btn = wrap.querySelector("#grayActionBtn");
      btn.disabled = true;
      const progWrap = wrap.querySelector("#grayProgressWrap");
      const progFill = wrap.querySelector("#grayProgressFill");
      const statusText = wrap.querySelector("#grayStatusText");
      progWrap.style.display = "block";

      try {
        await ensureLibs(["pdfjs", "pdf-lib"]);
        const doc = await ensureOpenedDoc();
        if (!doc || disposed) return;

        const { PDFDocument } = window.PDFLib;
        const newPdf = await PDFDocument.create();
        const total = doc.numPages;

        for (let i = 1; i <= total; i++) {
          if (disposed) return;
          statusText.textContent = `Rendering page ${i} of ${total} in grayscale...`;
          progFill.style.width = Math.round((i / total) * 100) + "%";

          const page = await doc.getPage(i);
          try {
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
            if (disposed) return;

            const imgBytes = await canvasToBytes(oc, "image/jpeg", 0.88);
            if (disposed) return;

            const embedded = await newPdf.embedJpg(imgBytes);
            const newPage = newPdf.addPage([origViewport.width, origViewport.height]);
            newPage.drawImage(embedded, {
              x: 0,
              y: 0,
              width: origViewport.width,
              height: origViewport.height
            });
          } finally {
            safeCleanupPage(page);
          }
        }

        statusText.textContent = "Finalizing PDF...";
        const finalBytes = await newPdf.save();
        if (disposed) return;
        triggerDownload(new Blob([finalBytes], { type: "application/pdf" }), "grayscale-document.pdf");
        showToast("Grayscale PDF created and downloaded!");
      } catch (err) {
        console.error(err);
        showToast("Error creating grayscale PDF: " + err.message);
      } finally {
        releaseDoc();
        if (!disposed) {
          btn.disabled = false;
          progWrap.style.display = "none";
          statusText.textContent = "";
        }
      }
    });
  });

  // =============================================================
  // TOOL: INVERT PDF COLORS / DARK MODE
  // =============================================================
  registerTool("invert-pdf-darkmode", function (container) {
    let pdfFile = null;
    let pdfDoc = null;
    let disposed = false;

    ensureLibs(["pdfjs"]).catch(() => {});

    function releaseDoc() {
      safeDestroyPdf(pdfDoc);
      pdfDoc = null;
    }

    registerCleanup(() => {
      disposed = true;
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

    function applyInversionToContext(ctx, width, height, mode) {
      const imgData = ctx.getImageData(0, 0, width, height);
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
    }

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Invert PDF Colors (Dark Mode &amp; High Contrast)</h4>
        <div id="invertDropzone"></div>
        <div id="invertOptions" style="display:none;margin-top:14px;">
          <p id="invertFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            ${renderControlField({
              id: "invertModeSelect",
              label: "Invert Mode",
              controlHtml: `<select id="invertModeSelect">
                <option value="dark" selected>Classic Dark Mode (Black BG, White Text)</option>
                <option value="oled">OLED High-Contrast (#121212 Slate)</option>
                <option value="solar">Solarized Dark (Midnight Slate &amp; Amber)</option>
              </select>`
            })}
            ${renderControlField({
              id: "invertQuality",
              label: "Resolution Quality",
              controlHtml: `<select id="invertQuality">
                <option value="2.0" selected>Crisp High-Res (2x)</option>
                <option value="1.5">Standard (1.5x, Smaller file)</option>
              </select>`
            })}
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
      releaseDoc();
      pdfFile = f;

      try {
        const doc = await ensureOpenedDoc();
        if (!doc || disposed) return;
        wrap.querySelector("#invertFileInfo").textContent = `${f.name} — ${doc.numPages} Pages`;
        wrap.querySelector("#invertOptions").style.display = "block";
        wrap.querySelector("#invertBottomBar").style.display = "flex";
        await renderPreview();
      } catch (err) {
        releaseDoc();
        showToast("Error loading PDF: " + err.message);
      }
    });

    wrap.querySelector("#invertDropzone").appendChild(dz);

    async function renderPreview() {
      const doc = await ensureOpenedDoc();
      if (!doc || disposed) return;
      const page = await doc.getPage(1);
      try {
        const vp = page.getViewport({ scale: 1.2 });
        const canvas = wrap.querySelector("#invertPreviewCanvas");
        canvas.width = vp.width;
        canvas.height = vp.height;
        const ctx = canvas.getContext("2d");
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        if (disposed) return;
        applyInversionToContext(ctx, canvas.width, canvas.height, wrap.querySelector("#invertModeSelect").value);
      } finally {
        safeCleanupPage(page);
      }
    }

    wrap.querySelector("#invertModeSelect").addEventListener("change", renderPreview);

    wrap.querySelector("#invertDownload").addEventListener("click", async () => {
      if (!pdfFile) return;
      const btn = wrap.querySelector("#invertDownload");
      btn.disabled = true;
      btn.textContent = "Inverting Pages (100% Client-Side)...";

      try {
        await ensureLibs(["pdfjs", "pdf-lib"]);
        const doc = await ensureOpenedDoc();
        if (!doc || disposed) return;

        const { PDFDocument } = window.PDFLib;
        const outPdf = await PDFDocument.create();
        const scale = parseFloat(wrap.querySelector("#invertQuality").value) || 2.0;
        const mode = wrap.querySelector("#invertModeSelect").value;

        for (let p = 1; p <= doc.numPages; p++) {
          if (disposed) return;
          btn.textContent = `Inverting Page ${p} of ${doc.numPages}...`;
          const page = await doc.getPage(p);
          try {
            const vp = page.getViewport({ scale });
            const canvas = document.createElement("canvas");
            canvas.width = vp.width;
            canvas.height = vp.height;
            const ctx = canvas.getContext("2d");
            await page.render({ canvasContext: ctx, viewport: vp }).promise;
            if (disposed) return;

            applyInversionToContext(ctx, canvas.width, canvas.height, mode);

            const jpgBytes = await canvasToBytes(canvas, "image/jpeg", 0.92);
            if (disposed) return;

            const embedded = await outPdf.embedJpg(jpgBytes);
            const origVp = page.getViewport({ scale: 1.0 });
            const newP = outPdf.addPage([origVp.width, origVp.height]);
            newP.drawImage(embedded, { x: 0, y: 0, width: origVp.width, height: origVp.height });
          } finally {
            safeCleanupPage(page);
          }
        }

        const outBytes = await outPdf.save();
        if (disposed) return;
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "inverted-darkmode.pdf");
        showToast("Inverted Dark Mode PDF created!");
      } catch (err) {
        showToast("Error inverting PDF: " + err.message);
      } finally {
        releaseDoc();
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Invert & Download PDF ⚡";
        }
      }
    });

    wrap.querySelector("#invertReset").addEventListener("click", () => {
      releaseDoc();
      pdfFile = null;
      wrap.querySelector("#invertOptions").style.display = "none";
      wrap.querySelector("#invertBottomBar").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: REVERSE PDF PAGE ORDER
  // =============================================================
  registerTool("reverse-pdf", function (container, tool) {
    let originalBytes = null;
    let totalPages = 0;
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
        totalPages = doc.getPageCount();
        sec.querySelector("#revPdfInfo").textContent = `${file.name} (${totalPages} pages · ${formatBytes(file.size)})`;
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
      <h4>${esc(tool ? tool.title : "Reverse PDF Page Order")}</h4>
      <p id="revPdfInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:10px;"></p>
      <p style="font-size:14px;color:var(--ink2);line-height:1.5;">
        ${rich(tool ? tool.description : "Flip the order of pages from back-to-front with one click.")}
      </p>
    `;

    const bottomBar = document.createElement("div");
    bottomBar.className = "wb-bottom-bar";
    bottomBar.style.display = "none";
    bottomBar.innerHTML = `
      <button class="btn btn-secondary" id="revReset" type="button">Select New PDF</button>
      <button class="btn btn-primary" id="revAction" type="button">Reverse Pages &amp; Download PDF ⚡</button>
    `;

    bottomBar.querySelector("#revReset").addEventListener("click", () => {
      originalBytes = null;
      totalPages = 0;
      sec.style.display = "none";
      bottomBar.style.display = "none";
    });

    bottomBar.querySelector("#revAction").addEventListener("click", async () => {
      if (!originalBytes) return;
      const btn = bottomBar.querySelector("#revAction");
      btn.disabled = true;
      btn.textContent = "Reversing pages...";

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !originalBytes) return;
        const { PDFDocument } = window.PDFLib;
        const srcDoc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        const outDoc = await PDFDocument.create();
        const count = srcDoc.getPageCount();
        const revIndices = [];
        for (let i = count - 1; i >= 0; i--) revIndices.push(i);
        const copied = await outDoc.copyPages(srcDoc, revIndices);
        copied.forEach((p) => outDoc.addPage(p));

        const outBytes = await outDoc.save();
        if (disposed) return;
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "reversed-document.pdf");
        showToast(`Reversed ${count} pages and downloaded!`);
      } catch (err) {
        console.error(err);
        showToast("Error reversing PDF: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Reverse Pages & Download PDF ⚡";
        }
      }
    });

    container.appendChild(dropzone);
    container.appendChild(sec);
    container.appendChild(bottomBar);
  });

  // =============================================================
  // TOOL: N-UP MULTI-PAGE SHEET LAYOUT (2, 3, 4, 5 PAGES/SHEET)
  // =============================================================
  registerTool("nup-pdf", function (container) {
    let originalBytes = null;
    let selectedN = 2;
    let disposed = false;

    ensureLibs(["pdf-lib"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      originalBytes = null;
    });

    function getFitDims(page, maxW, maxH) {
      const pW = page.width || (page.size ? page.size().width : 595.28);
      const pH = page.height || (page.size ? page.size().height : 841.89);
      const factor = Math.min(maxW / pW, maxH / pH);
      return { width: pW * factor, height: pH * factor };
    }

    function drawFittedPage(sheet, embeddedPage, boxX, boxY, boxW, boxH, drawBorders, rgb) {
      const dims = getFitDims(embeddedPage, boxW, boxH);
      const posX = boxX + (boxW - dims.width) / 2;
      const posY = boxY + (boxH - dims.height) / 2;
      sheet.drawPage(embeddedPage, { x: posX, y: posY, width: dims.width, height: dims.height });
      if (drawBorders) {
        sheet.drawRectangle({
          x: posX,
          y: posY,
          width: dims.width,
          height: dims.height,
          borderColor: rgb(0.8, 0.8, 0.8),
          borderWidth: 1
        });
      }
    }

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>N-Up Multi-Page Sheet Layout</h4>
        <div id="nupDropzone"></div>
        <div id="nupOptions" style="display:none;margin-top:14px;">
          <p id="nupFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <span id="nupLayoutLabel" style="font-size:12px;font-weight:700;color:var(--muted);display:block;margin-bottom:6px;">Select Pages per Sheet:</span>
          <div class="nup-grid-selector" id="nupSelector" role="group" aria-labelledby="nupLayoutLabel">
            <button type="button" class="nup-pill active" data-n="2" aria-pressed="true">2 Pages / Sheet<br><span style="font-size:11px;font-weight:500;opacity:0.8;">Side-by-side</span></button>
            <button type="button" class="nup-pill" data-n="3" aria-pressed="false">3 Pages / Sheet<br><span style="font-size:11px;font-weight:500;opacity:0.8;">3 Columns</span></button>
            <button type="button" class="nup-pill" data-n="4" aria-pressed="false">4 Pages / Sheet<br><span style="font-size:11px;font-weight:500;opacity:0.8;">2 × 2 Grid</span></button>
            <button type="button" class="nup-pill" data-n="5" aria-pressed="false">5 Pages / Sheet<br><span style="font-size:11px;font-weight:500;opacity:0.8;">Presentation tiles</span></button>
          </div>
          <div style="margin-top:14px;display:flex;align-items:center;gap:10px;">
            <label for="nupBorders" style="font-size:13px;font-weight:700;cursor:pointer;">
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
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;
        originalBytes = await f.arrayBuffer();
        if (disposed) return;
        const { PDFDocument } = window.PDFLib;
        const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        wrap.querySelector("#nupFileInfo").textContent = `${f.name} — ${doc.getPageCount()} Pages`;
        wrap.querySelector("#nupOptions").style.display = "block";
        wrap.querySelector("#nupBottomBar").style.display = "flex";
      } catch (err) {
        showToast("Error loading PDF: " + err.message);
      }
    });

    wrap.querySelector("#nupDropzone").appendChild(dz);

    wrap.querySelectorAll(".nup-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        wrap.querySelectorAll(".nup-pill").forEach((p) => {
          p.classList.remove("active");
          p.setAttribute("aria-pressed", "false");
        });
        pill.classList.add("active");
        pill.setAttribute("aria-pressed", "true");
        selectedN = parseInt(pill.getAttribute("data-n"), 10);
      });
    });

    wrap.querySelector("#nupDownload").addEventListener("click", async () => {
      if (!originalBytes) return;
      const btn = wrap.querySelector("#nupDownload");
      btn.disabled = true;
      btn.textContent = "Arranging N-Up Pages...";

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !originalBytes) return;

        const { PDFDocument, rgb } = window.PDFLib;
        const srcDoc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        const outDoc = await PDFDocument.create();
        const embedded = await outDoc.embedPages(srcDoc.getPages());
        const drawBorders = wrap.querySelector("#nupBorders").checked;

        const isPortrait = selectedN === 4;
        const sheetW = isPortrait ? 595.28 : 841.89;
        const sheetH = isPortrait ? 841.89 : 595.28;

        for (let i = 0; i < embedded.length; i += selectedN) {
          const sheet = outDoc.addPage([sheetW, sheetH]);
          const chunk = embedded.slice(i, i + selectedN);

          if (selectedN === 2 || selectedN === 3) {
            const cols = selectedN;
            const subW = (sheetW - 20 * (cols + 1)) / cols;
            const subH = sheetH - 60;
            chunk.forEach((p, idx) => {
              drawFittedPage(sheet, p, 20 + idx * (subW + 20), 30, subW, subH, drawBorders, rgb);
            });
          } else if (selectedN === 4) {
            const subW = (sheetW - 60) / 2;
            const subH = (sheetH - 60) / 2;
            chunk.forEach((p, idx) => {
              const col = idx % 2;
              const row = Math.floor(idx / 2);
              drawFittedPage(
                sheet,
                p,
                20 + col * (subW + 20),
                sheetH - (row + 1) * (subH + 20),
                subW,
                subH,
                drawBorders,
                rgb
              );
            });
          } else if (selectedN === 5) {
            const topW = (sheetW - 80) / 3;
            const rowH = (sheetH - 60) / 2;
            const botW = (sheetW - 60) / 2;
            chunk.forEach((p, idx) => {
              if (idx < 3) {
                drawFittedPage(sheet, p, 20 + idx * (topW + 20), sheetH - rowH - 20, topW, rowH, drawBorders, rgb);
              } else {
                const bIdx = idx - 3;
                drawFittedPage(sheet, p, 20 + bIdx * (botW + 20), 20, botW, rowH, drawBorders, rgb);
              }
            });
          }
        }

        const outBytes = await outDoc.save();
        if (disposed) return;
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), `${selectedN}-up-sheet.pdf`);
        showToast(`${selectedN}-Up PDF created and downloaded!`);
      } catch (err) {
        showToast("Error creating N-Up PDF: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Generate N-Up PDF ⚡";
        }
      }
    });

    wrap.querySelector("#nupReset").addEventListener("click", () => {
      originalBytes = null;
      wrap.querySelector("#nupOptions").style.display = "none";
      wrap.querySelector("#nupBottomBar").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: ADD HEADERS & FOOTERS TO PDF
  // =============================================================
  registerTool("header-footer-pdf", function (container) {
    let originalBytes = null;
    let disposed = false;

    ensureLibs(["pdf-lib"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      originalBytes = null;
    });

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Headers &amp; Footers Studio</h4>
        <div id="hfDropzone"></div>
        <div id="hfOptions" style="display:none;margin-top:14px;">
          <p id="hfFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            ${renderControlField({
              id: "hfHeader",
              label: "Header Text (Top)",
              controlHtml: `<input type="text" id="hfHeader" value="CONFIDENTIAL" placeholder="e.g. Acme Corp Document">`
            })}
            ${renderControlField({
              id: "hfFooter",
              label: "Footer Text (Bottom) — supports {page} and {total}",
              controlHtml: `<input type="text" id="hfFooter" value="Page {page} of {total}" placeholder="e.g. Page {page} of {total}">`
            })}
            ${renderControlField({
              id: "hfAlign",
              label: "Alignment",
              controlHtml: `<select id="hfAlign">
                <option value="center" selected>Center Aligned</option>
                <option value="left">Left Aligned</option>
                <option value="right">Right Aligned</option>
              </select>`
            })}
            ${renderControlField({
              id: "hfSize",
              label: "Font Size",
              controlHtml: `<select id="hfSize">
                <option value="9">9 pt (Small / Subtle)</option>
                <option value="10" selected>10 pt (Standard)</option>
                <option value="12">12 pt (Prominent)</option>
              </select>`
            })}
            ${renderControlField({
              id: "hfColor",
              label: "Color",
              controlHtml: `<select id="hfColor">
                <option value="gray" selected>Muted Slate Gray</option>
                <option value="black">Solid Black</option>
                <option value="orange">Brand Accent Orange</option>
                <option value="blue">Corporate Navy</option>
              </select>`
            })}
            <div class="control-field" style="display:flex;align-items:center;">
              <label for="hfExcludeCover" style="cursor:pointer;font-size:13px;font-weight:700;">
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
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;
        originalBytes = await f.arrayBuffer();
        if (disposed) return;
        const { PDFDocument } = window.PDFLib;
        const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        wrap.querySelector("#hfFileInfo").textContent = `${f.name} — ${doc.getPageCount()} Pages`;
        wrap.querySelector("#hfOptions").style.display = "block";
        wrap.querySelector("#hfBottomBar").style.display = "flex";
      } catch (err) {
        showToast("Error loading PDF: " + err.message);
      }
    });

    wrap.querySelector("#hfDropzone").appendChild(dz);

    wrap.querySelector("#hfDownload").addEventListener("click", async () => {
      if (!originalBytes) return;
      const btn = wrap.querySelector("#hfDownload");
      btn.disabled = true;
      btn.textContent = "Injecting Headers & Footers...";

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !originalBytes) return;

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

          const resolveX = (txt) => {
            const w = font.widthOfTextAtSize(txt, size);
            if (align === "center") return (width - w) / 2;
            if (align === "right") return width - w - 36;
            return 36;
          };

          if (headerTpl) {
            const hText = headerTpl.replace(/\{page\}/g, pageNum).replace(/\{total\}/g, total);
            p.drawText(hText, { x: resolveX(hText), y: height - 26, size, font, color: col });
          }

          if (footerTpl) {
            const fText = footerTpl.replace(/\{page\}/g, pageNum).replace(/\{total\}/g, total);
            p.drawText(fText, { x: resolveX(fText), y: 22, size, font, color: col });
          }
        });

        const outBytes = await doc.save();
        if (disposed) return;
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "headers-footers.pdf");
        showToast("Headers and footers applied!");
      } catch (err) {
        showToast("Error adding headers & footers: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Apply Headers & Footers ⚡";
        }
      }
    });

    wrap.querySelector("#hfReset").addEventListener("click", () => {
      originalBytes = null;
      wrap.querySelector("#hfOptions").style.display = "none";
      wrap.querySelector("#hfBottomBar").style.display = "none";
    });
  });

  // =============================================================
  // TOOL: REMOVE BLANK PAGES FROM PDF
  // =============================================================
  registerTool("blank-page-remover-pdf", function (container) {
    let originalArrayBuffer = null;
    let pdfDoc = null;
    let pageStatuses = [];
    let sensitivity = 98.5;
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
      pageStatuses = [];
    });

    const wrap = document.createElement("div");
    wrap.className = "studio-layout";
    wrap.innerHTML = `
      <div class="studio-stage">
        <div id="bprDropzone"></div>
        <div id="bprStageWrap" style="display:none;">
          <div class="wb-section">
            <h4>Detected Pages</h4>
            <p style="font-size:12px;color:var(--muted);margin-bottom:10px;">
              Click or press Enter/Space on any page card to toggle keep/remove manually.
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
          ${renderControlField({
            id: "bprSensitivity",
            label: "Blank Threshold",
            valueId: "valSensitivity",
            valueText: "98.5%",
            controlHtml: `<input type="range" id="bprSensitivity" min="95.0" max="99.9" step="0.1" value="98.5">`,
            helpHtml: `<span style="font-size:11.5px;color:var(--muted);margin-top:4px;"> Higher threshold requires pages to be almost 100% white to be marked as blank. </span>`
          })}
          <div id="bprSummaryBox" style="background:var(--surface-warm);border:1px solid var(--line);border-radius:12px;padding:12px;font-size:12.5px;margin-top:10px;">
            <strong>Summary:</strong>
            <div id="bprSummaryText" style="margin-top:4px;color:var(--ink2);">Upload a PDF to detect blank pages.</div>
          </div>
        </div>
        <div class="inspector-sticky-action" style="display:flex;flex-direction:column;gap:8px;">
          <button class="btn btn-primary" id="bprExportBtn" type="button" disabled>Export Clean PDF ⚡</button>
          <button class="btn btn-secondary" id="bprResetBtn" type="button" style="display:none;">Select New PDF</button>
        </div>
      </div>
    `;
    container.appendChild(wrap);

    const dz = createDropzone(".pdf,application/pdf", false, async (files) => {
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

        wrap.querySelector("#bprDropzone").style.display = "none";
        wrap.querySelector("#bprStageWrap").style.display = "block";
        wrap.querySelector("#bprResetBtn").style.display = "inline-flex";
        await analyzePages();
      } catch (err) {
        releaseDoc();
        showToast("Error reading PDF: " + err.message);
      }
    });
    wrap.querySelector("#bprDropzone").appendChild(dz);

    async function analyzePages() {
      if (!pdfDoc || disposed) return;
      pageStatuses = [];
      const grid = wrap.querySelector("#bprGrid");
      grid.innerHTML = "";
      const total = pdfDoc.numPages;
      const progWrap = wrap.querySelector("#bprProgressWrap");
      const progFill = wrap.querySelector("#bprProgressFill");
      const statusText = wrap.querySelector("#bprStatusText");
      progWrap.style.display = "block";

      try {
        for (let i = 1; i <= total; i++) {
          if (disposed || !pdfDoc) return;
          statusText.textContent = `Analyzing page ${i} of ${total}...`;
          progFill.style.width = Math.round((i / total) * 100) + "%";

          const page = await pdfDoc.getPage(i);
          try {
            const viewport = page.getViewport({ scale: 0.25 });
            const oc = document.createElement("canvas");
            oc.width = viewport.width;
            oc.height = viewport.height;
            const octx = oc.getContext("2d");
            await page.render({ canvasContext: octx, viewport }).promise;
            if (disposed) return;

            const imgData = octx.getImageData(0, 0, oc.width, oc.height);
            const data = imgData.data;
            let blankPixels = 0;
            const totalPixels = oc.width * oc.height;

            for (let p = 0; p < data.length; p += 4) {
              if (data[p] >= 245 && data[p + 1] >= 245 && data[p + 2] >= 245) {
                blankPixels++;
              }
            }

            const blankPercent = totalPixels > 0 ? (blankPixels / totalPixels) * 100 : 100;
            const isBlank = blankPercent >= sensitivity;
            pageStatuses.push({ pageNum: i, isBlank, kept: !isBlank, blankPercent, canvas: oc });
          } finally {
            safeCleanupPage(page);
          }
        }
      } finally {
        releaseDoc();
        if (!disposed) {
          progWrap.style.display = "none";
          statusText.textContent = "";
          renderGrid();
        }
      }
    }

    function renderGrid() {
      const grid = wrap.querySelector("#bprGrid");
      grid.innerHTML = "";

      pageStatuses.forEach((st) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "blank-page-card" + (!st.kept ? " blank-detected" : "");
        card.style.width = "100%";
        card.style.fontFamily = "inherit";
        card.style.color = "inherit";
        card.setAttribute("aria-pressed", st.kept ? "true" : "false");
        card.setAttribute(
          "aria-label",
          `Page ${st.pageNum}, ${st.blankPercent.toFixed(1)}% white, currently ${st.kept ? "kept" : "marked for removal"}`
        );

        const labelDiv = document.createElement("div");
        labelDiv.className = "blank-page-label";
        labelDiv.textContent = `Page ${st.pageNum} (${st.blankPercent.toFixed(1)}% white)`;

        card.appendChild(st.canvas);
        card.appendChild(labelDiv);

        card.addEventListener("click", () => {
          st.kept = !st.kept;
          card.classList.toggle("blank-detected", !st.kept);
          card.setAttribute("aria-pressed", st.kept ? "true" : "false");
          card.setAttribute(
            "aria-label",
            `Page ${st.pageNum}, ${st.blankPercent.toFixed(1)}% white, currently ${st.kept ? "kept" : "marked for removal"}`
          );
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

    const debouncedRecompute = debounce(() => {
      if (disposed) return;
      pageStatuses.forEach((st) => {
        st.isBlank = st.blankPercent >= sensitivity;
        st.kept = !st.isBlank;
      });
      renderGrid();
    }, 120);

    wrap.querySelector("#bprSensitivity").addEventListener("input", (e) => {
      sensitivity = parseFloat(e.target.value);
      wrap.querySelector("#valSensitivity").textContent = sensitivity.toFixed(1) + "%";
      debouncedRecompute();
    });

    wrap.querySelector("#bprResetBtn").addEventListener("click", () => {
      releaseDoc();
      originalArrayBuffer = null;
      pageStatuses = [];
      wrap.querySelector("#bprGrid").innerHTML = "";
      wrap.querySelector("#bprDropzone").style.display = "block";
      wrap.querySelector("#bprStageWrap").style.display = "none";
      wrap.querySelector("#bprResetBtn").style.display = "none";
      wrap.querySelector("#bprExportBtn").disabled = true;
      wrap.querySelector("#bprExportBtn").textContent = "Export Clean PDF ⚡";
      wrap.querySelector("#bprSummaryText").textContent = "Upload a PDF to detect blank pages.";
    });

    wrap.querySelector("#bprExportBtn").addEventListener("click", async () => {
      if (!originalArrayBuffer) return;
      const btn = wrap.querySelector("#bprExportBtn");
      btn.disabled = true;
      btn.textContent = "Building Clean PDF...";

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !originalArrayBuffer) return;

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
        if (disposed) return;
        triggerDownload(new Blob([finalBytes], { type: "application/pdf" }), "clean-no-blanks.pdf");
        showToast(`Clean PDF with ${keptIndices.length} pages downloaded!`);
      } catch (err) {
        console.error(err);
        showToast("Error exporting PDF: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          updateSummary();
        }
      }
    });
  });

  // =============================================================
  // TOOL: ADD MARGINS & PADDING TO PDF
  // =============================================================
  registerTool("pdf-margin-pad", function (container) {
    let originalBytes = null;
    let disposed = false;

    ensureLibs(["pdf-lib"]).catch(() => {});

    registerCleanup(() => {
      disposed = true;
      originalBytes = null;
    });

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="wb-section">
        <h4>Add Margins &amp; Breathing Padding to PDF</h4>
        <div id="padDropzone"></div>
        <div id="padOptions" style="display:none;margin-top:14px;">
          <p id="padFileInfo" style="font-size:13px;color:var(--orange);font-weight:700;margin-bottom:12px;"></p>
          <div class="control-grid">
            ${renderControlField({
              id: "padPreset",
              label: "Margin Preset",
              controlHtml: `<select id="padPreset">
                <option value="36" selected>Normal Margin (0.5 in / 36 pt)</option>
                <option value="54">Wide Margin (0.75 in / 54 pt)</option>
                <option value="72">Extra Wide Margin (1.0 in / 72 pt)</option>
                <option value="20">Slim Margin (20 pt)</option>
              </select>`
            })}
            ${renderControlField({
              id: "padBg",
              label: "Background Color for Margin",
              controlHtml: `<select id="padBg">
                <option value="white" selected>Clean White (#FFFFFF)</option>
                <option value="warm">Warm Porcelain (#FAF7F2)</option>
                <option value="dark">Dark Ink (#14120E)</option>
              </select>`
            })}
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
      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed) return;
        originalBytes = await f.arrayBuffer();
        if (disposed) return;
        const { PDFDocument } = window.PDFLib;
        const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        wrap.querySelector("#padFileInfo").textContent = `${f.name} — ${doc.getPageCount()} Pages`;
        wrap.querySelector("#padOptions").style.display = "block";
        wrap.querySelector("#padBottomBar").style.display = "flex";
      } catch (err) {
        showToast("Error loading PDF: " + err.message);
      }
    });

    wrap.querySelector("#padDropzone").appendChild(dz);

    wrap.querySelector("#padDownload").addEventListener("click", async () => {
      if (!originalBytes) return;
      const btn = wrap.querySelector("#padDownload");
      btn.disabled = true;
      btn.textContent = "Padding Pages...";

      try {
        await ensureLibs(["pdf-lib"]);
        if (disposed || !originalBytes) return;

        const { PDFDocument, rgb } = window.PDFLib;
        const doc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
        const margin = parseInt(wrap.querySelector("#padPreset").value, 10);
        const bgVal = wrap.querySelector("#padBg").value;
        const pages = doc.getPages();

        let marginColor = null;
        if (bgVal === "warm") marginColor = rgb(0.98, 0.968, 0.949);
        else if (bgVal === "dark") marginColor = rgb(0.08, 0.07, 0.05);

        pages.forEach((p) => {
          const { width, height } = p.getSize();
          const newW = width + margin * 2;
          const newH = height + margin * 2;
          p.setSize(newW, newH);
          p.translateContent(margin, margin);

          if (marginColor) {
            p.drawRectangle({ x: 0, y: 0, width: newW, height: margin, color: marginColor });
            p.drawRectangle({ x: 0, y: margin + height, width: newW, height: margin, color: marginColor });
            p.drawRectangle({ x: 0, y: margin, width: margin, height, color: marginColor });
            p.drawRectangle({ x: margin + width, y: margin, width: margin, height, color: marginColor });
          }
        });

        const outBytes = await doc.save();
        if (disposed) return;
        triggerDownload(new Blob([outBytes], { type: "application/pdf" }), "margins-added.pdf");
        showToast("Margins and padding added successfully!");
      } catch (err) {
        showToast("Error adding margins: " + err.message);
      } finally {
        if (!disposed) {
          btn.disabled = false;
          btn.textContent = "Add Margins & Download PDF ⚡";
        }
      }
    });

    wrap.querySelector("#padReset").addEventListener("click", () => {
      originalBytes = null;
      wrap.querySelector("#padOptions").style.display = "none";
      wrap.querySelector("#padBottomBar").style.display = "none";
    });
  });
})();
