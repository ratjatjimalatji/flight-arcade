import { ApiError, type Method } from './api';
import { explain } from './errors';
import type { Exchange, Role } from './types';

/** Words for a status: what the API did, and for errors what to do. */
export function meaning(x: Exchange, role?: Role): { tone: 'ok' | 'bad'; text: string } {
  const r = x.response;
  const path = x.request.url.replace(/^.*?\/flightservices/, '');
  if (!r) return { tone: 'bad', text: 'No answer: the server is down, the address is wrong, or the browser blocked it (CORS).' };
  if (r.status === 201) return { tone: 'ok', text: '201 Created: the API saved it and sent back the new row, id included.' };
  if (r.status === 204) return { tone: 'ok', text: '204 No Content: done. There is nothing to send back after a delete.' };
  if (r.status < 300) return { tone: 'ok', text: `${r.status} OK: the API answered with the data below.` };
  const apiMessage =
    r.body && typeof r.body === 'object' && typeof (r.body as { message?: unknown }).message === 'string'
      ? (r.body as { message: string }).message
      : null;
  const e = explain(new ApiError('', r.status, apiMessage), { role, method: x.request.method as Method, path });
  const empty = r.body == null && (r.status === 401 || r.status === 403)
    ? ' Spring Security answered before any controller ran, so there is no JSON body.'
    : '';
  return { tone: 'bad', text: `${e.text}${empty}${e.fix ? ` ${e.fix}` : ''}` };
}
