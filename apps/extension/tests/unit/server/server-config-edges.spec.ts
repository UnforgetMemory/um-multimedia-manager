import { test, expect } from '@playwright/test';
import { DEFAULT_SERVER_CONFIG, loadConfig } from '@umm/server/config';

/**
 * 服务配置的边界与非法值处理。
 *
 * 发现路径：探针枚举 env 组合时发现三处**静默接受空串**：
 * ```
 * HOST 空串     -> OK host=""            （node 把空 host 当通配 → 绑所有接口！）
 * DB 空串       -> OK db=""              （SQLite 打开无名临时库，写完即丢）
 * WEB_DIR 空串  -> OK webDir=""          （静态托管失效）
 * PORT 空串     -> OK port=0             （Number('') === 0 → 随机端口）
 * ```
 * 「env 存在但为空」是典型部署事故（如 `VAR=${OPTIONAL}` 展开成空）。对一个**无鉴权**
 * 的本地服务，`HOST=""` 尤其危险：Socket 绑到 0.0.0.0 会让同网段任何人都能读写库。
 */
test.describe('配置：字符串型 env 空串必须显式失败', () => {
  for (const [name, key] of [
    ['UMM_SERVER_HOST', 'host'],
    ['UMM_SERVER_DB', 'dbPath'],
    ['UMM_SERVER_WEB_DIR', 'webDir'],
  ] as const) {
    test(`${name} 为空串 → 抛 RangeError（不静默降级）`, () => {
      expect(() => loadConfig({ [name]: '' })).toThrow(RangeError);
      expect(() => loadConfig({ [name]: '' })).toThrow(new RegExp(name));
      expect(() => loadConfig({ [name]: '   ' }), '纯空白同样算空').toThrow(RangeError);

      // 对照：不设该变量 → 用默认值（说明「空串」与「未设」被区分开）
      const config = loadConfig({});
      expect(config[key]).toBe(DEFAULT_SERVER_CONFIG[key]);
    });
  }

  test('UMM_SERVER_HOST 非空值时原样采用（并 trim 两端空白）', () => {
    expect(loadConfig({ UMM_SERVER_HOST: '127.0.0.1' }).host).toBe('127.0.0.1');
    expect(loadConfig({ UMM_SERVER_HOST: ' 127.0.0.1 ' }).host, 'trim 后采用').toBe('127.0.0.1');
  });
});

test.describe('配置：端口', () => {
  test('空串 → 抛错（否则 Number("") === 0 → 随机端口）', () => {
    expect(() => loadConfig({ UMM_SERVER_PORT: '' })).toThrow(RangeError);
    expect(() => loadConfig({ UMM_SERVER_PORT: '  ' })).toThrow(RangeError);
  });

  test('合法边界：0（随机）与 65535 都接受', () => {
    expect(loadConfig({ UMM_SERVER_PORT: '0' }).port).toBe(0);
    expect(loadConfig({ UMM_SERVER_PORT: '65535' }).port).toBe(65535);
  });

  test('非整数/越界/非数字 → 抛错', () => {
    for (const raw of ['-1', '65536', '3.5', 'abc', '8080abc']) {
      expect(() => loadConfig({ UMM_SERVER_PORT: raw }), raw).toThrow(RangeError);
    }
  });
});

