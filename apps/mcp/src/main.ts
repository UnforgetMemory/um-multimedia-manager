/**
 * UMM MCP stdio 入口。
 *
 * 通道纪律：**stdout 归协议**（MCP over stdio），一切运维日志走 stderr
 * （与 apps/server 同口径；console:check 棘轮不覆盖本应用）。
 * 配置：UMM_MCP_SERVER_URL（默认 http://127.0.0.1:8787）。
 */
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createUmmMcpServer } from './server';

const baseUrl = process.env.UMM_MCP_SERVER_URL ?? 'http://127.0.0.1:8787';
const server = createUmmMcpServer({ baseUrl });

await server.connect(new StdioServerTransport());
console.error(`[umm-mcp] connected (server=${baseUrl})`);
