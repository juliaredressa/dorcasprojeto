const { createHash, createHmac, randomBytes } = require("node:crypto");
const bcrypt = require("bcrypt");
const pool = require("../databasePool");
const { passwordFingerprint } = require("../middleware/sessionAuthentication");

const genericMessage = "Se os dados corresponderem a uma conta, a solicitação será processada. Verifique seu e-mail e a caixa de spam; se não receber o link, procure o administrador.";
const invalidLinkMessage = "O link é inválido ou expirou. Solicite uma nova recuperação.";

function hash(value) {
    return createHash("sha256").update(value).digest("hex");
}

function normalizedEmail(value) {
    return value.trim().toLowerCase();
}

function recoveryConfig() {
    const { RESEND_API_KEY, RECOVERY_EMAIL_FROM, FRONTEND_URL, SESSION_SECRET } = process.env;
    if (!RESEND_API_KEY || !RECOVERY_EMAIL_FROM || !FRONTEND_URL || !SESSION_SECRET || SESSION_SECRET.length < 32) {
        throw new Error("Configuração de recuperação de senha incompleta.");
    }
    const frontend = new URL(FRONTEND_URL);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(frontend.hostname);
    if ((frontend.protocol !== "https:" && !(local && frontend.protocol === "http:")) ||
        frontend.username || frontend.password || frontend.pathname !== "/" || frontend.search || frontend.hash) {
        throw new Error("FRONTEND_URL deve ser uma origem HTTPS ou um endereço HTTP local.");
    }
    return { apiKey: RESEND_API_KEY, from: RECOVERY_EMAIL_FROM, frontend: frontend.origin };
}

async function limit(key, maximum) {
    const rateKey = createHmac("sha256", process.env.SESSION_SECRET).update(key).digest("hex");
    await pool.query("DELETE FROM password_reset_rate_limit WHERE expires_at < NOW() - INTERVAL 1 DAY LIMIT 50");
    await pool.query(
        `INSERT INTO password_reset_rate_limit (rate_key, attempts, expires_at)
         VALUES (?, 1, DATE_ADD(NOW(), INTERVAL 15 MINUTE))
         ON DUPLICATE KEY UPDATE
             attempts = IF(expires_at <= NOW(), 1, attempts + 1),
             expires_at = IF(expires_at <= NOW(), DATE_ADD(NOW(), INTERVAL 15 MINUTE), expires_at)`,
        [rateKey]
    );
    const [rows] = await pool.query("SELECT attempts FROM password_reset_rate_limit WHERE rate_key = ?", [rateKey]);
    return rows[0].attempts <= maximum;
}

async function sendRecoveryEmail(config, email, token) {
    const link = `${config.frontend}/redefinir-senha#${token}`;
    const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            from: config.from,
            to: [email],
            subject: "Recuperação de senha - Projeto Dorcas",
            text: `Para redefinir sua senha, acesse o link abaixo. Ele é válido por 30 minutos e pode ser usado uma vez.\n\n${link}\n\nSe você não solicitou a recuperação, ignore este e-mail.`
        }),
        signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error(`O serviço de e-mail retornou HTTP ${response.status}.`);
}

