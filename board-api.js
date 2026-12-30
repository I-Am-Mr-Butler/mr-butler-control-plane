(function (root, make) {
  const m = make();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.BoardApi = m;
})(this, function () {
  const API_VERSION = '2022-11-28';
  const JSON_ACCEPT = 'application/vnd.github+json';
  const RAW_ACCEPT = 'application/vnd.github.raw+json';

  function errorOf(res) {
    const header = (name) => (res.headers && typeof res.headers.get === 'function' ? res.headers.get(name) : null);
    const limited = res.status === 429 || (res.status === 403 && (header('x-ratelimit-remaining') === '0' || header('retry-after') !== null));
    if (limited) return { kind: 'http', status: res.status };
    if (res.status === 401 || res.status === 403) return { kind: 'key', status: res.status };
    if (res.status === 404) return { kind: 'branch', status: 404 };
    return { kind: 'http', status: res.status };
  }

  function base64Of(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function createApi({ key, fetch, config }) {
    const repoUrl = `${config.apiBase}/repos/${config.owner}/${config.repo}`;
    const contentsPath = (path) => path.split('/').map(encodeURIComponent).join('/');

    async function send(method, url, accept, body) {
      const headers = { Authorization: `Bearer ${key}`, 'X-GitHub-Api-Version': API_VERSION, Accept: accept };
      const init = { method, headers, cache: 'no-store' };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = body;
      }
      try {
        return await fetch(url, init);
      } catch (e) {
        throw { kind: 'network' };
      }
    }

    async function read(path, sha, accept) {
      const res = await send('GET', `${repoUrl}/contents/${contentsPath(path)}?ref=${sha}`, accept);
      if (res.status === 404) return null;
      if (!res.ok) throw errorOf(res);
      return res;
    }

    async function head() {
      const res = await send('GET', `${repoUrl}/git/ref/heads/${config.branch}`, JSON_ACCEPT);
      if (!res.ok) throw errorOf(res);
      const data = await res.json();
      return data.object.sha;
    }

    async function readText(path, sha) {
      const res = await read(path, sha, RAW_ACCEPT);
      return res === null ? null : res.text();
    }

    async function readBlob(path, sha) {
      const res = await read(path, sha, RAW_ACCEPT);
      return res === null ? null : res.blob();
    }

    async function list(path, sha) {
      const res = await read(path, sha, JSON_ACCEPT);
      if (res === null) return [];
      const data = await res.json();
      return Array.isArray(data) ? data.map((e) => ({ name: e.name, path: e.path, sha: e.sha })) : [];
    }

    async function writeAnswer(machine, record) {
      const url = `${repoUrl}/contents/answers/${machine}/${record.id}.json`;
      const body = JSON.stringify({
        message: `inbox: web board answer ${record.id} to ${machine}`,
        content: base64Of(JSON.stringify(record, null, 2) + '\n'),
        branch: config.branch,
      });
      let res = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          res = await send('PUT', url, JSON_ACCEPT, body);
        } catch (e) {
          return { ok: false, status: 0 };
        }
        if (res.status === 200 || res.status === 201) return { ok: true };
        if (res.status !== 409) break;
      }
      const failure = { ok: false, status: res.status };
      if (errorOf(res).kind === 'key') failure.keyRefused = true;
      return failure;
    }

    async function createFile(path, data) {
      const url = `${repoUrl}/contents/${contentsPath(path)}`;
      const body = JSON.stringify({
        message: `inbox: web board ${path}`,
        content: base64Of(JSON.stringify(data, null, 2) + '\n'),
        branch: config.branch,
      });
      let res = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          res = await send('PUT', url, JSON_ACCEPT, body);
        } catch (e) {
          return { ok: false, status: 0 };
        }
        if (res.status === 200 || res.status === 201) return { ok: true };
        if (res.status !== 409) break;
      }
      if (res.status === 409 || res.status === 422) {
        try {
          const existing = await readText(path, await head());
          if (existing !== null) return { ok: true, existing };
        } catch (e) {
          return { ok: false, status: res.status };
        }
      }
      const failure = { ok: false, status: res.status };
      if (errorOf(res).kind === 'key') failure.keyRefused = true;
      return failure;
    }

    return { head, readText, readBlob, list, writeAnswer, createFile };
  }

  return { createApi };
});
