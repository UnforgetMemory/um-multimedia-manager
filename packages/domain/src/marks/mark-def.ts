/**
 * MarkDef —— 用户自定义标注/分类的「定义」（data-model §3.4，plan §7.3）。
 *
 * 边界纪律（计划 §7.3）：
 * - Marks 是自由标注层，**不替代也不改写**记录的内建 status/rating 语义；
 * - 只定义「定义」本身与校验规则；**记录↔Mark 的关联与存储随 Phase 6 落地**
 *   （无生产者的存储不先建——避免为不存在的未来做泛化设计）。
 *
 * 字段集（data-model §3.4 最小模型）：id / name / color? / createdAt。
 */
import { MediaId } from '../identity/media-id';

/** Mark 标识 —— 复用内部稳定 id 值对象（语义别名）。 */
export type MarkId = MediaId;

const MAX_NAME_LENGTH = 32;
const MAX_COLOR_LENGTH = 32;
/** 颜色只收 hex（#rgb / #rrggbb）：任意文本会让 color-mix 静默失效（选中态样式消失）。 */
const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** 颜色校验：单行短文本 + hex 格式。 */
function requireColor(raw: string): string {
  const value = requireText(raw, 'color', MAX_COLOR_LENGTH);
  if (!HEX_COLOR.test(value)) {
    throw new RangeError('Mark color must be a hex color (#rgb or #rrggbb)');
  }
  return value;
}
/** 控制字符（含换行/制表）：名称与颜色均为单行短文本，一律拒绝。 */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function requireText(raw: string, field: string, max: number): string {
  const value = raw.trim();
  if (!value) throw new RangeError(`Mark ${field} must be non-empty`);
  if (value.length > max) throw new RangeError(`Mark ${field} exceeds ${max} characters`);
  if (CONTROL_CHARS.test(value)) throw new RangeError(`Mark ${field} must be single-line text`);
  return value;
}

export class MarkDef {
  readonly id: MarkId;
  readonly name: string;
  readonly color: string | undefined;
  readonly createdAt: string;

  private constructor(id: MarkId, name: string, color: string | undefined, createdAt: string) {
    this.id = id;
    this.name = name;
    this.color = color;
    this.createdAt = createdAt;
    Object.freeze(this);
  }

  /** Create a new definition (generates id/createdAt unless provided). */
  static create(params: {
    name: string;
    color?: string;
    id?: MarkId;
    createdAt?: string;
  }): MarkDef {
    return new MarkDef(
      params.id ?? MediaId.generate(),
      requireText(params.name, 'name', MAX_NAME_LENGTH),
      params.color === undefined ? undefined : requireColor(params.color),
      params.createdAt ?? new Date().toISOString(),
    );
  }

  /** Reconstruct from a previously-serialised snapshot; invalid input returns null. */
  static fromSnapshot(snapshot: MarkDefSnapshot): MarkDef | null {
    try {
      const id = MediaId.fromString(snapshot.id);
      if (!id) return null;
      return MarkDef.create({
        id,
        name: snapshot.name,
        color: snapshot.color,
        createdAt: snapshot.createdAt,
      });
    } catch {
      return null;
    }
  }

  /** Rename (identity and createdAt are preserved). */
  withName(name: string): MarkDef {
    const next = requireText(name, 'name', MAX_NAME_LENGTH);
    if (next === this.name) return this;
    return new MarkDef(this.id, next, this.color, this.createdAt);
  }

  /** Set or clear the colour (undefined clears). */
  withColor(color: string | undefined): MarkDef {
    const next = color === undefined ? undefined : requireColor(color);
    if (next === this.color) return this;
    return new MarkDef(this.id, this.name, next, this.createdAt);
  }

  equals(other: MarkDef): boolean {
    return this.id.equals(other.id);
  }

  toSnapshot(): MarkDefSnapshot {
    return {
      id: this.id.toString(),
      name: this.name,
      color: this.color,
      createdAt: this.createdAt,
    };
  }
}

/** Plain serialisable form of MarkDef. */
export interface MarkDefSnapshot {
  id: string;
  name: string;
  color?: string;
  createdAt: string;
}
