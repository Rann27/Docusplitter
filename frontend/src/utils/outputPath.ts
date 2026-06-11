export function buildAutoOutputPath(filePath: string, outputFormat: string, docType: string): string {
  const lastSep = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  const dir = filePath.substring(0, lastSep);
  const sep = filePath.includes('\\') ? '\\' : '/';
  const format = outputFormat === 'same' ? docType : outputFormat;
  return `${dir}${sep}Splitted-${format}`;
}
