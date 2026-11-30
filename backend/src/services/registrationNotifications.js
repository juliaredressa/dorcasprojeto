const pool = require("../databasePool");
const { sendEmail, getFrontendOrigin } = require("./emailService");
const { activationToken } = require("../controllers/registrationController");

async function processNotifications() {
    const [rows] = await pool.query(
        `SELECT id_solicitacao, status, email, login, ativacao_nonce,
         ativacao_expira > NOW() AS ativacao_valida, email_versao, email_tentativas
         FROM solicitacao_cadastro
         WHERE status IN ('APROVADO', 'REJEITADO')
         AND ((email_status = 'PENDENTE' AND email_proxima_tentativa <= NOW())
           OR (email_status = 'ENVIANDO' AND email_lock_ate <= NOW()))
         ORDER BY email_proxima_tentativa, id_solicitacao LIMIT 10`
    );
    for (const row of rows) {
        const [claim] = await pool.query(
            `UPDATE solicitacao_cadastro SET email_status = 'ENVIANDO',
             email_lock_ate = DATE_ADD(NOW(), INTERVAL 1 MINUTE), email_tentativas = email_tentativas + 1
             WHERE id_solicitacao = ? AND email_versao = ? AND status IN ('APROVADO', 'REJEITADO')
             AND ((email_status = 'PENDENTE' AND email_proxima_tentativa <= NOW())
               OR (email_status = 'ENVIANDO' AND email_lock_ate <= NOW()))`,
            [row.id_solicitacao, row.email_versao]
        );
        if (!claim.affectedRows) continue;

        if (row.status === "APROVADO" && !row.ativacao_valida) {
            await pool.query(
                `UPDATE solicitacao_cadastro SET email_status = 'FALHA', email_lock_ate = NULL,
                 email_erro = 'Link expirado; solicite o reenvio.'
                 WHERE id_solicitacao = ? AND email_versao = ? AND email_status = 'ENVIANDO'`,
                [row.id_solicitacao, row.email_versao]
            );
            continue;
        }

        try {
            let text;
            if (row.status === "APROVADO") {
                if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || !row.ativacao_nonce) {
                    throw new Error("Configuração de ativação incompleta.");
                }
                const link = `${getFrontendOrigin()}/ativar-conta#${row.id_solicitacao}.${activationToken(row.id_solicitacao, row.ativacao_nonce)}`;
                text = `Sua solicitação de acesso ao Projeto Dorcas foi aprovada.\n\nSeu login: ${row.login}\nPara definir sua senha e acessar o sistema, use o link abaixo em até 48 horas:\n\n${link}\n\nSe você não solicitou acesso, ignore esta mensagem.`;
            } else {
                text = "Sua solicitação de acesso ao Projeto Dorcas foi rejeitada. Se precisar de esclarecimentos, entre em contato com a administração.";
            }
            await sendEmail({
                to: row.email,
                subject: row.status === "APROVADO" ? "Solicitação aprovada - Projeto Dorcas" : "Solicitação rejeitada - Projeto Dorcas",
                text,
                idempotencyKey: `cadastro-${row.id_solicitacao}-${row.email_versao}`
            });
            await pool.query(
                `UPDATE solicitacao_cadastro SET email_status = 'ENVIADO', email_lock_ate = NULL, email_erro = NULL
                 WHERE id_solicitacao = ? AND email_versao = ? AND email_status = 'ENVIANDO'`,
                [row.id_solicitacao, row.email_versao]
            );
        } catch (error) {
            console.error("Falha ao enviar notificação de cadastro:", error.message);
            const delay = [60, 300, 900, 3600][Math.min(row.email_tentativas, 3)];
            await pool.query(
                `UPDATE solicitacao_cadastro SET email_status = 'PENDENTE', email_lock_ate = NULL,
                 email_proxima_tentativa = DATE_ADD(NOW(), INTERVAL ? SECOND), email_erro = 'Falha ao enviar; nova tentativa agendada.'
                 WHERE id_solicitacao = ? AND email_versao = ? AND email_status = 'ENVIANDO'`,
                [delay, row.id_solicitacao, row.email_versao]
            );
        }
    }
}

function startRegistrationNotifications() {
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        try {
            await processNotifications();
        } catch (error) {
            console.error("Erro ao processar notificações de cadastro:", error.message);
        } finally {
            running = false;
        }
    };
    void run();
    const timer = setInterval(run, 30000);
    timer.unref();
}

module.exports = { processNotifications, startRegistrationNotifications };
