// 生成项目的 logo：钴蓝圆角方块里两条白色横杠。同一份参数输出两个文件——
//   build/icon.png  应用图标（1024×1024，按 macOS 图标网格四周留透明边；electron-builder 打包、运行时的窗口/Dock 图标用它）
//   assets/logo.svg 矢量 logo（铺满方块；README 与界面左上角的品牌标记用它）
// 没有任何依赖，自己编码 PNG。想换 logo：改下面的颜色和比例后重新运行，或者直接用设计好的文件覆盖这两个文件。
//
//   node scripts/make-icon.mjs
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const SIZE = 1024;
const SAMPLES = 4; // 每个像素取 4×4 个采样点做抗锯齿
const INSET = 100; // macOS 图标网格：824×824 的方块居中，四周留出透明边
const BODY = SIZE - INSET * 2;
const RADIUS = BODY * 0.225;
const TOP = [0x2f, 0x55, 0xe6]; // 方块上沿略亮
const BOTTOM = [0x1f, 0x3f, 0xc4]; // 下沿略深；整体仍是界面里的钴蓝 #2447d8
const INK = [0xff, 0xff, 0xff];

// 图案按界面里 18×18 的小标记等比放大：长杠 10 格、短杠 7 格、杠粗 2 格、间距 2 格，整体在方块里居中。
const UNIT = BODY / 18;
const LEFT = INSET + 4 * UNIT;
const FIRST_TOP = SIZE / 2 - 3 * UNIT;
const BARS = [
  { x0: LEFT, x1: LEFT + 10 * UNIT, y0: FIRST_TOP, y1: FIRST_TOP + 2 * UNIT },
  { x0: LEFT, x1: LEFT + 7 * UNIT, y0: FIRST_TOP + 4 * UNIT, y1: FIRST_TOP + 6 * UNIT },
];

/** 圆角矩形的有向距离：<= 0 表示在里面。 */
function roundedBox(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - (halfW - radius);
  const qy = Math.abs(py - cy) - (halfH - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

const insideBody = (px, py) => roundedBox(px, py, SIZE / 2, SIZE / 2, BODY / 2, BODY / 2, RADIUS) <= 0;
const insideBar = (px, py) =>
  BARS.some((bar) => {
    const halfH = (bar.y1 - bar.y0) / 2;
    return roundedBox(px, py, (bar.x0 + bar.x1) / 2, (bar.y0 + bar.y1) / 2, (bar.x1 - bar.x0) / 2, halfH, halfH) <= 0;
  });
const gradient = (py) => {
  const t = Math.min(1, Math.max(0, (py - INSET) / BODY));
  return TOP.map((from, index) => from + (BOTTOM[index] - from) * t);
};

// ── 逐像素渲染（RGBA） ──
const rows = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  const row = y * (SIZE * 4 + 1);
  rows[row] = 0; // PNG 行滤波器：无
  for (let x = 0; x < SIZE; x++) {
    let covered = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let sy = 0; sy < SAMPLES; sy++) {
      for (let sx = 0; sx < SAMPLES; sx++) {
        const px = x + (sx + 0.5) / SAMPLES;
        const py = y + (sy + 0.5) / SAMPLES;
        if (!insideBody(px, py)) continue;
        const [cr, cg, cb] = insideBar(px, py) ? INK : gradient(py);
        covered++;
        r += cr;
        g += cg;
        b += cb;
      }
    }
    const at = row + 1 + x * 4;
    if (covered > 0) {
      rows[at] = Math.round(r / covered);
      rows[at + 1] = Math.round(g / covered);
      rows[at + 2] = Math.round(b / covered);
    }
    rows[at + 3] = Math.round((covered / (SAMPLES * SAMPLES)) * 255);
  }
}

// ── 编码 PNG ──
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // 位深
header[9] = 6; // 颜色类型：RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(rows, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "../build/icon.png");
writeFileSync(out, png);
console.log(`已生成 ${out}（${SIZE}×${SIZE}，${(png.length / 1024).toFixed(0)} KB）`);

// ── 矢量 logo：同一个图案，铺满 512×512 ──
const V = 512;
const u = V / 18;
const num = (value) => Number(value.toFixed(2));
const hex = (rgb) => "#" + rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("");
const bars = [
  { x: 4 * u, y: V / 2 - 3 * u, width: 10 * u },
  { x: 4 * u, y: V / 2 + u, width: 7 * u },
];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${V} ${V}" width="${V}" height="${V}" role="img" aria-label="Agent Skills Manager">
  <defs>
    <linearGradient id="asm-logo-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${hex(TOP)}"/>
      <stop offset="1" stop-color="${hex(BOTTOM)}"/>
    </linearGradient>
  </defs>
  <rect width="${V}" height="${V}" rx="${num(V * 0.225)}" fill="url(#asm-logo-bg)"/>
${bars.map((bar) => `  <rect x="${num(bar.x)}" y="${num(bar.y)}" width="${num(bar.width)}" height="${num(2 * u)}" rx="${num(u)}" fill="${hex(INK)}"/>`).join("\n")}
</svg>
`;
const logo = resolve(here, "../assets/logo.svg");
writeFileSync(logo, svg);
console.log(`已生成 ${logo}`);
