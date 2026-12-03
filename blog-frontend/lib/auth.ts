
import { betterAuth } from "better-auth";
import { admin as adminPlugin } from "better-auth/plugins";
import { postgres } from "@/agent/runtime/postgres";
import { ac, admin, user } from "@/auth/permissions";

const secret = process.env.BETTER_AUTH_SECRET;

if (!secret || secret.length < 32) {
  console.error("[auth] BETTER_AUTH_SECRET is missing or too short — auth will not work.");
}

const vercelUrl = process.env.VERCEL_URL;

const authBaseURL =
  process.env.BETTER_AUTH_URL ||
  (vercelUrl
    ? `https://${vercelUrl}`
    : "http://localhost:3000");

export const auth = betterAuth({
  database: postgres,

  secret: secret ?? "placeholder-will-fail-at-runtime",

  baseURL: authBaseURL,

  trustedOrigins: [authBaseURL],

  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },

  plugins: [
    adminPlugin({
      ac,
      roles: {
        admin,
        user,
      },
      defaultRole: "user",
      adminRoles: ["admin"],
    }),
  ],
});
