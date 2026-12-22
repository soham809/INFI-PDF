#!/usr/bin/env node
/**
 * Automated accessibility static check & unit test for form labels in
 * index.html and app.js (WCAG 2.2 SC 1.3.1, 3.3.2, 4.1.2 / H44 / ARIA16).
 *
 * Exits with code 1 if:
 *  - Any `<label>` in index.html or app.js lacks both a wrapping control and a
 *    non-empty `for="..."` attribute.
 *  - Any visible `<input>`, `<select>`, or `<textarea>` in index.html or app.js
 *    lacks a programmatic label (`<label for>`, wrapping `<label>`,
 *    `renderControlField`, `aria-label`, or `aria-labelledby`).
 *  - `#q`, `#sigPosGrid`, or `#colThumbStrip` lack their required accessible
 *    markup.
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const indexHtml = fs.readFileSync(path.join(repoRoot, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(repoRoot, "app.js"), "utf8");
const toolsDir = path.join(repoRoot, "tools");
const toolFiles = fs.existsSync(toolsDir)
  ? fs
      .readdirSync(toolsDir)
      .filter((f) => f.endsWith(".js"))
      .sort()
      .map((f) => ({
        name: `tools/${f}`,
        source: fs.readFileSync(path.join(toolsDir, f), "utf8")
      }))
  : [];

const errors = [];

function lineOf(source, index) {
  return source.slice(0, index).split("\n").length;
}

function checkFile(filename, source) {
  // 1. Collect all explicit `for="..."` targets and `renderControlField({ id: "..." })` targets
  const explicitForTargets = new Set();
  for (const m of source.matchAll(/<label\b[^>]*\bfor=["']([^"']+)["'][^>]*>/gi)) {
    const target = m[1].trim();
    if (target && !target.startsWith("${")) {
      explicitForTargets.add(target);
    }
  }
  for (const m of source.matchAll(/renderControlField\(\s*\{[\s\S]*?\bid\s*:\s*["']([^"']+)["']/g)) {
    explicitForTargets.add(m[1].trim());
  }

  // 2. Every <label> must either wrap a control or have a non-empty for="..."
  for (const m of source.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/gi)) {
    const full = m[0];
    const openTag = full.match(/^<label\b[^>]*>/i)[0];
    const hasFor = /\bfor=["'][^"']+["']/i.test(openTag);
    const wrapsControl = /<(input|select|textarea)\b/i.test(full);
    if (!hasFor && !wrapsControl) {
      errors.push(
        `${filename}:${lineOf(source, m.index)}: Unassociated <label> without for= or wrapped control: ${full.replace(/\s+/g, " ").slice(0, 120)}`
      );
    }
  }

  // 3. Every visible <input>, <select>, <textarea> must have an accessible name
  for (const m of source.matchAll(/<(input|select|textarea)\b[^>]*>/gi)) {
    const tag = m[0];
    const tagName = m[1].toLowerCase();
    // Skip hidden file inputs (display:none or HTML hidden attribute) triggered by dropzone buttons
    const isHiddenFile =
      tagName === "input" &&
      /\btype=["']file["']/i.test(tag) &&
      (/display\s*:\s*none/i.test(tag) || /\bhidden\b/i.test(tag));
    if (isHiddenFile) continue;

    // Check if inside a wrapping <label>...</label>
    const before = source.slice(Math.max(0, m.index - 250), m.index);
    const lastOpenLabel = before.lastIndexOf("<label");
    const lastCloseLabel = before.lastIndexOf("</label>");
    const wrappedInLabel = lastOpenLabel !== -1 && lastOpenLabel > lastCloseLabel;

    const idMatch = tag.match(/\bid=["']([^"']+)["']/i);
    const controlId = idMatch ? idMatch[1] : null;
    const hasExplicitLabel = controlId ? explicitForTargets.has(controlId) : false;
    const hasAriaLabel = /\baria-label(?:ledby)?=["'][^"']+["']/i.test(tag);

    if (!wrappedInLabel && !hasExplicitLabel && !hasAriaLabel) {
      errors.push(
        `${filename}:${lineOf(source, m.index)}: Unlabeled <${tagName}> (id=${controlId ?? "none"}): ${tag.replace(/\s+/g, " ").slice(0, 120)}`
      );
    }
  }
}

checkFile("index.html", indexHtml);
checkFile("app.js", appJs);
for (const tf of toolFiles) {
  checkFile(tf.name, tf.source);
}

// 4. Specific regression assertions from specification
if (!/<label\b[^>]*\bfor=["']q["'][^>]*class=["'][^"']*\bsr-only\b[^"']*["'][^>]*>[^<]+<\/label>/i.test(indexHtml)) {
  errors.push('index.html: Expected <label for="q" class="sr-only">...</label> for search input #q');
}

const allToolSource = [appJs, ...toolFiles.map((tf) => tf.source)].join("\n");
for (const groupId of ["sigPosGrid", "colThumbStrip"]) {
  const hasGroup = new RegExp(`renderControlGroup\\([\\s\\S]*?groupId\\s*:\\s*["']${groupId}["']`).test(allToolSource);
  if (!hasGroup) {
    errors.push(`Expected #${groupId} to be rendered via renderControlGroup with role="group" and aria-labelledby`);
  }
}

// 5. Unit-test renderControlField & renderControlGroup extracted from app.js
const escMatch = appJs.match(/function esc\(s\)\s*\{[\s\S]*?\n  \}/);
const builderStart = appJs.indexOf("function escAttr(s)");
const builderEnd = appJs.indexOf("// INDEXEDDB RECENT EXPORTS ENGINE");
const builderSrc =
  builderStart !== -1 && builderEnd !== -1
    ? appJs.slice(builderStart, builderEnd).replace(/\/\/ =+\s*$/, "")
    : "";
if (!escMatch || !builderSrc) {
  errors.push("app.js: Could not locate renderControlField / renderControlGroup definitions");
} else {
  const sandbox = {};
  vm.runInNewContext(
    `${escMatch[0]}\n${builderSrc}\nthis.renderControlField = renderControlField;\nthis.renderControlGroup = renderControlGroup;`,
    sandbox
  );

  // Must throw without id
  let threw = false;
  try {
    sandbox.renderControlField({ id: "", label: "Test", controlHtml: "<input>" });
  } catch {
    threw = true;
  }
  if (!threw) {
    errors.push("renderControlField: Expected an error when called without a non-empty id");
  }

  // Must render explicit <label for="..."> and sibling aria-hidden value readout
  const sliderHtml = sandbox.renderControlField({
    id: "sigSizeSlider",
    label: "Signature Width",
    valueId: "valSigSize",
    valueText: "140px",
    controlHtml: '<input type="range" id="sigSizeSlider" min="90" max="240" value="140">'
  });
  if (!sliderHtml.includes('<label for="sigSizeSlider">Signature Width</label>')) {
    errors.push(`renderControlField: Unexpected slider label HTML: ${sliderHtml}`);
  }
  if (!sliderHtml.includes('<span class="label-val" id="valSigSize" aria-hidden="true">140px</span>')) {
    errors.push(`renderControlField: Unexpected slider value span HTML: ${sliderHtml}`);
  }

  // Must render role="group" and aria-labelledby
  const groupHtml = sandbox.renderControlGroup({
    groupId: "sigPosGrid",
    headingId: "sigPosGridLabel",
    label: "Placement Preset",
    groupClass: "sig-pos-grid"
  });
  if (!groupHtml.includes('role="group" aria-labelledby="sigPosGridLabel"')) {
    errors.push(`renderControlGroup: Missing role="group" or aria-labelledby: ${groupHtml}`);
  }
}

if (errors.length > 0) {
  console.error(`Form label accessibility check FAILED (${errors.length} issue${errors.length === 1 ? "" : "s"}):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log("Form label accessibility check PASSED: 0 unassociated <label> elements, 0 unlabeled controls.");
