import axios from 'axios';

export function createClient(origin: string, headers: Record<string, string> = {}) {
  return axios.create({
    baseURL: origin,
    headers: { Accept: 'application/json', ...headers },
    adapter: 'http',
    allowAbsoluteUrls: false,
    maxRedirects: 0,
    proxy: false,
    timeout: 30_000,
    maxBodyLength: 2 * 1024 * 1024,
    maxContentLength: 8 * 1024 * 1024,
    validateStatus: () => true,
  });
}
