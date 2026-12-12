import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

const ROOT_DIR = process.cwd();
const TAURI_DIR = path.join(ROOT_DIR, 'src-tauri');
const ICON_PATH = path.join(TAURI_DIR, 'icons', 'app-icon.png');
const ICON_SVG_PATH = path.join(TAURI_DIR, 'icons', 'app-icon.svg');
const ANDROID_MAIN_DIR = path.join(TAURI_DIR, 'gen', 'android', 'app', 'src', 'main');
const MANIFEST_PATH = path.join(ANDROID_MAIN_DIR, 'AndroidManifest.xml');
const NETWORK_SECURITY_PATH = path.join(ANDROID_MAIN_DIR, 'res', 'xml', 'network_security_config.xml');
const STRINGS_XML_PATH = path.join(ANDROID_MAIN_DIR, 'res', 'values', 'strings.xml');
const ANDROID_APP_GRADLE_PATH = path.join(TAURI_DIR, 'gen', 'android', 'app', 'build.gradle.kts');
const IC_LAUNCHER_BG_PATH = path.join(ANDROID_MAIN_DIR, 'res', 'values', 'ic_launcher_background.xml');
const ANDROID_JAVA_DIR = path.join(ANDROID_MAIN_DIR, 'java');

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

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by, r) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay || 1;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / denom));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

function sdEllipseApprox(px, py, rx, ry) {
  const nx = px / rx;
  const ny = py / ry;
  return (Math.hypot(nx, ny) - 1) * Math.min(rx, ry);
}

/**
 * 尝试在线拉取官方 Noto Color Emoji 蚂蚁矢量 SVG（双镜像兜底）
 */
async function fetchNotoAntSvgInner() {
  const urls = [
    'https://cdn.jsdelivr.net/gh/googlefonts/noto-emoji@main/svg/emoji_u1f41c.svg',
    'https://raw.githubusercontent.com/googlefonts/noto-emoji/main/svg/emoji_u1f41c.svg'
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const text = await res.text();
      const svgOpenMatch = text.match(/<svg\b([^>]*)>/i);
      const svgCloseIdx = text.lastIndexOf('</svg>');
      if (!svgOpenMatch || svgCloseIdx < 0) continue;

      const attrs = svgOpenMatch[1] || '';
      const vbMatch = attrs.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
      const viewBox = vbMatch ? vbMatch[1].trim() : '0 0 128 128';
      const innerStart = svgOpenMatch.index + svgOpenMatch[0].length;
      const inner = text.slice(innerStart, svgCloseIdx).trim();
      if (!inner) continue;
      return { viewBox, inner };
    } catch {
      // 忽略单源拉取失败，尝试下一镜像
    }
  }
  return null;
}

/**
 * 纯 Node 回退渲染：绘制 1024x1024 深色琥珀描边圆角底 + 居中深琥珀蚂蚁剪影
 */
