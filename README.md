<div align="center">

<!-- Rainbow / Signature Gradient Header Wave -->
<img src="https://capsule-render.vercel.app/api?type=waving&color=0:E8590C,35:F57C00,68:D62976,100:962FBF&height=180&section=header&text=INFIPDF&fontSize=58&fontColor=FFFFFF&fontAlignY=38&desc=Native%20Client-Side%20Document%20%26%20Image%20Studio&descAlignY=62&descSize=18&animation=fadeIn" alt="INFIPDF Banner" width="100%" />

<br />

<img src="logo.svg" alt="INFIPDF Logo" width="96" height="96" />

<h3>45 Precision PDF &amp; Image Tools — 100% Local in Your Browser</h3>

<p>
  <img src="https://img.shields.io/badge/Tools-45%20Built--In-E8590C?style=for-the-badge&logo=adobeacrobatreader&logoColor=white&labelColor=14120E" alt="45 Built-In Tools" />
  <img src="https://img.shields.io/badge/Privacy-100%25%20Client--Side-10B981?style=for-the-badge&logo=shield&logoColor=white&labelColor=14120E" alt="100% Client-Side" />
  <img src="https://img.shields.io/badge/PWA-Offline%20Ready-7C3AED?style=for-the-badge&logo=pwa&logoColor=white&labelColor=14120E" alt="Offline PWA" />
  <img src="https://img.shields.io/badge/Themes-Porcelain%20%26%20Obsidian-F57C00?style=for-the-badge&logo=sparkles&logoColor=white&labelColor=14120E" alt="Porcelain & Obsidian Themes" />
</p>

<p>
  <img src="https://img.shields.io/badge/pdf--lib-1.17.1-FF7000?style=flat-square&logo=files&logoColor=white" alt="pdf-lib 1.17.1" />
  <img src="https://img.shields.io/badge/PDF.js-3.11.174-D62976?style=flat-square&logo=readthedocs&logoColor=white" alt="PDF.js 3.11.174" />
  <img src="https://img.shields.io/badge/JSZip-3.10.1-0EA5E9?style=flat-square&logo=archive&logoColor=white" alt="JSZip 3.10.1" />
  <img src="https://img.shields.io/badge/jsPDF-Bundled-962FBF?style=flat-square&logo=adobe&logoColor=white" alt="jsPDF" />
  <img src="https://img.shields.io/badge/QRCode.js-Bundled-10B981?style=flat-square&logo=qrcode&logoColor=white" alt="QRCode.js" />
  <img src="https://img.shields.io/badge/HTML5%20Canvas-Zero%20Backend-E8590C?style=flat-square&logo=html5&logoColor=white" alt="HTML5 Canvas" />
</p>

<p>
  <a href="#-highlights">✨ Highlights</a> •
  <a href="#%EF%B8%8F-architecture--workflow">🗺️ Architecture</a> •
  <a href="#-complete-catalog-of-45-tools">🧰 All 45 Tools</a> •
  <a href="#-design-system--color-palette">🎨 Color Palette</a> •
  <a href="#%EF%B8%8F-keyboard-shortcuts--workflows">⌨️ Shortcuts</a> •
  <a href="#-quick-start">🚀 Quick Start</a>
</p>

</div>

---

> [!TIP]
> **Zero-Knowledge Local Processing:** Every PDF merge, e-signature stamp, visual diff, EXIF metadata strip, and canvas filter executes strictly inside your browser's memory. **Zero uploads, zero servers, zero tracking.**

> [!IMPORTANT]
> **Built Like a Native App:** Inspired by **Linear**, **Raycast**, and **Apple Preview**, INFIPDF ships with a sticky glass topbar, 240px desktop sidebar, collapsible mobile bottom tab bar (`< 768px`), Spotlight Search, and offline PWA caching (`sw.js`).

---

