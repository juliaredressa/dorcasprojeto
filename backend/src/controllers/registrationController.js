const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const bcrypt = require("bcrypt");
const { cpfValido } = require("../utils/cpf");
const pool = require("../databasePool");
const { getFrontendOrigin } = require("../services/emailService");
const { limit } = require("../services/recoveryRateLimit");

const cargos = [
    "Administrador(a)", "Assistente social", "Auxiliar administrativo(a)", "Coordenador(a)",
    "Educador(a) social", "Psicólogo(a)", "Recepcionista", "Outro"
];

function normalizedEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizedCpf(value) {
    return typeof value === "string" ? value.replace(/[.\-\s]/g, "") : "";
}

function activationToken(id, nonce) {
    return createHmac("sha256", process.env.SESSION_SECRET)
        .update(`cadastro:${id}:${nonce}`).digest("hex");
}

function secretAvailable() {
    return typeof process.env.SESSION_SECRET === "string" && process.env.SESSION_SECRET.length >= 32;
}

async function requireAdmin(req, res, next) {
    try {
        const [users] = await pool.query("SELECT is_admin FROM usuario WHERE id_usuario = ?", [req.session.usuario.id_usuario]);
        if (!users.length || !users[0].is_admin) {
            return res.status(403).json({ mensagem: "Apenas administradores podem acessar solicitações." });
        }
        return next();
    } catch (error) {
        console.error("Erro ao verificar administrador:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível verificar o acesso." });
    }
}

