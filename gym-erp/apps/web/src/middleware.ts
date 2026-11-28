import { NextResponse, type NextRequest } from 'next/server';
import {
  buildCspHeader,
  STATIC_SECURITY_HEADERS,
} from './lib/security-headers';

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export function middleware(request: NextRequest) {
  const nonce = generateNonce();
  const cspHeader = buildCspHeader({ nonce });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', cspHeader);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set('Content-Security-Policy', cspHeader);
  for (const header of STATIC_SECURITY_HEADERS) {
    response.headers.set(header.key, header.value);
  }

  return response;
}

export const config = {
  matcher: ['/((?!api/v1|api/auth|_next/static|_next/image|favicon.ico).*)'],
};

