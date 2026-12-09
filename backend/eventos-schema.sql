SET @dorcas_ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'gestante' AND COLUMN_NAME = 'sexo_bebe'),
    'DO 0',
    'ALTER TABLE gestante ADD COLUMN sexo_bebe VARCHAR(20) NOT NULL DEFAULT ''NAO_INFORMADO'''
);
PREPARE dorcas_stmt FROM @dorcas_ddl;
EXECUTE dorcas_stmt;
DEALLOCATE PREPARE dorcas_stmt;

SET @dorcas_ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'doacao' AND COLUMN_NAME = 'id_evento'),
    'DO 0',
    'ALTER TABLE doacao ADD COLUMN id_evento INT NULL'
);
PREPARE dorcas_stmt FROM @dorcas_ddl;
EXECUTE dorcas_stmt;
DEALLOCATE PREPARE dorcas_stmt;

SET @dorcas_ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kit_maternidade' AND COLUMN_NAME = 'id_evento'),
    'DO 0',
    'ALTER TABLE kit_maternidade ADD COLUMN id_evento INT NULL'
);
PREPARE dorcas_stmt FROM @dorcas_ddl;
EXECUTE dorcas_stmt;
DEALLOCATE PREPARE dorcas_stmt;

CREATE TABLE IF NOT EXISTS evento (
    id_evento INT NOT NULL AUTO_INCREMENT,
    nome_evento VARCHAR(150) NOT NULL,
    descricao TEXT NULL,
    data_evento DATE NOT NULL,
    horario TIME NULL,
    local_evento VARCHAR(255) NULL,
    PRIMARY KEY (id_evento)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS palestra (
    id_palestra INT NOT NULL AUTO_INCREMENT,
    id_evento INT NOT NULL,
    titulo VARCHAR(150) NOT NULL,
    descricao TEXT NULL,
    horario TIME NULL,
    id_psicologo INT NOT NULL,
    PRIMARY KEY (id_palestra),
    CONSTRAINT fk_palestra_evento
        FOREIGN KEY (id_evento) REFERENCES evento(id_evento)
        ON DELETE CASCADE,
    CONSTRAINT fk_palestra_psicologo
        FOREIGN KEY (id_psicologo) REFERENCES funcionario(id_pessoa)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS evento_participante (
    id_evento INT NOT NULL,
    id_gestante INT NOT NULL,
    presente TINYINT(1) NOT NULL DEFAULT 1,
    id_kit INT NULL,
    PRIMARY KEY (id_evento, id_gestante),
    UNIQUE KEY uk_evento_participante_kit (id_kit),
    CONSTRAINT fk_evento_participante_evento
        FOREIGN KEY (id_evento) REFERENCES evento(id_evento)
        ON DELETE CASCADE,
    CONSTRAINT fk_evento_participante_gestante
        FOREIGN KEY (id_gestante) REFERENCES gestante(id_pessoa),
    CONSTRAINT fk_evento_participante_kit
        FOREIGN KEY (id_kit) REFERENCES kit_maternidade(id_kit)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @dorcas_ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'doacao' AND CONSTRAINT_NAME = 'fk_doacao_evento'),
    'DO 0',
    'ALTER TABLE doacao ADD CONSTRAINT fk_doacao_evento
     FOREIGN KEY (id_evento) REFERENCES evento(id_evento) ON DELETE SET NULL'
);
PREPARE dorcas_stmt FROM @dorcas_ddl;
EXECUTE dorcas_stmt;
DEALLOCATE PREPARE dorcas_stmt;

SET @dorcas_ddl = IF(
    EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kit_maternidade' AND CONSTRAINT_NAME = 'fk_kit_evento'),
    'DO 0',
    'ALTER TABLE kit_maternidade ADD CONSTRAINT fk_kit_evento
     FOREIGN KEY (id_evento) REFERENCES evento(id_evento) ON DELETE SET NULL'
);
PREPARE dorcas_stmt FROM @dorcas_ddl;
EXECUTE dorcas_stmt;
DEALLOCATE PREPARE dorcas_stmt;
