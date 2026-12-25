import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { withAuth, type NextRequestWithAuth } from "next-auth/middleware";

// Signed-out visitors are sent to the login page with a callbackUrl so they
// return to the page they asked for. Role checks stay in the pages and APIs.
// "/" and "/rooms" are public (landing page + browsing room availability);
// booking still requires signing in, enforced by the pages and /api/bookings.
const pages = withAuth(
  (request) => {
    // EXTERNAL users have no bookings of their own and no admin pages.
    if (request.nextauth.token?.role === "EXTERNAL" && !request.nextUrl.pathname.startsWith("/bookings-schedule")) {
      return NextResponse.redirect(new URL("/bookings-schedule", request.url));
    }
    return NextResponse.next();
  },
  {
    pages: { signIn: "/auth/login" },
    callbacks: {
      authorized: ({ token }) => !!token?.id,
    },
  }
);

const READ_METHODS = ["GET", "HEAD", "OPTIONS"];
// Signing in and out. Everything else that writes is closed to EXTERNAL, including APIs added later.
const SIGN_IN_PATHS = ["/api/auth/", "/api/external-login/"];

export default async function middleware(request: NextRequest, event: NextFetchEvent) {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith("/api/")) return pages(request as NextRequestWithAuth, event);

  if (READ_METHODS.includes(request.method) || SIGN_IN_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }
  const token = await getToken({ req: request });
  if (token?.role === "EXTERNAL") {
    return NextResponse.json({ error: "บัญชีนี้ดูข้อมูลได้อย่างเดียว" }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/my-bookings/:path*", "/admin/:path*", "/bookings-schedule/:path*", "/api/:path*"],
};
