/**
 * marks 自由标注路由：定义 CRUD + 主体打标 set。
 * 语义与 ADR-032 D2 一致；PUT /api/media/:id/marks 走 flow 扇出事件。
 */
import {
  markCreateRequestSchema,
  markUpdateRequestSchema,
  setMediaMarksRequestSchema,
} from '@umm/contracts/api-marks';
import { MarkNotFoundError, UnknownMarkError } from '@umm/application/marks-ops';
import { MediaNotFoundError } from '@umm/database/media-repository';
import { HttpError } from '../http';
import { decodeIdSegment } from '../path-decode';
import type { MarksSetFlowInput } from '../flow/flows';
import type { MarkDefSnapshot } from '@umm/domain/marks/mark-def';
import type { RouteRegistrar } from './deps';

function formatIssues(issues: Array<{ path: PropertyKey[]; message: string }>): string {
  return issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

export const markRoutes: RouteRegistrar = (app, deps) => {
  app.get('/api/marks', async () => ({ marks: deps.ctx.marks.listMarks() }));

  app.post('/api/marks', async (req, reply) => {
    const parsed = markCreateRequestSchema.safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(400, `Invalid mark payload: ${formatIssues(parsed.error.issues)}`);
    if (parsed.data.operationId !== undefined) {
      const applied = deps.ctx.marks.findMarkOperation(parsed.data.operationId);
      const replay = applied
        ? deps.ctx.marks.listMarks().find((mark) => mark.id === applied.markId)
        : null;
      if (replay) return { mark: replay };
    }
    try {
      const mark = deps.ctx.marks.createMark(parsed.data, parsed.data.operationId);
      reply.code(201);
      return { mark };
    } catch (err) {
      if (err instanceof RangeError) throw new HttpError(400, err.message);
      throw err;
    }
  });

  app.patch('/api/marks/:id', async (req) => {
    const id = decodeIdSegment((req.params as { id: string }).id, 'mark id');
    const parsed = markUpdateRequestSchema.safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(400, `Invalid mark payload: ${formatIssues(parsed.error.issues)}`);
    try {
      const { operationId, ...patch } = parsed.data;
      const mark = deps.ctx.marks.updateMark(id, patch, operationId);
      return { mark };
    } catch (err) {
      if (err instanceof MarkNotFoundError) throw new HttpError(404, `Mark not found: ${id}`);
      if (err instanceof RangeError) throw new HttpError(400, err.message);
      throw err;
    }
  });

  app.delete('/api/marks/:id', async (req) => {
    const id = decodeIdSegment((req.params as { id: string }).id, 'mark id');
    const result = deps.ctx.marks.deleteMark(id);
    if (!result.deleted) throw new HttpError(404, `Mark not found: ${id}`);
    return { deleted: true, affectedMediaIds: result.affectedMediaIds };
  });

  app.put('/api/media/:id/marks', async (req) => {
    const id = decodeIdSegment((req.params as { id: string }).id, 'media id');
    const parsed = setMediaMarksRequestSchema.safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(400, `Invalid marks payload: ${formatIssues(parsed.error.issues)}`);
    try {
      const marks = await deps.flow.run<MarksSetFlowInput, MarkDefSnapshot[]>(
        'marks.set',
        { id, markIds: parsed.data.markIds, at: new Date().toISOString() },
        deps.ctx,
      );
      return { marks };
    } catch (err) {
      if (err instanceof MediaNotFoundError) throw new HttpError(404, `Media not found: ${id}`);
      if (err instanceof UnknownMarkError) throw new HttpError(400, err.message);
      throw err;
    }
  });
};
