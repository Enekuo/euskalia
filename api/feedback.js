import admin from "firebase-admin";

function getFeedbackApp() {
  const appName = "feedback";

  // Si ya existe, úsala
  try {
    return admin.app(appName);
  } catch (_) {
    // no existe -> la creamos
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY;

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Missing FIREBASE_* env vars for Firebase Admin");
  }

  // ✅ Normalización robusta (Vercel/Windows/Linux)
  privateKey = String(privateKey || "").trim();

  // Si viene con comillas al principio/fin, las quitamos
  if (
    (privateKey.startsWith('"') && privateKey.endsWith('"')) ||
    (privateKey.startsWith("'") && privateKey.endsWith("'"))
  ) {
    privateKey = privateKey.slice(1, -1);
  }

  // ✅ Soporta:
  // - \n literal (una sola línea en Vercel)
  // - saltos reales (multi-línea en Vercel)
  // - Windows \r\n
  privateKey = privateKey.replace(/\\n/g, "\n").replace(/\r\n/g, "\n");

  return admin.initializeApp(
    {
      credential: admin.credential.cert({
        projectId,
        clientEmail,
        privateKey,
      }),
      projectId,
    },
    appName
  );
}

const safeStr = (v, max = 6000) => {
  const s = (typeof v === "string" ? v : "").trim();
  return s.length > max ? s.slice(0, max) : s;
};

const getIp = (req) => {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length) return xf.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
};

// =============================================================================
// AVISO POR EMAIL (Resend) — extra sobre Firebase
// -----------------------------------------------------------------------------
// Cada mensaje de SOPORTE, además de guardarse en Firestore, se envía por email
// con Reply-To = email de la persona, para responder directamente desde Gmail.
// Variables de entorno (Vercel):
//   RESEND_API_KEY      clave de la API de Resend (obligatoria para enviar)
//   SUPPORT_EMAIL_TO    dirección que recibe los avisos (p. ej. tu Gmail)
//   SUPPORT_EMAIL_FROM  remitente; por defecto el de pruebas de Resend
//                       ("Euskalia <onboarding@resend.dev>"). Con el dominio
//                       verificado: "Euskalia <soporte@euskaliaweb.com>".
// Si falta alguna variable o Resend falla, NO se rompe el formulario: el
// mensaje ya está guardado en Firebase y el usuario ve que se envió bien.
// =============================================================================
const RESEND_TIMEOUT_MS = 6000;
const isEmail = (v) => /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(v || "");

const escapeHtml = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function sendSupportEmail({ email, subject, message, lang, page, name }) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.SUPPORT_EMAIL_TO;
  const from = process.env.SUPPORT_EMAIL_FROM || "Euskalia <onboarding@resend.dev>";
  if (!apiKey || !to) {
    console.warn("[feedback email] RESEND_API_KEY o SUPPORT_EMAIL_TO sin configurar: no se envía email");
    return { sent: false, reason: "not_configured" };
  }

  const date = new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid", dateStyle: "full", timeStyle: "short" });
  const replyTo = isEmail(email) ? email : null;
  const subj = `[Soporte Euskalia] ${subject || "(sin asunto)"}`.slice(0, 200);

  const rows = [
    ["Email", email || "(no indicado)"],
    ["Nombre", name || null],
    ["Asunto", subject || "(sin asunto)"],
    ["Idioma", lang || "(desconocido)"],
    ["Página", page || "(desconocida)"],
    ["Fecha", date],
  ].filter(([, v]) => v);

  const text =
    rows.map(([k, v]) => `${k}: ${v}`).join("\n") +
    `\n\n----- Mensaje -----\n${message}\n\n` +
    (replyTo ? "Responde a este correo para contestar directamente a la persona." : "La persona no dejó un email válido: no se puede responder directamente.");

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;line-height:1.5">
      <h2 style="margin:0 0 12px;font-size:18px">Nuevo mensaje de soporte</h2>
      <table style="border-collapse:collapse;margin-bottom:16px">
        ${rows
          .map(
            ([k, v]) =>
              `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;vertical-align:top"><b>${escapeHtml(k)}</b></td><td style="padding:4px 0">${escapeHtml(v)}</td></tr>`
          )
          .join("")}
      </table>
      <div style="padding:12px 14px;background:#f3f4f6;border-radius:8px;white-space:pre-wrap">${escapeHtml(message)}</div>
      <p style="color:#6b7280;font-size:12px;margin-top:16px">${
        replyTo
          ? "Responde a este correo para contestar directamente a la persona."
          : "La persona no dejó un email válido: no se puede responder directamente."
      }</p>
    </div>`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RESEND_TIMEOUT_MS);
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: to.split(",").map((x) => x.trim()).filter(Boolean),
        subject: subj,
        text,
        html,
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
      signal: controller.signal,
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => "");
      console.error("[feedback email] Resend error:", r.status, detail.slice(0, 500));
      return { sent: false, reason: `resend_${r.status}` };
    }
    return { sent: true };
  } catch (e) {
    console.error("[feedback email] envío fallido:", e?.message || e);
    return { sent: false, reason: "network" };
  } finally {
    clearTimeout(timer);
  }
}

const makePreview = (msg, max = 90) => {
  const s = safeStr(msg, 6000).replace(/\s+/g, " ").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) + "…" : s;
};

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
    }

    const body = req.body || {};
    if (body.website) return res.status(200).json({ ok: true }); // honeypot

    const type = safeStr(body.type, 20); // "support" | "suggestion"
    const name = safeStr(body.name, 120);
    const email = safeStr(body.email, 180);
    const subject = safeStr(body.subject, 180);
    const message = safeStr(body.message, 6000);
    const lang = safeStr(body.lang, 10);
    const page = safeStr(body.page, 300);
    const userId = safeStr(body.userId, 200);
    const source = safeStr(body.source, 40); // ✅ lo envía Suggestions

    if (type !== "support" && type !== "suggestion") {
      return res.status(400).json({ ok: false, error: "INVALID_TYPE" });
    }
    if (!message || message.length < 5) {
      return res.status(400).json({ ok: false, error: "MESSAGE_REQUIRED" });
    }

    const app = getFeedbackApp();
    const db = app.firestore();

    const preview = makePreview(message);

    await db.collection("feedback").add({
      type,

      status: "new",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),

      // contexto
      lang: lang || null,
      page: page || null,
      source: source || null,

      // datos usuario
      name: name || null,
      email: email || null,
      subject: subject || null,
      userId: userId || null,

      meta: {
        ip: getIp(req),
        ua: safeStr(req.headers["user-agent"] || "", 400),
      },

      // ✅ para verlo rápido
      preview: preview || null,

      // ✅ lo importante al final (tu “rojo”)
      message,
    });

    // ✅ Extra: aviso por email (solo soporte). Ya está guardado en Firebase, así
    // que un fallo aquí NO cambia la respuesta: el usuario ve que se envió bien.
    // Se espera al envío (con tope de 6 s) porque en serverless la función puede
    // congelarse en cuanto se responde.
    if (type === "support") {
      try {
        await sendSupportEmail({ email, subject, message, lang, page, name });
      } catch (e) {
        console.error("[feedback email] error inesperado:", e?.message || e);
      }
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("feedback api error:", err);
    return res.status(500).json({
      ok: false,
      error: "SERVER_ERROR",
      message: String(err?.message || err),
      code: err?.code || null,
    });
  }
}
