"use strict";

/**
 * Rasterise assets/img/logo.svg into the favicon + PWA/Apple icon set.
 * Output lands in assets/icons/ (and favicon.ico at the project root), both gitignored
 * because they are build artifacts derived from the SVG.
 */

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const pngToIco = require("png-to-ico");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "assets", "img", "logo.svg");
const OUT = path.join(ROOT, "assets", "icons");
const DENSITY = 1200; // rasterise the SVG large, then downscale crisply
const BG = { r: 12, g: 43, b: 48, alpha: 1 }; // deep teal (#0c2b30)

const svg = fs.readFileSync(SRC);

function load() {
  return sharp(svg, { density: DENSITY });
}

async function transparentIcon(size, file) {
  await load()
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(path.join(OUT, file));
}

async function opaqueIcon(size, file) {
  await load()
    .resize(size, size, { fit: "contain", background: BG })
    .flatten({ background: BG })
    .png()
    .toFile(path.join(OUT, file));
}

async function maskableIcon(size, file) {
  // Logo confined to the inner ~64% safe zone over a solid background.
  const inner = Math.round(size * 0.64);
  const offset = Math.round((size - inner) / 2);
  const logo = await load()
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: logo, top: offset, left: offset }])
    .png()
    .toFile(path.join(OUT, file));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });

  await transparentIcon(16, "icon-16.png");
  await transparentIcon(32, "icon-32.png");
  await transparentIcon(192, "icon-192.png");
  await transparentIcon(512, "icon-512.png");
  await opaqueIcon(180, "apple-touch-icon.png");
  await maskableIcon(192, "icon-maskable-192.png");
  await maskableIcon(512, "icon-maskable-512.png");

  const ico = await pngToIco([
    path.join(OUT, "icon-16.png"),
    path.join(OUT, "icon-32.png"),
  ]);
  fs.writeFileSync(path.join(ROOT, "favicon.ico"), ico);

  console.log("[icons] generated favicon.ico + 7 PNG icons in assets/icons/");
})().catch((err) => {
  console.error("[icons] generation failed:", err);
  process.exit(1);
});
