/**
 * 路由装配：所有业务端点集中注册；静态兜底最后注册（setNotFoundHandler）。
 */
import type { FastifyInstance } from 'fastify';
import type { RouteDeps } from './deps';
import { systemRoutes } from './system';
import { recordRoutes } from './records';
import { mediaRoutes } from './media';
import { markRoutes } from './marks';
import { warehouseRoutes } from './warehouse';
import { staticRoutes } from './static';

export function registerRoutes(app: FastifyInstance, deps: RouteDeps): void {
  systemRoutes(app, deps);
  recordRoutes(app, deps);
  mediaRoutes(app, deps);
  markRoutes(app, deps);
  warehouseRoutes(app, deps);
  staticRoutes(app, deps);
}
