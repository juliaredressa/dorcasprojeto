const { createHash, timingSafeEqual } = require("node:crypto");
const pool = require("../databasePool");

function passwordFingerprint(passwordHash) {
    return createHash("sha256").update(passwordHash).digest("hex");
}

async function requireAuthentication(req, res, next) {
    const user = req.session?.usuario;
    const fingerprint = req.session?.passwordFingerprint;
    if (!user || typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)) {
        return res.status(401).json({ mensagem: "Autenticação necessária para acessar este recurso." });
    }

    try {
        const [users] = await pool.query("SELECT senha FROM usuario WHERE id_usuario = ?", [user.id_usuario]);
        const current = users.length ? passwordFingerprint(users[0].senha) : null;
        if (!current || !timingSafeEqual(Buffer.from(fingerprint, "hex"), Buffer.from(current, "hex"))) {
            req.session.destroy((error) => {
                if (error) console.error("Erro ao encerrar sessão invalidada:", error.message);
                res.clearCookie("connect.sid", { path: "/" });
                res.status(401).json({ mensagem: "Sessão expirada. Entre novamente." });
            });
            return;
        }
        next();
    } catch (error) {
        console.error("Erro ao verificar a sessão:", error.message);
        res.status(500).json({ mensagem: "Não foi possível verificar a sessão." });
    }
}

module.exports = { passwordFingerprint, requireAuthentication };
