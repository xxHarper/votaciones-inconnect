import { readFileSync } from "node:fs";
import { test as base, expect } from "@playwright/test";
import { kioskCode as code } from "../fixture-code.js";
const test = base.extend({
  baseURL: async ({}, use) => use(process.env.CAJITAVOTE_E2E_OPEN),
});
async function login(page, i) {
  await page.goto("/");
  await page.getByLabel("Código de participación").fill(code(i));
  await page.getByRole("button", { name: "Entrar a votar" }).click();
  await expect(
    page.getByText(`Persona de prueba ${i}`, { exact: true }),
  ).toBeVisible();
}
test("estación: seis cajas, propia bloqueada, confirmación, limpieza, no repetir y retorno", async ({
  page,
}) => {
  await login(page, 0);
  await expect(page.locator(".offering")).toHaveCount(6);
  await expect(page.locator(".voter-bar")).toContainText(
    "Integrante de Caja 1",
  );
  await expect(page.locator(".offering h3")).toHaveText([
    "Caja 1",
    "Caja 2",
    "Caja 3",
    "Caja 4",
    "Caja 5",
    "Caja 6",
  ]);
  await expect(
    page.getByRole("button", { name: "No puedes votar por tu caja" }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Elegir esta cajita" })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toContainText("Caja 2");
  await page.getByRole("button", { name: "Confirmar mi voto" }).click();
  await expect(
    page.getByRole("heading", { name: "¡Gracias por participar!" }),
  ).toBeVisible();
  await expect(
    page.getByText("Persona de prueba 0", { exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      local: localStorage.length,
      session: sessionStorage.length,
    })),
  ).toEqual({ local: 0, session: 0 });
  await page.getByRole("button", { name: "Volver al inicio" }).click();
  await page.getByLabel("Código de participación").fill(code(0));
  await page.getByRole("button", { name: "Entrar a votar" }).click();
  await expect(page.getByRole("alert")).toContainText("Código inválido");
  await page.reload();
  await expect(page.getByLabel("Código de participación")).toHaveValue("");
});
test("inactividad cierra la sesión y borra nombre", async ({ page }) => {
  await login(page, 1);
  await expect(page.getByLabel("Código de participación")).toBeVisible({
    timeout: 10000,
  });
  await expect(
    page.getByText("Persona de prueba 1", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Código de participación")).toHaveValue("");
});
test("cambiar de pestaña conserva la sesión; recargar o abrir otra empieza en acceso", async ({
  page,
  context,
}) => {
  await login(page, 2);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByLabel("Código de participación")).toHaveValue("");
  await expect(other.locator(".voter-bar")).toHaveCount(0);
  await page.bringToFront();
  await expect(page.locator(".voter-bar")).toContainText("Persona de prueba 2");
  await other.close();
  await page.reload();
  await expect(page.getByLabel("Código de participación")).toBeVisible();
  await expect(page.locator(".voter-bar")).toHaveCount(0);
});
test("navegar atrás y adelante vuelve al acceso sin identidad", async ({
  page,
}) => {
  await login(page, 3);
  await page.goto("/admin");
  await page.goBack();
  await expect(page.getByLabel("Código de participación")).toBeVisible();
  await expect(page.locator(".voter-bar")).toHaveCount(0);
});
test("agradecimiento vuelve automáticamente al acceso", async ({ page }) => {
  await login(page, 4);
  await page
    .getByRole("button", { name: "Elegir esta cajita" })
    .first()
    .click();
  await page.getByRole("button", { name: "Confirmar mi voto" }).click();
  await expect(
    page.getByRole("heading", { name: "¡Gracias por participar!" }),
  ).toBeVisible();
  await expect(page.getByLabel("Código de participación")).toBeVisible({
    timeout: 12000,
  });
});
test("panel independiente: inicio, privacidad de resultados y cierre de sesión", async ({
  page,
}) => {
  await page.goto("/admin");
  await page
    .getByLabel("Contraseña administrativa")
    .fill("Solo-Pruebas-E2E-Seguras");
  await page.getByRole("button", { name: "Entrar al panel" }).click();
  await expect(
    page.getByRole("heading", { name: "Resumen del concurso" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/administracion.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Resultados", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Resultados disponibles al cierre" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Participantes", exact: false })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByLabel("Contraseña administrativa")).toBeVisible();
});
test("recursos locales, escritorio y tamaño reducido sin desbordamiento", async ({
  page,
}) => {
  const external = [];
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== process.env.CAJITAVOTE_E2E_OPEN)
      external.push(r.url());
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.locator(".offering")).toHaveCount(6);
  await expect(page.locator(".offering h3")).toHaveText([
    "Caja 1",
    "Caja 2",
    "Caja 3",
    "Caja 4",
    "Caja 5",
    "Caja 6",
  ]);
  await page.screenshot({
    path: "test-results/estacion-escritorio.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 600, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(external).toEqual([]);
});

test("preparación completa: importación, foto, descarga única, apertura, voto, cierre y resultados", async ({
  page,
}) => {
  test.setTimeout(60000);
  const draft = process.env.CAJITAVOTE_E2E_DRAFT;
  await page.goto(draft + "/admin");
  await page
    .getByLabel("Contraseña administrativa")
    .fill("Solo-Pruebas-E2E-Seguras");
  await page.getByRole("button", { name: "Entrar al panel" }).click();
  await page
    .getByRole("button", { name: "Participantes", exact: false })
    .click();
  await page.getByRole("button", { name: "Importar CSV" }).click();
  await page.getByLabel("Archivo CSV UTF-8").setInputFiles({
    name: "personas.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "id_participante,nombre,equipo,tipo\nPC001,Ana de prueba,1,integrante\nPC002,Luis de prueba,2,integrante",
    ),
  });
  await page.getByRole("button", { name: "Previsualizar importación" }).click();
  await expect(
    page
      .getByRole("region", { name: "Previsualización de participantes" })
      .locator("tbody tr"),
  ).toHaveCount(2);
  await page.getByRole("button", { name: "Confirmar importación" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Editar participante", exact: true })
    .first()
    .click();
  await page.getByLabel("Nombre completo").fill("Ana corregida");
  await page.getByLabel("Equipo asignado").selectOption("3");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByText("Ana corregida", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Emitir códigos" }).click();
  await page
    .getByLabel("Confirma tu contraseña administrativa")
    .fill("Solo-Pruebas-E2E-Seguras");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  const download = await downloadPromise;
  const { readFile } = await import("node:fs/promises");
  const { parse } = await import("csv-parse/sync");
  const rows = parse(await readFile(await download.path(), "utf8"), {
    columns: true,
    bom: true,
  });
  expect(rows).toHaveLength(2);
  expect(rows[0].codigo).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  await page.getByRole("button", { name: "Equipos", exact: true }).click();
  await page.getByRole("button", { name: "Editar equipo" }).first().click();
  await page.getByLabel("Nombre del equipo").fill("Recuerdos de INCONNECT");
  await page.getByLabel("Fotos de la cajita").setInputFiles({
    name: "foto.png",
    mimeType: "image/png",
    buffer: readFileSync(new URL("../fixtures/photo.png", import.meta.url)),
  });
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Recuerdos de INCONNECT" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Resumen", exact: true }).click();
  await page
    .getByRole("button", { name: "Abrir votación", exact: true })
    .click();
  await page
    .getByLabel("Confirma tu contraseña administrativa")
    .fill("Solo-Pruebas-E2E-Seguras");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.locator(".election-control")).toContainText(
    "El concurso está en curso",
  );
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.goto(draft + "/");
  await expect(
    page.getByRole("heading", { name: "Recuerdos de INCONNECT", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Código de participación").fill(rows[0].codigo);
  await page.getByRole("button", { name: "Entrar a votar" }).click();
  await page
    .getByRole("button", { name: "Elegir esta cajita" })
    .first()
    .click();
  await page.getByRole("button", { name: "Confirmar mi voto" }).click();
  await expect(
    page.getByRole("heading", { name: "¡Gracias por participar!" }),
  ).toBeVisible();
  await page.goto(draft + "/admin");
  await page
    .getByLabel("Contraseña administrativa")
    .fill("Solo-Pruebas-E2E-Seguras");
  await page.getByRole("button", { name: "Entrar al panel" }).click();
  await page
    .getByRole("button", { name: "Cerrar votación", exact: true })
    .click();
  await page
    .getByLabel("Confirma tu contraseña administrativa")
    .fill("Solo-Pruebas-E2E-Seguras");
  await page
    .getByRole("button", { name: "Cerrar votación", exact: true })
    .last()
    .click();
  await page
    .getByRole("button", { name: "Ver resultados", exact: true })
    .click();
  await expect(page.locator(".rank-card")).toHaveCount(6);
  await expect(page.locator(".results-intro")).toContainText(
    "1 votos · 2 participantes · 50%",
  );
  const resultPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar resultados" }).click();
  const result = await resultPromise;
  expect(await readFile(await result.path(), "utf8")).toContain("porcentaje");
  await page.screenshot({
    path: "test-results/panel-resultados.png",
    fullPage: true,
  });
  const projection = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: "Proyectar resultados" }).click(),
  ]).then(([popup]) => popup);
  await expect(
    projection.getByRole("heading", { name: "Resultados finales" }),
  ).toBeVisible();
  await expect(projection.locator(".podium-card").first()).toContainText(
    "Primer lugar",
  );
  await projection.screenshot({
    path: "test-results/proyeccion.png",
    fullPage: true,
  });
});

test("altas en vivo con código copiable, búsqueda, corrección, emisión y baja", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: process.env.CAJITAVOTE_E2E_OPEN,
  });
  await page.goto("/admin");
  await page
    .getByLabel("Contraseña administrativa")
    .fill("Solo-Pruebas-E2E-Seguras");
  await page.getByRole("button", { name: "Entrar al panel" }).click();
  await page.getByRole("button", { name: /Participantes/ }).click();
  await page.getByRole("button", { name: "Alta individual" }).click();
  await page.getByLabel("Nombre completo").fill("María Última");
  await page.getByLabel("Tipo de participante").selectOption("solo_votante");
  await expect(page.getByLabel("Generar el código ahora")).toBeChecked();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  const codeDialog = page.getByRole("dialog", { name: "Código personal" });
  const code = await codeDialog
    .getByLabel("Código de participación")
    .inputValue();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  await codeDialog.getByRole("button", { name: "Copiar código" }).click();
  await expect(codeDialog.getByRole("status")).toHaveText("Código copiado.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await codeDialog
    .getByRole("button", { name: "Cerrar", exact: true })
    .last()
    .click();

  await page.getByLabel("Buscar participante").fill("maria ultima");
  await page.getByLabel("Filtrar por equipo").selectOption("solo");
  const row = page.getByRole("row", { name: /María Última/ });
  await expect(row).toContainText("Habilitado");
  await row.getByRole("button", { name: "Editar participante" }).click();
  await page.getByLabel("Tipo de participante").selectOption("integrante");
  await page.getByLabel("Equipo asignado").selectOption("2");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.getByLabel("Filtrar por equipo").selectOption("2");
  await expect(row).toContainText("Sin código");
  await row.getByRole("button", { name: "Generar código" }).click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(
    codeDialog.getByLabel("Código de participación"),
  ).not.toHaveValue(code);
  await codeDialog
    .getByRole("button", { name: "Cerrar", exact: true })
    .last()
    .click();
  await row.getByRole("button", { name: "Deshabilitar" }).click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(row).toContainText("Deshabilitado");
  await expect(row.getByRole("button")).toHaveText("Editar participante");

  await page.getByRole("button", { name: "Importar CSV" }).click();
  await page.getByLabel("Archivo CSV UTF-8").setInputFiles({
    name: "alta-en-vivo.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "id_participante,nombre,equipo,tipo\nEN-VIVO,Persona importada,2,integrante",
    ),
  });
  await page.getByRole("button", { name: "Previsualizar importación" }).click();
  await expect(page.getByLabel(/Generar y descargar códigos/)).toBeChecked();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Confirmar importación" }).click();
  expect((await download).suggestedFilename()).toBe(
    "codigos-entrega-unica.csv",
  );
  await page.getByLabel("Buscar participante").fill("importada");
  await expect(
    page.getByRole("row", { name: /Persona importada/ }),
  ).toContainText("Habilitado");
});