const solicitarRecuperacao = async (req, res) => {
    res.set("Cache-Control", "no-store");
    let config;
    try {
        config = recoveryConfig();
    } catch (error) {
        console.error("Recuperação indisponível:", error.message);
        return res.status(503).json({ mensagem: "A recuperação de senha está indisponível. Procure o administrador." });
    }

    try {
        if (!(await limit(`request-ip:${req.ip}`, 20))) {
            return res.status(429).json({ mensagem: "Muitas tentativas. Aguarde 15 minutos e tente novamente." });
        }
        const login = typeof req.body?.login === "string" ? req.body.login.trim() : "";
        const email = typeof req.body?.email === "string" ? normalizedEmail(req.body.email) : "";
        if (!login || login.length > 100 || !email || email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ mensagem: "Informe o login e um e-mail válido." });
        }
        if (!(await limit(`request-account:${login.toLowerCase()}`, 5))) {
            return res.status(429).json({ mensagem: "Muitas tentativas. Aguarde 15 minutos e tente novamente." });
        }

        const [users] = await pool.query(
            `SELECT u.id_usuario, u.senha, p.email
             FROM usuario u
             INNER JOIN funcionario f ON f.id_pessoa = u.id_funcionario
             INNER JOIN pessoa p ON p.id_pessoa = f.id_pessoa
             WHERE u.login = ? AND LOWER(TRIM(p.email)) = ?`,
            [login, email]
        );
        if (users.length) {
            const user = users[0];
            const token = randomBytes(32).toString("hex");
            const tokenHash = hash(token);
            await pool.query("DELETE FROM password_reset_token WHERE expires_at <= NOW() LIMIT 50");
            await pool.query(
                `INSERT INTO password_reset_token (token_hash, id_usuario, email_hash, password_hash, expires_at)
                 VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
                [tokenHash, user.id_usuario, hash(email), passwordFingerprint(user.senha)]
            );
            setImmediate(async () => {
                try {
                    await sendRecoveryEmail(config, user.email.trim(), token);
                } catch (error) {
                    console.error("Falha ao enviar e-mail de recuperação:", error.message);
                    try {
                        await pool.query("DELETE FROM password_reset_token WHERE token_hash = ?", [tokenHash]);
                    } catch (cleanupError) {
                        console.error("Falha ao invalidar link não enviado:", cleanupError.message);
                    }
                }
            });
        }
        return res.status(202).json({ mensagem: genericMessage });
    } catch (error) {
        console.error("Erro ao solicitar recuperação de senha:", error.message);
        return res.status(503).json({ mensagem: "A recuperação de senha está indisponível. Procure o administrador." });
    }
};

const redefinirSenha = async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
        return res.status(503).json({ mensagem: "A recuperação de senha está indisponível. Procure o administrador." });
    }
    let connection;
    try {
        if (!(await limit(`reset-ip:${req.ip}`, 30))) {
            return res.status(429).json({ mensagem: "Muitas tentativas. Aguarde 15 minutos e tente novamente." });
        }
        const { token, senha } = req.body || {};
        if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
            return res.status(400).json({ mensagem: invalidLinkMessage });
        }
        if (typeof senha !== "string" || senha.length < 8 || Buffer.byteLength(senha, "utf8") > 72) {
            return res.status(400).json({ mensagem: "A senha deve ter pelo menos 8 caracteres e no máximo 72 bytes." });
        }
        const newPassword = await bcrypt.hash(senha, 10);
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.query(
            `SELECT t.id_usuario, t.email_hash, t.password_hash, u.senha, p.email
             FROM password_reset_token t
             INNER JOIN usuario u ON u.id_usuario = t.id_usuario
             INNER JOIN pessoa p ON p.id_pessoa = u.id_funcionario
             WHERE t.token_hash = ? AND t.expires_at > NOW()
             FOR UPDATE`,
            [hash(token)]
        );
        const row = rows[0];
        if (!row || !row.email || hash(normalizedEmail(row.email)) !== row.email_hash ||
            passwordFingerprint(row.senha) !== row.password_hash) {
            await connection.rollback();
            return res.status(400).json({ mensagem: invalidLinkMessage });
        }
        await connection.query("UPDATE usuario SET senha = ? WHERE id_usuario = ?", [newPassword, row.id_usuario]);
        await connection.query("DELETE FROM password_reset_token WHERE id_usuario = ?", [row.id_usuario]);
        await connection.commit();
        return res.json({ mensagem: "Senha redefinida. Entre novamente com a nova senha." });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error("Erro ao desfazer redefinição:", rollbackError.message);
            }
        }
        console.error("Erro ao redefinir senha:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível redefinir a senha. Tente novamente." });
    } finally {
        if (connection) connection.release();
    }
};

module.exports = { solicitarRecuperacao, redefinirSenha };
