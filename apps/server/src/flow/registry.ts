/**
 * 服务流注册中心：把「数据流转服务站」的编排与 HTTP 传输解耦。
 *
 * 一个 flow = 一个具名的 (input, ctx) => output 处理器；routes 只负责
 * 边界校验与 flow 调用，业务编排（validate → persist → fanout）集中在 flow 内。
 * 这是中台「可插拔业务模块」的挂载点：新增业务域注册新 flow 即可，不动路由骨架。
 */
import type { SqliteDatabase } from '@umm/database/open';
import type { SqliteRecordRepository } from '@umm/database/record-repository';
import type { MediaApplicationService } from '@umm/application/media-ops';
import type { MarksApplicationService } from '@umm/application/marks-ops';
import type { EventLog } from './events';

export interface FlowContext {
  readonly db: SqliteDatabase;
  readonly repo: SqliteRecordRepository;
  readonly media: MediaApplicationService;
  readonly marks: MarksApplicationService;
  readonly events: EventLog;
}

type FlowHandler<I, O> = (input: I, ctx: FlowContext) => O | Promise<O>;

export class FlowRegistry {
  private readonly handlers = new Map<string, FlowHandler<unknown, unknown>>();

  register<I, O>(name: string, handler: FlowHandler<I, O>): void {
    this.handlers.set(name, handler as FlowHandler<unknown, unknown>);
  }

  has(name: string): boolean {
    return this.handlers.has(name);
  }

  async run<I, O>(name: string, input: I, ctx: FlowContext): Promise<O> {
    const handler = this.handlers.get(name);
    if (handler === undefined) {
      throw new Error(`Unknown flow: ${name}`);
    }
    return (await handler(input as unknown, ctx)) as O;
  }
}
