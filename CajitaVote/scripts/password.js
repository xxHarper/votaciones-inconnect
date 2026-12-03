import { stdin, stdout } from "node:process";

export function readPassword(label = "Nueva contraseña administrativa") {
  if (!stdin.isTTY)
    throw new Error("Ejecuta este comando en una terminal interactiva.");
  return new Promise((resolve, reject) => {
    let first;
    let value = "";
    let carriageReturn = false;

    function finish(error) {
      stdin.removeListener("data", onData);
      stdin.pause();
      stdin.setRawMode(false);
      stdin.unref();
      stdout.write("\n");
      if (error) reject(error);
      else resolve(first);
    }

    function onData(chunk) {
      for (const char of chunk) {
        const continuesNewline = char === "\n" && carriageReturn;
        carriageReturn = char === "\r";
        if (continuesNewline) continue;
        if (char === "\u0003") return finish(new Error("Cancelado"));
        if (char === "\r" || char === "\n") {
          if (first !== undefined)
            return finish(
              first !== value
                ? new Error("Las contraseñas no coinciden.")
                : null,
            );
          if (value.length < 14 || value.length > 256)
            return finish(new Error("Usa de 14 a 256 caracteres."));
          first = value;
          value = "";
          stdout.write("\nRepite la contraseña: ");
        } else if (char === "\u007f" || char === "\b") {
          value = Array.from(value).slice(0, -1).join("");
        } else if (char >= " " && value.length <= 256) {
          value += char;
        }
      }
    }

    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.on("data", onData);
    stdin.resume();
    stdout.write(`${label} (mínimo 14 caracteres): `);
  });
}
