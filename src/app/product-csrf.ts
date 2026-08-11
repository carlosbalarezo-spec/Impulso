export function productCsrfHeader(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const entry = document.cookie.split('; ').find((value) => value.startsWith('impulso_csrf='));
  const token = entry ? decodeURIComponent(entry.slice(entry.indexOf('=') + 1)) : '';
  return token ? { 'x-impulso-csrf': token } : {};
}
