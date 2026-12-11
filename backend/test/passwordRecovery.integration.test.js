const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, createHmac } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const bcrypt = require("bcrypt");

require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const database = `dorcas_recovery_test_${process.pid}_${Date.now()}`;
const originalFetch = global.fetch;
const sent = [];
let admin, db, server, base, pool, failMail = false;
let codigo, firstCookie, secondCookie;
const sha = (value) => createHash("sha256").update(value).digest("hex");

const codeHash = (code) => createHmac("sha256", process.env.SESSION_SECRET).update(`password-reset:1:${code}`).digest("hex");
const loginRecuperacao = "login-teste";

async function request(route, body, cookie, method = "POST") {
    const response = await originalFetch(`${base}${route}`, {
        method: body === undefined ? "GET" : method,
        headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    return {
        status: response.status,
        body: await response.json(),
        cookie: response.headers.get("set-cookie")?.split(";")[0]
    };
}

async function waitFor(condition) {
    for (let i = 0; i < 100; i++) {
        if (await condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("A operação assíncrona não foi concluída.");
}

before(async () => {
    const config = {
        host: process.env.TEST_DB_HOST || process.env.DB_HOST || "localhost",
        port: Number(process.env.TEST_DB_PORT || process.env.DB_PORT || 3306),
        user: process.env.TEST_DB_USER || process.env.DB_USER || "root",
        password: process.env.TEST_DB_PASSWORD ?? process.env.DB_PASSWORD ?? "",
        multipleStatements: true
    };
    admin = await mysql.createConnection(config);
    await admin.query(`CREATE DATABASE \`${database}\``);
    db = await mysql.createConnection({ ...config, database });
    await db.query(`
        CREATE TABLE pessoa (id_pessoa INT PRIMARY KEY, nome VARCHAR(100), email VARCHAR(150),
            cpf VARCHAR(20), telefone VARCHAR(20), endereco VARCHAR(100));
        CREATE TABLE funcionario (id_pessoa INT PRIMARY KEY, cargo VARCHAR(100), matricula VARCHAR(100), data_admissao DATE);
        CREATE TABLE usuario (id_usuario INT AUTO_INCREMENT PRIMARY KEY, id_funcionario INT,
            login VARCHAR(100) UNIQUE, senha VARCHAR(255), is_admin TINYINT DEFAULT 0);
    `);
    await db.query(fs.readFileSync(path.join(__dirname, "../password-recovery-schema.sql"), "utf8"));
    await db.query(`INSERT INTO pessoa (id_pessoa, nome, email, cpf) VALUES
        (1, 'Pessoa teste', 'pessoa@example.test', '00000010073'),
        (2, 'Admin teste', 'admin@example.test', '00000010154')`);
    await db.query(`INSERT INTO funcionario VALUES
        (1, 'Colaborador', 'TESTE', '2020-01-01'),
        (2, 'Administrador', 'ADMIN', '2020-01-01')`);
    await db.query("INSERT INTO usuario (id_funcionario, login, senha) VALUES (1, ?, ?)",
        ["login-teste", await bcrypt.hash("senha-antiga-teste", 10)]);
    await db.query("INSERT INTO usuario (id_funcionario, login, senha, is_admin) VALUES (2, ?, ?, 1)",
        ["admin-teste", await bcrypt.hash("senha-admin-teste", 10)]);

    process.env.DB_NAME = database;
    process.env.DB_HOST = config.host;
    process.env.DB_PORT = String(config.port);
    process.env.DB_USER = config.user;
    process.env.DB_PASSWORD = config.password;
    process.env.SESSION_SECRET = "segredo-aleatorio-exclusivo-para-testes-locais";
    process.env.RESEND_API_KEY = "chave-de-teste";
    process.env.RECOVERY_EMAIL_FROM = "Dorcas <teste@example.test>";
    process.env.FRONTEND_URL = "http://localhost:5173";

    global.fetch = async (url, options) => {
        assert.equal(url, "https://api.resend.com/emails");
        if (failMail) return new Response(null, { status: 503 });
        sent.push(JSON.parse(options.body));
        return new Response(JSON.stringify({ id: "fake" }), { status: 200 });
    };

    const express = require("express");
    const session = require("express-session");
    const { requireAuthentication } = require("../src/middleware/sessionAuthentication");
    pool = require("../src/databasePool");
    const app = express();
    app.use(express.json());
    app.use(session({ secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false }));
    app.use("/api/login", require("../src/routes/loginRoutes"));
    app.use("/api/colaboradores", requireAuthentication, require("../src/routes/colaboradoresRoutes"));
    app.get("/private", requireAuthentication, (req, res) => res.json({ ok: true }));
    server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    global.fetch = originalFetch;
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end();
    if (db) await db.end();
    if (admin) {
        await admin.query(`DROP DATABASE IF EXISTS \`${database}\``);
        await admin.end();
    }
});

test("solicitação genérica envia código apenas para os dados correspondentes", async () => {
    const key = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    assert.equal((await request("/api/login/recuperar-senha", { login: "login-teste", email: "pessoa@example.test" })).status, 503);
    process.env.RESEND_API_KEY = key;
    const unknown = await request("/api/login/recuperar-senha", { login: "inexistente", email: "outro@example.test" });
    const matching = await request("/api/login/recuperar-senha", { login: "login-teste", email: "pessoa@example.test" });
    assert.equal(unknown.status, 202);
    assert.deepEqual(unknown.body, matching.body);
    await waitFor(() => sent.length === 1);
    assert.deepEqual(sent[0].to, ["pessoa@example.test"]);
    codigo = sent[0].text.match(/Seu código de recuperação é: (\d{6})/)[1];
    const [rows] = await db.query("SELECT token_hash FROM password_reset_token");
    assert.equal(rows[0].token_hash, codeHash(codigo));
    assert.notEqual(rows[0].token_hash, codigo);
});

test("código é usado uma vez e invalida todas as sessões anteriores", async () => {
    const login = { login: "login-teste", senha: "senha-antiga-teste" };
    firstCookie = (await request("/api/login", login)).cookie;
    secondCookie = (await request("/api/login", login)).cookie;
    assert.equal((await request("/private", undefined, firstCookie)).status, 200);
    assert.equal((await request("/api/login/redefinir-senha", { login: loginRecuperacao, codigo, senha: "curta" })).status, 400);
    const attempts = await Promise.all([
        request("/api/login/redefinir-senha", { login: loginRecuperacao, codigo, senha: "nova-senha-teste" }),
        request("/api/login/redefinir-senha", { login: loginRecuperacao, codigo, senha: "nova-senha-teste" })
    ]);
    assert.deepEqual(attempts.map((result) => result.status).sort(), [200, 400]);
    assert.equal((await request("/api/login/verificar", undefined, firstCookie)).status, 401);
    assert.equal((await request("/private", undefined, secondCookie)).status, 401);
    assert.equal((await request("/api/login", login)).status, 401);
    assert.equal((await request("/api/login", { login: login.login, senha: "nova-senha-teste" })).status, 200);
});

test("código expirado ou emitido antes da mudança de e-mail é recusado", async () => {
    const [users] = await db.query("SELECT senha FROM usuario WHERE id_usuario = 1");
    const expired = "000001";
    const changed = "000002";
    await db.query(`INSERT INTO password_reset_token VALUES
        (?, 1, ?, ?, DATE_SUB(NOW(), INTERVAL 1 SECOND)),
        (?, 1, ?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
    [codeHash(expired), sha("pessoa@example.test"), sha(users[0].senha),
        codeHash(changed), sha("pessoa@example.test"), sha(users[0].senha)]);
    assert.equal((await request("/api/login/redefinir-senha", { login: loginRecuperacao, codigo: expired, senha: "outra-senha-teste" })).status, 400);
    await db.query("UPDATE pessoa SET email = 'novo@example.test' WHERE id_pessoa = 1");
    assert.equal((await request("/api/login/redefinir-senha", { login: loginRecuperacao, codigo: changed, senha: "outra-senha-teste" })).status, 400);
});

test("código anterior a outra alteração de senha é recusado", async () => {
    const [users] = await db.query("SELECT senha FROM usuario WHERE id_usuario = 1");
    const oldToken = "000003";
    await db.query(`INSERT INTO password_reset_token VALUES (?, 1, ?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
        [codeHash(oldToken), sha("novo@example.test"), sha(users[0].senha)]);
    await db.query("UPDATE usuario SET senha = ? WHERE id_usuario = 1", [await bcrypt.hash("alterada-em-outro-lugar", 10)]);
    assert.equal((await request("/api/login/redefinir-senha", { login: loginRecuperacao, codigo: oldToken, senha: "outra-senha-teste" })).status, 400);
});

test("somente administrador ativo pode alterar e-mail do colaborador", async () => {
    const employee = await request("/api/login", { login: "login-teste", senha: "alterada-em-outro-lugar" });
    const adminLogin = await request("/api/login", { login: "admin-teste", senha: "senha-admin-teste" });
    const edit = {
        nome: "Admin teste", cpf: "00000010154", email: "alterado@example.test",
        cargo: "Administrador", matricula: "ADMIN", data_admissao: "2020-01-01"
    };
    assert.equal((await request("/api/colaboradores/2", edit, employee.cookie, "PUT")).status, 403);
    const [unchanged] = await db.query("SELECT email FROM pessoa WHERE id_pessoa = 2");
    assert.equal(unchanged[0].email, "admin@example.test");
    assert.equal((await request("/api/colaboradores/2", edit, adminLogin.cookie, "PUT")).status, 200);
    await db.query("UPDATE usuario SET is_admin = 0 WHERE login = 'admin-teste'");
    assert.equal((await request("/api/colaboradores/2", { ...edit, email: "outro@example.test" }, adminLogin.cookie, "PUT")).status, 403);
});

test("falha de envio invalida o código e fica registrada sem revelar a conta", async (t) => {
    failMail = true;
    const log = t.mock.method(console, "error", () => {});
    const [before] = await db.query("SELECT COUNT(*) AS total FROM password_reset_token");
    const result = await request("/api/login/recuperar-senha", { login: "login-teste", email: "novo@example.test" });
    assert.equal(result.status, 202);
    await waitFor(() => log.mock.callCount() > 0);
    await waitFor(async () => {
        const [rows] = await db.query("SELECT COUNT(*) AS total FROM password_reset_token");
        return rows[0].total === before[0].total - 1;
    });
    failMail = false;
});

test("limita solicitações repetidas sem depender da existência da conta", async () => {
    const body = { login: "outro-login", email: "qualquer@example.test" };
    for (let i = 0; i < 5; i++) {
        assert.equal((await request("/api/login/recuperar-senha", body)).status, 202);
    }
    assert.equal((await request("/api/login/recuperar-senha", body)).status, 429);
});
