// Lets node:test load the real route handlers, with only the database replaced.
const root = new URL("../../", import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/db") {
    return { url: new URL("tests/helpers/fake-db.mjs", root).href, shortCircuit: true };
  }
  if (specifier.startsWith("@/")) {
    return nextResolve(new URL(`src/${specifier.slice(2)}.ts`, root).href, context);
  }
  if (specifier === "next/server" || specifier === "next/headers") {
    return nextResolve(`${specifier}.js`, context);
  }
  return nextResolve(specifier, context);
}