## ✨ Highlights

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🔒 100% Private &amp; Offline-First</h3>
      <p>
        Powered locally by <strong>pdf-lib</strong>, <strong>PDF.js</strong>, <strong>jsPDF</strong>, <strong>JSZip</strong>, and <strong>HTML5 Canvas</strong>. Installable as a standalone desktop or mobile <strong>PWA</strong> via <code>manifest.json</code> and <code>sw.js</code>.
      </p>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Spotlight Search &amp; Quick Launch</h3>
      <p>
        Hit <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd>) to filter all 45 tools in real time, pin go-to tools with <strong>Starred Favorites</strong>, or 1-click launch <em>e-Sign</em>, <em>Scan</em>, <em>Merge</em>, <em>Diff</em>, <em>Compress</em>, or <em>QR Studio</em>.
      </p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🪄 Drop Anywhere, Paste Anywhere</h3>
      <p>
        Drop files onto the sidebar <strong>Quick Drop Zone</strong> or anywhere on screen—or paste screenshots directly with <kbd>Ctrl</kbd>+<kbd>V</kbd>. PDFs auto-route to <em>Merge PDF</em> and images to <em>Compress Image</em>, or straight into your active workbench.
      </p>
    </td>
    <td width="50%" valign="top">
      <h3>📦 Recent Exports &amp; Tool Chaining</h3>
      <p>
        Every output is saved locally in <strong>IndexedDB</strong> (<code>InfiPDF_Exports</code>) for 1-click re-downloading or opening in another tool, backed by smart <strong>Suggested Next Step</strong> chaining pills after every export.
      </p>
    </td>
  </tr>
</table>

---

## 🗺️ Architecture & Workflow

```mermaid
flowchart LR
    IN["📥 Input (Drag & Drop · Ctrl+V · Camera)"] --> ROUTE["🧭 Smart Handoff Router"]
    ROUTE --> PDF["📄 PDF Suite (13)"]
    ROUTE --> IMG["🖼️ Image Studio (10)"]
    ROUTE --> CNV["🔄 Converters (7)"]
    ROUTE --> FX["✨ Filters & FX (7)"]
    ROUTE --> SEC["🛡️ Security & Meta (8)"]

    PDF & SEC --> LIBS["⚙️ pdf-lib · PDF.js · jsPDF"]
    IMG & CNV & FX --> CANVAS["🎨 HTML5 Canvas · JSZip · QRCode"]

    LIBS & CANVAS --> OUT["💾 Local Download"]
    OUT --> IDB["📦 IndexedDB (InfiPDF_Exports)"]
    IDB --> CHAIN["🔗 Tool Chaining"]

    classDef input fill:#14120E,stroke:#F57C00,stroke-width:2px,color:#FAF7F2
    classDef pdf fill:#E8590C,stroke:#FFFFFF,stroke-width:1.5px,color:#FFFFFF
    classDef img fill:#0EA5E9,stroke:#FFFFFF,stroke-width:1.5px,color:#FFFFFF
    classDef cnv fill:#10B981,stroke:#FFFFFF,stroke-width:1.5px,color:#FFFFFF
    classDef fx fill:#962FBF,stroke:#FFFFFF,stroke-width:1.5px,color:#FFFFFF
    classDef sec fill:#D62976,stroke:#FFFFFF,stroke-width:1.5px,color:#FFFFFF
    classDef engine fill:#F57C00,stroke:#14120E,stroke-width:1.5px,color:#FFFFFF
    classDef out fill:#7C3AED,stroke:#FFFFFF,stroke-width:1.5px,color:#FFFFFF

    class IN,ROUTE input
    class PDF pdf
    class IMG img
    class CNV cnv
    class FX fx
    class SEC sec
    class LIBS,CANVAS engine
    class OUT,IDB,CHAIN out
```

---

## 🧰 Complete Catalog of 45 Tools

<div align="center">
  <img src="https://img.shields.io/badge/📄%20PDF%20Suite-13%20Tools-E8590C?style=for-the-badge" alt="PDF Suite: 13 Tools" />
  <img src="https://img.shields.io/badge/🖼️%20Image%20Studio-10%20Tools-0EA5E9?style=for-the-badge" alt="Image Studio: 10 Tools" />
  <img src="https://img.shields.io/badge/🔄%20Converters-7%20Tools-10B981?style=for-the-badge" alt="Converters: 7 Tools" />
  <img src="https://img.shields.io/badge/✨%20Filters%20%26%20FX-7%20Tools-962FBF?style=for-the-badge" alt="Filters & FX: 7 Tools" />
  <img src="https://img.shields.io/badge/🛡️%20Security%20%26%20Meta-8%20Tools-D62976?style=for-the-badge" alt="Security & Meta: 8 Tools" />
</div>

<br />

### <img src="https://img.shields.io/badge/📄%20PDF%20Suite-13%20Tools-E8590C?style=flat-square" alt="PDF Suite" />

