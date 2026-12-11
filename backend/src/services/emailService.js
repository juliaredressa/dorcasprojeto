function getEmailConfig() {
    const { RESEND_API_KEY, RECOVERY_EMAIL_FROM } = process.env;
    if (!RESEND_API_KEY || !RECOVERY_EMAIL_FROM) {
        throw new Error("Serviço de e-mail não configurado.");
    }
    return { apiKey: RESEND_API_KEY, from: RECOVERY_EMAIL_FROM };
}

function getFrontendOrigin() {
    const { FRONTEND_URL } = process.env;
    if (!FRONTEND_URL) throw new Error("FRONTEND_URL não configurada.");
    const frontend = new URL(FRONTEND_URL);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(frontend.hostname);
    if ((frontend.protocol !== "https:" && !(local && frontend.protocol === "http:")) ||
        frontend.username || frontend.password || frontend.pathname !== "/" || frontend.search || frontend.hash) {
        throw new Error("FRONTEND_URL deve ser uma origem HTTPS ou um endereço HTTP local.");
    }
    return frontend.origin;
}

async function sendEmail({ to, subject, text, idempotencyKey }) {
    const config = getEmailConfig();
    const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
            ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {})
        },
        body: JSON.stringify({ from: config.from, to: [to], subject, text }),
        signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
        const error = await response.json().catch(() => null);
        const name = typeof error?.name === "string" && /^[a-z_]{1,64}$/.test(error.name)
            ? ` (${error.name})`
            : "";
        throw new Error(`O serviço de e-mail retornou HTTP ${response.status}${name}.`);
    }
}

module.exports = { getEmailConfig, getFrontendOrigin, sendEmail };
