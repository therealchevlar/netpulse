import JSZip from 'jszip';

const engineFiles = import.meta.glob('/engine/**/*.{py,bat,ps1,txt,example}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const extraFiles = import.meta.glob(['/IMPLEMENTATION_STATUS.md', '/src-tauri/tauri.conf.json'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export function getBundledEngineFileList(): string[] {
  return [...Object.keys(engineFiles), ...Object.keys(extraFiles)].map((p) => p.replace(/^\//, ''));
}

export async function downloadWindowsEngineBundle(): Promise<void> {
  const zip = new JSZip();

  for (const [rawPath, content] of Object.entries(engineFiles)) {
    const cleanPath = rawPath.replace(/^\//, '');
    zip.file(cleanPath, content);
  }
  for (const [rawPath, content] of Object.entries(extraFiles)) {
    const cleanPath = rawPath.replace(/^\//, '');
    zip.file(cleanPath, content);
  }

  zip.file(
    'README_WINDOWS_INSTALL.txt',
    `NETPULSE AI — Local Windows 10/11 Engine Quick Start
====================================================

1. Extract this archive into a folder (for example: C:\\NetPulseAI\\).
2. Ensure Python 3.10+ is installed (https://www.python.org/downloads/ — check "Add Python to PATH").
3. Double-click engine\\setup.bat to create the virtual environment, install dependencies, and initialize SQLite.
4. Double-click engine\\start.bat to start the FastAPI + WebSocket engine on http://127.0.0.1:8765.
5. Open http://127.0.0.1:8765 in Chrome/Edge (or run the full frontend locally via npm run build).
6. To stop the engine gracefully, double-click engine\\stop.bat.

Note: Core monitoring runs without Administrator privileges.
Windows DNS changes, adapter power management, and QoS policies prompt/require an elevated terminal.
`
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'netpulse-ai-windows-engine.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
