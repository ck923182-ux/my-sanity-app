
import "server-only";
import { z } from "zod";

function isHttpsOrLocalHttpUrl(value: string): boolean {
  const url = new URL(value);

  if (url.protocol === "https:") {
    return true;
  }

  const localHosts = [
    "localhost",
    "127.0.0.1",
    "::1",
    "[::1]",
  ];

  return (
    url.protocol === "http:" &&
    localHosts.includes(url.hostname)
  );
}

const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),

    BETTER_AUTH_SECRET: z.string().min(32).optional(),
    BETTER_AUTH_URL: z.string().url().optional(),

    MANUS_API_KEY: z.string().min(1).optional(),
    MANUS_PROJECT_ID: z.string().min(1).optional(),

    SANITY_WRITE_TOKEN: z.string().min(1).optional(),

    ADMIN_API_SECRET: z.string().min(32).optional(),
    SANITY_WEBHOOK_SECRET: z.string().min(1).optional(),

    DATABASE_URL: z
      .string()
      .url()
      .refine(
        (value) =>
          value.startsWith("postgres://") ||
          value.startsWith("postgresql://"),
        "DATABASE_URL must be a PostgreSQL connection URL"
      )
      .optional(),
  })
  .superRefine((values, ctx) => {
    if (values.NODE_ENV !== "production") return;

    const required: (keyof typeof values)[] = [
      "BETTER_AUTH_SECRET",
      "BETTER_AUTH_URL",
      "MANUS_API_KEY",
      "MANUS_PROJECT_ID",
      "SANITY_WRITE_TOKEN",
      "ADMIN_API_SECRET",
      "SANITY_WEBHOOK_SECRET",
      "DATABASE_URL",
    ];

    for (const key of required) {
      if (!values[key]) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} is required in production`,
        });
      }
    }

    if (
      values.BETTER_AUTH_URL &&
      !isHttpsOrLocalHttpUrl(values.BETTER_AUTH_URL)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_URL"],
        message:
          "BETTER_AUTH_URL must use HTTPS unless it is a local URL",
      });
    }
  });

const publicEnvSchema = z
  .object({
    NEXT_PUBLIC_SANITY_PROJECT_ID: z.string().min(1).optional(),
    NEXT_PUBLIC_SANITY_DATASET: z.string().min(1).optional(),
    NEXT_PUBLIC_SANITY_API_VERSION: z.string().min(1).optional(),
    NEXT_PUBLIC_SITE_URL: z.string().url().optional(),
    NEXT_PUBLIC_BETTER_AUTH_URL: z.string().url().optional(),
  })
  .superRefine((values, ctx) => {
    if (process.env.NODE_ENV !== "production") return;

    for (const [key, value] of Object.entries(values)) {
      if (!value) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} is required in production`,
        });
      }
    }

    const httpsUrls = [
      "NEXT_PUBLIC_SITE_URL",
      "NEXT_PUBLIC_BETTER_AUTH_URL",
    ] as const;

    for (const key of httpsUrls) {
      const value = values[key];

      if (value && !isHttpsOrLocalHttpUrl(value)) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} must use HTTPS unless it is a local URL`,
        });
      }
    }
  });

export function validateEnvironment() {
  const serverResult = serverEnvSchema.safeParse(process.env);
  const publicResult = publicEnvSchema.safeParse(process.env);

  const errors: string[] = [];

  if (!serverResult.success) {
    errors.push(
      ...serverResult.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`
      )
    );
  }

  if (!publicResult.success) {
    errors.push(
      ...publicResult.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`
      )
    );
  }

  if (errors.length > 0) {
    // Log the errors so they appear in Vercel function logs, but don't
    // crash the server at module load — that makes every route return 500
    // and prevents any debugging. Individual features will fail gracefully
    // when they try to use missing values.
    console.error(
      `[env] Invalid environment configuration:\n${errors.join("\n")}`
    );
  }

  return {
    server: serverResult.data ?? {},
    public: publicResult.data ?? {},
  };
}

export const env = validateEnvironment();
