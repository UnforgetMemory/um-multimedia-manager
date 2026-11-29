import { test, expect } from '@playwright/test';
import { patchMark, postMark, shutdown, start } from '../../helpers/server-api-fixtures';

/**
 * 标注改名的幂等重放（PATCH /api/marks/{id} 带 operationId）：
 * 响应丢失后客户端用同一 operationId 重试，不得把改名再执行一次、也不得报错。
 */
test('PATCH /api/marks/{id}：同 operationId 重放不再改名，返回当前定义', async () => {
  const { app, base } = await start();
  try {
    const created = await postMark(base, { name: '旧名', color: '#3b82f6' });
    expect(created.status).toBe(201);
    const mark = (await created.json()) as { mark: { id: string; name: string } };
    const id = mark.mark.id;

    const patch = (body: unknown) => patchMark(base, id, body);

    const operationId = 'op-mark-update-1';
    const first = await patch({ name: '新名', operationId });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { mark: { name: string } }).mark.name).toBe('新名');

    // 中途被别人改回旧名，然后重放同 operationId：应返回当前值、不重新改名
    await patch({ name: '旧名' });
    const replay = await patch({ name: '新名', operationId });
    expect(replay.status).toBe(200);
    expect(
      ((await replay.json()) as { mark: { name: string } }).mark.name,
      '重放不改动当前值',
    ).toBe('旧名');

    // 无 operationId 的正常改名仍生效
    const normal = await patch({ name: '再改一次' });
    expect(normal.status).toBe(200);
    expect(((await normal.json()) as { mark: { name: string } }).mark.name).toBe('再改一次');

    // 同一 operationId 指向不存在的 id：按不存在处理
    const ghost = await fetch(`${base}/api/marks/ghost-mark`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '幽灵', operationId }),
    });
    expect(ghost.status).toBe(404);

    const marks = (await (await fetch(`${base}/api/marks`)).json()) as {
      marks: Array<{ name: string }>;
    };
    expect(marks.marks.map((item) => item.name)).toEqual(['再改一次']);
  } finally {
    shutdown(app);
  }
});
