/**
 * 统一的安全 XML 解析（v3.1）：显式剥离 DTD / 实体声明并关闭实体解析，
 * 阻断 XXE / 外部实体 / Billion Laughs，供 OPML / ODF / 结构化数据复用。
 */
export function stripXmlDtd(xml: string): string {
  return xml
    .replace(/^\uFEFF/, '')
    .replace(/<!DOCTYPE\s+[^[>]*\[[\s\S]*?\]>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!ENTITY[^>]*>/gi, '');
}

export function createSafeXmlParser(preserveOrder = false): any {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { XMLParser } = require('fast-xml-parser') as typeof import('fast-xml-parser');
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: false,
    processEntities: false,
    allowBooleanAttributes: true,
    parseTagValue: false,
    parseAttributeValue: false,
    preserveOrder
  });
}

export function parseXmlSafe(xml: string): any {
  return createSafeXmlParser().parse(stripXmlDtd(xml));
}

export function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const point = parseInt(hex, 16);
      return point > 0 && point <= 0x10FFFF ? String.fromCodePoint(point) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const point = Number(dec);
      return point > 0 && point <= 0x10FFFF ? String.fromCodePoint(point) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
