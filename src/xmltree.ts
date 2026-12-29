export type Tree = {
  readonly space: string;
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly Tree[];
  readonly text: string;
};

export type Parsed = { readonly tree: Tree } | { readonly refusal: string };

const maxElements = 20_000;

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function validChar(code: number): boolean {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

const reference = /&(?:#x([0-9A-Fa-f]{1,6})|#([0-9]{1,7})|([a-z]+));/g;

function decode(value: string): string | undefined {
  let bad = value.replace(reference, '').includes('&');
  const text = value.replace(reference, (all, hex, decimal, name) => {
    const code =
      hex !== undefined ? Number.parseInt(hex, 16) : decimal !== undefined ? Number(decimal) : -1;
    if (name !== undefined) {
      const found = entities[name];
      bad ||= found === undefined;
      return found ?? all;
    }
    bad ||= !validChar(code);
    return validChar(code) ? String.fromCodePoint(code) : all;
  });
  return bad ? undefined : text;
}

type Raw = { name: string; attributes: Record<string, string>; children: Raw[]; text: string };

/**
 * Reads the small part of XML that this page writes: one element tree, attributes in double quotes,
 * the five named entities and numeric ones. Comments, instructions, CDATA and type declarations are refused.
 */
export function parseXml(source: string): Parsed {
  const text = source.replace(/^\uFEFF/, '');
  const token =
    /<\?xml[^>]*\?>|<\/([A-Za-z][\w.:-]*)\s*>|<([A-Za-z][\w.:-]*)((?:\s+[A-Za-z][\w.:-]*="[^"<]*")*)\s*(\/?)>|<|([^<]+)/gy;
  const declaration = /^\s*<\?xml version="1\.0" encoding="UTF-8"\?>/.exec(text);
  const stack: Raw[] = [];
  let root: Raw | undefined;
  let count = 0;
  token.lastIndex = declaration === null ? 0 : declaration[0].length;
  if (declaration === null && /^\s*<\?xml/.test(text)) {
    return { refusal: 'The XML declaration is not one this page reads' };
  }
  while (token.lastIndex < text.length) {
    const found = token.exec(text);
    if (found === null) {
      return { refusal: 'The file is not well formed XML' };
    }
    const [all, closing, opening, attributeText, selfClosing, content] = found;
    if (all === '<') {
      return { refusal: 'The file has XML that this page does not read' };
    }
    if (all.startsWith('<?')) {
      return { refusal: 'The file has an instruction that this page does not read' };
    }
    if (content !== undefined) {
      const top = stack[stack.length - 1];
      const value = decode(content);
      if (value === undefined) {
        return { refusal: 'The file has text that is not valid XML' };
      }
      if (top === undefined) {
        if (value.trim() !== '') {
          return { refusal: 'The file is not well formed XML' };
        }
      } else {
        top.text += value;
      }
    } else if (opening !== undefined) {
      const attributes: Record<string, string> = {};
      for (const [, key = '', raw = ''] of (attributeText ?? '').matchAll(
        /([A-Za-z][\w.:-]*)="([^"<]*)"/g,
      )) {
        const value = decode(raw);
        if (value === undefined || key in attributes) {
          return { refusal: 'The file has an attribute that is not valid XML' };
        }
        attributes[key] = value;
      }
      count += 1;
      if (count > maxElements) {
        return { refusal: 'The file has too many elements' };
      }
      const element: Raw = { name: opening, attributes, children: [], text: '' };
      const parent = stack[stack.length - 1];
      if (parent === undefined) {
        if (root !== undefined) {
          return { refusal: 'The file has more than one root element' };
        }
        root = element;
      } else {
        parent.children.push(element);
      }
      if (selfClosing !== '/') {
        stack.push(element);
      }
    } else if (closing !== undefined) {
      const top = stack.pop();
      if (top?.name !== closing) {
        return { refusal: 'The file is not well formed XML' };
      }
    }
  }
  if (root === undefined || stack.length > 0) {
    return { refusal: 'The file is not well formed XML' };
  }
  return resolve(root, new Map());
}

function resolve(raw: Raw, inherited: Map<string, string>, depth = 0): Parsed {
  const spaces = new Map(inherited);
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw.attributes)) {
    if (key === 'xmlns' || key.startsWith('xmlns:')) {
      if (depth > 0) {
        return {
          refusal: 'The file declares a namespace below the top, which this page does not read',
        };
      }
      spaces.set(key === 'xmlns' ? '' : key.slice(6), value);
    } else {
      attributes[key] = value;
    }
  }
  const [prefix, local] = raw.name.includes(':') ? raw.name.split(':') : ['', raw.name];
  const space = spaces.get(prefix ?? '') ?? (prefix === '' ? '' : undefined);
  if (space === undefined || local === undefined) {
    return { refusal: 'The file uses a prefix that it does not declare' };
  }
  if (raw.children.length > 0 && raw.text.trim() !== '') {
    return { refusal: 'The file mixes text and elements, which this page does not read' };
  }
  if (depth > 20) {
    return { refusal: 'The file is nested too deeply' };
  }
  const children: Tree[] = [];
  for (const child of raw.children) {
    const result = resolve(child, spaces, depth + 1);
    if ('refusal' in result) {
      return result;
    }
    children.push(result.tree);
  }
  return {
    tree: {
      space,
      name: local,
      attributes,
      children,
      text: raw.children.length > 0 ? '' : raw.text,
    },
  };
}