test.describe('配置：数值型 env 边界', () => {
  test('各字段的区间边界（上下界外一律抛错）', () => {
    const cases: Array<[string, string, string]> = [
      ['UMM_SERVER_MEDIA_BODY_MAX_BYTES', '65535', '低于下界'],
      ['UMM_SERVER_MEDIA_BODY_MAX_BYTES', String(64 * 1024 * 1024 + 1), '高于上界'],
      ['UMM_SERVER_MARK_BODY_MAX_BYTES', '1023', '低于下界'],
      ['UMM_SERVER_MARK_BODY_MAX_BYTES', String(4 * 1024 * 1024 + 1), '高于上界'],
      ['UMM_SERVER_OPERATION_RETENTION_DAYS', '0', '低于下界'],
      ['UMM_SERVER_OPERATION_RETENTION_DAYS', '3651', '高于上界'],
      ['UMM_SERVER_BACKUP_KEEP', '0', '低于下界'],
      ['UMM_SERVER_BACKUP_KEEP', '101', '高于上界'],
      ['UMM_SERVER_SLOW_REQUEST_MS', '0', '低于下界'],
      ['UMM_SERVER_SLOW_REQUEST_MS', '600001', '高于上界'],
    ];
    for (const [name, raw, label] of cases) {
      expect(() => loadConfig({ [name]: raw }), `${name}=${raw} (${label})`).toThrow(RangeError);
    }
  });

  test('上下界本身合法', () => {
    expect(
      loadConfig({ UMM_SERVER_MEDIA_BODY_MAX_BYTES: String(64 * 1024) }).mediaBodyMaxBytes,
    ).toBe(64 * 1024);
    expect(
      loadConfig({ UMM_SERVER_MEDIA_BODY_MAX_BYTES: String(64 * 1024 * 1024) }).mediaBodyMaxBytes,
    ).toBe(64 * 1024 * 1024);
    expect(loadConfig({ UMM_SERVER_OPERATION_RETENTION_DAYS: '3650' }).operationRetentionDays).toBe(
      3650,
    );
    expect(loadConfig({ UMM_SERVER_BACKUP_KEEP: '1' }).backupKeepCount).toBe(1);
    expect(loadConfig({ UMM_SERVER_SLOW_REQUEST_MS: '600000' }).slowRequestMs).toBe(600000);
  });

  test('十六进制/科学计数被 Number() 接受（记录当前语义，非缺陷）', () => {
    // 这些是 JS Number 的既有行为：0x10 === 16、1e3 === 1000。
    // 不收紧为「纯十进制」是为了不破坏可能的既有部署脚本；此处仅钉住语义。
    expect(loadConfig({ UMM_SERVER_OPERATION_RETENTION_DAYS: '0x10' }).operationRetentionDays).toBe(
      16,
    );
  });

  test('UMM_SERVER_RATE_LIMIT_MAX：未设=关闭；0 与上限合法；非整数/越界抛错', () => {
    expect(loadConfig({}).rateLimitMax).toBe(0);
    expect(loadConfig({ UMM_SERVER_RATE_LIMIT_MAX: '0' }).rateLimitMax).toBe(0);
    expect(loadConfig({ UMM_SERVER_RATE_LIMIT_MAX: '100000' }).rateLimitMax).toBe(100_000);
    for (const raw of ['-1', '100001', '1.5', 'abc', '']) {
      expect(() => loadConfig({ UMM_SERVER_RATE_LIMIT_MAX: raw }), raw).toThrow(RangeError);
    }
  });

  test('UMM_SERVER_SERVICE_TOKEN：未设=空串（治理关闭）；空串显式失败；值 trim 后采用', () => {
    expect(loadConfig({}).serviceToken).toBe('');
    expect(() => loadConfig({ UMM_SERVER_SERVICE_TOKEN: '' })).toThrow(RangeError);
    expect(() => loadConfig({ UMM_SERVER_SERVICE_TOKEN: '   ' })).toThrow(RangeError);
    expect(loadConfig({ UMM_SERVER_SERVICE_TOKEN: ' s3cret ' }).serviceToken).toBe('s3cret');
  });
});

test.describe('配置：访问日志模式', () => {
  test('非法值与大小写变体都抛错（不静默回退）', () => {
    expect(() => loadConfig({ UMM_SERVER_ACCESS_LOG: 'loud' })).toThrow(RangeError);
    expect(() => loadConfig({ UMM_SERVER_ACCESS_LOG: 'ALL' }), '大小写敏感').toThrow(RangeError);
    expect(() => loadConfig({ UMM_SERVER_ACCESS_LOG: '' })).toThrow(RangeError);
  });

  test('三个合法值', () => {
    for (const mode of ['off', 'errors', 'all'] as const) {
      expect(loadConfig({ UMM_SERVER_ACCESS_LOG: mode }).accessLog).toBe(mode);
    }
  });
});
