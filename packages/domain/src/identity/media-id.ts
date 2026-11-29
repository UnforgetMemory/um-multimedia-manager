/**
 * MediaId —— 媒体记录的内部稳定标识（ADR-028 / data-model.md §3.1）。
 *
 * 形态纪律：不透明字符串 + 宽松校验（非空、限长、无空白）。**格式无误导承诺**：
 * 当前生成器为 UUIDv4（`crypto.randomUUID()`，Chrome 119+ 与 Node 24 均内置）；
 * RFC 9562 的 v7（时间有序）属兼容升级项——字符串形态同构，升级不破坏既有值。
 *
 * 与外部平台标识（`Identity`）严格分离：MediaId 只表达「这是同一条记录」，
 * 不携带任何平台/类型语义（plan §7.1：不得以外部队 ID 作为唯一身份）。
 *
 * P4-1 阶段不接入存储与快照（接线属 P4-2 波次）。
 */

/** 上限：仅为防御性约束（当前 UUIDv4 = 36 字符；为未来形态留余量）。 */
const MAX_LENGTH = 64;

export class MediaId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
    Object.freeze(this);
  }

  /** 生成新的 MediaId。 */
  static generate(): MediaId {
    return new MediaId(crypto.randomUUID());
  }

  /**
   * 从既有字符串还原（持久化 / 端口边界）。
   * 前后空白归一；空值、超长、含内部空白 → null（非法值不静默接受）。
   */
  static fromString(raw: string): MediaId | null {
    const value = raw.trim();
    if (!value || value.length > MAX_LENGTH) return null;
    if (/\s/.test(value)) return null;
    return new MediaId(value);
  }

  equals(other: MediaId): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}
