-- Execute no banco do Dorcas. Se houver conflito, a alteração é recusada.
-- Esta consulta mostra somente os IDs das fichas que precisam ser revisadas.
SELECT GROUP_CONCAT(id_pessoa ORDER BY id_pessoa) AS fichas_com_o_mesmo_cpf
FROM pessoa
GROUP BY REPLACE(REPLACE(REPLACE(cpf, '.', ''), '-', ''), ' ', '')
HAVING COUNT(*) > 1;

SET @dorcas_ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pessoa'
              AND INDEX_NAME = 'uk_pessoa_cpf_normalizado'),
    'DO 0',
    'ALTER TABLE pessoa
        ADD COLUMN cpf_normalizado VARCHAR(14) GENERATED ALWAYS AS
            (REPLACE(REPLACE(REPLACE(cpf, ''.'', ''''), ''-'', ''''), '' '', '''')) STORED,
        ADD UNIQUE KEY uk_pessoa_cpf_normalizado (cpf_normalizado)'
);
PREPARE dorcas_stmt FROM @dorcas_ddl;
EXECUTE dorcas_stmt;
DEALLOCATE PREPARE dorcas_stmt;
