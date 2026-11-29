/**
 * 架构守卫双向验证的共享夹具（umpp W1 · ADR-026 D6）。
 *
 * 从 `architecture-guard.spec.ts`（层规则 A–G）与
 * `architecture-guard-packages.spec.ts`（实包 D2 夹具）共用——夹具树与
 * runGuard 只有一份事实来源。2026-10-16 拆分的由起：实包夹具每新增一个
 * workspace 包（application / 未来的 ui…）就涨一轮，单 spec 触达 600 行
 * 尺寸门禁（size:check），按「层规则 / 实包边界」两个关注点拆分。
 *
 * 夹具写入 os.tmpdir()，不污染仓库；通过 ARCH_* 环境变量把守卫指向夹具根。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 从本文件位置上溯到 apps/extension（守卫脚本根），避免依赖 process.cwd()
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const GUARD = path.join(REPO, 'scripts', 'check-architecture.cjs');

export function writeTree(base: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(base, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
}

export function runGuard(
  srcDir: string,
  args: string[] = [],
  domainDir?: string,
  contractsDir?: string,
  databaseDir?: string,
  serverDir?: string,
  webDir?: string,
  mcpDir?: string,
  platformAdaptersDir?: string,
  applicationDir?: string,
): { status: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [GUARD, ...args], {
      cwd: REPO,
      env: {
        ...process.env,
        ARCH_SRC: srcDir,
        ...(domainDir === undefined ? {} : { ARCH_DOMAIN_SRC: domainDir }),
        ...(contractsDir === undefined ? {} : { ARCH_CONTRACTS_SRC: contractsDir }),
        ...(databaseDir === undefined ? {} : { ARCH_DATABASE_SRC: databaseDir }),
        ...(serverDir === undefined ? {} : { ARCH_SERVER_SRC: serverDir }),
        ...(webDir === undefined ? {} : { ARCH_WEB_SRC: webDir }),
        ...(mcpDir === undefined ? {} : { ARCH_MCP_SRC: mcpDir }),
        ...(platformAdaptersDir === undefined
          ? {}
          : { ARCH_PLATFORM_ADAPTERS_SRC: platformAdaptersDir }),
        ...(applicationDir === undefined ? {} : { ARCH_APPLICATION_SRC: applicationDir }),
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, out: String(out) };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    // 注意：脚本缺失（ENOENT）与真实违规都表现为非零退出，此处不区分；
    // 因此调用方必须同时断言输出内容，不能只看 status。
    return {
      status: typeof err.status === 'number' ? err.status : -1,
      out: `${err.stdout ?? ''}${err.stderr ?? ''}`,
    };
  }
}

/** 合法夹具：依赖方向全部向下（app→feature→store→scenario→provider→engine→libraries）。 */
export const LEGAL_TREE: Record<string, string> = {
  'libraries/utils/pure.ts': 'export const pure = 1\n',
  'domain/entity.ts': "import { pure } from '@/libraries/utils/pure'\nexport const entity = pure\n",
  'engine/database/models.ts':
    "import { pure } from '@/libraries/utils/pure'\nexport const db = pure\n",
  'provider/webdav/api.ts':
    "import { db } from '@/engine/database/models'\nexport const api = db\n",
  // 内容脚本必须经「数据库门面」bare 导入，不得走 models/api 深路径
  'scenario/page.ts':
    "import { Store } from '@/engine/database'\nimport { api } from '@/provider/webdav/api'\nexport const page = Store + api\n",
  'store/app.ts': "import { page } from '@/scenario/page'\nexport const app = page\n",
  'feature/Button.vue':
    '<script setup lang="ts">\nimport { pure } from \'@/libraries/utils/pure\'\n</script>\n\n<template><button>{{ pure }}</button></template>\n',
  'entrypoints/content/handlers/ok.ts':
    "import { Store } from '@/engine/database'\nexport const s = Store\n",
  'entrypoints/background.ts':
    "import { api } from '@/provider/webdav/api'\nexport const bg = api\n",
};

/** 违规夹具：在合法树基础上逐个注入已知违规形态。 */
export const VIOLATING_TREE: Record<string, string> = {
  ...LEGAL_TREE,
  // C 类：纯层（libraries）依赖业务层（engine）
  'libraries/utils/bad-lib.ts':
    "import { db } from '@/engine/database/models'\nexport const bad = db\n",
  // D 类：domain 依赖业务层（store）
  'domain/bad-domain.ts': "import { app } from '@/store/app'\nexport const bad = app\n",
  // B 类：向上依赖（engine → app）—— 三种曾被漏检的导入写法
  'engine/database/bad-up.ts':
    "import { bg } from '@/entrypoints/background'\nexport const bad = bg\n",
  'engine/database/bad-import-equals.ts':
    "import bg = require('@/entrypoints/background')\nexport const bad = bg\n",
  'engine/database/bad-template.ts':
    'export async function load() {\n  return import(`@/entrypoints/background`)\n}\n',
  // E1 类：内容脚本直连 IndexedDB
  'scenario/bad-raw.ts': "export function boom() {\n  return indexedDB.open('probe')\n}\n",
  // E2 类：内容脚本深路径绕过 database 门面 —— 含 require 写法
  'entrypoints/content/handlers/bad-facade.ts':
    "import { db } from '@/engine/database/models'\nexport const bad = db\n",
  'entrypoints/content/handlers/bad-facade-require.ts':
    "const db = require('@/engine/database/models')\nexport const bad = db\n",
};

