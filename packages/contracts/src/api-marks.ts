/**
 * Marks HTTP 契约（ADR-032 D2；本地 server 边界形状与校验）。
 *
 * 与 `./api-media`（media 主体面）分开建模：marks 是**自由标注层**
 * （data-model §3.4 不变量——不替代 status/rating），关联键 = mediaId（D1）。
 * 扩展侧 ingest（`POST /api/ingest/marks`）属 M 轨（ADR-032 D4），不在本文件。
 *
 * 规则口径与 domain `MarkDef` 同步演进：名称/颜色为单行短文本（拒控制字符），
 * 名称 ≤32、颜色 ≤32、setMediaMarks 的 markIds ≤64。改动任一侧须同步另一侧
 * 与各自单测（`api-marks.spec.ts` / domain MarkDef 既有用例）。
 */
import { z } from 'zod';

/**
 * 单行短文本判定（域 MarkDef.requireText 同口径：拒控制字符）。
 * 用 charCode 显式判定而非正则转义——控制字符字面量进源码会被工具链损坏。
 */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

const singleLineText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => !hasControlChars(s), { message: 'must be single-line text' });

export const markNameSchema = singleLineText(32);
/** 颜色：单行短文本 + hex 格式（#rgb / #rrggbb）——与域 MarkDef 的 requireColor 同口径。 */
export const markColorSchema = singleLineText(32).refine(
  (value) => /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value),
  { message: 'mark color must be a hex color (#rgb or #rrggbb)' },
);

/** mark 定义（响应形状；与 domain MarkDefSnapshot 同构）。 */
export interface MarkDef {
  id: string;
  name: string;
  color?: string;
  createdAt: string;
}

/** 定义 + 使用计数（列表面：Web 筛选器显示各标注命中数）。 */
export interface MarkSummary extends MarkDef {
  usageCount: number;
}

export const markCreateRequestSchema = z.object({
  name: markNameSchema,
  /** 客户端幂等键：同一 operationId 重放返回已创建标注（HTTP 200）。 */
  operationId: z.string().min(8).max(128).optional(),
  /** 缺省 = 不设色；null 显式清色（PATCH 语义）。 */
  color: markColorSchema.nullable().optional(),
});
export type MarkCreateRequest = z.infer<typeof markCreateRequestSchema>;

export const markUpdateRequestSchema = z.object({
  name: markNameSchema.optional(),
  color: markColorSchema.nullable().optional(),
  /** 客户端幂等键：同一 operationId 重放不再重复改，直接返回当前定义（HTTP 200）。 */
  operationId: z.string().min(8).max(128).optional(),
});
export type MarkUpdateRequest = z.infer<typeof markUpdateRequestSchema>;

/** `PUT /api/media/{id}/marks`（整 set 语义；幂等）。 */
export const setMediaMarksRequestSchema = z.object({
  markIds: z.array(z.string().min(1).max(64)).max(64),
});
export type SetMediaMarksRequest = z.infer<typeof setMediaMarksRequestSchema>;

// ==================== 响应形状 ====================

export interface MarksResponse {
  marks: MarkSummary[];
}

/** `DELETE /api/marks/{id}` 响应：携带删除前受影响的媒体（撤销删除时恢复打标关联用）。 */
export interface MarkDeleteResponse {
  /** 是否确有删除（不存在时路由层直接 404，客户端通常只会见到 true）。 */
  deleted: boolean;
  affectedMediaIds: string[];
}

/** 打标/查询的 marks 集合（按名称序，稳定输出）。 */
export interface MediaMarksResponse {
  marks: MarkDef[];
}
