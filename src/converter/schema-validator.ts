/**
 * v5.1 阶段 2：轻量 JSON/YAML Schema 自动推断与离线校验器。
 * 100% 离线、零新增依赖：从样本数据推断 type / required / properties / items，并批量校验目标数据。
 */
import * as fs from 'fs';
import * as path from 'path';
import * as YAML from 'yaml';

export interface SimpleJsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null' | 'any';
  required?: string[];
  properties?: Record<string, SimpleJsonSchema>;
  items?: SimpleJsonSchema;
}

export interface SchemaValidationIssue {
  path: string;
  message: string;
}

export interface SchemaValidationResult {
  valid: boolean;
  issueCount: number;
  issues: SchemaValidationIssue[];
}

export function loadStructuredData(filePath: string): unknown {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`找不到数据文件：${resolved}`);
  const ext = path.extname(resolved).toLowerCase();
  const raw = fs.readFileSync(resolved, 'utf-8');
  if (ext === '.yaml' || ext === '.yml') return YAML.parse(raw);
  return JSON.parse(raw);
}

function mergeSchemas(a: SimpleJsonSchema, b: SimpleJsonSchema): SimpleJsonSchema {
  if (a.type === 'any' || b.type === 'any') return { type: 'any' };
  if (a.type !== b.type) return { type: 'any' };
  if (a.type === 'array' && b.type === 'array') {
    const items = a.items && b.items ? mergeSchemas(a.items, b.items) : (a.items || b.items || { type: 'any' });
    return { type: 'array', items };
  }
  if (a.type === 'object' && b.type === 'object') {
    const propsA = a.properties || {};
    const propsB = b.properties || {};
    const properties: Record<string, SimpleJsonSchema> = {};
    const keys = new Set([...Object.keys(propsA), ...Object.keys(propsB)]);
    for (const key of keys) {
      if (key in propsA && key in propsB) {
        properties[key] = mergeSchemas(propsA[key], propsB[key]);
      } else {
        properties[key] = propsA[key] || propsB[key];
      }
    }
    const reqSetB = new Set(b.required || []);
    const required = (a.required || []).filter(k => reqSetB.has(k));
    return { type: 'object', required, properties };
  }
  return a;
}

/** 从样本值推断轻量 JSON Schema（v5.2：数组扫描最多前 100 条合并属性与必填项） */
export function inferSchema(value: unknown): SimpleJsonSchema {
  if (value === null) return { type: 'null' };
  if (Array.isArray(value)) {
    if (value.length === 0) return { type: 'array', items: { type: 'any' } };
    const sampleLimit = Math.min(value.length, 100);
    let merged = inferSchema(value[0]);
    for (let i = 1; i < sampleLimit; i += 1) {
      merged = mergeSchemas(merged, inferSchema(value[i]));
    }
    return { type: 'array', items: merged };
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const properties: Record<string, SimpleJsonSchema> = {};
    const required: string[] = [];
    for (const [k, v] of Object.entries(rec)) {
      properties[k] = inferSchema(v);
      if (v !== null && v !== undefined) required.push(k);
    }
    return { type: 'object', required, properties };
  }
  if (typeof value === 'string') return { type: 'string' };
  if (typeof value === 'number') return { type: 'number' };
  if (typeof value === 'boolean') return { type: 'boolean' };
  return { type: 'any' };
}

function checkValue(val: unknown, schema: SimpleJsonSchema, curPath: string, issues: SchemaValidationIssue[]): void {
  if (schema.type === 'any') return;
  if (schema.type === 'null') {
    if (val !== null) issues.push({ path: curPath || '$', message: `期望 null，实际为 ${typeof val}` });
    return;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(val)) {
      issues.push({ path: curPath || '$', message: `期望 array，实际为 ${typeof val}` });
      return;
    }
    if (schema.items) {
      val.forEach((item, idx) => checkValue(item, schema.items!, `${curPath}[${idx}]`, issues));
    }
    return;
  }
  if (schema.type === 'object') {
    if (val === null || typeof val !== 'object' || Array.isArray(val)) {
      issues.push({ path: curPath || '$', message: `期望 object，实际为 ${Array.isArray(val) ? 'array' : typeof val}` });
      return;
    }
    const rec = val as Record<string, unknown>;
    for (const reqKey of schema.required || []) {
      if (!(reqKey in rec)) {
        issues.push({ path: curPath ? `${curPath}.${reqKey}` : reqKey, message: '缺少必填字段' });
      }
    }
    for (const [k, propSchema] of Object.entries(schema.properties || {})) {
      if (k in rec) {
        checkValue(rec[k], propSchema, curPath ? `${curPath}.${k}` : k, issues);
      }
    }
    return;
  }
  if (typeof val !== schema.type) {
    issues.push({ path: curPath || '$', message: `期望 ${schema.type}，实际为 ${val === null ? 'null' : typeof val}` });
  }
}

/** 校验目标数据是否符合轻量 Schema */
export function validateAgainstSchema(value: unknown, schema: SimpleJsonSchema): SchemaValidationResult {
  const issues: SchemaValidationIssue[] = [];
  checkValue(value, schema, '', issues);
  return { valid: issues.length === 0, issueCount: issues.length, issues };
}

export interface BatchSchemaFileResult {
  filePath: string;
  valid: boolean;
  issueCount: number;
  issues: SchemaValidationIssue[];
  error?: string;
}

export interface BatchSchemaValidationResult {
  totalFiles: number;
  validFiles: number;
  invalidFiles: number;
  results: BatchSchemaFileResult[];
}

/** v5.2：批量离线校验多个 JSON/YAML 文件 */
export function validateFilesAgainstSchema(
  filePaths: string[],
  schema: SimpleJsonSchema
): BatchSchemaValidationResult {
  const results: BatchSchemaFileResult[] = [];
  for (const rawPath of filePaths) {
    const resolved = path.resolve(rawPath);
    try {
      const data = loadStructuredData(resolved);
      const res = validateAgainstSchema(data, schema);
      results.push({ filePath: resolved, valid: res.valid, issueCount: res.issueCount, issues: res.issues });
    } catch (err) {
      results.push({
        filePath: resolved,
        valid: false,
        issueCount: 1,
        issues: [{ path: '$', message: err instanceof Error ? err.message : String(err) }],
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }
  const validFiles = results.filter(r => r.valid).length;
  return {
    totalFiles: results.length,
    validFiles,
    invalidFiles: results.length - validFiles,
    results
  };
}
