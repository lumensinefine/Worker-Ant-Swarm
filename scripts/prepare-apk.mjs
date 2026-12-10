import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { build as viteBuild } from 'vite';

const ROOT_DIR = process.cwd();
const WEB_DIR = path.join(ROOT_DIR, 'www');
const ANDROID_DIR = path.join(ROOT_DIR, 'android');
const MANIFEST_PATH = path.join(ANDROID_DIR, 'app', 'src', 'main', 'AndroidManifest.xml');
const NETWORK_SECURITY_PATH = path.join(
  ANDROID_DIR,
  'app',
  'src',
  'main',
  'res',
  'xml',
  'network_security_config.xml'
);
const APP_BUILD_GRADLE_PATH = path.join(ANDROID_DIR, 'app', 'build.gradle');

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

/**
 * 定位仓库根目录下的入口 HTML 文件
 */
function resolveEntryHtml() {
  const defaultEntry = path.join(ROOT_DIR, 'index.html');
  if (fs.existsSync(defaultEntry) && fs.statSync(defaultEntry).isFile()) {
    return defaultEntry;
  }

  const rootEntries = fs.readdirSync(ROOT_DIR, { withFileTypes: true });
  const htmlFiles = rootEntries
    .filter(entry => entry.isFile() && /\.html?$/i.test(entry.name))
    .map(entry => {
      const fullPath = path.join(ROOT_DIR, entry.name);
      const stat = fs.statSync(fullPath);
      return { name: entry.name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => {
      const nameCmp = b.name.localeCompare(a.name, 'zh-CN', { numeric: true });
      if (nameCmp !== 0) return nameCmp;
      return b.mtimeMs - a.mtimeMs;
    });

  if (htmlFiles.length === 0) {
    throw new Error('未在仓库根目录找到 index.html 或任何 .html 入口文件，请确认入口 HTML 已放置于仓库根目录。');
  }

  return htmlFiles[0].fullPath;
}

/**
 * 递归复制目录内容（自动跳过 .bak 临时备份文件）
 */
function copyDirRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (/\.bak$/i.test(entry.name)) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * 递归扫描目录树，确保不含任何 .bak 临时备份文件
 */
function assertNoBakFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (/\.bak$/i.test(entry.name)) {
      throw new Error(`检测到未清理的临时备份文件：${path.relative(ROOT_DIR, fullPath)}，已中止打包。`);
    }
    if (entry.isDirectory()) {
      assertNoBakFiles(fullPath);
    }
  }
}

/**
 * 校验 www/index.html 中所有本地脚本引用是否已编译并完整落盘
 */