function renderFallbackAntPng() {
  const width = 1024;
  const height = 1024;
  const cx = width / 2;
  const cy = height / 2;
  const rgba = Buffer.alloc(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy) / 540;
      const glow = Math.max(0, 1 - dist);

      rgba[idx] = Math.min(255, Math.round(15 + glow * 22));
      rgba[idx + 1] = Math.min(255, Math.round(23 + glow * 16));
      rgba[idx + 2] = Math.min(255, Math.round(42 + glow * 6));
      rgba[idx + 3] = 255;

      const dBox = sdRoundedBox(dx, dy, 424, 424, 188);
      if (dBox < 1.5) {
        const aFill = Math.max(0, Math.min(1, 0.5 - dBox / 2)) * 0.15;
        blendPixel(rgba, width, height, x, y, 245, 158, 11, aFill);
      }
      const dBorder = Math.abs(dBox) - 10;
      if (dBorder < 1.5) {
        const aBorder = Math.max(0, Math.min(1, 0.5 - dBorder / 2)) * 0.42;
        blendPixel(rgba, width, height, x, y, 245, 158, 11, aBorder);
      }

      // 蚂蚁主体（头、胸、腹 + 触角与六足）
      const dHead = sdEllipseApprox(dx, dy + 150, 56, 52);
      const dThorax = sdEllipseApprox(dx, dy + 14, 62, 76);
      const dAbdomen = sdEllipseApprox(dx, dy - 166, 94, 112);

      const dAntL1 = sdSegment(dx, dy, -26, -192, -88, -268, 10);
      const dAntL2 = sdSegment(dx, dy, -88, -268, -138, -252, 8);
      const dAntR1 = sdSegment(dx, dy, 26, -192, 88, -268, 10);
      const dAntR2 = sdSegment(dx, dy, 88, -268, 138, -252, 8);

      const dLegL1a = sdSegment(dx, dy, -44, -46, -148, -116, 11);
      const dLegL1b = sdSegment(dx, dy, -148, -116, -218, -162, 9);
      const dLegR1a = sdSegment(dx, dy, 44, -46, 148, -116, 11);
      const dLegR1b = sdSegment(dx, dy, 148, -116, 218, -162, 9);

      const dLegL2a = sdSegment(dx, dy, -54, 10, -172, 6, 11);
      const dLegL2b = sdSegment(dx, dy, -172, 6, -242, 48, 9);
      const dLegR2a = sdSegment(dx, dy, 54, 10, 172, 6, 11);
      const dLegR2b = sdSegment(dx, dy, 172, 6, 242, 48, 9);

      const dLegL3a = sdSegment(dx, dy, -48, 66, -158, 136, 11);
      const dLegL3b = sdSegment(dx, dy, -158, 136, -224, 216, 9);
      const dLegR3a = sdSegment(dx, dy, 48, 66, 158, 136, 11);
      const dLegR3b = sdSegment(dx, dy, 158, 136, 224, 216, 9);

      const dAnt = Math.min(
        dHead,
        dThorax,
        dAbdomen,
        dAntL1,
        dAntL2,
        dAntR1,
        dAntR2,
        dLegL1a,
        dLegL1b,
        dLegR1a,
        dLegR1b,
        dLegL2a,
        dLegL2b,
        dLegR2a,
        dLegR2b,
        dLegL3a,
        dLegL3b,
        dLegR3a,
        dLegR3b
      );

      if (dAnt < 1.5) {
        const aAnt = Math.max(0, Math.min(1, 0.5 - dAnt / 2));
        blendPixel(rgba, width, height, x, y, 217, 119, 6, aAnt);
      }

      const dHighlight = Math.min(
        sdEllipseApprox(dx + 16, dy + 162, 16, 12),
        sdEllipseApprox(dx + 22, dy - 144, 26, 36)
      );
      if (dHighlight < 1.5) {
        const aHi = Math.max(0, Math.min(1, 0.5 - dHighlight / 2)) * 0.45;
        blendPixel(rgba, width, height, x, y, 253, 230, 138, aHi);
      }
    }
  }

  return encodeRgbaPng(width, height, rgba);
}

/**
 * 生成 1024x1024 高清深色琥珀描边圆角底 + 蚂蚁 Emoji PNG 图标
 */
async function generateAppIcon() {
  fs.mkdirSync(path.dirname(ICON_PATH), { recursive: true });

  const notoAnt = await fetchNotoAntSvgInner();
  const antLayer = notoAnt
    ? `<svg x="222" y="222" width="580" height="580" viewBox="${notoAnt.viewBox}" preserveAspectRatio="xMidYMid meet">\n${notoAnt.inner}\n  </svg>`
    : '<text x="512" y="548" text-anchor="middle" dominant-baseline="central" font-size="480" font-family="Noto Color Emoji, Apple Color Emoji, Segoe UI Emoji, sans-serif">🐜</text>';

  const svgContent = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">',
    '  <defs>',
    '    <radialGradient id="amberGlow" cx="50%" cy="46%" r="58%">',
    '      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.22" />',
    '      <stop offset="55%" stop-color="#f59e0b" stop-opacity="0.06" />',
    '      <stop offset="100%" stop-color="#0f172a" stop-opacity="0" />',
    '    </radialGradient>',
    '  </defs>',
    '  <rect width="1024" height="1024" fill="#0f172a" />',
    '  <rect width="1024" height="1024" fill="url(#amberGlow)" />',
    '  <rect x="88" y="88" width="848" height="848" rx="188" fill="rgba(245, 158, 11, 0.15)" stroke="rgba(245, 158, 11, 0.42)" stroke-width="20" />',
    `  ${antLayer}`,
    '</svg>',
    ''
  ].join('\n');

  fs.writeFileSync(ICON_SVG_PATH, svgContent, 'utf8');

  try {
    execFileSync('rsvg-convert', ['-w', '1024', '-h', '1024', '-o', ICON_PATH, ICON_SVG_PATH], {
      stdio: 'pipe'
    });
    console.log(
      `[prepare-tauri] 已通过 rsvg-convert 生成 1024x1024 蚂蚁图标 (${notoAnt ? 'Noto Vector SVG' : 'Emoji Font'}): ${path.relative(ROOT_DIR, ICON_PATH)}`
    );
  } catch {
    fs.writeFileSync(ICON_PATH, renderFallbackAntPng());
    console.log(
      `[prepare-tauri] 未检测到 rsvg-convert，已回退纯 Node 渲染 1024x1024 蚂蚁剪影图标: ${path.relative(ROOT_DIR, ICON_PATH)}`
    );
  }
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

