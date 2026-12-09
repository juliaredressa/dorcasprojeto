-- Execute no banco do Dorcas. Preserva os IDs e as categorias já cadastradas.
INSERT INTO categoria_item (nome_categoria, descricao)
SELECT iniciais.nome_categoria, iniciais.descricao
FROM (
    SELECT 'Fraldas' AS nome_categoria, 'Fraldas descartáveis e reutilizáveis' AS descricao
    UNION ALL SELECT 'Higiene', 'Itens de higiene pessoal'
    UNION ALL SELECT 'Vestuário', 'Roupas e acessórios'
    UNION ALL SELECT 'Enxoval', 'Itens para o enxoval do bebê'
    UNION ALL SELECT 'Outros', 'Demais itens de doação'
) AS iniciais
WHERE NOT EXISTS (
    SELECT 1 FROM categoria_item AS categoria
    WHERE categoria.nome_categoria = iniciais.nome_categoria
);
