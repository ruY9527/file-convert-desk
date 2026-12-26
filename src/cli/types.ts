/**
 * v5.3 阶段 1：CLI 共享上下文与参数定义（从 src/cli/index.ts 拆出）。
 */
import type { FileConverter } from '../converter';

export interface CliRunOptions {
  userDataDir?: string;
  stderr?: (message: string) => void;
}

export interface CliRunResult {
  exitCode: 0 | 1 | 2;
  stdout: string;
}

export const CLI_PARSE_OPTIONS = {
  target: { type: 'string', short: 't' },
  output: { type: 'string', short: 'o' },
  preset: { type: 'string' },
  'page-ranges': { type: 'string' },
  orientation: { type: 'string' },
  recursive: { type: 'boolean', default: true },
  concurrency: { type: 'string' },
  force: { type: 'boolean', default: false },
  text: { type: 'string' },
  'font-size': { type: 'string' },
  opacity: { type: 'string' },
  color: { type: 'string' },
  rotation: { type: 'string' },
  mode: { type: 'string' },
  data: { type: 'string' },
  'name-template': { type: 'string' },
  zip: { type: 'boolean', default: false },
  query: { type: 'string' },
  regex: { type: 'boolean', default: false },
  'ignore-case': { type: 'boolean', default: false },
  ext: { type: 'string' },
  'auto-bookmarks': { type: 'boolean', default: false },
  size: { type: 'string' },
  crop: { type: 'string' },
  'auto-orientation': { type: 'boolean', default: false },
  sheet: { type: 'string' },
  'row-range': { type: 'string' },
  'max-rows': { type: 'string' },
  tolerance: { type: 'string' },
  column: { type: 'string' },
  'rows-per-file': { type: 'string' },
  dedupe: { type: 'string' },
  'escape-formula': { type: 'boolean', default: false },
  title: { type: 'string' },
  author: { type: 'string' },
  prefix: { type: 'string' },
  digits: { type: 'string' },
  'start-number': { type: 'string' },
  'fail-on': { type: 'string' },
  format: { type: 'string' },
  profile: { type: 'string' },
  keywords: { type: 'string' },
  'fix-dir': { type: 'string' },
  'dry-run': { type: 'boolean', default: false },
  conflict: { type: 'string' },
  stamp: { type: 'string' },
  edge: { type: 'string' },
  'skip-first': { type: 'boolean', default: false },
  'skip-last': { type: 'boolean', default: false },
  height: { type: 'string' },
  json: { type: 'boolean', default: false }
} as const;

export type CliParsedValues = {
  [K in keyof typeof CLI_PARSE_OPTIONS]?: (typeof CLI_PARSE_OPTIONS)[K]['type'] extends 'boolean' ? boolean : string;
};

export interface CliContext {
  userDataDir: string;
  converter: FileConverter;
  values: CliParsedValues;
  positionals: string[];
  json: boolean;
  log: (message: string) => void;
  fail: (message: string, exitCode?: 0 | 1 | 2) => CliRunResult;
  emit: (payload: unknown, text: string) => CliRunResult;
}
