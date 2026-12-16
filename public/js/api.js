// HTTP client. Every call goes through request(), which adds the CSRF header, parses JSON and turns
// non-2xx responses into ApiError carrying the status, message and per-field errors.

export class ApiError extends Error {
  constructor(status, message, fields = {}, requestId) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.requestId = requestId;
  }
}

async function request(method, url, body) {
  const opts = { method, headers: { Accept: 'application/json', 'X-CarCare': '1' }, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new ApiError(0, 'Could not reach the CarCare server. Check that it is running and try again.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Server errors carry a request id that matches the server log line; show it so a report can be traced.
    const msg = data.error || `Request failed (${res.status}).`;
    throw new ApiError(res.status, res.status >= 500 && data.requestId ? `${msg} (ref ${data.requestId})` : msg, data.fields || {}, data.requestId);
  }
  return data;
}

const qs = (params) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  return s ? `?${s}` : '';
};

export const api = {
  me: () => request('GET', '/api/auth/me'),
  login: (email, password) => request('POST', '/api/auth/login', { email, password }),
  register: (data) => request('POST', '/api/auth/register', data),
  logout: () => request('POST', '/api/auth/logout'),

  services: (params = {}) => request('GET', `/api/services${qs(params)}`),
  service: (id) => request('GET', `/api/services/${encodeURIComponent(id)}`),
  createService: (data) => request('POST', '/api/services', data),
  updateService: (id, data) => request('PUT', `/api/services/${encodeURIComponent(id)}`, data),
  deleteService: (id) => request('DELETE', `/api/services/${encodeURIComponent(id)}`),

  availability: (date) => request('GET', `/api/availability${qs({ date })}`),
  bookings: (params = {}) => request('GET', `/api/bookings${qs(params)}`),
  booking: (ref) => request('GET', `/api/bookings/${encodeURIComponent(ref)}`),
  createBooking: (data) => request('POST', '/api/bookings', data),
  setStatus: (ref, status, note = '') => request('PATCH', `/api/bookings/${encodeURIComponent(ref)}/status`, { status, note }),
};
