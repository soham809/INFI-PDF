# Studio PDF & Image — 42+ Client-Side Tools Workspace

A client-side web application suite for all PDF and image editing tasks, designed after the aesthetic of [heysandip.surge.sh](https://heysandip.surge.sh/).

**100% Client-Side Privacy**: All file processing happens entirely in your local browser memory using WebAssembly, `pdf-lib`, `pdf.js`, HTML5 Canvas, and `JSZip`. Zero files are uploaded to any external server.

---

## ⚡ Complete Catalog of 42 Tools

### 📄 PDF Document Tools (12 Tools)
1. **Merge PDF Documents**: Combine multiple PDF files into one clean document with reordering.
2. **Split & Extract PDF Pages**: Extract custom page ranges (`1-3, 5, 8`) or split all pages into a ZIP.
3. **Rotate & Organize PDF Pages**: Visual thumbnail grid to rotate pages by 90°, rearrange order, or delete unwanted pages.
4. **Compress PDF Document**: Downsample and optimize raster layers to save up to 75% file size (Balanced, High, Maximum).
5. **Add Page Numbers to PDF**: Stamp formatted pagination (e.g., `Page {n} of {total}`) at bottom-center, bottom-right, or top-right.
6. **Black & White / Grayscale PDF**: Convert color PDFs to high-contrast monochrome to save printer ink.
7. **Invert PDF (Night Reading Mode)**: Invert page colors for eye-friendly dark mode reading.
8. **Reverse PDF Page Order**: 1-click flip from page N..1 (ideal for backwards scanner feeds).
9. **2-Up / 4-Up Handouts per Sheet**: Tile 2 or 4 pages onto a single sheet for lecture handouts.
10. **Add Headers & Footers to PDF**: Stamp custom text, dates, or confidentiality notices across page margins.
11. **Remove Blank Pages from PDF**: Automatically detect and purge empty scanner pages.
12. **Add Margins & Padding to PDF**: Expand page boundaries to create gutter space for spiral binding or notes.

### 🔄 Conversion Tools (7 Tools)
13. **Image to PDF Converter**: Convert JPG, PNG, WEBP, and GIF photos into PDF with auto-orientation and margins.
14. **PDF to High-Res Images**: Extract every page as crisp PNG, JPEG, or WEBP photos (1x, 1.5x, 2x DPI) or batch ZIP.
15. **Universal Image Converter**: Switch between PNG, JPEG, WEBP, and BMP with custom transparency fill color.
16. **SVG to High-Res PNG / JPG**: Rasterize vector SVGs at 1024px, 2048px, or 4096px 4K resolutions.
17. **Image ⇄ Base64 Data URI**: Convert images to Base64 strings for CSS/HTML or decode strings to image files.
18. **Favicon & App Icon Generator**: Generate complete web bundles (16x16, 32x32, 48x48, 180x180, 512x512) in ZIP.
19. **Extract Embedded Images from PDF**: Isolate and extract all embedded photos from a PDF into a ZIP archive.

### 🎨 Image Editing & Adjustments (10 Tools)
20. **Compress Image (JPG, PNG, WEBP)**: Optimize file sizes with real-time before/after preview and exact byte-savings calculation.
21. **Crop, Resize & Rotate Image**: Aspect ratio presets (1:1, 16:9, 9:16 Reel, 4:3), 90° CW/CCW rotation, and flip H/V.
22. **Rounded Corners & Circle Crop**: Apply rounded card corners or circular avatar cutouts with transparent borders.
23. **Add Border & Polaroid Frame**: Solid color borders, vintage Polaroid photo frames, and drop shadows.
24. **Vignette & Drop Shadow Maker**: Add subtle dark radial vignette edges and 3D elevation shadows.
25. **Add Text, Meme & Captions**: Overlay custom typography, banners, memes, and subtitles.
26. **Photo Collage & Grid Maker**: Combine 2, 3, or 4 photos into side-by-side splits or 2x2 photo grids.
27. **Color Palette & Hex Extractor**: Extract dominant color swatches with 1-click hex code copying.
28. **Flip & Mirror Reflection**: Horizontal reflection, vertical upside-down flip, and quad-kaleidoscope symmetry.
29. **Print DPI & Resolution Changer**: Switch image metadata to 300 DPI for printing or 72 DPI for web.

### ✨ Creative Filters & Enhancements (6 Tools)
30. **Image Filters & Adjustments**: Real-time sliders for Brightness, Contrast, Saturation, Sepia, and Hue.
31. **Censor & Blur Sensitive Areas**: Blur or pixelate passwords, faces, and sensitive data.
32. **Invert Image Colors (Negative)**: Photographic film negatives and inverted artwork.
33. **B&W, Vintage Sepia & Duotone**: Classic black & white, vintage warm sepia, and fiery duotone washes.
34. **Sharpen & Clarity Enhancer**: Edge definition and clarity boost for soft digital photos.
35. **Add Film Grain & Texture**: Analog 35mm film grain overlay to eliminate digital flatness.

### 🔒 Security, Privacy & Metadata (7 Tools)
36. **Watermark PDF & Images**: Stamp custom text watermarks with opacity, angle, and tile options.
37. **Protect & Encrypt PDF**: Add password protection to lock sensitive documents before sending.
38. **Unlock & Decrypt PDF**: Remove password barriers from documents you own.
39. **PDF Metadata Editor & Cleaner**: Edit document Title, Author, Keywords, or strip all tracking tags.
40. **EXIF & Photo Metadata Stripper**: View and eliminate camera models, serial numbers, and GPS tracking tags.
41. **Flatten PDF Forms & Layers**: Merge fillable form fields and digital signatures permanently into pages.
42. **Extract Text & OCR Info**: Pull searchable text from PDFs with word counts and 1-click export to `.txt`.

---

## 🎨 Design System

- **Typography**: Clash Display (display/headings) & Satoshi (UI) from Fontshare CDN.
- **Palette**: Warm porcelain (`#FAF6EF`), near-black ink (`#17130C`), warm amber surfaces, and signature orange accents (`#E8590C`).
- **Signature Aesthetics**: Rotating Instagram-gradient ring, dark cover banner, verified badge (`@studio.pdf.image`), ambient mesh blobs, dot matrix, and modal workbenches.

---

## 🚀 How to Run Locally

```bash
cd "C:\Users\STUDY\.gemini\antigravity\scratch\pdf-image-studio"
python -m http.server 8088
```

Open `http://localhost:8088/` in your browser.
