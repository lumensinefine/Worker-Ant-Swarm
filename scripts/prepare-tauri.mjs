import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

const ROOT_DIR = process.cwd();
const TAURI_DIR = path.join(ROOT_DIR, 'src-tauri');
const ICON_PATH = path.join(TAURI_DIR, 'icons', 'app-icon.png');
const ANDROID_MAIN_DIR = path.join(TAURI_DIR, 'gen', 'android', 'app', 'src', 'main');
const MANIFEST_PATH = path.join(ANDROID_MAIN_DIR, 'AndroidManifest.xml');
const NETWORK_SECURITY_PATH = path.join(ANDROID_MAIN_DIR, 'res', 'xml', 'network_security_config.xml');
const STRINGS_XML_PATH = path.join(ANDROID_MAIN_DIR, 'res', 'values', 'strings.xml');

const REQUIRED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.WAKE_LOCK'
];

const NETWORK_SECURITY_XML = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<network-security-config>',
  '  <base-config cleartextTrafficPermitted="true">',
  '    <trust-anchors>',
  '      <certificates src="system" />',
  '      <certificates src="user" />',
  '    </trust-anchors>',
  '  </base-config>',
  '</network-security-config>',
  ''
].join('\n');

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0))
  ]);
}

function blendPixel(rgba, width, height, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= width || y >= height || a <= 0) return;
  const idx = (y * width + x) * 4;
  const alpha = Math.min(1, Math.max(0, a));
  const inv = 1 - alpha;
  rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
  rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
  rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
  rgba[idx + 3] = 255;
}

/**
 * 计算点到正六边形（尖顶朝上）的有符号距离（负值在内部）
 */
function sdHexagon(px, py, radius) {
  const kx = -0.866025404;
  const ky = 0.5;
  const kz = 0.577350269;
  let x = Math.abs(px);
  let y = Math.abs(py);
  const dot = 2 * Math.min(kx * x + ky * y, 0);
  x -= dot * kx;
  y -= dot * ky;
  const clampedX = Math.max(-kz * radius, Math.min(kz * radius, x));
  x -= clampedX;
  y -= radius;
  return Math.hypot(x, y) * Math.sign(y);
}

/**
 * 计算点到菱形的有符号距离（负值在内部）
 */
function sdDiamond(px, py, rx, ry) {
  const nx = Math.abs(px) / rx;
  const ny = Math.abs(py) / ry;
  return (nx + ny - 1) * Math.min(rx, ry) * 0.70710678;
}

/**
 * 生成 512x512 RGBA 工蚁系统几何徽章 PNG 图标
 */
function generateAppIcon() {
  const width = 512;
  const height = 512;
  const cx = width / 2;
  const cy = height / 2;
  const rgba = Buffer.alloc(width * height * 4);

  // 1. 深靛蓝背景 (#0f172a) 叠加轻微中心径向高光
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dist = Math.hypot(x - cx, y - cy) / 360;
      const glow = Math.max(0, 1 - dist);
      rgba[idx] = Math.min(255, Math.round(15 + glow * 14));
      rgba[idx + 1] = Math.min(255, Math.round(23 + glow * 18));
      rgba[idx + 2] = Math.min(255, Math.round(42 + glow * 28));
      rgba[idx + 3] = 255;
    }
  }

  // 2. 居中圆角六边形外框与琥珀金 (#f59e0b) 工蚁几何徽章
  const cornerR = 24;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;

      const dOuterHex = sdHexagon(dx, dy, 178) - cornerR;
      const dInnerHex = sdHexagon(dx, dy, 148) - cornerR * 0.85;

      // 琥珀金外六边形边框
      if (dOuterHex < 1.5 && dInnerHex > -1.5) {
        const aOuter = Math.max(0, Math.min(1, 0.5 - dOuterHex / 2));
        const aInner = Math.max(0, Math.min(1, 0.5 + dInnerHex / 2));
        blendPixel(rgba, width, height, x, y, 245, 158, 11, Math.min(aOuter, aInner));
      }

      // 内部工蚁三节几何菱形徽章（头 / 胸 / 腹）
      const dHead = sdDiamond(dx, dy + 72, 34, 30) - 6;
      const dThorax = sdDiamond(dx, dy - 4, 48, 42) - 8;
      const dAbdomen = sdDiamond(dx, dy - 82, 58, 46) - 10;
      const dAnt = Math.min(dHead, dThorax, dAbdomen);

      if (dAnt < 1.5) {
        const aAnt = Math.max(0, Math.min(1, 0.5 - dAnt / 2));
        blendPixel(rgba, width, height, x, y, 245, 158, 11, aAnt);
      }

      // 中心亮琥珀核心点 (#fde68a)
      const dCore = Math.hypot(dx, dy + 4) - 14;
      if (dCore < 1.5) {
        const aCore = Math.max(0, Math.min(1, 0.5 - dCore / 2));
        blendPixel(rgba, width, height, x, y, 253, 230, 138, aCore);
      }
    }
  }

  fs.mkdirSync(path.dirname(ICON_PATH), { recursive: true });
  fs.writeFileSync(ICON_PATH, encodeRgbaPng(width, height, rgba));
  console.log(`[prepare-tauri] 已生成 512x512 应用图标: ${path.relative(ROOT_DIR, ICON_PATH)}`);
}

