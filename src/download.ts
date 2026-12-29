/** Hands a text to the browser as a file, without a server and without a request. */
export function save(name: string, content: string): void {
  const type = name.endsWith('.json') ? 'application/json' : 'application/xml';
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
