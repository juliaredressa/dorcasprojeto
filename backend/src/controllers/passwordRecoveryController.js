const { createHash, createHmac, randomInt } = require("node:crypto");
const bcrypt = require("bcrypt");
const pool = require("../databasePool");
const { passwordFingerprint } = require("../middleware/sessionAuthentication");
const { getEmailConfig, sendEmail } = require("../services/emailService");
const { limit } = require("../services/recoveryRateLimit");

const genericMessage = "Se os dados corresponderem a uma conta, a solicitação será processada. Verifique seu e-mail e a caixa de spam; se não receber o código, procure o administrador.";
const invalidCodeMessage = "O código é inválido ou expirou. Solicite uma nova recuperação.";

function hash(value) {
    return createHash("sha256").update(value).digest("hex");
}

function normalizedEmail(value) {
    return value.trim().toLowerCase();
}

function codeHash(userId, code) {
    return createHmac("sha256", process.env.SESSION_SECRET)
        .update(`password-reset:${userId}:${code}`)
        .digest("hex");
}

function recoveryConfig() {
    const { SESSION_SECRET } = process.env;
    if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
        throw new Error("Configuração de recuperação de senha incompleta.");
    }
    getEmailConfig();
}

async function sendRecoveryEmail(email, code) {
    await sendEmail({
        to: email,
        subject: "Código de recuperação de senha - Projeto Dorcas",
        text: `Seu código de recuperação é: ${code}\n\nDigite o código na tela do Dorcas. Ele vale por 15 minutos e pode ser usado uma vez.\n\nSe você não solicitou a recuperação, ignore este e-mail.`
    });
}

const solicitarRecuperacao = async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        recoveryConfig();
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
            const code = String(randomInt(1000000)).padStart(6, "0");
            const tokenHash = codeHash(user.id_usuario, code);
            await pool.query("DELETE FROM password_reset_token WHERE expires_at <= NOW() LIMIT 50");
            await pool.query(
                `INSERT INTO password_reset_token (token_hash, id_usuario, email_hash, password_hash, expires_at)
                 VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))
                 ON DUPLICATE KEY UPDATE email_hash = VALUES(email_hash),
                     password_hash = VALUES(password_hash), expires_at = VALUES(expires_at)`,
                [tokenHash, user.id_usuario, hash(email), passwordFingerprint(user.senha)]
            );
            setImmediate(async () => {
                try {
                    await sendRecoveryEmail(user.email.trim(), code);
                } catch (error) {
                    console.error("Falha ao enviar e-mail de recuperação:", error.message);
                    try {
                        await pool.query("DELETE FROM password_reset_token WHERE token_hash = ?", [tokenHash]);
                    } catch (cleanupError) {
                        console.error("Falha ao invalidar código não enviado:", cleanupError.message);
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
        const { login, codigo, senha } = req.body || {};
        if (typeof login !== "string" || !login.trim() || login.trim().length > 100 ||
            typeof codigo !== "string" || !/^\d{6}$/.test(codigo)) {
            return res.status(400).json({ mensagem: invalidCodeMessage });
        }
        if (typeof senha !== "string" || senha.length < 8 || Buffer.byteLength(senha, "utf8") > 72) {
            return res.status(400).json({ mensagem: "A senha deve ter pelo menos 8 caracteres e no máximo 72 bytes." });
        }
        const [accounts] = await pool.query("SELECT id_usuario FROM usuario WHERE login = ?", [login.trim()]);
        const account = accounts[0];
        const accountKey = account ? account.id_usuario : `unknown:${login.trim().toLowerCase()}`;
        if (!(await limit(`reset-account:${accountKey}`, 5))) {
            return res.status(429).json({ mensagem: "Muitas tentativas. Aguarde 15 minutos e tente novamente." });
        }
        if (!account) {
            return res.status(400).json({ mensagem: invalidCodeMessage });
        }
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.query(
            `SELECT t.id_usuario, t.email_hash, t.password_hash, u.senha, p.email
             FROM password_reset_token t
             INNER JOIN usuario u ON u.id_usuario = t.id_usuario
             INNER JOIN pessoa p ON p.id_pessoa = u.id_funcionario
             WHERE t.token_hash = ? AND t.expires_at > NOW()
             FOR UPDATE`,
            [codeHash(account.id_usuario, codigo)]
        );
        const row = rows[0];
        if (!row || !row.email || hash(normalizedEmail(row.email)) !== row.email_hash ||
            passwordFingerprint(row.senha) !== row.password_hash) {
            await connection.rollback();
            return res.status(400).json({ mensagem: invalidCodeMessage });
        }
        const newPassword = await bcrypt.hash(senha, 10);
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
