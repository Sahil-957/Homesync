/** Regenerates the PNG app icons in public/icons and the favicon from one drawing. */
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const house = `<path d="M10 24.5 24 12l14 12.5" fill="none" stroke="#f8faf7" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M14 23v11.5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V23" fill="none" stroke="#f8faf7" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="m19 28.4 3.7 3.6 6.6-7" fill="none" stroke="#a9d3bd" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`;
const svg = (radius, inset = 0) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="${radius}" fill="#28654b"/><g transform="translate(24 24) scale(${1 - inset}) translate(-24 -24)">${house}</g></svg>`;
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 6 40 36">${house.replaceAll("#f8faf7", "#fff").replaceAll("#a9d3bd", "#fff")}</svg>`;

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
const render = async (file, markup, size) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`);
  await page.screenshot({ path: file, omitBackground: true });
};
await render("public/icons/icon-192.png", svg(11), 192);
await render("public/icons/icon-512.png", svg(11), 512);
await render("public/icons/maskable-512.png", svg(0, 0.2), 512);
await render("public/icons/badge-96.png", badge, 96);
await render("src/app/apple-icon.png", svg(0), 180);
await browser.close();
writeFileSync("src/app/icon.svg", svg(11));