function verifyBundledLocalScripts(destHtmlPath) {
  if (!fs.existsSync(destHtmlPath) || !fs.statSync(destHtmlPath).isFile()) {
    throw new Error('Vite 构建完成后未生成 www/index.html，已中止打包。');
  }

  const htmlText = fs.readFileSync(destHtmlPath, 'utf8');
  const scriptSrcRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  const missingRequired = [];
  const uncompiledRefs = [];
  let checkedCount = 0;
  let bundledEntryCount = 0;

  let match;
  while ((match = scriptSrcRe.exec(htmlText)) !== null) {
    const rawSrc = String(match[1] || '').trim();
    if (!rawSrc || /^(?:https?:)?\/\//i.test(rawSrc)) {
      continue;
    }

    const withoutQuery = rawSrc.replace(/[?#].*$/, '');
    if (/(?:^|\/)src\//i.test(withoutQuery) || /\.tsx?$/i.test(withoutQuery)) {
      uncompiledRefs.push(rawSrc);
      continue;
    }

    const cleanRel = withoutQuery.replace(/^(?:\.\/|\/)+/, '');
    if (!cleanRel) continue;
    checkedCount++;

    const resolvedTarget = path.join(WEB_DIR, cleanRel);
    const exists = fs.existsSync(resolvedTarget) && fs.statSync(resolvedTarget).isFile();
    if (!exists) {
      if (cleanRel === 'worker-ant-catalog.js') {
        console.warn('[prepare:web] 警告：www/worker-ant-catalog.js 缺失，运行时将以无内置目录降级模式启动');
      } else {
        missingRequired.push(rawSrc);
      }
    } else if (cleanRel !== 'worker-ant-catalog.js') {
      bundledEntryCount++;
    }
  }

  if (uncompiledRefs.length > 0) {
    throw new Error(
      `www/index.html 仍包含未编译源码脚本引用（${uncompiledRefs.join(', ')}），已中止打包以防生成白屏 APK。`
    );
  }
  if (missingRequired.length > 0) {
    throw new Error(
      `www/index.html 引用的本地脚本缺失（${missingRequired.join(', ')}），已中止打包以防生成白屏 APK。`
    );
  }
  if (bundledEntryCount === 0) {
    throw new Error('www/index.html 未检测到任何已编译的业务入口脚本，已中止打包以防生成空壳白屏 APK。');
  }

  assertNoBakFiles(WEB_DIR);
  console.log(
    `[prepare:web] 本地脚本完整性校验通过（共核验 ${checkedCount} 项相对引用，含 ${bundledEntryCount} 项编译后业务脚本）`
  );
}

/**
 * 经 Vite 生产构建准备 Web 静态资源目录 www/
 */
async function prepareWeb() {
  const entryHtmlPath = resolveEntryHtml();
  console.log(`[prepare:web] 已定位入口文件: ${path.basename(entryHtmlPath)}，启动 Vite 生产构建 -> www/`);

  await viteBuild({ root: ROOT_DIR, logLevel: 'info' });

  const destHtmlPath = path.join(WEB_DIR, 'index.html');
  const srcCatalogPath = path.join(ROOT_DIR, 'worker-ant-catalog.js');
  const destCatalogPath = path.join(WEB_DIR, 'worker-ant-catalog.js');
  if (fs.existsSync(srcCatalogPath) && fs.statSync(srcCatalogPath).isFile()) {
    if (!fs.existsSync(destCatalogPath)) {
      fs.copyFileSync(srcCatalogPath, destCatalogPath);
      console.log('[prepare:web] 已补拷外置目录文件: worker-ant-catalog.js -> www/worker-ant-catalog.js');
    } else {
      console.log('[prepare:web] 已确认外置目录文件就绪: www/worker-ant-catalog.js');
    }
  } else {
    console.log('[prepare:web] 未检测到同级 worker-ant-catalog.js，将按降级模式打包');
  }

  for (const optionalDirName of ['assets', 'skills']) {
    const srcOptionalDir = path.join(ROOT_DIR, optionalDirName);
    if (fs.existsSync(srcOptionalDir) && fs.statSync(srcOptionalDir).isDirectory()) {
      const destOptionalDir = path.join(WEB_DIR, optionalDirName);
      copyDirRecursive(srcOptionalDir, destOptionalDir);
      console.log(`[prepare:web] 已合并复制静态目录: ${optionalDirName}/ -> www/${optionalDirName}/`);
    }
  }

  verifyBundledLocalScripts(destHtmlPath);
}

/**
 * 幂等注入权限与明文流量属性到 AndroidManifest.xml
 */
function patchAndroidManifest(manifestContent) {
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

  updated = updated.replace(/<application\b([^>]*)>/, (fullTag, attrs) => {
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
 * 幂等检查 android/app/build.gradle，确保 assembleDebug 无需手动签名即可构建
 */
function ensureDebugBuildGradle() {
  if (!fs.existsSync(APP_BUILD_GRADLE_PATH)) {
    throw new Error(`未找到 ${APP_BUILD_GRADLE_PATH}，请确认 Android 原生工程已正确生成。`);
  }

  let gradleText = fs.readFileSync(APP_BUILD_GRADLE_PATH, 'utf8');
  let changed = false;

  const customVersion = (process.env.APP_VERSION || '').trim();
  if (customVersion && /versionName\s+["'][^"']+["']/.test(gradleText)) {
    const nextGradle = gradleText.replace(/versionName\s+["'][^"']+["']/, `versionName "${customVersion}"`);
    if (nextGradle !== gradleText) {
      gradleText = nextGradle;
      changed = true;
    }
  }

  if (!/buildTypes\s*\{/.test(gradleText)) {
    gradleText = gradleText.replace(
      /android\s*\{/,
      'android {\n    buildTypes {\n        debug {\n            minifyEnabled false\n        }\n    }'
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(APP_BUILD_GRADLE_PATH, gradleText, 'utf8');
  }
  console.log('[configure:android] 已核验 android/app/build.gradle（assembleDebug 就绪）');
}

/**
 * 配置 Android 原生网络安全策略与清单权限
 */
function configureAndroid() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(
      '未找到 android/app/src/main/AndroidManifest.xml，请先执行 npx cap add android 生成原生工程。'
    );
  }

  fs.mkdirSync(path.dirname(NETWORK_SECURITY_PATH), { recursive: true });
  fs.writeFileSync(NETWORK_SECURITY_PATH, NETWORK_SECURITY_XML, 'utf8');
  console.log('[configure:android] 已写入 network_security_config.xml');

  const rawManifest = fs.readFileSync(MANIFEST_PATH, 'utf8');
  const patchedManifest = patchAndroidManifest(rawManifest);
  if (patchedManifest !== rawManifest) {
    fs.writeFileSync(MANIFEST_PATH, patchedManifest, 'utf8');
  }
  console.log('[configure:android] 已幂等更新 AndroidManifest.xml 权限与明文流量配置');

  ensureDebugBuildGradle();
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const webOnly = args.has('--web-only');
  const androidOnly = args.has('--android-only');

  try {
    if (webOnly && !androidOnly) {
      await prepareWeb();
    } else if (androidOnly && !webOnly) {
      configureAndroid();
    } else {
      await prepareWeb();
      configureAndroid();
    }
  } catch (err) {
    console.error(`[prepare-apk] 执行失败: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

main().catch(err => {
  console.error(`[prepare-apk] 未捕获异常: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
