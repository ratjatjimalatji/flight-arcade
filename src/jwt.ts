/**
 * Reads a JWT the way anyone can: the header and payload are base64url JSON,
 * readable but not encrypted. Only the signature (third part) needs the server's
 * secret, and the browser never checks it: the API does, on every request.
 */
export interface DecodedJwt {
  parts: [string, string, string];
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
}

export function decodeJwt(token: string): DecodedJwt | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    return {
      parts: parts as [string, string, string],
      header: JSON.parse(b64url(parts[0])),
      payload: JSON.parse(b64url(parts[1])),
    };
  } catch {
    return null;
  }
}

function b64url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** What each claim the API puts in the token means (TokenService.login). */
export const CLAIMS: Record<string, string> = {
  iss: 'Issuer: who made the token. The API only accepts "flightservices".',
  sub: 'Subject: your username. Ownership checks compare bookings against it.',
  roles: 'Your role. Read on every request, so no database lookup is needed; a role change waits for the next login.',
  iat: 'Issued at (seconds since 1970).',
  exp: 'Expires at. After this the API answers 401 and you log in again.',
  alg: 'Signing algorithm. HS256 = HMAC-SHA256 with a secret only the server knows.',
};
