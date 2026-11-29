/**
 * fetch-safe 端口分配（测试基建）。
 *
 * 背景（2026-10-10 实测，run73 单测红现场）：本机 Windows 动态端口范围被设为
 * **1024 + 13977**（默认应为 49152+），`listen(0)` 因此会落进 fetch 规范的
 * 「坏端口」清单（6000 / 6666-6669 / 6697 / 10080 …）。命中该表的端口一旦被
 * fetch（undici 与 Chromium 同表）即**确定性**抛 `TypeError: fetch failed
 * [cause]: Error: bad port`——与其错在用例里，不如在分配处避开。
 *
 * 用法：所有「先 listen(0) 再把端口交给 fetch」的测试服务器（unit 与 e2e 的
 * local-server 桩 / webdav live server / 真 server 引导 / freePort 助手）都必须
 * 经本模块取端口。
 */
import net, { type AddressInfo } from 'node:net';

/** fetch 规范坏端口清单（WHATWG fetch / undici / Chromium 同表）。 */
export const FETCH_BLOCKED_PORTS: ReadonlySet<number> = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
  103, 104, 105, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427,
  465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990,
  993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667,
  6668, 6669, 6679, 6697, 10080,
]);

/**
 * 对一个已创建未监听的 server 执行 listen(0)，若分配到的端口命中坏端口清单
 * 则关闭重摇（每次命中概率≈表内落在本机范围的个数/13977，20 次上限足以忽略）。
 * 返回实际端口；调用方在返回后自行 `server.address()` 亦可（端口已就绪）。
 * 第三参仅在自检中注入判定以强制走重试路径；默认即真清单，调用方勿传。
 */
export async function listenFetchSafe(
  server: net.Server,
  host = '127.0.0.1',
  blocked: { has(port: number): boolean } = FETCH_BLOCKED_PORTS,
): Promise<number> {
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise<void>((resolve, reject) => {
      // 每次成功后摘掉本次 error 监听：重摇 N 次不累积监听器（>10 会触发
      // Node 的 MaxListenersExceededWarning——自检用例会强制走满 20 次）。
      const onError = (err: Error): void => reject(err);
      server.once('error', onError);
      server.listen(0, host, () => {
        server.removeListener('error', onError);
        resolve();
      });
    });
    const { port } = server.address() as AddressInfo;
    if (!blocked.has(port)) return port;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
  throw new Error('listenFetchSafe: no fetch-safe port after 20 attempts');
}

/**
 * freePort 型助手：只取一个空闲且 fetch-safe 的端口号（不留监听器）。
 * 第二参同 listenFetchSafe——仅供自检注入，默认即真清单。
 */
export function fetchSafeFreePort(
  host = '127.0.0.1',
  blocked: { has(port: number): boolean } = FETCH_BLOCKED_PORTS,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (): void => {
      const srv = net.createServer();
      srv.once('error', reject);
      srv.listen(0, host, () => {
        const { port } = srv.address() as AddressInfo;
        srv.close(() => {
          if (blocked.has(port)) attempt();
          else resolve(port);
        });
      });
    };
    attempt();
  });
}
