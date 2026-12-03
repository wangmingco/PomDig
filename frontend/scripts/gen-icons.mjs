// 单一设计源：frontend/public/favicon.svg
// 一次生成 favicon / apple-touch-icon / Wails appicon / Windows ICO。
// 用法：npm run icons（在 frontend 目录执行）
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(here, '..');
const projectRoot = path.resolve(frontendDir, '..');
const publicDir = path.join(frontendDir, 'public');
const buildDir = path.join(projectRoot, 'build');
const windowsBuildDir = path.join(buildDir, 'windows');

const svgPath = path.join(publicDir, 'favicon.svg');
const svg = await readFile(svgPath);

async function renderPng(size) {
  return sharp(svg, { density: 72 })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// PNG-compressed ICO：6 字节头 + 16 字节目录项 * N + PNG 数据。
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(images.length, 4);

  const directory = Buffer.alloc(16 * images.length);
  let offset = 6 + 16 * images.length;

  images.forEach((image, index) => {
    const base = index * 16;
    const size = image.size >= 256 ? 0 : image.size; // 协议规定 256 用 0 表示
    directory.writeUInt8(size, base);
    directory.writeUInt8(size, base + 1);
    directory.writeUInt8(0, base + 2); // color count
    directory.writeUInt8(0, base + 3); // reserved
    directory.writeUInt16LE(1, base + 4); // color planes
    directory.writeUInt16LE(32, base + 6); // bits per pixel
    directory.writeUInt32LE(image.buffer.length, base + 8);
    directory.writeUInt32LE(offset, base + 12);
    offset += image.buffer.length;
  });

  return Buffer.concat([header, directory, ...images.map((image) => image.buffer)]);
}

async function writeIco(target, sizes) {
  const images = await Promise.all(
    sizes.map(async (size) => ({ size, buffer: await renderPng(size) })),
  );
  await writeFile(target, buildIco(images));
}

await mkdir(publicDir, { recursive: true });
await mkdir(windowsBuildDir, { recursive: true });

// Web / PWA
await writeFile(path.join(publicDir, 'favicon-16x16.png'), await renderPng(16));
await writeFile(path.join(publicDir, 'favicon-32x32.png'), await renderPng(32));
await writeFile(path.join(publicDir, 'favicon-192x192.png'), await renderPng(192));
await writeFile(path.join(publicDir, 'favicon-512x512.png'), await renderPng(512));
await writeFile(path.join(publicDir, 'apple-touch-icon.png'), await renderPng(180));
await writeIco(path.join(publicDir, 'favicon.ico'), [16, 32, 48]);

// Wails 窗口图标 + Windows exe 内嵌图标
await writeFile(path.join(buildDir, 'appicon.png'), await renderPng(512));
await writeIco(path.join(windowsBuildDir, 'icon.ico'), [16, 24, 32, 48, 64, 128, 256]);

// 保留 SVG 原样（设计源本身即 Web 图标）。
await copyFile(svgPath, path.join(publicDir, 'favicon.svg'));

console.log('图标生成完成：');
console.log('  public/favicon.svg');
console.log('  public/favicon.ico');
console.log('  public/favicon-{16x16,32x32,192x192,512x512}.png');
console.log('  public/apple-touch-icon.png');
console.log('  build/appicon.png');
console.log('  build/windows/icon.ico');
