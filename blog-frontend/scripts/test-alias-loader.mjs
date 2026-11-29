
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import { existsSync } from "node:fs";

const projectRoot = process.cwd();

export async function resolve(specifier, context, nextResolve) {
  // Resolve project @/ aliases.
  if (specifier.startsWith("@/")) {
    const absolutePath = path.join(
      projectRoot,
      specifier.slice(2),
    );

    return nextResolve(
      pathToFileURL(`${absolutePath}.ts`).href,
      context,
    );
  }

  // Resolve extensionless relative TypeScript imports.
  if (
    specifier.startsWith(".") &&
    !path.extname(specifier) &&
    context.parentURL
  ) {
    const candidate = new URL(
      `${specifier}.ts`,
      context.parentURL,
    );

    if (existsSync(fileURLToPath(candidate))) {
      return nextResolve(candidate.href, context);
    }
  }

  return nextResolve(specifier, context);
}