async function solicitarCadastro(req, res) {
    res.set("Cache-Control", "no-store");
    if (!secretAvailable()) {
        return res.status(503).json({ mensagem: "O cadastro está indisponível. Procure o administrador." });
    }
    try {
        if (!(await limit(`registration-ip:${req.ip}`, 10))) {
            return res.status(429).json({ mensagem: "Muitas tentativas. Aguarde 15 minutos." });
        }
        const body = req.body || {};
        const nome = typeof body.nome === "string" ? body.nome.trim() : "";
        const cpf = normalizedCpf(body.cpf);
        const email = normalizedEmail(body.email);
        const telefone = typeof body.telefone === "string" ? body.telefone.trim() : "";
        const login = typeof body.login === "string" ? body.login.trim() : "";
        if (!nome || nome.length > 150 || !cpfValido(body.cpf) ||
            email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            telefone.length > 20 || !login || login.length > 100 || /[\x00-\x1f\x7f]/.test(login)) {
            return res.status(400).json({ mensagem: "Informe nome, CPF válido, e-mail válido e login." });
        }
        const [existing] = await pool.query("SELECT id_usuario FROM usuario WHERE login = ?", [login]);
        if (existing.length) {
            return res.status(409).json({ mensagem: "Já existe uma conta ou solicitação ativa com estes dados." });
        }
        await pool.query(
            `INSERT INTO solicitacao_cadastro (nome, cpf, email, telefone, login, login_reservado, cpf_reservado)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [nome, cpf, email, telefone || null, login, login, cpf]
        );
        return res.status(201).json({ mensagem: "Solicitação enviada. Aguarde a análise de um administrador e acompanhe seu e-mail." });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ mensagem: "Já existe uma conta ou solicitação ativa com estes dados." });
        }
        console.error("Erro ao solicitar cadastro:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível enviar a solicitação." });
    }
}

async function listarSolicitacoes(req, res) {
    try {
        const [rows] = await pool.query(
            `SELECT id_solicitacao, nome, cpf, email, telefone, login, status, criada_em, decidida_em,
                    id_funcionario, ativacao_expira, email_status, email_tentativas
             FROM solicitacao_cadastro ORDER BY (status = 'PENDENTE') DESC, criada_em DESC, id_solicitacao DESC`
        );
        res.set("Cache-Control", "no-store");
        return res.json(rows);
    } catch (error) {
        console.error("Erro ao listar solicitações:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível carregar as solicitações." });
    }
}

async function contarPendentes(req, res) {
    try {
        const [[row]] = await pool.query("SELECT COUNT(*) AS total FROM solicitacao_cadastro WHERE status = 'PENDENTE'");
        res.set("Cache-Control", "no-store");
        return res.json({ total: Number(row.total) });
    } catch (error) {
        console.error("Erro ao contar solicitações:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível verificar as solicitações." });
    }
}

async function listarColaboradores(req, res) {
    try {
        const [rows] = await pool.query(
            `SELECT p.id_pessoa, p.nome, p.cpf, p.email, f.matricula
             FROM funcionario f INNER JOIN pessoa p ON p.id_pessoa = f.id_pessoa
             LEFT JOIN usuario u ON u.id_funcionario = f.id_pessoa
             WHERE u.id_usuario IS NULL ORDER BY p.nome`
        );
        res.set("Cache-Control", "no-store");
        return res.json(rows);
    } catch (error) {
        console.error("Erro ao listar colaboradores para aprovação:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível carregar colaboradores." });
    }
}

async function decidir(req, res) {
    const id = Number(req.params.id);
    const { decisao, vinculo, id_funcionario, cargo, matricula, data_admissao } = req.body || {};
    if (!Number.isSafeInteger(id) || id < 1 || !["aprovar", "rejeitar"].includes(decisao)) {
        return res.status(400).json({ mensagem: "Informe uma decisão válida." });
    }
    if (decisao === "aprovar") {
        if (!secretAvailable()) return res.status(503).json({ mensagem: "A ativação de contas está indisponível. Configure o sistema antes de aprovar." });
        try {
            getFrontendOrigin();
        } catch (error) {
            console.error("Ativação indisponível:", error.message);
            return res.status(503).json({ mensagem: "A ativação de contas está indisponível. Configure o sistema antes de aprovar." });
        }
        if (!["existente", "novo"].includes(vinculo)) {
            return res.status(400).json({ mensagem: "Escolha se deseja vincular ou criar um colaborador." });
        }
        if (vinculo === "existente" && (!Number.isSafeInteger(Number(id_funcionario)) || Number(id_funcionario) < 1)) {
            return res.status(400).json({ mensagem: "Selecione um colaborador válido." });
        }
        if (vinculo === "novo" && (!cargos.includes(cargo) || typeof matricula !== "string" ||
            !matricula.trim() || matricula.trim().length > 30 || typeof data_admissao !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(data_admissao) ||
            Number.isNaN(Date.parse(`${data_admissao}T00:00:00Z`)) ||
            new Date(`${data_admissao}T00:00:00Z`).toISOString().slice(0, 10) !== data_admissao)) {
            return res.status(400).json({ mensagem: "Informe cargo, matrícula e data de admissão válidos." });
        }
    }

    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [requests] = await connection.query("SELECT * FROM solicitacao_cadastro WHERE id_solicitacao = ? FOR UPDATE", [id]);
        const request = requests[0];
        if (!request || request.status !== "PENDENTE") {
            await connection.rollback();
            return res.status(409).json({ mensagem: "Solicitação não encontrada ou já analisada." });
        }
        let funcionario = null;
        if (decisao === "aprovar") {
            const [existingLogins] = await connection.query("SELECT id_usuario FROM usuario WHERE login = ?", [request.login]);
            if (existingLogins.length) {
                await connection.rollback();
                return res.status(409).json({ mensagem: "O login solicitado já está em uso." });
            }
            if (vinculo === "existente") {
                const [people] = await connection.query(
                    `SELECT p.id_pessoa, p.cpf, p.email FROM pessoa p
                     INNER JOIN funcionario f ON f.id_pessoa = p.id_pessoa
                     WHERE p.id_pessoa = ? FOR UPDATE`, [Number(id_funcionario)]
                );
                const person = people[0];
                if (!person || normalizedCpf(person.cpf) !== request.cpf || normalizedEmail(person.email) !== request.email) {
                    await connection.rollback();
                    return res.status(409).json({ mensagem: "CPF ou e-mail não correspondem ao cadastro do colaborador selecionado." });
                }
                const [accounts] = await connection.query("SELECT id_usuario FROM usuario WHERE id_funcionario = ?", [person.id_pessoa]);
                const [reserved] = await connection.query(
                    "SELECT id_solicitacao FROM solicitacao_cadastro WHERE id_funcionario = ? AND status = 'APROVADO' AND id_solicitacao <> ?",
                    [person.id_pessoa, id]
                );
                if (accounts.length || reserved.length) {
                    await connection.rollback();
                    return res.status(409).json({ mensagem: "O colaborador já possui conta ou ativação pendente." });
                }
                funcionario = person.id_pessoa;
            } else {
                const [people] = await connection.query(
                    `SELECT id_pessoa FROM pessoa WHERE REPLACE(REPLACE(REPLACE(cpf, '.', ''), '-', ''), ' ', '') = ? FOR UPDATE`,
                    [request.cpf]
                );
                if (people.length) {
                    await connection.rollback();
                    return res.status(409).json({ mensagem: "CPF já cadastrado. Vincule ao colaborador existente ou verifique o cadastro." });
                }
                const [person] = await connection.query(
                    "INSERT INTO pessoa (nome, cpf, telefone, email) VALUES (?, ?, ?, ?)",
                    [request.nome, request.cpf, request.telefone, request.email]
                );
                funcionario = person.insertId;
                await connection.query(
                    "INSERT INTO funcionario (id_pessoa, cargo, matricula, data_admissao) VALUES (?, ?, ?, ?)",
                    [funcionario, cargo, matricula.trim(), data_admissao]
                );
            }
        }
        const nonce = decisao === "aprovar" ? randomBytes(32).toString("hex") : null;
        await connection.query(
            `UPDATE solicitacao_cadastro SET status = ?, id_funcionario = ?, id_admin = ?, decidida_em = NOW(),
             login_reservado = ?, cpf_reservado = ?, ativacao_nonce = ?,
             ativacao_expira = ${decisao === "aprovar" ? "DATE_ADD(NOW(), INTERVAL 48 HOUR)" : "NULL"},
             email_status = 'PENDENTE', email_versao = email_versao + 1, email_tentativas = 0,
             email_proxima_tentativa = NOW(), email_lock_ate = NULL, email_erro = NULL
             WHERE id_solicitacao = ?`,
            [decisao === "aprovar" ? "APROVADO" : "REJEITADO", funcionario, req.session.usuario.id_usuario,
                decisao === "aprovar" ? request.login : null, decisao === "aprovar" ? request.cpf : null, nonce, id]
        );
        await connection.commit();
        return res.json({ mensagem: "Decisão registrada. A notificação por e-mail será enviada e tentada novamente em caso de falha." });
    } catch (error) {
        if (connection) {
            try { await connection.rollback(); } catch (rollbackError) { console.error("Erro ao desfazer decisão:", rollbackError.message); }
        }
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ mensagem: "CPF, matrícula ou login já cadastrado." });
        }
        console.error("Erro ao decidir solicitação:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível registrar a decisão." });
    } finally {
        if (connection) connection.release();
    }
}

async function reenviar(req, res) {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ mensagem: "Solicitação inválida." });
    if (!secretAvailable()) return res.status(503).json({ mensagem: "A ativação está indisponível. Configure o sistema." });
    try {
        getFrontendOrigin();
        const [result] = await pool.query(
            `UPDATE solicitacao_cadastro SET ativacao_nonce = IF(status = 'APROVADO', ?, NULL),
             ativacao_expira = IF(status = 'APROVADO', DATE_ADD(NOW(), INTERVAL 48 HOUR), NULL),
             email_status = 'PENDENTE', email_versao = email_versao + 1, email_tentativas = 0,
             email_proxima_tentativa = NOW(), email_lock_ate = NULL, email_erro = NULL
             WHERE id_solicitacao = ? AND status IN ('APROVADO', 'REJEITADO')`,
            [randomBytes(32).toString("hex"), id]
        );
        if (!result.affectedRows) return res.status(409).json({ mensagem: "Não é possível reenviar esta notificação." });
        return res.json({ mensagem: "Notificação colocada na fila. O link anterior deixa de ser válido." });
    } catch (error) {
        console.error("Erro ao reenviar notificação:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível reenviar a notificação." });
    }
}

async function ativar(req, res) {
    res.set("Cache-Control", "no-store");
    if (!secretAvailable()) return res.status(503).json({ mensagem: "A ativação está indisponível." });
    let connection;
    try {
        if (!(await limit(`activation-ip:${req.ip}`, 30))) {
            return res.status(429).json({ mensagem: "Muitas tentativas. Aguarde 15 minutos." });
        }
        const { id, token, senha } = req.body || {};
        if (!Number.isSafeInteger(Number(id)) || Number(id) < 1 || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
            return res.status(400).json({ mensagem: "Link inválido ou expirado. Procure um administrador." });
        }
        if (typeof senha !== "string" || senha.length < 8 || Buffer.byteLength(senha, "utf8") > 72) {
            return res.status(400).json({ mensagem: "A senha deve ter pelo menos 8 caracteres e no máximo 72 bytes." });
        }
        const senhaHash = await bcrypt.hash(senha, 10);
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.query(
            "SELECT *, ativacao_expira > NOW() AS valida FROM solicitacao_cadastro WHERE id_solicitacao = ? FOR UPDATE",
            [Number(id)]
        );
        const request = rows[0];
        if (!request || request.status !== "APROVADO" || !request.valida || !request.ativacao_nonce ||
            !timingSafeEqual(Buffer.from(token, "hex"), Buffer.from(activationToken(request.id_solicitacao, request.ativacao_nonce), "hex"))) {
            await connection.rollback();
            return res.status(400).json({ mensagem: "Link inválido ou expirado. Procure um administrador." });
        }
        const [people] = await connection.query(
            `SELECT p.id_pessoa, p.cpf, p.email FROM pessoa p INNER JOIN funcionario f ON f.id_pessoa = p.id_pessoa
             WHERE p.id_pessoa = ? FOR UPDATE`, [request.id_funcionario]
        );
        const person = people[0];
        if (!person || normalizedCpf(person.cpf) !== request.cpf || normalizedEmail(person.email) !== request.email) {
            await connection.rollback();
            return res.status(409).json({ mensagem: "Os dados do colaborador foram alterados. Procure um administrador." });
        }
        const [accounts] = await connection.query("SELECT id_usuario FROM usuario WHERE id_funcionario = ? OR login = ?", [person.id_pessoa, request.login]);
        if (accounts.length) {
            await connection.rollback();
            return res.status(409).json({ mensagem: "Não foi possível ativar a conta. Procure um administrador." });
        }
        await connection.query("INSERT INTO usuario (id_funcionario, login, senha, is_admin) VALUES (?, ?, ?, 0)",
            [person.id_pessoa, request.login, senhaHash]);
        await connection.query(
            `UPDATE solicitacao_cadastro SET status = 'ATIVADO', ativacao_nonce = NULL,
             login_reservado = NULL, cpf_reservado = NULL WHERE id_solicitacao = ?`, [request.id_solicitacao]
        );
        await connection.commit();
        return res.json({ mensagem: "Conta ativada. Você já pode entrar com seu login e senha." });
    } catch (error) {
        if (connection) {
            try { await connection.rollback(); } catch (rollbackError) { console.error("Erro ao desfazer ativação:", rollbackError.message); }
        }
        if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ mensagem: "Não foi possível ativar a conta. Procure um administrador." });
        console.error("Erro ao ativar conta:", error.message);
        return res.status(500).json({ mensagem: "Não foi possível ativar a conta." });
    } finally {
        if (connection) connection.release();
    }
}

module.exports = { requireAdmin, solicitarCadastro, listarSolicitacoes, contarPendentes, listarColaboradores, decidir, reenviar, ativar, activationToken };
