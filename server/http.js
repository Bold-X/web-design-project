// Small HTTP helpers shared by every route: JSON responses, body parsing, controlled errors.

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const MAX_BODY_BYTES = 16 * 1024;

export function sendJson(res, status, payload, headers = {}) {
  const body = status === 204 ? '' : JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

export function sendError(res, err, requestId) {
  const status = err instanceof HttpError ? err.status : 500;
  const payload = {
    error: status === 500 ? 'Something went wrong on our side.' : err.message,
    requestId,
  };
  if (err instanceof HttpError && err.details) payload.fields = err.details;
  sendJson(res, status, payload);
}

// Reads and parses a JSON request body. Rejects wrong content types, oversized bodies and bad JSON.
export async function readJson(req) {
  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'Send the request body as application/json.');
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'Request body is too large.');

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request body is too large.');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.trim() === '') throw new HttpError(400, 'Request body is empty.');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON.');
  }
}

// Decodes a %-encoded part of the address. Broken encoding is the client's mistake: 400, not 500.
export function decodePath(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    throw new HttpError(400, 'The address is not valid.');
  }
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch { /* D4: skip a malformed cookie, keep the others */ }
  }
  return out;
}

export function validationError(errors) {
  return new HttpError(422, 'Please correct the highlighted fields.', errors);
}
