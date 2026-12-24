/**
 * 路由共享依赖：组合根注入，避免隐式单例（沿用 ADR-028 D2 的组合根纪律）。
 */
import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../config';
import type { FlowContext } from '../flow/registry';
import type { FlowRegistry } from '../flow/registry';

export interface RouteDeps {
  readonly ctx: FlowContext;
  readonly flow: FlowRegistry;
  readonly config: ServerConfig;
  /** 启动时完整性检查的实际结果（只读诊断）。 */
  readonly integrity: { mode: 'off' | 'quick' | 'full'; skipped: boolean; elapsedMs: number };
}

export type RouteRegistrar = (app: FastifyInstance, deps: RouteDeps) => void;
