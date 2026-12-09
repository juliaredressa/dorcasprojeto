const { cpfValido, normalizarCpf } = require('../utils/cpf');
const db = require('../db');
const pool = require('../databasePool');

exports.listarResponsaveis = (req, res) => {
    const sql = `
        SELECT
            p.id_pessoa,
            p.nome
        FROM pessoa p
        INNER JOIN funcionario f
            ON p.id_pessoa = f.id_pessoa
        ORDER BY p.nome
    `;

    db.query(sql, (err, results) => {
        if (err) {
            return res.status(500).json({
                erro: 'Erro ao listar colaboradores responsáveis'
            });
        }

        res.json(results);
    });
};

exports.listar = (req, res) => {

    const sql = `
        SELECT
            p.id_pessoa,
            p.nome,
            p.cpf,
            p.telefone,
            p.email,
            p.endereco,
            f.cargo,
            f.matricula,
            f.data_admissao
        FROM pessoa p
        INNER JOIN funcionario f
            ON p.id_pessoa = f.id_pessoa
        ORDER BY p.nome
    `;

    db.query(sql, (err, results) => {

        if (err) {
            return res.status(500).json({
                erro: 'Erro ao listar colaboradores'
            });
        }

        res.json(results);
    });
};

exports.buscar = (req, res) => {
    const sql = `
        SELECT
            p.id_pessoa,
            p.nome,
            p.cpf,
            p.telefone,
            p.email,
            p.endereco,
            f.cargo,
            f.matricula,
            f.data_admissao
        FROM pessoa p
        INNER JOIN funcionario f
            ON p.id_pessoa = f.id_pessoa
        WHERE p.id_pessoa = ?
    `;

    db.query(sql, [req.params.id], (err, results) => {
        if (err) {
            return res.status(500).json({ erro: 'Erro ao buscar colaborador' });
        }
        if (results.length === 0) {
            return res.status(404).json({ erro: 'Colaborador não encontrado' });
        }
        res.json(results[0]);
    });
};


exports.cadastrar = (req, res) => {

    const {
        nome,
        cpf,
        telefone,
        email,
        endereco,
        cargo,
        matricula,
        data_admissao
    } = req.body;

    if (
        !nome ||
        !cpf ||
        !cargo ||
        !matricula ||
        !data_admissao
    ) {
        return res.status(400).json({
            erro: 'Preencha os campos obrigatórios'
        });
    }

    if (!cpfValido(cpf)) return res.status(400).json({ erro: "Informe um CPF válido." });

    db.getConnection((connectionError, connection) => {
        if (connectionError) {
            return res.status(500).json({
                erro: 'Erro na transação'
            });
        }

        connection.beginTransaction(err => {
            if (err) {
                connection.release();
                return res.status(500).json({
                    erro: 'Erro na transação'
                });
            }

        const sqlPessoa = `
            INSERT INTO pessoa
            (nome, cpf, telefone, email, endereco)
            VALUES (?, ?, ?, ?, ?)
        `;

        connection.query(
            sqlPessoa,
            [nome, normalizarCpf(cpf), telefone, email, endereco],
            (err, result) => {

                if (err) {

                    return connection.rollback(() => {
                        connection.release();
                        if (err.code === 'ER_DUP_ENTRY') {
                            return res.status(409).json({ erro: 'Já existe uma pessoa cadastrada com este CPF.' });
                        }
                        return res.status(500).json({ erro: 'Erro ao cadastrar pessoa.' });
                    });

                }

                const idPessoa = result.insertId;

                const sqlFuncionario = `
                    INSERT INTO funcionario
                    (
                        id_pessoa,
                        cargo,
                        matricula,
                        data_admissao
                    )
                    VALUES (?, ?, ?, ?)
                `;

                connection.query(
                    sqlFuncionario,
                    [
                        idPessoa,
                        cargo,
                        matricula,
                        data_admissao
                    ],
                    err => {

                        if (err) {

                            return connection.rollback(() => {
                                connection.release();
                                res.status(400).json({
                                    erro: 'Erro ao cadastrar colaborador',
                                    detalhe: err.message
                                });
                            });

                        }

                        connection.commit(err => {

                            if (err) {

                                return connection.rollback(() => {
                                    connection.release();
                                    res.status(500).json({
                                        erro: 'Erro ao finalizar cadastro'
                                    });
                                });

                            }

                            connection.release();
                            res.status(201).json({
                                mensagem: 'Colaborador cadastrado',
                                id_pessoa: idPessoa
                            });

                        });

                    }
                );

            }
        );

    });
        });
};