function escapeKotlinString(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$');
}

function findFileRecursive(dirPath, targetFileName) {
  if (!fs.existsSync(dirPath)) return null;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isFile() && entry.name === targetFileName) {
      return fullPath;
    }
    if (entry.isDirectory()) {
      const hit = findFileRecursive(fullPath, targetFileName);
      if (hit) return hit;
    }
  }
  return null;
}

function buildMainActivityKotlin(packageLine) {
  return [
    packageLine,
    '',
    'import android.graphics.Color',
    'import android.graphics.drawable.ColorDrawable',
    'import android.os.Bundle',
    'import android.view.View',
    'import android.view.ViewGroup',
    'import android.webkit.WebView',
    'import androidx.core.view.ViewCompat',
    'import androidx.core.view.WindowCompat',
    'import androidx.core.view.WindowInsetsCompat',
    'import kotlin.math.ceil',
    '',
    'class MainActivity : TauriActivity() {',
    '    private var cachedTopDp: Int = 34',
    '    private var cachedBottomDp: Int = 0',
    '',
    '    override fun onCreate(savedInstanceState: Bundle?) {',
    '        super.onCreate(savedInstanceState)',
    '        WindowCompat.setDecorFitsSystemWindows(window, false)',
    '        @Suppress("DEPRECATION")',
    '        window.statusBarColor = Color.TRANSPARENT',
    '        @Suppress("DEPRECATION")',
    '        window.navigationBarColor = Color.parseColor("#020617")',
    '        window.setBackgroundDrawable(ColorDrawable(Color.parseColor("#020617")))',
    '',
    '        WindowCompat.getInsetsController(window, window.decorView).apply {',
    '            isAppearanceLightStatusBars = false',
    '            isAppearanceLightNavigationBars = false',
    '        }',
    '',
    '        ViewCompat.setOnApplyWindowInsetsListener(window.decorView) { _, insets ->',
    '            val topBars = insets.getInsets(',
    '                WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout()',
    '            )',
    '            val navBars = insets.getInsets(WindowInsetsCompat.Type.navigationBars())',
    '            val density = resources.displayMetrics.density.coerceAtLeast(1f)',
    '            cachedTopDp = ceil(topBars.top / density).toInt().coerceAtLeast(0)',
    '            cachedBottomDp = ceil(navBars.bottom / density).toInt().coerceAtLeast(0)',
    '            pushSafeAreaToWebView()',
    '            insets',
    '        }',
    '        ViewCompat.requestApplyInsets(window.decorView)',
    '        scheduleWebViewSafeAreaSync()',
    '    }',
    '',
    '    override fun onResume() {',
    '        super.onResume()',
    '        scheduleWebViewSafeAreaSync()',
    '    }',
    '',
    '    private fun scheduleWebViewSafeAreaSync() {',
    '        pushSafeAreaToWebView()',
    '        window.decorView.postDelayed({ pushSafeAreaToWebView() }, 250L)',
    '        window.decorView.postDelayed({ pushSafeAreaToWebView() }, 800L)',
    '        window.decorView.postDelayed({ pushSafeAreaToWebView() }, 1800L)',
    '    }',
    '',
    '    private fun pushSafeAreaToWebView() {',
    '        val webView = findWebView(window.decorView) ?: return',
    '        val js = "document.documentElement.style.setProperty(\'--app-safe-top\', \'${cachedTopDp}px\');" +',
    '            "document.documentElement.style.setProperty(\'--app-safe-bottom\', \'${cachedBottomDp}px\');" +',
    '            "document.documentElement.classList.add(\'has-mobile-status-bar\');"',
    '        webView.post {',
    '            webView.evaluateJavascript(js, null)',
    '        }',
    '    }',
    '',
    '    private fun findWebView(view: View?): WebView? {',
    '        if (view is WebView) return view',
    '        if (view is ViewGroup) {',
    '            for (i in 0 until view.childCount) {',
    '                val found = findWebView(view.getChildAt(i))',
    '                if (found != null) return found',
    '            }',
    '        }',
    '        return null',
    '    }',
    '}',
    ''
  ].join('\n');
}

