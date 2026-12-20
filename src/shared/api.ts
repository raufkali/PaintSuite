interface DesktopBridge {
  isDesktop?: boolean;
  getApiConfig: () => Promise<{ baseUrl: string; token: string; isDesktop: boolean }>;
  getAppInfo: () => Promise<{ version: string; userDataPath: string; platform: string }>;
  printPage: () => Promise<{ ok: boolean; error?: string }>;
  savePdf: (options?: { filename?: string; format?: 'A4' | 'RECEIPT' }) => Promise<{ ok: boolean; filePath?: string; canceled?: boolean; error?: string }>;
}

declare global {
  interface Window {
    paintSuiteDesktop?: DesktopBridge;
  }
}

let cachedDesktopConfig: { baseUrl: string; token: string } | null = null;

export async function getApiConfig(): Promise<{ baseUrl: string; token: string }> {
  if (cachedDesktopConfig) return cachedDesktopConfig;
  if (window.paintSuiteDesktop?.isDesktop) {
    const cfg = await window.paintSuiteDesktop.getApiConfig();
    cachedDesktopConfig = { baseUrl: cfg.baseUrl, token: cfg.token };
    return cachedDesktopConfig;
  }
  return { baseUrl: '', token: '' };
}

export function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const cfg = await getApiConfig();
  const headers = new Headers(options.headers || {});
  if (cfg.token) {
    headers.set('x-paintsuite-token', cfg.token);
  }
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${cfg.baseUrl}/api${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export async function downloadBlob(
  path: string,
  filename: string,
  options: RequestInit = {}
): Promise<void> {
  const cfg = await getApiConfig();
  const headers = new Headers(options.headers || {});
  if (cfg.token) headers.set('x-paintsuite-token', cfg.token);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${cfg.baseUrl}/api${path}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err?.error) msg = err.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportExcel(
  filename: string,
  sheetName: string,
  rows: Array<Record<string, unknown>>
): Promise<void> {
  await downloadBlob('/excel/export', `${filename}.xlsx`, {
    method: 'POST',
    body: JSON.stringify({ filename, sheet_name: sheetName, rows }),
  });
}

export async function downloadTemplate(entity: string): Promise<void> {
  await downloadBlob(`/excel/template/${entity}`, `paintsuite-${entity}-template.xlsx`);
}

export async function resolveUploadUrl(uploadPath?: string | null): Promise<string> {
  if (!uploadPath) return '';
  const cfg = await getApiConfig();
  return `${cfg.baseUrl}${uploadPath}`;
}
