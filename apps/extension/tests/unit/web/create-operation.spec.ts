import { expect, test } from '@playwright/test';
import {
  createMediaRequest,
  resetMarkCreateOperation,
  resetMarkUpdateOperation,
  resolveMarkUpdateOperation,
  resolveCreateOperation,
  resolveMarkCreateOperation,
} from '@umm/web/movies/create-operation';

test.describe('创建请求与幂等键', () => {
  test('表单 → 请求体：空 storeKey/海报不落字段；链接保留', () => {
    const request = createMediaRequest({
      kind: 'tv',
      title: '黑镜',
      platform: 'tmdb',
      providerId: 'tv/black-mirror',
      storeKey: ' ',
      posterUrl: '',
    });
    expect(request).toEqual({
      kind: 'tv',
      title: '黑镜',
      links: [{ platform: 'tmdb', providerId: 'tv/black-mirror' }],
    });
  });

  test('同请求体重试复用 operationId；表单变化生成新 id', () => {
    const request = createMediaRequest({
      kind: 'movie',
      title: '星际穿越',
      platform: 'tmdb',
      providerId: '157336',
      storeKey: '',
      posterUrl: '',
    });
    const ids = ['id-1', 'id-2'];
    const first = resolveCreateOperation(null, request, () => ids.shift() ?? 'fallback');
    expect(first.operationId).toBe('id-1');
    const retry = resolveCreateOperation(first.pending, request, () => ids.shift() ?? 'fallback');
    expect(retry.operationId).toBe('id-1');
    expect(retry.pending).toEqual(first.pending);

    const changed = createMediaRequest({
      kind: 'movie',
      title: '星际穿越（改）',
      platform: 'tmdb',
      providerId: '157336',
      storeKey: '',
      posterUrl: '',
    });
    const next = resolveCreateOperation(retry.pending, changed, () => ids.shift() ?? 'fallback');
    expect(next.operationId).toBe('id-2');
  });

  test('标注新建：同请求重试复用 operationId，reset 后换新 id', () => {
    resetMarkCreateOperation();
    const request = { name: '雨夜重看', color: '#3b82f6' };
    const first = resolveMarkCreateOperation(request);
    expect(resolveMarkCreateOperation(request)).toBe(first);
    const changed = resolveMarkCreateOperation({ name: '雨夜重看', color: '#ef4444' });
    expect(changed).not.toBe(first);
    resetMarkCreateOperation();
    expect(resolveMarkCreateOperation(request)).not.toBe(changed);
  });

  test('标注改名：同 id+同目标值复用 operationId，改值或 reset 后换新', () => {
    resetMarkUpdateOperation();
    const request = { id: 'mark-1', name: '新名', color: '#3b82f6' };
    const first = resolveMarkUpdateOperation(request);
    expect(resolveMarkUpdateOperation(request)).toBe(first);
    const renamed = resolveMarkUpdateOperation({ ...request, name: '另一个名' });
    expect(renamed).not.toBe(first);
    resetMarkUpdateOperation();
    expect(resolveMarkUpdateOperation(request)).not.toBe(renamed);
  });
});
