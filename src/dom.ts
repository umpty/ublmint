type Child = Node | string | undefined | false;
type Attributes = Record<string, string | boolean | undefined>;

/** Builds an element from a name, attributes and children. Text goes in as text, never as markup. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    const written =
      typeof value === 'string'
        ? value
        : name.startsWith('data-')
          ? String(value)
          : value
            ? ''
            : undefined;
    if (written !== undefined) {
      element.setAttribute(name, written);
    }
  }
  for (const child of children) {
    if (child !== undefined && child !== false) {
      element.append(child);
    }
  }
  return element;
}
