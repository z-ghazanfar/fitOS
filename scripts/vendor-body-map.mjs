// Vendors anatomical muscle SVG path data (MIT, HichamELBSI/react-native-body-highlighter)
// into lib/data/body-muscles.json so the body map renders offline with full control.
//
// Run: node scripts/vendor-body-map.mjs

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "../lib/data/body-muscles.json");
const BASE = "https://raw.githubusercontent.com/HichamELBSI/react-native-body-highlighter/HEAD";

async function fetchText(path) {
  const res = await fetch(`${BASE}/${path}`);
  if (!res.ok) throw new Error(`${res.status} for ${path}`);
  return res.text();
}

function parseBodyArray(source) {
  // Strip the TS import + typed export so the literal can be evaluated as JS.
  const start = source.indexOf("[");
  const end = source.lastIndexOf("]");
  const literal = source.slice(start, end + 1);
  // eslint-disable-next-line no-new-func
  return Function(`"use strict";return (${literal});`)();
}

function extractOutline(wrapper, label) {
  const idx = wrapper.indexOf(`accessibilityLabel="${label}"`);
  if (idx === -1) return null;
  const before = wrapper.slice(0, idx);
  const dStart = before.lastIndexOf('d="');
  if (dStart === -1) return null;
  const after = wrapper.slice(dStart + 3);
  const dEnd = after.indexOf('"');
  return after.slice(0, dEnd);
}

async function main() {
  const [frontSrc, backSrc, wrapper] = await Promise.all([
    fetchText("assets/bodyFront.ts"),
    fetchText("assets/bodyBack.ts"),
    fetchText("components/SvgMaleWrapper.tsx"),
  ]);

  const data = {
    viewBox: { front: "0 0 724 1448", back: "724 0 724 1448", both: "0 0 1448 1448" },
    outline: {
      front: extractOutline(wrapper, "male-body-outline-front"),
      back: extractOutline(wrapper, "male-body-outline-back"),
    },
    front: parseBodyArray(frontSrc),
    back: parseBodyArray(backSrc),
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data), "utf8");
  const slugs = [...new Set([...data.front, ...data.back].map((part) => part.slug))].sort();
  console.log(`Wrote ${OUT}\nfront parts: ${data.front.length}, back parts: ${data.back.length}`);
  console.log(`slugs: ${slugs.join(", ")}`);
  console.log(`outline front: ${data.outline.front ? "ok" : "MISSING"}, back: ${data.outline.back ? "ok" : "MISSING"}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
