/**
 * 详情编辑表单的「数字字段」校验与解析（从 MovieDetail 抽出，尺寸门禁 ≤600 行）。
 *
 * 为什么单独成文件：`type=number` 允许越界值/小数，旧实现 `numOrNull` 会**静默吞成 null**
 * 让用户以为保存成功。规则必须与 server zod 对齐（year 1800–2200、runtime 0–10000 整数），
 * 这块规则值得独立被测试钉住而不是埋在视图里。
 */

/** 把输入解成整数；空值/非整数 → null（由校验层负责给错误）。 */
export function numOrNull(raw: string | number | null | undefined): number | null {
  const value = String(raw ?? '').trim();
  if (value === '') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

/** 年份合法区间（与 server zod 同源）。 */
export const YEAR_MIN = 1800;
export const YEAR_MAX = 2200;
/** 片长合法区间（分钟，整数）。 */
export const RUNTIME_MIN = 0;
export const RUNTIME_MAX = 10_000;

export type NumberFieldValidity = 'empty' | 'invalid' | 'valid';

/** 判定年份输入：空 → empty；越界/非整数 → invalid；否则 valid。 */
export function yearValidity(raw: string | number | null | undefined): NumberFieldValidity {
  const value = String(raw ?? '').trim();
  if (value === '') return 'empty';
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= YEAR_MIN && parsed <= YEAR_MAX ? 'valid' : 'invalid';
}

/** 判定片长输入（规则同上，区间不同）。 */
export function runtimeValidity(raw: string | number | null | undefined): NumberFieldValidity {
  const value = String(raw ?? '').trim();
  if (value === '') return 'empty';
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= RUNTIME_MIN && parsed <= RUNTIME_MAX
    ? 'valid'
    : 'invalid';
}
