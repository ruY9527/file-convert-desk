/**
 * PDF 标准纸张尺寸常量（纯数据模块，无 Node 依赖，可供渲染层直接引用）。
 */
export type StandardPageSize = 'A4' | 'Letter' | 'A3' | 'B5';

/** 标准纸张尺寸（pt，纵向宽高）：A4 595.28×841.89 / Letter 612×792 / A3 841.89×1190.55 / B5 498.9×708.66 */
export const STANDARD_PAGE_SIZES: Record<StandardPageSize, [number, number]> = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
  A3: [841.89, 1190.55],
  B5: [498.9, 708.66]
};

export const MIN_REMAINING_PT = 20;
export const PT_PER_MM = 72 / 25.4;
