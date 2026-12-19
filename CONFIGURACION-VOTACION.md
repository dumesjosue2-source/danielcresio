# Cómo guardar votos reales en Vercel (Mejor Administrador)

Como cada persona vota desde su propio celular, una página HTML estática por sí sola no puede juntar los votos de todos. Ya te dejé lista la función de servidor **`api/votes.js`** dentro de esta misma carpeta (`Home/`) para que funcione directo en **Vercel** sin instalar nada extra.

---

## Opción 1 (Recomendada): Vercel + Upstash Redis (Gratis, 2 minutos)

1. **Sube tu carpeta `Home/` a GitHub y despliégala en Vercel** (asegúrate de que `api/votes.js`, `index.html`, `votar.html`, `script.js`, `styles.css` y `admin-data.js` estén en la raíz del proyecto de Vercel).
2. En el panel de tu proyecto en **Vercel**, ve a la pestaña **Storage**.
3. Pulsa **Create Database → Upstash Redis** (plan gratuito) y conéctala a tu proyecto.
   - Vercel agregará automáticamente las variables `KV_REST_API_URL` / `KV_REST_API_TOKEN` (o `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
4. Ve a **Deployments → Redeploy** (para que la función `api/votes.js` tome las nuevas variables).
5. **¡Listo!** Al abrir tu página en Vercel:
   - La etiqueta cambiará automáticamente a **`En vivo (Vercel)`** en verde.
   - El código QR apuntará directo a `https://tu-proyecto.vercel.app/votar.html`.
   - Cada voto desde cualquier celular se guarda al instante (1 voto por dispositivo).
   - Pulsa **🔄 Actualizar votos** o activa **Auto (8s)** en la pestaña **🏆 Mejor Administrador**.

> **Tip opcional:** si quieres proteger el botón de *Reiniciar* en Vercel para que nadie borre votos por accidente, agrega la variable de entorno `ADMIN_RESET_KEY` en Vercel.

---

## Opción 2: Google Sheets + Apps Script (También gratis)

Si prefieres ver cada voto y comentario en una hoja de cálculo de Google:

1. Crea una hoja en [sheets.google.com](https://sheets.google.com).
2. Ve a **Extensiones → Apps Script**, borra el ejemplo y pega este código:

```javascript
const SHEET_NAME = 'Votos';

function getSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(['Fecha', 'Ronda', 'Código', 'Nombre', 'Motivo', 'DeviceId']);
  }
  return sheet;
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const data = JSON.parse(e.postData.contents || '{}');
    const code = String(data.code || '').trim().toUpperCase();
    const name = String(data.name || '').trim().toUpperCase();
    const reason = String(data.reason || '').trim().slice(0, 240);
    const deviceId = String(data.deviceId || '').trim();
    const round = String(data.round || '2026').trim();

    if (!code || !name) {
      return jsonResponse({ ok: false, message: 'Candidato inválido' });
    }

    const sheet = getSheet();
    const values = sheet.getDataRange().getValues();
    if (deviceId) {
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][1]) === round && String(values[i][5]) === deviceId) {
          return jsonResponse({ ok: false, error: 'duplicate', message: 'Ya registraste tu voto' });
        }
      }
    }

    sheet.appendRow([new Date(), round, code, name, reason, deviceId]);
    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ ok: false, message: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function doGet(e) {
  const round = (e && e.parameter && e.parameter.round) ? String(e.parameter.round) : '2026';
  const sheet = getSheet();
  const values = sheet.getDataRange().getValues();
  const counts = {};
  let total = 0;

  for (let i = 1; i < values.length; i++) {
    if (round && String(values[i][1]) !== round) continue;
    const code = String(values[i][2] || '').trim().toUpperCase();
    if (!code) continue;
    counts[code] = (counts[code] || 0) + 1;
    total++;
  }

  return jsonResponse({ ok: true, total, counts });
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
```

3. Haz clic en **Guardar → Implementar → Nueva implementación → Aplicación web**.
4. Configura:
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier persona**
5. Copia la URL terminada en `/exec`.
6. Puedes pegarla en el campo **URL de Google Apps Script** de la pestaña **🏆 Mejor Administrador**, o guardarla en Vercel como variable de entorno `APPS_SCRIPT_URL` y redeployar.

---

## Modo prueba local (antes de conectar la base de datos)
Mientras no conectes Upstash Redis ni Google Sheets, cuando abras `votar.html` desde el mismo navegador verás la etiqueta **`Prueba local`**:
- Los votos **sí se suman y se actualizan al instante** en la pestaña principal del mismo navegador.
- En la pantalla de *¡Gracias por tu voto!* aparece un botón **🔄 Probar otro voto (solo prueba local)** para que puedas probar varias veces sin borrar datos.