| # | Tool | Tag | Highlights |
|:-:|:-----|:---:|:-----------|
| 1 | **Visual PDF Diff & Comparator** | `PRO` | Side-by-side & interactive visual difference overlay to catch edits and number changes |
| 2 | **Merge PDF Documents** | `POPULAR` | Combine multiple PDFs with drag reordering and lossless output |
| 3 | **Split & Extract PDF Pages** | `FLEXIBLE` | Extract custom page ranges (`1-3, 5, 8`) or split every page into a ZIP |
| 4 | **Rotate & Organize PDF Pages** | `VISUAL GRID` | Interactive thumbnail grid to rotate pages 90°, rearrange order, or delete sheets |
| 5 | **Compress PDF Document** | `NEW` | Downsample raster layers client-side (`Balanced`, `High`, `Maximum`) for up to 75% savings |
| 6 | **Add Page Numbers to PDF** | `PRO` | Customizable pagination (`Page {n} of {total}`), position, font size, and margins |
| 7 | **Black & White / Grayscale PDF** | `NEW` | High-contrast monochrome conversion to save printer ink and sharpen scans |
| 8 | **Invert PDF (Night Reading Mode)** | `NEW` | Eye-friendly white-on-dark color inversion for late-night reading |
| 9 | **Reverse PDF Page Order** | `FAST` | 1-click page flip (`1..N` → `N..1`) for backwards scanner feeds |
| 10 | **2-Up / 4-Up Handouts per Sheet** | `PRO` | Multi-page imposition tiling 2 or 4 pages per sheet for lecture handouts |
| 11 | **Add Headers & Footers to PDF** | `PRO` | Consistent top & bottom margin text, dates, authors, or confidentiality notices |
| 12 | **Remove Blank Pages from PDF** | `SMART` | Automatic detection and removal of empty or near-blank scanned pages |
| 13 | **Add Margins & Padding to PDF** | `NEW` | Expand page boundaries to add gutter space for spiral binding or notes |

---

### <img src="https://img.shields.io/badge/🖼️%20Image%20Studio-10%20Tools-0EA5E9?style=flat-square" alt="Image Studio" />

| # | Tool | Tag | Highlights |
|:-:|:-----|:---:|:-----------|
| 14 | **Compress Image (JPG, PNG, WEBP)** | `SMART` | Quality slider with live before/after comparison and exact byte-savings calculation |
| 15 | **Crop, Resize & Rotate Image** | `INTERACTIVE` | Presets (`1:1`, `16:9`, `9:16 Reel`, `4:3`), free crop, scaling, 90° rotate & H/V flip |
| 16 | **Rounded Corners & Circle Crop** | `NEW` | Pill corners or circular avatar cutouts exported with transparent PNG borders |
| 17 | **Add Border & Polaroid Frame** | `NEW` | Solid color frames, Polaroid caption borders, and elevated drop shadows |
| 18 | **Add Text, Meme & Captions** | `POPULAR` | Custom typography, pill badges, subtitles, and meme overlays |
| 19 | **Photo Collage & Grid Maker** | `POPULAR` | Combine 2, 3, or 4 photos into side-by-side splits, 2×2 grids, or vertical stacks |
| 20 | **Color Palette & Hex Extractor** | `DESIGN` | Extract dominant color swatches from any image with 1-click hex copying |
| 21 | **Flip & Mirror Reflection** | `FAST` | Horizontal mirrors, vertical flips, and quad-kaleidoscope symmetry |
| 22 | **Print DPI & Resolution Changer** | `PRINT` | Update PNG (`pHYs`) / JPEG (`APP0`) DPI metadata (`300 DPI` / `72 DPI`) without re-encoding |
| 23 | **Invert Image Colors (Negative)** | `FAST` | Mathematical color channel inversion for film negatives and X-ray styles |

---

### <img src="https://img.shields.io/badge/🔄%20Converters-7%20Tools-10B981?style=flat-square" alt="Converters" />

| # | Tool | Tag | Highlights |
|:-:|:-----|:---:|:-----------|
| 24 | **Camera Document Scanner** | `CAMERA` | Capture receipts, physical papers, or contracts via webcam/mobile and export to PDF |
| 25 | **Image to PDF Converter** | `ESSENTIAL` | Convert JPG, PNG, WEBP, or GIF batches into PDFs with auto-orientation & margins |
| 26 | **PDF to High-Res Images** | `HIGH RES` | Rasterize PDF pages into crisp PNG, JPEG, or WEBP photos or batch ZIP archives |
| 27 | **Universal Image Converter** | `ALL FORMATS` | Convert between PNG, JPG, WEBP, and BMP with custom transparency fill colors |
| 28 | **SVG to High-Res PNG / JPG** | `VECTOR` | Rasterize vector SVGs cleanly at `1024px`, `2048px`, or `4096px` (4K) |
| 29 | **Favicon & App Icon Generator** | `POPULAR` | Export a complete web & PWA bundle (`16×16` through `512×512`) in one ZIP |
| 30 | **Extract Embedded Images from PDF** | `PRO` | Isolate and extract raw embedded photos from any PDF into a ZIP archive |

