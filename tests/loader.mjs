import { register } from "node:module";
const stub = new URL("./herdr-stub.mjs", import.meta.url).href;
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === "herdr") return { url: ${JSON.stringify(stub)}, shortCircuit: true };
  return next(spec, ctx);
}`));
