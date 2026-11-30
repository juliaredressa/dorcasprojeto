const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const bcrypt = require("bcrypt");

require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const database = `dorcas_registration_test_${process.pid}_${Date.now()}`;
const originalFetch = global.fetch;
const sent = [];
let admin, db, server, pool, base, processNotifications, startRegistrationNotifications;
let adminCookie, otherAdminCookie, employeeCookie, requestId, existingRequestId;
let failedDelivery = false;

async function api(route, body, cookie) {
    const response = await originalFetch(`${base}${route}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    return {
        status: response.status,
        body: response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text,
        cookie: response.headers.get("set-cookie")?.split(";")[0]
    };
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
        CREATE TABLE pessoa (id_pessoa INT AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(150) NOT NULL,
            cpf VARCHAR(14) NOT NULL UNIQUE, email VARCHAR(150), telefone VARCHAR(20), endereco VARCHAR(255));
        CREATE TABLE funcionario (id_pessoa INT PRIMARY KEY, cargo VARCHAR(100), matricula VARCHAR(30) UNIQUE,
            data_admissao DATE);
        CREATE TABLE usuario (id_usuario INT AUTO_INCREMENT PRIMARY KEY, id_funcionario INT,
            login VARCHAR(100) UNIQUE, senha VARCHAR(255), is_admin TINYINT DEFAULT 0);
    `);
    await db.query(fs.readFileSync(path.join(__dirname, "../password-recovery-schema.sql"), "utf8"));
    await db.query(fs.readFileSync(path.join(__dirname, "../registration-schema.sql"), "utf8"));
    await db.query(`INSERT INTO pessoa (id_pessoa,nome,cpf,email) VALUES
        (1,'Admin teste','00000000001','admin@example.test'),
        (2,'Colaborador teste','00000000002','equipe@example.test'),
        (3,'Pessoa existente','00000000003','existente@example.test'),
        (4,'Segundo admin','00000000004','admin2@example.test')`);
    await db.query(`INSERT INTO funcionario VALUES
        (1,'Administrador(a)','A1','2020-01-01'), (2,'Outro','E1','2020-01-01'),
        (3,'Assistente social','E2','2020-01-01'), (4,'Administrador(a)','A2','2020-01-01')`);
    const password = await bcrypt.hash("senha-teste-local", 10);
    await db.query(`INSERT INTO usuario (id_funcionario,login,senha,is_admin) VALUES
        (1,'admin1',?,1), (2,'equipe',?,0), (4,'admin2',?,1)`, [password, password, password]);

    Object.assign(process.env, {
        DB_NAME: database, DB_HOST: config.host, DB_PORT: String(config.port), DB_USER: config.user,
        DB_PASSWORD: config.password, SESSION_SECRET: "segredo-aleatorio-exclusivo-para-testes-locais",
        RESEND_API_KEY: "chave-de-teste", RECOVERY_EMAIL_FROM: "Dorcas <teste@example.test>",
        FRONTEND_URL: "http://localhost:5173"
    });
    global.fetch = async (url, options) => {
        assert.equal(url, "https://api.resend.com/emails");
        if (failedDelivery) return new Response(null, { status: 503 });
        sent.push({ ...JSON.parse(options.body), key: options.headers["Idempotency-Key"] });
        return new Response(JSON.stringify({ id: "fake" }), { status: 200 });
    };
    const express = require("express");
    const session = require("express-session");
    const { requireAuthentication } = require("../src/middleware/sessionAuthentication");
    const { requireAdmin } = require("../src/controllers/registrationController");
    ({ processNotifications, startRegistrationNotifications } = require("../src/services/registrationNotifications"));
    pool = require("../src/databasePool");
    const app = express();
    app.use(express.json());
    app.use(session({ secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false }));
    app.use("/api/login", require("../src/routes/loginRoutes"));
    app.use("/api/solicitacoes-cadastro", requireAuthentication, requireAdmin, require("../src/routes/registrationRoutes"));
    server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    base = `http://127.0.0.1:${server.address().port}`;
    adminCookie = (await api("/api/login", { login: "admin1", senha: "senha-teste-local" })).cookie;
    otherAdminCookie = (await api("/api/login", { login: "admin2", senha: "senha-teste-local" })).cookie;
    employeeCookie = (await api("/api/login", { login: "equipe", senha: "senha-teste-local" })).cookie;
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

test("solicitação não cria conta; apenas administradores veem a fila", async () => {
    const submission = {
        nome: "Pessoa nova", cpf: "123.456.789-09", email: "nova@example.test",
        telefone: "11999999999", login: "pessoa-nova"
    };
    assert.equal((await api("/api/login/cadastro", submission)).status, 201);
    assert.equal((await api("/api/login/cadastro", submission)).status, 409);
    assert.equal((await api("/api/login/cadastro", { id_funcionario: 3, login: "antigo", senha: "123456" })).status, 400);
    assert.equal((await api("/api/login/cadastro", { ...submission, login: "nome\nmensagem" })).status, 400);
    assert.equal((await api("/api/login/colaboradores-disponiveis")).status, 404);
    assert.equal((await api("/api/login", { login: submission.login, senha: "qualquer-senha" })).status, 401);
    assert.equal((await api("/api/solicitacoes-cadastro", undefined, employeeCookie)).status, 403);
    const first = await api("/api/solicitacoes-cadastro", undefined, adminCookie);
    const second = await api("/api/solicitacoes-cadastro", undefined, otherAdminCookie);
    assert.equal(first.status, 200);
    assert.equal(second.body.length, 1);
    assert.equal(first.body[0].status, "PENDENTE");
    requestId = first.body[0].id_solicitacao;
});

test("decisão concorrente, retry de e-mail e ativação de novo colaborador", async (t) => {
    const approval = { decisao: "aprovar", vinculo: "novo", cargo: "Outro", matricula: "N1", data_admissao: "2026-01-01" };
    const results = await Promise.all([
        api(`/api/solicitacoes-cadastro/${requestId}/decisao`, approval, adminCookie),
        api(`/api/solicitacoes-cadastro/${requestId}/decisao`, approval, otherAdminCookie)
    ]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
    assert.equal((await api("/api/login", { login: "pessoa-nova", senha: "senha-nova" })).status, 401);
    failedDelivery = true;
    const log = t.mock.method(console, "error", () => {});
    await processNotifications();
    assert.ok(log.mock.callCount() > 0);
    let [[row]] = await db.query("SELECT email_status,email_tentativas FROM solicitacao_cadastro WHERE id_solicitacao = ?", [requestId]);
    assert.equal(row.email_status, "PENDENTE");
    assert.equal(row.email_tentativas, 1);
    failedDelivery = false;
    await db.query("UPDATE solicitacao_cadastro SET email_proxima_tentativa = NOW() WHERE id_solicitacao = ?", [requestId]);
    await processNotifications();
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /foi aprovada/);
    assert.match(sent[0].key, /^cadastro-/);
    const [, id, token] = sent[0].text.match(/\/ativar-conta#(\d+)\.([a-f0-9]{64})/);
    [[row]] = await db.query("SELECT ativacao_nonce,email_status FROM solicitacao_cadastro WHERE id_solicitacao = ?", [requestId]);
    assert.notEqual(row.ativacao_nonce, token);
    assert.equal(row.email_status, "ENVIADO");
    assert.equal((await api("/api/login/ativar-conta", { id, token, senha: "senha-nova-teste" })).status, 200);
    assert.equal((await api("/api/login/ativar-conta", { id, token, senha: "senha-nova-teste" })).status, 400);
    assert.equal((await api("/api/login", { login: "pessoa-nova", senha: "senha-nova-teste" })).status, 200);
    const [[created]] = await db.query("SELECT is_admin FROM usuario WHERE login = 'pessoa-nova'");
    assert.equal(created.is_admin, 0);
});

test("vínculo existente exige CPF e e-mail correspondentes; rejeição é notificada", async () => {
    const bad = { nome: "Pessoa existente", cpf: "00000000003", email: "outro@example.test", login: "existente" };
    assert.equal((await api("/api/login/cadastro", bad)).status, 201);
    let rows = (await api("/api/solicitacoes-cadastro", undefined, adminCookie)).body;
    const badId = rows.find((row) => row.status === "PENDENTE").id_solicitacao;
    assert.equal((await api(`/api/solicitacoes-cadastro/${badId}/decisao`,
        { decisao: "aprovar", vinculo: "existente", id_funcionario: 3 }, adminCookie)).status, 409);
    assert.equal((await api(`/api/solicitacoes-cadastro/${badId}/decisao`, { decisao: "rejeitar" }, adminCookie)).status, 200);
    await processNotifications();
    assert.match(sent.at(-1).text, /foi rejeitada/);
    assert.equal((await api("/api/login/cadastro", { ...bad, email: "existente@example.test" })).status, 201);
    rows = (await api("/api/solicitacoes-cadastro", undefined, adminCookie)).body;
    existingRequestId = rows.find((row) => row.status === "PENDENTE").id_solicitacao;
    assert.equal((await api(`/api/solicitacoes-cadastro/${existingRequestId}/decisao`,
        { decisao: "aprovar", vinculo: "existente", id_funcionario: 3 }, adminCookie)).status, 200);
    await processNotifications();
    const [, id, token] = sent.at(-1).text.match(/\/ativar-conta#(\d+)\.([a-f0-9]{64})/);
    assert.equal((await api(`/api/solicitacoes-cadastro/${existingRequestId}/reenviar`, {}, adminCookie)).status, 200);
    assert.equal((await api("/api/login/ativar-conta", { id, token, senha: "senha-nova-teste" })).status, 400);
    await processNotifications();
    const [, newId, newToken] = sent.at(-1).text.match(/\/ativar-conta#(\d+)\.([a-f0-9]{64})/);
    assert.notEqual(newToken, token);
    assert.equal((await api("/api/login/ativar-conta", { id: newId, token: newToken, senha: "senha-nova-teste" })).status, 200);
    const [[account]] = await db.query("SELECT id_funcionario, is_admin FROM usuario WHERE login = 'existente'");
    assert.equal(account.id_funcionario, 3);
    assert.equal(account.is_admin, 0);
});

test("link expirado exige reenvio e administrador revogado perde acesso", async () => {
    assert.equal((await api("/api/login/cadastro", {
        nome: "Pessoa expirada", cpf: "98765432100", email: "expirada@example.test", login: "expirada"
    })).status, 201);
    const list = (await api("/api/solicitacoes-cadastro", undefined, adminCookie)).body;
    const id = list.find((row) => row.status === "PENDENTE").id_solicitacao;
    await db.query("UPDATE usuario SET is_admin = 0 WHERE login = 'admin2'");
    assert.equal((await api(`/api/solicitacoes-cadastro/${id}/decisao`, { decisao: "rejeitar" }, otherAdminCookie)).status, 403);
    assert.equal((await api(`/api/solicitacoes-cadastro/${id}/decisao`,
        { decisao: "aprovar", vinculo: "novo", cargo: "Outro", matricula: "N2", data_admissao: "2026-01-01" }, adminCookie)).status, 200);
    await db.query("UPDATE solicitacao_cadastro SET ativacao_expira = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE id_solicitacao = ?", [id]);
    const previous = sent.length;
    await processNotifications();
    assert.equal(sent.length, previous);
    const [[row]] = await db.query("SELECT email_status FROM solicitacao_cadastro WHERE id_solicitacao = ?", [id]);
    assert.equal(row.email_status, "FALHA");
    assert.equal((await api(`/api/solicitacoes-cadastro/${id}/reenviar`, {}, adminCookie)).status, 200);
    await processNotifications();
    assert.equal(sent.length, previous + 1);
});

test("notificações pendentes são retomadas ao iniciar o processador", async () => {
    assert.equal((await api("/api/login/cadastro", {
        nome: "Pessoa pendente", cpf: "54321678900", email: "pendente@example.test", login: "pendente"
    })).status, 201);
    const list = (await api("/api/solicitacoes-cadastro", undefined, adminCookie)).body;
    const id = list.find((row) => row.status === "PENDENTE").id_solicitacao;
    assert.equal((await api(`/api/solicitacoes-cadastro/${id}/decisao`, { decisao: "rejeitar" }, adminCookie)).status, 200);
    const previous = sent.length;
    startRegistrationNotifications();
    let status;
    for (let i = 0; i < 100; i++) {
        const [[row]] = await db.query("SELECT email_status FROM solicitacao_cadastro WHERE id_solicitacao = ?", [id]);
        status = row.email_status;
        if (status === "ENVIADO") break;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(status, "ENVIADO");
    assert.equal(sent.length, previous + 1);
    assert.match(sent.at(-1).text, /foi rejeitada/);
});
