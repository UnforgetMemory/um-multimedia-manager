/**
 * fetch-safe 端口分配（web e2e 本地小件；与 extension tests/helpers/fetch-safe-port.ts 同源口径）。
 *
 * 背景：本机 Windows 动态端口范围被设为 1024–15000（默认应为 49152+），`listen(0)`
 * 会落进 fetch 规范的「坏端口」清单（6000 / 6666-6669 / 6697 / 10080 …），命中即
 * 被 fetch（undici / Chromium 同表）确定性拒绝。web e2e 的 server 端口与 preview 端口
 * 都会被 node / 浏览器 fetch ⇒ 分配处必须避开。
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

/** 只取一个空闲且 fetch-safe 的端口号（不留监听器）。 */
export function fetchSafeFreePort(host = '127.0.0.1'): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (): void => {
      const srv = net.createServer();
      srv.once('error', reject);
      srv.listen(0, host, () => {
        const { port } = srv.address() as AddressInfo;
        srv.close(() => {
          if (FETCH_BLOCKED_PORTS.has(port)) attempt();
          else resolve(port);
        });
      });
    };
    attempt();
  });
}
