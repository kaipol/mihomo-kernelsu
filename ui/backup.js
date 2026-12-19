// A binary envelope with fixed parameters. Only the encrypted file leaves this browser.
(() => {
  'use strict';
  const utf8 = new TextEncoder();
  const magic = utf8.encode('MFWB2\n');
  const limit = 16 * 1024 * 1024;
  const offset = magic.length + 16 + 12;
  async function derive(password, salt, purpose) {
    if (!globalThis.crypto?.subtle) throw Error('当前浏览器不支持 Web Crypto，请在手机浏览器打开 127.0.0.1');
    if (typeof password !== 'string' || password.length < 8 || password.length > 256) throw Error('备份口令需要 8–256 个字符');
    const base = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', salt, iterations:600000}, base,
      {name:'AES-GCM', length:256}, false, [purpose]);
  }
  async function seal(payload, password) {
    const clear = utf8.encode(JSON.stringify(payload));
    if (clear.byteLength > limit) throw Error('备份超过 16 MiB，请改为仅包含当前订阅缓存');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await derive(password, salt, 'encrypt');
    const encrypted = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:magic}, key, clear);
    return new Blob([magic, salt, iv, encrypted], {type:'application/octet-stream'});
  }
  async function unseal(file, password) {
    if (!file || file.size > limit + offset + 16 || file.size <= offset + 16) throw Error('请选择有效的 .mfwbackup 文件（最多 16 MiB 内容）');
    const raw = new Uint8Array(await file.arrayBuffer());
    if (!magic.every((v,i) => raw[i] === v)) throw Error('文件不是本模块支持的加密备份');
    const iv = raw.slice(offset - 12, offset);
    const key = await derive(password, raw.slice(magic.length, offset - 12), 'decrypt');
    let data;
    try {
      const clear = await crypto.subtle.decrypt({name:'AES-GCM', iv, additionalData:magic}, key, raw.subarray(offset));
      data = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(clear));
    } catch (_) { throw Error('口令错误或备份已损坏，本机配置未改动'); }
    if (data?.format !== 'mfw-settings/1' || !Array.isArray(data.profiles) || typeof data.script !== 'string') throw Error('不支持的备份版本');
    return data;
  }
  async function blobToBase64(blob) {
    if (!blob || typeof blob.arrayBuffer !== 'function') throw Error('备份数据不可读');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.length)));
    }
    return btoa(binary);
  }
  function base64ToBlob(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value) || !value.length) throw Error('WebDAV 返回的备份数据无效');
    let binary;
    try { binary = atob(value); } catch (_) { throw Error('WebDAV 返回的备份数据不是合法 Base64'); }
    const parts = [];
    const step = 0x8000;
    for (let i = 0; i < binary.length; i += step) {
      const chunk = binary.slice(i, i + step);
      const bytes = new Uint8Array(chunk.length);
      for (let j = 0; j < chunk.length; j += 1) bytes[j] = chunk.charCodeAt(j);
      parts.push(bytes);
    }
    return new Blob(parts, {type:'application/octet-stream'});
  }
  globalThis.MfwBackup = Object.freeze({seal, unseal, blobToBase64, base64ToBlob});
})();
