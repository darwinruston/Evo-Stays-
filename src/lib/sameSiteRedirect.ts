// A redirect to another page of this app, for route handlers.
//
// Use this rather than NextResponse.redirect(new URL(path, req.url)). On the
// live server a route handler's req.url is built from the address the server
// listens on (https://0.0.0.0:3000), not the one in the browser's address bar,
// so a link built from it goes nowhere. A path on its own is followed relative
// to whatever address the person is actually using.

import { NextResponse } from "next/server";

export function sameSiteRedirect(path: string): NextResponse {
  return new NextResponse(null, { status: 307, headers: { Location: path } });
}