/**
 * 幂等修补 Tauri Android 工程的网络安全配置、清单权限、应用名、图标底色、版本号与沉浸式状态栏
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
    for (const key of ['app_name', 'title_activity_main', 'main_activity_title']) {
      const re = new RegExp(`<string\\s+name=["']${key}["']>[\\s\\S]*?<\\/string>`);
      if (re.test(nextStrings)) {
        nextStrings = nextStrings.replace(re, `<string name="${key}">工蚁系统</string>`);
      } else if (key === 'app_name' && /<\/resources>/.test(nextStrings)) {
        nextStrings = nextStrings.replace(
          /<\/resources>/,
          '    <string name="app_name">工蚁系统</string>\n</resources>'
        );
      }
    }
    if (nextStrings !== rawStrings) {
      fs.writeFileSync(STRINGS_XML_PATH, nextStrings, 'utf8');
    }
    console.log(`[prepare-tauri] 已更新应用显示名为「工蚁系统」: ${path.relative(ROOT_DIR, STRINGS_XML_PATH)}`);
  }

  fs.mkdirSync(path.dirname(IC_LAUNCHER_BG_PATH), { recursive: true });
  if (fs.existsSync(IC_LAUNCHER_BG_PATH)) {
    const rawBg = fs.readFileSync(IC_LAUNCHER_BG_PATH, 'utf8');
    let nextBg = rawBg;
    if (/<color\s+name=["']ic_launcher_background["']>[\s\S]*?<\/color>/.test(nextBg)) {
      nextBg = nextBg.replace(
        /<color\s+name=["']ic_launcher_background["']>[\s\S]*?<\/color>/,
        '<color name="ic_launcher_background">#0F172A</color>'
      );
    } else if (/<\/resources>/.test(nextBg)) {
      nextBg = nextBg.replace(
        /<\/resources>/,
        '    <color name="ic_launcher_background">#0F172A</color>\n</resources>'
      );
    }
    if (nextBg !== rawBg) {
      fs.writeFileSync(IC_LAUNCHER_BG_PATH, nextBg, 'utf8');
    }
  } else {
    const bgXml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<resources>',
      '    <color name="ic_launcher_background">#0F172A</color>',
      '</resources>',
      ''
    ].join('\n');
    fs.writeFileSync(IC_LAUNCHER_BG_PATH, bgXml, 'utf8');
  }
  console.log(`[prepare-tauri] 已锁定自适应图标底色为 #0F172A: ${path.relative(ROOT_DIR, IC_LAUNCHER_BG_PATH)}`);

  if (fs.existsSync(ANDROID_APP_GRADLE_PATH)) {
    const appVersion = (process.env.APP_VERSION || '👽 迪迦版').trim() || '👽 迪迦版';
    const escapedVersion = escapeKotlinString(appVersion);
    const rawGradle = fs.readFileSync(ANDROID_APP_GRADLE_PATH, 'utf8');
    let nextGradle = rawGradle;
    if (/\bversionName\s*=\s*.*/.test(nextGradle)) {
      nextGradle = nextGradle.replace(/\bversionName\s*=\s*.*/, `versionName = "${escapedVersion}"`);
    } else if (/\bdefaultConfig\s*\{/.test(nextGradle)) {
      nextGradle = nextGradle.replace(/\bdefaultConfig\s*\{/, `defaultConfig {\n        versionName = "${escapedVersion}"`);
    }
    if (nextGradle !== rawGradle) {
      fs.writeFileSync(ANDROID_APP_GRADLE_PATH, nextGradle, 'utf8');
    }
    console.log(`[prepare-tauri] 已更新 Android versionName 为「${appVersion}」: ${path.relative(ROOT_DIR, ANDROID_APP_GRADLE_PATH)}`);
  }

  const mainActivityPath = findFileRecursive(ANDROID_JAVA_DIR, 'MainActivity.kt');
  if (mainActivityPath) {
    const rawKt = fs.readFileSync(mainActivityPath, 'utf8');
    const pkgMatch = rawKt.match(/^\s*package\s+[^\r\n]+/m);
    const pkgLine = pkgMatch ? pkgMatch[0].trim() : 'package com.workerant.swarm.tauri';
    const nextKt = buildMainActivityKotlin(pkgLine);
    if (nextKt !== rawKt) {
      fs.writeFileSync(mainActivityPath, nextKt, 'utf8');
    }
    console.log(`[prepare-tauri] 已注入透明状态栏与安全区同步逻辑: ${path.relative(ROOT_DIR, mainActivityPath)}`);
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const runIcons = args.has('--icons');
  const runPatchAndroid = args.has('--patch-android');

  try {
    if (runIcons && !runPatchAndroid) {
      await generateAppIcon();
    } else if (runPatchAndroid && !runIcons) {
      patchAndroidProject();
    } else {
      await generateAppIcon();
      if (fs.existsSync(MANIFEST_PATH)) {
        patchAndroidProject();
      }
    }
  } catch (err) {
    console.error(`[prepare-tauri] 执行失败: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

main().catch(err => {
  console.error(`[prepare-tauri] 未捕获异常: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});