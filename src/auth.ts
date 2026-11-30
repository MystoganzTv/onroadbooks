import "server-only";
import { enforceAuthLimit } from "@/lib/auth/rate-limit";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { getAuthStore } from "@/lib/db";
import { credentialsSchema } from "@/lib/schemas";
import {
  getAuthSecret,
  verifyPassword,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth/session";
import {
  acceptInvitation,
  GoogleNotLinkedError,
  GoogleSwitchRefusedError,
  resolveGoogleIdentity,
} from "@/lib/auth/identity-store";
import {
  completeGoogleSwitch,
  EMAIL_CHANGE_COOKIE,
  EMAIL_CHANGE_COOKIE_PATH,
} from "@/lib/auth/email-change";
import { usingAuthJs } from "@/lib/auth/provider";

export const { handlers, auth, signIn, signOut } = NextAuth(async () => {
  if (usingAuthJs() && process.env.NODE_ENV === "production") {
    const origin = new URL(process.env.AUTH_URL ?? "");
    if (
      origin.protocol !== "https:" ||
      (process.env.AUTH_SECRET?.length ?? 0) < 32
    ) {
      throw new Error(
        "Auth.js requires an HTTPS AUTH_URL and a stable AUTH_SECRET in production.",
      );
    }
  }
  return {
    secret: await getAuthSecret(),
    trustHost: true,
    session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS },
    pages: { signIn: "/login", error: "/login" },
    providers: [
      Credentials({
        id: "credentials",
        credentials: {
          email: { type: "email" },
          password: { type: "password" },
        },
        async authorize(input, request) {
          if (!usingAuthJs()) return null;
          const parsed = credentialsSchema.safeParse(input);
          if (!parsed.success) return null;
          await enforceAuthLimit(request, "login", parsed.data.email);
          const user = await getAuthStore().findUserByEmail(parsed.data.email);
          if (
            !user ||
            (user.role !== "OWNER" && !user.joinedAt) ||
            !(await verifyPassword(parsed.data.password, user.passwordHash))
          )
            return null;
          return { id: user.id, email: user.email, name: user.name, authVersion: user.authVersion ?? 0 };
        },
      }),
      Credentials({
        id: "invitation",
        credentials: {
          token: { type: "text" },
          password: { type: "password" },
        },
        async authorize(input, request) {
          if (!usingAuthJs() || process.env.DATA_SOURCE !== "neon") return null;
          await enforceAuthLimit(request, "invitation");
          try {
            const user = await acceptInvitation(input);
            return { id: user.id, email: user.email, name: user.name, authVersion: user.authVersion ?? 0 };
          } catch {
            return null;
          }
        },
      }),
      ...(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET
        ? [
            Google({
              clientId: process.env.AUTH_GOOGLE_ID,
              clientSecret: process.env.AUTH_GOOGLE_SECRET,
              authorization: {
                params: {
                  prompt: "select_account",
                  scope: "openid email profile",
                },
              },
              checks: ["pkce", "state", "nonce"],
            }),
          ]
        : []),
    ],
    callbacks: {
      async signIn({ user, account, profile }) {
        if (!usingAuthJs()) return false;
        if (account?.provider === "google") {
          if (process.env.DATA_SOURCE !== "neon") return false;
          // A signed-in owner who asked to move the account to another Google
          // account. The cookie only exists for that, and is spent either way.
          const { cookies } = await import("next/headers");
          const jar = await cookies();
          const pendingSwitch = jar.get(EMAIL_CHANGE_COOKIE)?.value;
          if (pendingSwitch) {
            jar.set(EMAIL_CHANGE_COOKIE, "", { path: EMAIL_CHANGE_COOKIE_PATH, maxAge: 0 });
            try {
              const { getSession } = await import("@/lib/auth");
              const signedIn = await getSession();
              const switched = await completeGoogleSwitch(pendingSwitch, profile, signedIn?.userId ?? null);
              user.id = switched.id;
              user.email = switched.email;
              user.name = switched.name;
              user.isNew = false;
              user.authVersion = switched.authVersion ?? 0;
              return true;
            } catch (error) {
              console.error("[authjs] Google account switch refused", {
                type: error instanceof Error ? error.name : typeof error,
              });
              const reason = error instanceof GoogleSwitchRefusedError ? error.reason : "failed";
              return `/settings?section=profile&email=${reason}`;
            }
          }
          try {
            const existing = await resolveGoogleIdentity(profile);
            user.id = existing.id;
            user.email = existing.email;
            user.name = existing.name;
            user.isNew = existing.isNew;
            user.authVersion = existing.authVersion ?? 0;
          } catch (error) {
            // Say why on the login page instead of a bare AccessDenied. The
            // log carries the error class only, never the email or subject.
            console.error("[authjs] Google sign-in refused", {
              type: error instanceof Error ? error.name : typeof error,
            });
            if (error instanceof GoogleNotLinkedError)
              return "/login?error=google-unlinked";
            return "/login?error=google";
          }
        }
        return true;
      },
      async jwt({ token, user }) {
        if (user) {
          token.sub = user.id;
          token.authVersion = user.authVersion ?? 0;
          token.newAccount = user.isNew === true;
        }
        // Revalidate even the Auth.js session endpoint. Removed accounts never
        // remain signed in; roles and workspace always come from our database.
        const current = token.sub ? await getAuthStore().findUserById(token.sub) : null;
        if (!current || (current.authVersion ?? 0) !== (token.authVersion ?? 0)) return null;
        return token;
      },
      async session({ session, token }) {
        session.user.id = token.sub!;
        session.user.authVersion = Number(token.authVersion ?? 0);
        session.user.isNew = token.newAccount === true;
        return session;
      },
      redirect({ url, baseUrl }) {
        try {
          const candidate = new URL(url, baseUrl);
          if (candidate.origin === new URL(baseUrl).origin)
            return candidate.toString();
        } catch {
          /* Use the authenticated landing page. */
        }
        return `${baseUrl}/dashboard`;
      },
    },
    logger: {
      error(error) {
        console.error("[authjs] Authentication failed", { type: error.name });
      },
    },
  };
});