---

### <img src="https://img.shields.io/badge/✨%20Filters%20%26%20FX-7%20Tools-962FBF?style=flat-square" alt="Filters & FX" />

| # | Tool | Tag | Highlights |
|:-:|:-----|:---:|:-----------|
| 31 | **QR Code Generator & Stamper** | `POPULAR` | Generate URL, text, Wi-Fi, or vCard QR codes (PNG/SVG) and stamp onto documents |
| 32 | **Image Filters & Adjustments** | `CREATIVE` | Real-time Canvas sliders for Brightness, Contrast, Saturation, Sepia, Blur & Hue |
| 33 | **Vignette & Drop Shadow Maker** | `CREATIVE` | Cinematic radial dark vignettes and soft outer 3D elevation shadows |
| 34 | **Censor & Blur Sensitive Areas** | `PRIVACY` | Mask passwords, faces, and private digits with Gaussian blur or pixelation |
| 35 | **B&W, Vintage Sepia & Duotone** | `CLASSIC` | High-contrast monochrome, warm 1920s sepia, and fiery amber duotone washes |
| 36 | **Sharpen & Clarity Enhancer** | `ENHANCE` | Unsharp mask convolution filtering to boost edge crispness on soft photos |
| 37 | **Add Film Grain & Texture** | `AESTHETIC` | Analog 35mm film grain overlay for authentic vintage texture |

---

### <img src="https://img.shields.io/badge/🛡️%20Security%20%26%20Meta-8%20Tools-D62976?style=flat-square" alt="Security & Metadata" />

| # | Tool | Tag | Highlights |
|:-:|:-----|:---:|:-----------|
| 38 | **Digital Signature & e-Sign Studio** | `NEW` | Draw, type, or upload signatures and stamp them onto any PDF page with custom sizing |
| 39 | **Watermark PDF & Images** | `SECURITY` | Stamp custom text watermarks with configurable opacity, rotation angle, and colors |
| 40 | **Protect & Encrypt PDF** | `ENCRYPT` | Add client-side password protection to secure confidential PDFs before sending |
| 41 | **Unlock & Decrypt PDF** | `DECRYPT` | Remove password barriers and restrictions from PDFs you own |
| 42 | **PDF Metadata Editor & Cleaner** | `PRIVACY` | Inspect and edit Title, Author, Subject & Keywords—or strip all tracking tags |
| 43 | **EXIF & Photo Metadata Stripper** | `PRIVACY` | Inspect camera, lens, and GPS coordinates, then strip all EXIF tags cleanly |
| 44 | **Flatten PDF Forms & Layers** | `PRO` | Merge fillable fields, checkboxes, signatures & annotations permanently into pages |
| 45 | **Extract Text & OCR Info** | `INSTANT` | Pull searchable text from PDFs for 1-click clipboard copy or `.txt` export |

---

## 🎨 Design System & Color Palette

INFIPDF pairs **Clash Display** display headings with **Satoshi** geometric UI typography across two hand-tuned themes in `styles.css`:

<div align="center">

#### ☀️ Porcelain Light *(Default)*
<p>
  <img src="https://img.shields.io/badge/Background-%23FAF7F2-FAF7F2?style=for-the-badge" alt="#FAF7F2" />
  <img src="https://img.shields.io/badge/Surface%20Muted-%23F3EFE6-F3EFE6?style=for-the-badge" alt="#F3EFE6" />
  <img src="https://img.shields.io/badge/Amber%20Tint-%23FFF2DC-FFF2DC?style=for-the-badge" alt="#FFF2DC" />
  <img src="https://img.shields.io/badge/Primary%20Ink-%2314120E-14120E?style=for-the-badge" alt="#14120E" />
  <img src="https://img.shields.io/badge/Signature%20Orange-%23E8590C-E8590C?style=for-the-badge" alt="#E8590C" />
  <img src="https://img.shields.io/badge/Amber%20Glow-%23F57C00-F57C00?style=for-the-badge" alt="#F57C00" />
