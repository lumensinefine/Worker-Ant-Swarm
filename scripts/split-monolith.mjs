#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const ALREADY_SPLIT_MARKER = '<script src="./js/config-i18n.js"></script>';

const SCRIPT_START_ANCHOR = [
  '  <script>',
  '    /* ============================================================================',
  '     * 第 1 层：国际化、领域模板与基础设施层（I18nManager / DIMENSION_SPECS / ApiBatchImporter / SwarmCheckpointStore）'
].join('\n');

const SCRIPT_END_ANCHOR = [
  '    checkAndOfferCheckpointRestore();',
  '  </script>',
  '</body>',
  '</html>'
].join('\n');

const MODULE_SPLIT_SPECS = [
  {
    file: 'js/stores-adapters.js',
    anchor: '    /** 批量与非标文本 API 节点导入解析器 */\n    class ApiBatchImporter {'
  },
  {
    file: 'js/analysis-patch.js',
    anchor:
      '    /* ============================================================================\n     * 第 2 层：巴别语协议、文档分析、沙箱体检与确定性补丁层（BabelProtocolEngine / FileOutlineAnalyzer / DecoherenceVerifier / PrecisionPatchApplier）'
  },
  {
    file: 'js/runtime-debate.js',
    anchor:
      '    /* ============================================================================\n     * 第 3 层：绩效进化、能力门控剧本、多节点调度与防截断接力传输层'
  },
  {
    file: 'js/orchestrator.js',
    anchor:
      '    /* ============================================================================\n     * 第 5 层：金字塔任务编排总控层（WorkerAntOrchestrator）'
  },
  {
    file: 'js/simulation.js',
    anchor:
      '    /* ============================================================================\n     * 第 6 层：仿真演练与交互控制层（SimulationFactory / UI Controller）'
  },
  {
    file: 'js/ui-main.js',
    anchor:
      '    /**\n     * ============================================================================\n     * 前端应用状态与界面交互控制'
  },
  {
    file: 'js/ui-hubs.js',
    anchor:
      '    // =========================================================================\n    // 内置《使用说明书与常见问题答疑》数据与交互渲染器'
  }
];

const FIRST_MODULE_FILE = 'js/config-i18n.js';