/**
 * 规则 F 夹具：同一文件内两处 `unpackageDataset` 调用，只有一处带版本校验。
 * 回归 2026-09-25 重审实测的 MUT-ONE 漏检——文件级共存断言无法发现
 * 「删除单个调用点的校验」这种退化，故断言粒度必须落在调用点。
 */
export const PARTIAL_VALIDATION_TREE: Record<string, string> = {
  ...LEGAL_TREE,
  'libraries/utils/zip-utils.ts': [
    'export async function unpackageDataset(blob) {',
    '  return { data: {}, meta: blob }',
    '}',
  ].join('\n'),
  'provider/webdav/loader.ts': [
    "import { unpackageDataset } from '@/libraries/utils/zip-utils'",
    "import { validateDatasetVersion } from '@/engine/migration/models'",
    'export async function a(blob) {',
    '  const { data, meta } = await unpackageDataset(blob)',
    '  validateDatasetVersion(meta.dataVersion)',
    '  return data',
    '}',
    'export async function b(blob) {',
    '  const { data } = await unpackageDataset(blob)',
    '  return data',
    '}',
  ].join('\n'),
};

/**
 * domain 实包夹具（W2 · packages/domain/src）：合法 = 纯包内相对导入。
 */
export const DOMAIN_PKG_LEGAL: Record<string, string> = {
  'record/status.ts': 'export const status = 1\n',
  'record/store-record.ts': "import { status } from './status'\nexport const rec = status\n",
  'identity/identity.ts': "import { rec } from '../record/store-record'\nexport const idn = rec\n",
};

/**
 * 违规夹具：①引用 '@/' src 别名（packages 反向依赖 app 源码）；
 * ②相对导入越出包根。
 */
export const DOMAIN_PKG_VIOLATING: Record<string, string> = {
  ...DOMAIN_PKG_LEGAL,
  'record/bad-src-alias.ts':
    "import { db } from '@/engine/database/models'\nexport const bad = db\n",
  'record/bad-escape.ts':
    "import { pure } from '../../../src/libraries/utils/pure'\nexport const bad = pure\n",
};

/**
 * contracts 实包夹具（W4 · packages/contracts/src）：跨包白名单（→@umm/domain）
 * + 包内相对导入。
 */
export const CONTRACTS_PKG_LEGAL: Record<string, string> = {
  'wire.ts':
    "import type { Provider } from './platform'\n" +
    "import type { MediaTypeId } from '@umm/domain/platform/media-type'\n" +
    'export type W = { p: Provider; t: MediaTypeId }\n',
  'platform.ts':
    "import { Platform } from '@umm/domain/platform/platform'\n" +
    'export type Provider = (typeof Platform.KNOWN)[number]\n',
};

/** 违规：①'@/' src 别名；②相对导入越出包根。 */
export const CONTRACTS_PKG_VIOLATING: Record<string, string> = {
  ...CONTRACTS_PKG_LEGAL,
  'bad-src-alias.ts': "import type { AppSettings } from '@/types'\nexport type X = AppSettings\n",
  'bad-escape.ts':
    "import { pure } from '../../../src/libraries/utils/pure'\nexport const bad = pure\n",
};

/**
 * application 实包夹具（ADR-031 D6，2026-10-16）：合法 = 白名单跨包
 * （→@umm/domain / @umm/database）+ 包内相对导入。
 */
export const APPLICATION_PKG_LEGAL: Record<string, string> = {
  'media-ops.ts':
    "import { MediaEntity } from '@umm/domain/media/media-entity'\n" +
    "import { mergeMediaEntity } from '@umm/domain/media/media-merge'\n" +
    "import { SqliteMediaRepository } from '@umm/database/media-repository'\n" +
    'export const svc = (repo: SqliteMediaRepository) => new MediaEntity({ id: repo })\n',
};

/** 违规：①引 contracts（白名单外——线形校验归 HTTP 边界）；②'@/' src 别名。 */
export const APPLICATION_PKG_VIOLATING: Record<string, string> = {
  ...APPLICATION_PKG_LEGAL,
  'bad-contracts.ts':
    "import { mediaCreateRequestSchema } from '@umm/contracts/api-media'\nexport const s = mediaCreateRequestSchema\n",
  'bad-src-alias.ts': "import type { StoreRecord } from '@/types'\nexport type X = StoreRecord\n",
};
