import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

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
    throw new Error('未在仓库根目录找到 index.html 或任何 .html 入口文件，请确认单文件 HTML 已放置于仓库根目录。');
  }

  return htmlFiles[0].fullPath;
}

/**
 * 递归复制目录内容
 */
function copyDirRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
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
 * 准备 Web 静态资源目录 www/
 */
function prepareWeb() {
  const entryHtmlPath = resolveEntryHtml();
  fs.rmSync(WEB_DIR, { recursive: true, force: true });
  fs.mkdirSync(WEB_DIR, { recursive: true });

  const destHtmlPath = path.join(WEB_DIR, 'index.html');
  fs.copyFileSync(entryHtmlPath, destHtmlPath);
  console.log(`[prepare:web] 已复制入口文件: ${path.basename(entryHtmlPath)} -> www/index.html`);

  for (const optionalDirName of ['assets', 'skills']) {
    const srcOptionalDir = path.join(ROOT_DIR, optionalDirName);
    if (fs.existsSync(srcOptionalDir) && fs.statSync(srcOptionalDir).isDirectory()) {
      const destOptionalDir = path.join(WEB_DIR, optionalDirName);
      copyDirRecursive(srcOptionalDir, destOptionalDir);
      console.log(`[prepare:web] 已递归复制静态目录: ${optionalDirName}/ -> www/${optionalDirName}/`);
    }
  }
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

function main() {
  const args = new Set(process.argv.slice(2));
  const webOnly = args.has('--web-only');
  const androidOnly = args.has('--android-only');

  try {
    if (webOnly && !androidOnly) {
      prepareWeb();
    } else if (androidOnly && !webOnly) {
      configureAndroid();
    } else {
      prepareWeb();
      configureAndroid();
    }
  } catch (err) {
    console.error(`[prepare-apk] 执行失败: ${err.message}`);
    process.exit(1);
  }
}

main();