import type { ExportFile } from '../fix/buildExport';

export function downloadFiles(files: ExportFile[]) {
  files.forEach((f, i) => {
    setTimeout(() => {
      const blob = new Blob([f.data as BlobPart], { type: f.mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, i * 300);
  });
}