/**
 * 幂等注入权限与明文流量属性到 AndroidManifest.xml
 */
function patchAndroidManifestContent(manifestContent) {
  let updated = manifestContent;

  const missingPermissions = REQUIRED_PERMISSIONS.filter(
    perm => !new RegExp(`android:name=["']${perm.replace(/\./g, '\\.')}["']`).test(updated)
  );

  if (missingPermissions.length > 0) {
    const permLines = missingPermissions
      .map(perm => `    <uses-permission android:name="${perm}" />`)
      .join('\n');

    if (/<application\b/.test(updated)) {
      updated = updated.replace(/<application\b/, `${permLines}\n\n    <application`);
    } else if (/<\/manifest>/.test(updated)) {
      updated = updated.replace(/<\/manifest>/, `${permLines}\n</manifest>`);
    } else {
      throw new Error('AndroidManifest.xml 结构异常，未找到 <application> 或 </manifest> 标签。');
    }
  }

  updated = updated.replace(/<application\b([^>]*)>/, (_fullTag, attrs) => {
    let nextAttrs = attrs;

    if (/android:usesCleartextTraffic\s*=/.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(
        /android:usesCleartextTraffic\s*=\s*["'][^"']*["']/,
        'android:usesCleartextTraffic="true"'
      );
    } else {
      nextAttrs += '\n        android:usesCleartextTraffic="true"';
    }

    if (/android:networkSecurityConfig\s*=/.test(nextAttrs)) {
      nextAttrs = nextAttrs.replace(
        /android:networkSecurityConfig\s*=\s*["'][^"']*["']/,
        'android:networkSecurityConfig="@xml/network_security_config"'
      );
    } else {
      nextAttrs += '\n        android:networkSecurityConfig="@xml/network_security_config"';
    }

    return `<application${nextAttrs}>`;
  });

  return updated;
}

/**
 * 幂等修补 Tauri Android 工程的网络安全配置、清单权限与中文应用名
 */
function patchAndroidProject() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(
      `未找到 ${path.relative(ROOT_DIR, MANIFEST_PATH)}，请先执行 npx tauri android init --ci 初始化安卓工程。`
    );
  }

  fs.mkdirSync(path.dirname(NETWORK_SECURITY_PATH), { recursive: true });
  fs.writeFileSync(NETWORK_SECURITY_PATH, NETWORK_SECURITY_XML, 'utf8');
  console.log(`[prepare-tauri] 已写入 ${path.relative(ROOT_DIR, NETWORK_SECURITY_PATH)}`);

  const rawManifest = fs.readFileSync(MANIFEST_PATH, 'utf8');
  const patchedManifest = patchAndroidManifestContent(rawManifest);
  if (patchedManifest !== rawManifest) {
    fs.writeFileSync(MANIFEST_PATH, patchedManifest, 'utf8');
  }
  console.log(`[prepare-tauri] 已幂等更新 ${path.relative(ROOT_DIR, MANIFEST_PATH)}`);

  if (fs.existsSync(STRINGS_XML_PATH)) {
    const rawStrings = fs.readFileSync(STRINGS_XML_PATH, 'utf8');
    let nextStrings = rawStrings;
    if (/<string\s+name=["']app_name["']>[\s\S]*?<\/string>/.test(nextStrings)) {
      nextStrings = nextStrings.replace(
        /<string\s+name=["']app_name["']>[\s\S]*?<\/string>/,
        '<string name="app_name">工蚁系统</string>'
      );
    } else if (/<\/resources>/.test(nextStrings)) {
      nextStrings = nextStrings.replace(
        /<\/resources>/,
        '    <string name="app_name">工蚁系统</string>\n</resources>'
      );
    }
    if (nextStrings !== rawStrings) {
      fs.writeFileSync(STRINGS_XML_PATH, nextStrings, 'utf8');
    }
    console.log(`[prepare-tauri] 已更新应用显示名为「工蚁系统」: ${path.relative(ROOT_DIR, STRINGS_XML_PATH)}`);
  }
}

function main() {
  const args = new Set(process.argv.slice(2));
  const runIcons = args.has('--icons');
  const runPatchAndroid = args.has('--patch-android');

  try {
    if (runIcons && !runPatchAndroid) {
      generateAppIcon();
    } else if (runPatchAndroid && !runIcons) {
      patchAndroidProject();
    } else {
      generateAppIcon();
      if (fs.existsSync(MANIFEST_PATH)) {
        patchAndroidProject();
      }
    }
  } catch (err) {
    console.error(`[prepare-tauri] 执行失败: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

main();