</p>

#### 🌙 Obsidian Dark
<p>
  <img src="https://img.shields.io/badge/Background-%230C0E12-0C0E12?style=for-the-badge" alt="#0C0E12" />
  <img src="https://img.shields.io/badge/Surface-%2314171E-14171E?style=for-the-badge" alt="#14171E" />
  <img src="https://img.shields.io/badge/Elevated%20Surface-%231A1E27-1A1E27?style=for-the-badge" alt="#1A1E27" />
  <img src="https://img.shields.io/badge/Light%20Ink-%23F3F4F6-F3F4F6?style=for-the-badge" alt="#F3F4F6" />
  <img src="https://img.shields.io/badge/Dark%20Accent-%23FF6A1A-FF6A1A?style=for-the-badge" alt="#FF6A1A" />
  <img src="https://img.shields.io/badge/Warm%20Highlight-%23FFA066-FFA066?style=for-the-badge" alt="#FFA066" />
</p>

#### 🌈 Spectrum Ring & Ambient Accents
<p>
  <img src="https://img.shields.io/badge/Sunburst-%23FEDA75-FEDA75?style=flat-square" alt="#FEDA75" />
  <img src="https://img.shields.io/badge/Tangerine-%23FA7E1E-FA7E1E?style=flat-square" alt="#FA7E1E" />
  <img src="https://img.shields.io/badge/Magenta-%23D62976-D62976?style=flat-square" alt="#D62976" />
  <img src="https://img.shields.io/badge/Violet-%23962FBF-962FBF?style=flat-square" alt="#962FBF" />
  <img src="https://img.shields.io/badge/Indigo-%234F5BD5-4F5BD5?style=flat-square" alt="#4F5BD5" />
</p>

</div>

```css
/* Core Brand Tokens (styles.css) */
--grad: linear-gradient(96deg, #E8590C 0%, #F57C00 100%);
--ring: conic-gradient(from 0deg, #FEDA75, #FA7E1E, #D62976, #962FBF, #4F5BD5, #FEDA75);
--disp: "Clash Display", "Satoshi", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
--sans: "Satoshi", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
```

---

## ⌨️ Keyboard Shortcuts & Workflows

| Shortcut / Gesture | Action |
|:-------------------|:-------|
| <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>K</kbd> / <kbd>⌘</kbd>+<kbd>K</kbd> | Focus the Spotlight Search bar across all 45 tools |
| <kbd>Ctrl</kbd>+<kbd>V</kbd> / <kbd>⌘</kbd>+<kbd>V</kbd> | Paste clipboard images or files anywhere in the studio |
| <kbd>Esc</kbd> | Blur active search or return from a workbench back to All Tools |
| **Global Drag & Drop** | Drop PDFs or images anywhere on screen for instant smart routing |
| **Exports Drawer** | Re-download or chain any past export stored locally in `InfiPDF_Exports` |

---

## 🗂️ Project Structure

```text
INFI-PDF/
├── index.html          # Sticky glass topbar, 240px sidebar, mobile tab bar & 2-pane studio shell
├── app.js              # 45 tool definitions, hash router, IndexedDB exports & workbench engines
├── styles.css          # Porcelain Light & Obsidian Dark design tokens, layout & micro-interactions
├── sw.js               # Offline-first service worker (Network-First local, Cache-First CDN)
├── manifest.json       # Standalone PWA configuration
├── logo.svg            # Single-source vector squircle brand icon
├── jspdf.umd.min.js    # Bundled jsPDF engine for client-side PDF generation
└── qrcode.min.js       # Bundled QR matrix generator for QR Studio
```

---

## 🚀 Quick Start

Serve the directory over HTTP (required for the Service Worker, PWA install prompt, and PDF workers):

```bash
# Option 1: Python 3
python3 -m http.server 8088

# Option 2: Node.js
npx serve -l 8088 .
```

Open **`http://localhost:8088/`** in any modern browser, then click **Install App** in the top-right bar whenever prompted to install **INFIPDF** as an offline-ready desktop or mobile PWA.

---

<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:962FBF,35:D62976,68:F57C00,100:E8590C&height=110&section=footer&text=100%25%20Private%20%E2%80%A2%20Zero%20Uploads%20%E2%80%A2%2045%20Tools&fontSize=18&fontColor=FFFFFF&fontAlignY=68" alt="INFIPDF Footer" width="100%" />

</div>