function parseArgs(argv) {
  let dryRun = false;
  let targetArg = null;
  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (!arg.startsWith('-') && !targetArg) {
      targetArg = arg;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return {
    dryRun,
    targetHtmlPath: path.resolve(process.cwd(), targetArg || 'index.html')
  };
}

function findUniqueIndex(haystack, needle, label) {
  const firstIdx = haystack.indexOf(needle);
  if (firstIdx === -1) {
    throw new Error(`未找到锚点 [${label}]`);
  }
  const secondIdx = haystack.indexOf(needle, firstIdx + 1);
  if (secondIdx !== -1) {
    throw new Error(`锚点 [${label}] 出现多次（位置 ${firstIdx} 与 ${secondIdx}），已中止以防误切`);
  }
  return firstIdx;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function countLines(text) {
  if (!text) return 0;
  return text.split('\n').length;
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function main() {
  const { dryRun, targetHtmlPath } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(targetHtmlPath)) {
    throw new Error(`目标文件不存在: ${targetHtmlPath}`);
  }

  const rawHtml = fs.readFileSync(targetHtmlPath, 'utf8');
  if (rawHtml.includes(ALREADY_SPLIT_MARKER)) {
    console.log(`[跳过] 目标文件已完成拆分（已检测到 ${ALREADY_SPLIT_MARKER}）：${targetHtmlPath}`);
    process.exit(0);
  }

  const eol = rawHtml.includes('\r\n') ? '\r\n' : '\n';
  const normalized = rawHtml.replace(/\r\n/g, '\n');

  const scriptTagStart = findUniqueIndex(normalized, SCRIPT_START_ANCHOR, 'SCRIPT_START_ANCHOR');
  const scriptOpenLine = '  <script>\n';
  if (!normalized.startsWith(scriptOpenLine, scriptTagStart)) {
    throw new Error('内联主脚本起始标签格式不匹配，期望以 "  <script>\\n" 开头');
  }
  const bodyStart = scriptTagStart + scriptOpenLine.length;

  const endAnchorIdx = findUniqueIndex(normalized, SCRIPT_END_ANCHOR, 'SCRIPT_END_ANCHOR');
  const endCodeLine = '    checkAndOfferCheckpointRestore();';
  const closeScriptPart = '\n  </script>';
  const bodyEnd = endAnchorIdx + endCodeLine.length;
  const scriptTagEnd = bodyEnd + closeScriptPart.length;

  if (bodyEnd <= bodyStart) {
    throw new Error(`脚本起止偏移异常：bodyStart=${bodyStart}, bodyEnd=${bodyEnd}`);
  }

  const scriptBody = normalized.slice(bodyStart, bodyEnd);

  const cutPoints = [];
  let prevOffset = 0;
  for (const spec of MODULE_SPLIT_SPECS) {
    const offset = findUniqueIndex(scriptBody, spec.anchor, spec.file);
    if (offset <= prevOffset) {
      throw new Error(`切点顺序异常：[${spec.file}] 偏移 ${offset} 未严格大于前一切点 ${prevOffset}`);
    }
    cutPoints.push({ file: spec.file, offset });
    prevOffset = offset;
  }

  const moduleEntries = [];
  const allFiles = [FIRST_MODULE_FILE, ...cutPoints.map(c => c.file)];
  const boundaries = [0, ...cutPoints.map(c => c.offset), scriptBody.length];

  for (let i = 0; i < allFiles.length; i++) {
    const content = scriptBody.slice(boundaries[i], boundaries[i + 1]);
    moduleEntries.push({
      relPath: allFiles[i],
      content,
      lines: countLines(content)
    });
  }

  const originalHash = sha256(scriptBody);
  const stitched = moduleEntries.map(m => m.content).join('');
  const stitchedHash = sha256(stitched);
  if (originalHash !== stitchedHash) {
    throw new Error(`字节级闭环校验失败：original=${originalHash}, stitched=${stitchedHash}`);
  }

  const scriptTagsBlock = allFiles.map(rel => `  <script src="./${rel}"></script>`).join('\n');
  const nextHtmlNormalized =
    normalized.slice(0, scriptTagStart) + scriptTagsBlock + normalized.slice(scriptTagEnd);
  const nextHtml = eol === '\r\n' ? nextHtmlNormalized.replace(/\n/g, '\r\n') : nextHtmlNormalized;

  const baseDir = path.dirname(targetHtmlPath);
  const jsDir = path.join(baseDir, 'js');
  const backupPath = `${targetHtmlPath}.monolith.bak`;

  console.log(`目标入口：${targetHtmlPath}`);
  console.log(`换行风格：${eol === '\r\n' ? 'CRLF (\\r\\n)' : 'LF (\\n)'}`);
  console.log(`SHA-256 闭环校验通过：${originalHash}`);

  if (dryRun) {
    console.log('\n[DRY-RUN] 仅执行锚点与无损校验，未写入任何文件：');
    console.log('文件名'.padEnd(26) + '行数'.padStart(8) + '体积'.padStart(12));
    console.log('-'.repeat(46));
    for (const entry of moduleEntries) {
      const byteLen = Buffer.byteLength(
        eol === '\r\n' ? entry.content.replace(/\n/g, '\r\n') : entry.content,
        'utf8'
      );
      console.log(
        entry.relPath.padEnd(26) +
          String(entry.lines).padStart(8) +
          formatKb(byteLen).padStart(12)
      );
    }
    console.log(
      'index.html (瘦身后)'.padEnd(24) +
        String(countLines(nextHtmlNormalized)).padStart(8) +
        formatKb(Buffer.byteLength(nextHtml, 'utf8')).padStart(12)
    );
    return;
  }

  if (!fs.existsSync(backupPath)) {
    fs.copyFileSync(targetHtmlPath, backupPath);
    console.log(`[备份] 已备份原单文件至：${backupPath}（验收通过后请手动删除，勿提交至仓库）`);
  }

  fs.mkdirSync(jsDir, { recursive: true });

  let hasSyntaxError = false;
  const reportRows = [];

  for (const entry of moduleEntries) {
    const outPath = path.join(baseDir, entry.relPath);
    const outContent = eol === '\r\n' ? entry.content.replace(/\n/g, '\r\n') : entry.content;
    fs.writeFileSync(outPath, outContent, 'utf8');

    const checkRes = spawnSync(process.execPath, ['--check', outPath], { encoding: 'utf8' });
    const syntaxOk = checkRes.status === 0;
    if (!syntaxOk) {
      hasSyntaxError = true;
    }

    reportRows.push({
      file: entry.relPath,
      lines: entry.lines,
      size: formatKb(Buffer.byteLength(outContent, 'utf8')),
      status: syntaxOk ? 'PASS' : 'FAIL',
      stderr: (checkRes.stderr || '').trim()
    });
  }

  fs.writeFileSync(targetHtmlPath, nextHtml, 'utf8');

  console.log('\n拆分与语法体检结果：');
  console.log('文件名'.padEnd(26) + '行数'.padStart(8) + '体积'.padStart(12) + '  语法校验');
  console.log('-'.repeat(58));
  for (const row of reportRows) {
    console.log(
      row.file.padEnd(26) +
        String(row.lines).padStart(8) +
        row.size.padStart(12) +
        `  ${row.status}`
    );
    if (row.status !== 'PASS' && row.stderr) {
      console.error(`  -> ${row.stderr}`);
    }
  }
  console.log(
    'index.html (瘦身后)'.padEnd(24) +
      String(countLines(nextHtmlNormalized)).padStart(8) +
      formatKb(Buffer.byteLength(nextHtml, 'utf8')).padStart(12) +
      '  HTML'
  );

  if (hasSyntaxError) {
    console.error('\n[失败] 检测到至少一个拆出的 JS 文件未通过 node --check 语法校验，请检查上方输出。');
    process.exit(1);
  }

  console.log('\n[完成] 单文件已 100% 字节无损拆分为 8 个经典脚本并全部通过语法体检。');
}

try {
  main();
} catch (err) {
  console.error(`[错误] ${err?.message || err}`);
  process.exit(1);
}