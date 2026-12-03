import { readFileSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";

export const projectDir = fileURLToPath(new URL("../", import.meta.url));
export const productionDb = "data/cajitavote.sqlite";
export const demoDir = resolve(projectDir, "data/demo");
export const productionEnvFile = () =>
  resolve(process.env.CAJITAVOTE_ENV_FILE || resolve(projectDir, ".env"));

function readEnv(file) {
  try {
    return parse(readFileSync(file));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return {};
  }
}

export function configFromEnv({ demo = false, demoDirectory = demoDir } = {}) {
  const env = demo
    ? readEnv(resolve(demoDirectory, ".env"))
    : { ...readEnv(productionEnvFile()), ...process.env };
  const number = (key, fallback, min, max) => {
    const n = Number(env[key] || fallback);
    if (!Number.isInteger(n) || n < min || n > max)
      throw new Error(`${key} debe estar entre ${min} y ${max}.`);
    return n;
  };
  const port = number("PORT", demo ? 3021 : 3020, 1, 65535);
  const pepper = env.CODE_PEPPER;
  if (!pepper || !/^[a-f0-9]{64}$/.test(pepper))
    throw new Error(
      `Ejecuta npm run ${demo ? "demo" : "setup"} para configurar el secreto de esta instalación.`,
    );
  const voterIdleSeconds = number("VOTER_IDLE_SECONDS", 180, 10, 3600);
  const voterMaxSeconds = number(
    "VOTER_MAX_SECONDS",
    900,
    voterIdleSeconds,
    7200,
  );
  const dbPath = demo
    ? resolve(demoDirectory, "demo.sqlite")
    : resolve(projectDir, env.DB_PATH || productionDb);
  const fromDemo = relative(demoDir, dbPath);
  if (!demo && !fromDemo.startsWith("..") && !isAbsolute(fromDemo))
    throw new Error(
      "DB_PATH de producción no puede estar dentro de data/demo.",
    );
  return {
    mode: demo ? "demo" : "production",
    port,
    host: env.HOST || (demo ? "127.0.0.1" : "0.0.0.0"),
    dbPath,
    pepper,
    secure: env.COOKIE_SECURE === "true",
    tlsKey: env.TLS_KEY,
    tlsCert: env.TLS_CERT,
    origins: [
      ...(env.ALLOWED_ORIGINS || "").split(","),
      ...(!demo && env.NODE_ENV === "development"
        ? [env.DEV_ORIGIN || "http://localhost:5173"]
        : []),
    ]
      .map((origin) => origin.trim())
      .filter(Boolean),
    voterIdleSeconds,
    voterMaxSeconds,
    voterReturnSeconds: number("VOTER_RETURN_SECONDS", 5, 1, 60),
    adminIdleSeconds: number("ADMIN_IDLE_SECONDS", 1800, 60, 86400),
  };
}
