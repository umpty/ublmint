import { describe, expect, test } from 'vitest';
import { parseXml } from '../../src/xmltree.ts';

function refusal(source: string): string {
  const result = parseXml(source);
  if (!('refusal' in result)) {
    throw new Error(`was read: ${source}`);
  }
  return result.refusal;
}

describe('what it reads', () => {
  test('a small tree with namespaces, attributes, entities and numeric references', () => {
    const result = parseXml(
      '<?xml version="1.0" encoding="UTF-8"?>\n<a xmlns="urn:a" xmlns:b="urn:b">\n  <b:c id="1" k="&quot;x&quot;">x &amp; y &#65;&#x42;</b:c>\n  <d/>\n</a>\n',
    );
    if (!('tree' in result)) {
      throw new Error(result.refusal);
    }
    expect(result.tree.space).toBe('urn:a');
    expect(result.tree.children.map((child) => [child.space, child.name])).toEqual([
      ['urn:b', 'c'],
      ['urn:a', 'd'],
    ]);
    expect(result.tree.children[0]?.text).toBe('x & y AB');
    expect(result.tree.children[0]?.attributes).toEqual({ id: '1', k: '"x"' });
  });

  test('an element without a namespace has the empty one', () => {
    const result = parseXml('<a/>');
    expect('tree' in result && result.tree.space).toBe('');
  });
});

describe('what it refuses', () => {
  test.each([
    ['', 'not well formed'],
    ['text', 'not well formed'],
    ['<a>', 'not well formed'],
    ['<a></b>', 'not well formed'],
    ['<a/><b/>', 'more than one root'],
    ['<a>x</a> y', 'not well formed'],
    ['<!-- c --><a/>', 'does not read'],
    ['<a><![CDATA[x]]></a>', 'does not read'],
    ['<?pi x?><a/>', 'does not read'],
    ['<!DOCTYPE a><a/>', 'does not read'],
    ['<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>', 'does not read'],
    ['<a>&x;</a>', 'not valid XML'],
    ['<a>&#0;</a>', 'not valid XML'],
    ['<a>&#xD800;</a>', 'not valid XML'],
    ['<a>&amp</a>', 'not valid XML'],
    ['<a k="1" k="2"/>', 'attribute'],
    ["<a k='1'/>", 'does not read'],
    ['<a xmlns="u"><b xmlns="v"/></a>', 'below the top'],
    ['<a><p:b/></a>', 'prefix'],
    ['<a>x<b/></a>', 'mixes text'],
    ['<?xml version="1.1"?><a/>', 'declaration'],
    [`${'<a>'.repeat(25)}${'</a>'.repeat(25)}`, 'deeply'],
  ])('%j', (source, reason) => {
    expect(refusal(source)).toContain(reason);
  });

  test('a file with too many elements is refused at once, one just below is read', () => {
    const started = performance.now();
    expect(refusal(`<a>${'<b/>'.repeat(20_000)}</a>`)).toContain('too many');
    expect('tree' in parseXml(`<a>${'<b/>'.repeat(19_999)}</a>`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  test('long runs of spaces and attributes do not hang', () => {
    const started = performance.now();
    parseXml(`<a ${'k="1" '.repeat(5000)}/>`);
    parseXml(`<a ${' '.repeat(100_000)}b`);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
