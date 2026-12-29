export function downloadJson(json: string, label: string): void {
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `adventurer-guild-${label}-${stamp}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
