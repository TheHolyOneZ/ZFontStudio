import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});
try {
  const mod = await server.ssrLoadModule("/scripts/boot-check.ts");
  console.log(mod.check());
} catch (e) {
  console.error("BOOT-FAILED:", e && e.stack ? e.stack : String(e));
  process.exitCode = 1;
} finally {
  await server.close();
}
