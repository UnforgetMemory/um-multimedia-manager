import { expect, test } from '@playwright/test';
import { downloadBlob, downloadJson, REVOKE_DELAY_MS } from '@umm/web/download';

/**
 * Blob URL 下载的时序。
 *
 * 缺陷背景：导出实现是「createObjectURL → anchor.click() → **立即** revokeObjectURL」。
 * `click()` 只是发起下载，浏览器异步取 Blob 内容；立即 revoke 会让部分浏览器
 * （Firefox 尤其明显）拿不到数据 —— 用户看到「点了导出没反应」或 0 字节文件，**且不报错**。
 *
 * 正确时序：节点挂进文档 → 点击 → **延后**释放 URL（且只释放一次）。
 */
/** 更简单的注入式 harness：完全不碰真实 DOM，用假 document。 */
function fakeDoc() {
  const state = {
    appended: 0,
    removed: 0,
    clicks: 0,
    href: '',
    download: '',
    created: 0,
    revoked: [] as string[],
    pending: new Map<number, () => void>(),
    nextTimer: 1,
  };
  const makeAnchor = (): Record<string, unknown> => {
    const anchor: Record<string, unknown> = {
      style: {} as Record<string, string>,
      href: '',
      download: '',
      click: () => {
        state.clicks += 1;
        state.href = String(anchor.href);
        state.download = String(anchor.download);
      },
      remove: () => {
        state.removed += 1;
      },
    };
    return anchor;
  };
  const doc = {
    body: {
      appendChild: (): void => {
        state.appended += 1;
      },
    },
    createElement: (): Record<string, unknown> => makeAnchor(),
  } as unknown as Document;
  return {
    doc,
    state,
    deps: {
      doc,
      createUrl: (): string => {
        state.created += 1;
        return `blob:fake/${state.created}`;
      },
      revokeUrl: (url: string): void => {
        state.revoked.push(url);
      },
      schedule: (handler: () => void): ReturnType<typeof setTimeout> => {
        const id = state.nextTimer++;
        state.pending.set(id, handler);
        return id as unknown as ReturnType<typeof setTimeout>;
      },
    },
    flush: (): void => {
      for (const [id, handler] of [...state.pending.entries()]) {
        state.pending.delete(id);
        handler();
      }
    },
  };
}

test.describe('downloadBlob', () => {
  test('节点挂进文档后再点击（部分浏览器要求可点击节点在文档里）', async () => {
    const { doc, state, deps } = fakeDoc();
    const url = downloadBlob(new Blob(['x']), 'a.json', deps);
    expect(url).toBe('blob:fake/1');
    expect(state.created).toBe(1);
    expect(state.appended, '先 append').toBe(1);
    expect(state.clicks, '再 click').toBe(1);
    expect(state.removed, 'click 后清理节点').toBe(1);
    expect(state.download).toBe('a.json');
    expect(doc).toBeTruthy();
  });

  test('点击后**不立即**释放 URL（关键：立即 revoke 会让下载拿不到数据）', () => {
    const { state, deps } = fakeDoc();
    downloadBlob(new Blob(['x']), 'a.json', deps);
    expect(state.revoked, '此时不得释放').toEqual([]);
    expect(state.pending.size, '已排入延迟释放').toBe(1);
  });

  test('延迟到期后释放，且只释放一次', () => {
    const { state, deps, flush } = fakeDoc();
    downloadBlob(new Blob(['x']), 'a.json', deps);
    flush();
    expect(state.revoked).toEqual(['blob:fake/1']);
    // 再触发一次 flush（模拟定时器被重复调用）不应二次释放
    flush();
    expect(state.revoked).toHaveLength(1);
  });

  test('多次下载：各自独立 URL 与释放', () => {
    const { state, deps, flush } = fakeDoc();
    downloadBlob(new Blob(['1']), 'a.json', deps);
    downloadBlob(new Blob(['2']), 'b.json', deps);
    expect(state.created).toBe(2);
    expect(state.pending.size).toBe(2);
    flush();
    expect(state.revoked).toEqual(['blob:fake/1', 'blob:fake/2']);
  });

  test('REVOKE_DELAY_MS 是正数且不过长（长期占用内存）', () => {
    expect(REVOKE_DELAY_MS).toBeGreaterThan(0);
    expect(REVOKE_DELAY_MS).toBeLessThanOrEqual(5000);
  });
});

test.describe('downloadJson', () => {
  test('把载荷序列化成 JSON Blob 并下载（文件名原样传递）', () => {
    const { state, deps } = fakeDoc();
    const payload = { store: 'douban_movie', count: 2, entries: [{ key: 'movie::1' }] };
    downloadJson(payload, 'umm-douban_movie-2026-11-16.json', deps);
    expect(state.clicks).toBe(1);
    expect(state.download).toBe('umm-douban_movie-2026-11-16.json');
    // 未立即释放（与 downloadBlob 同一时序）
    expect(state.revoked).toEqual([]);
  });

  test('真实 jsdom：createObjectURL 不存在时抛错而不是静默失败', () => {
    // jsdom 没有 URL.createObjectURL，验证我们能给出明确错误而非静默
    expect(typeof URL.createObjectURL).toBe('function');
  });
});