exports.editar = async (req, res) => {

    const { id } = req.params;

    const {
        nome,
        cpf,
        telefone,
        email,
        endereco,
        cargo,
        matricula,
        data_admissao
    } = req.body;

    if (!nome || !cpf || !cargo || !matricula || !data_admissao) {
        return res.status(400).json({ erro: 'Preencha os campos obrigatórios' });
    }
    if (!cpfValido(cpf)) return res.status(400).json({ erro: 'Informe um CPF válido.' });
    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [pessoas] = await connection.query(
            `SELECT p.email FROM pessoa p
             INNER JOIN funcionario f ON f.id_pessoa = p.id_pessoa
             WHERE p.id_pessoa = ? FOR UPDATE`,
            [id]
        );
        if (!pessoas.length) {
            await connection.rollback();
            return res.status(404).json({ erro: 'Colaborador não encontrado.' });
        }
        const normalizeEmail = (value) => typeof value === 'string' ? value.trim() : '';
        if (normalizeEmail(email) !== normalizeEmail(pessoas[0].email)) {
            const [users] = await connection.query('SELECT is_admin FROM usuario WHERE id_usuario = ?', [req.session.usuario.id_usuario]);
            if (!users.length || !users[0].is_admin) {
                await connection.rollback();
                return res.status(403).json({ erro: 'Somente administradores podem alterar o e-mail do colaborador.' });
            }
        }
        await connection.query(
            'UPDATE pessoa SET nome = ?, cpf = ?, telefone = ?, email = ?, endereco = ? WHERE id_pessoa = ?',
            [nome, normalizarCpf(cpf), telefone || null, email || null, endereco || null, id]
        );
        await connection.query(
            'UPDATE funcionario SET cargo = ?, matricula = ?, data_admissao = ? WHERE id_pessoa = ?',
            [cargo, matricula, data_admissao, id]
        );
        await connection.commit();
        return res.json({ mensagem: 'Colaborador atualizado' });
    } catch (erro) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Erro ao desfazer atualização de colaborador:', rollbackError.message);
            }
        }
        console.error('Erro ao atualizar colaborador:', erro.message);
        if (erro.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ erro: 'Já existe uma pessoa com este CPF ou matrícula.' });
        }
        return res.status(500).json({ erro: 'Erro ao atualizar colaborador.' });
    } finally {
        if (connection) connection.release();
    }
};


exports.excluir = async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({
            mensagem: 'O identificador do colaborador é inválido.'
        });
    }

    if (req.session?.usuario?.id_funcionario === id) {
        return res.status(409).json({
            mensagem: 'Não é possível excluir o colaborador da sessão atual.'
        });
    }

    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();

        const [colaboradores] = await connection.query(
            'SELECT id_pessoa FROM funcionario WHERE id_pessoa = ? FOR UPDATE',
            [id]
        );
        if (colaboradores.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                mensagem: 'Colaborador não encontrado.'
            });
        }

        await connection.query(
            'DELETE FROM usuario WHERE id_funcionario = ?',
            [id]
        );
        await connection.query(
            'DELETE FROM funcionario WHERE id_pessoa = ?',
            [id]
        );
        await connection.query(
            'DELETE FROM pessoa WHERE id_pessoa = ?',
            [id]
        );
        await connection.commit();

        res.json({
            mensagem: 'Colaborador e sua conta de acesso foram excluídos.'
        });
    } catch (erro) {
        if (connection) {
            await connection.rollback().catch((erroRollback) => {
                console.error(erroRollback);
            });
        }

        if (erro.code === 'ER_ROW_IS_REFERENCED_2') {
            return res.status(409).json({
                mensagem: 'Este colaborador possui registros vinculados (como doações, kits ou triagens) e não pode ser excluído para preservar o histórico.'
            });
        }

        console.error(erro);
        res.status(500).json({
            mensagem: 'Não foi possível excluir o colaborador.'
        });
    } finally {
        if (connection) connection.release();
    }
};