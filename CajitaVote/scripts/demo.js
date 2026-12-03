import { existsSync } from "node:fs";
import { demoDir } from "../server/config.js";
import { readPassword } from "./password.js";
import { prepareDemo } from "./demo-data.js";

try {
  if (!existsSync(demoDir)) {
    prepareDemo(
      demoDir,
      await readPassword("Contraseña exclusiva de demostración"),
    );
    console.log(
      "Demostración con 18 participantes ficticios. Códigos en data/demo/codigos.csv.",
    );
  }
  process.argv.push("--demo");
  await import("../server/index.js");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
