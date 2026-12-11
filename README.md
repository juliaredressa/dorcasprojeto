# Projeto Dorcas

Sistema web de apoio à gestão de uma organização social que acolhe gestantes e famílias. O projeto foi desenvolvido pelo grupo como parte da disciplina de Projeto Integrador de Tecnologias.

## Sobre o grupo

Somos um grupo de estudantes que desenvolve soluções de tecnologia para apoiar a organização dos atendimentos e das atividades sociais do Projeto Dorcas.

### Integrantes

- **Julia Cristina Lima Redressa** — Registro Acadêmico (RA): 10482626135
- **Guilherme de Matos Russo** — Registro Acadêmico (RA): 10482613585
- **João Pedro de Oliveira Zafalon** — Registro Acadêmico (RA): 10482614448

## Sobre o projeto

O sistema centraliza informações e rotinas de atendimento, permitindo acompanhar gestantes, registrar triagens sociais, organizar filas de prioridade, colaboradores, doações e estoque. Também oferece recursos para montar kits maternidade, gerenciar eventos e consultar relatórios. O acesso às áreas é protegido por autenticação e permissões de usuário.

## Organização do repositório

```text
.
├── backend/
│   ├── src/
│   │   ├── controllers/       # Regras das operações da aplicação
│   │   ├── middleware/        # Autenticação e controle de acesso
│   │   ├── routes/            # Rotas da API
│   │   ├── scripts/           # Scripts administrativos
│   │   └── services/          # Serviços de negócio
│   ├── test/                  # Testes de integração
│   ├── *.sql                  # Esquemas e migrações do backend
│   ├── .env.example           # Modelo de configuração local
│   └── package.json
├── frontend/
│   ├── public/                # Arquivos públicos da interface
│   ├── src/
│   │   ├── components/        # Layout e páginas da aplicação
│   │   ├── assets/            # Recursos visuais
│   │   └── *.jsx              # Inicialização e configuração da interface
│   └── package.json
├── migrations/                # Migrações adicionais do banco de dados
├── database.sql               # Estrutura inicial do banco de dados
├── package-lock.json          # Arquivo de dependências versionado
└── README.md                  # Documentação do projeto
```

### Principais funcionalidades

- Cadastro e acompanhamento de gestantes e triagens sociais.
- Organização da fila de prioridade.
- Gestão de colaboradores, doações, produtos e movimentações de estoque.
- Montagem e acompanhamento de kits maternidade.
- Organização de eventos e palestras.
- Emissão de relatórios de partos próximos, estoque e doações.
- Autenticação, controle de permissões e solicitações de acesso.

## Banco de dados

Na instalação nova, execute `database.sql` e selecione o banco com `USE dorcas_gestao;`.
Em um banco existente, selecione o banco já usado pelo backend e aplique os scripts abaixo
sem reexecutar `database.sql`.

- Rode `migrations/20261209_seed_product_categories.sql` para preencher as categorias
  que ainda não existem. A lista é usada no cadastro de produtos.
- Rode `migrations/20261209_unique_normalized_cpf.sql` para impedir que o mesmo CPF
  seja cadastrado com e sem pontuação. Se a consulta listar IDs de fichas duplicadas,
  revise essas fichas e seus vínculos antes de tentar novamente. O script não altera
  nem exclui fichas antigas.
- Rode `backend/eventos-schema.sql` para habilitar Eventos e os vínculos de eventos
  com doações e kits. As etapas já aplicadas são ignoradas.
- Para login, perfis, recuperação e solicitações, siga também as instruções dos
  módulos abaixo. Use `backend/.env.example` como modelo para `backend/.env.local`.

## Solicitação de acesso

Na tela de acesso, **Solicitar acesso** registra nome, CPF, e-mail, telefone opcional e login desejado. A conta não é criada imediatamente. Todos os administradores encontram as solicitações no perfil e na área **Solicitações de acesso**.

Ao aprovar, o administrador deve confirmar a identidade da pessoa e escolher um colaborador existente sem conta ou criar um novo, informando cargo, matrícula e data de admissão. Para vincular um colaborador existente, o CPF e o e-mail precisam coincidir com a ficha. A aprovação não concede privilégios administrativos, mesmo que o cargo seja Administrador(a).

Após a aprovação, a pessoa recebe um link de uso único, válido por 48 horas, para criar sua senha e ativar a conta. Uma rejeição também gera um e-mail. A lista administrativa mostra o estado de envio; falhas são tentadas novamente pelo backend, que deve permanecer ligado. **E-mail aceito pelo serviço** não garante entrega na caixa de entrada. O administrador pode reenviar a decisão; no caso de aprovação, isso invalida o link anterior. Confira os dados e obtenha confirmação de identidade por um canal confiável antes de aprovar.

Para instalar, aplique `backend/password-recovery-schema.sql` e `backend/registration-schema.sql` ao banco e reinicie o backend. É obrigatório configurar `SESSION_SECRET`, `FRONTEND_URL`, `RESEND_API_KEY` e `RECOVERY_EMAIL_FROM` conforme a seção abaixo. Sem o serviço de e-mail configurado, as decisões ficam registradas, mas os avisos não chegam; após configurar o serviço, o backend tentará novamente. As contas existentes continuam funcionando. Solicitações contêm dados pessoais: limite o acesso administrativo e defina uma política de retenção para o ambiente utilizado.

## Recuperação de senha

Na tela de acesso, **Esqueci minha senha** solicita o login e o e-mail cadastrado na ficha do colaborador. Quando os dados correspondem, um código de seis dígitos válido por 15 minutos é enviado por e-mail. Na próxima tela, informe o código e a nova senha. A redefinição encerra as sessões anteriores. Somente administradores podem alterar o e-mail de um colaborador; se não houver e-mail cadastrado ou ele estiver incorreto, procure o administrador.

### Configuração

1. Aplique `backend/password-recovery-schema.sql` no banco configurado no backend. O arquivo cria tabelas para códigos e limites de tentativas.
2. Crie uma conta no [Resend](https://resend.com/), verifique o domínio de envio e gere uma chave de API. Para enviar aos colaboradores, o remetente deve pertencer ao domínio verificado.
3. Configure as variáveis do backend, sem compartilhar ou versionar a chave:

   - `SESSION_SECRET`: segredo aleatório e exclusivo para a instalação, com pelo menos 32 caracteres.
   - `RESEND_API_KEY`: chave do Resend.
   - `RECOVERY_EMAIL_FROM`: remetente do domínio verificado, por exemplo `Dorcas <contato@seudominio.com>`.
   - `FRONTEND_URL`: origem pública do frontend, por exemplo `https://app.seudominio.com`, sem caminho nem barra extra. Para testes locais, pode ser `http://localhost:5173`.

   Coloque segredos no arquivo local ignorado `backend/.env.local` ou em variáveis de ambiente do servidor, sem incluí-los no Git. Variáveis do processo têm precedência, seguidas de `.env.local` e `.env`.

4. Reinicie o backend. Em produção, defina `NODE_ENV=production` e use HTTPS no frontend e na API. Configure `VITE_API_BASE` no build do frontend, por exemplo `https://api.seudominio.com/api`. O backend autoriza em CORS a origem de `FRONTEND_URL`; em desenvolvimento, também permite as origens locais. Use frontend e API no mesmo site (por exemplo, subdomínios do mesmo domínio) para o cookie de sessão `SameSite=Lax`.
5. Antes de ativar a recuperação, o administrador deve conferir os e-mails existentes e garantir que cada colaborador tenha acesso ao endereço cadastrado. Faça um teste com uma conta e caixa de e-mail sob seu controle. As respostas de solicitação não confirmam se uma conta existe; falhas de envio são registradas no backend. O provedor precisa estar configurado e o backend ativo para o envio ocorrer.

Os limites são compartilhados pelo banco (20 solicitações por IP e 5 por login a cada 15 minutos; 30 tentativas de redefinição por IP e 5 por conta a cada 15 minutos). Atrás de proxy reverso confiável, configure `TRUST_PROXY_HOPS` com a quantidade correta de proxies e impeça acesso direto ao backend; sem isso os limites podem ser compartilhados entre usuários ou o IP pode ser forjado. Em produção, cookies exigem HTTPS. Códigos, links e senhas não devem ser incluídos em logs, análises ou capturas de tela.

Como alternativa administrativa, para redefinir uma senha abra um terminal na pasta `backend` e execute:

```powershell
node src/scripts/resetUserPassword.js
```

O comando solicita o login da conta e a nova senha (sem exibi-la no terminal), pede confirmação e salva somente o hash bcrypt no banco configurado no `.env`.

## Acesso administrativo

O acesso administrativo é separado do cargo profissional do colaborador. Para marcar a conta existente `testando@teste.com` como administradora em outro banco, execute uma única vez o arquivo `backend/admin-role-migration.sql` no banco configurado pela aplicação. A consulta ao final deve retornar `is_admin = 1`. No banco local desta instalação, essa alteração já foi aplicada.

Depois, reinicie o backend e entre novamente na conta para atualizar a sessão. O indicador administrativo fica disponível na sessão autenticada como `usuario.is_admin`; novas contas são criadas sem privilégios administrativos.

## Acesso da Assistente Social

Contas cujo cargo seja **Assistente social** podem acessar Gestantes, Triagem Social, montagem de Kits maternidade, Fila de prioridade, Eventos e o relatório de partos próximos. A lista inicial e as rotas do frontend são filtradas por perfil, e o backend também bloqueia chamadas às demais APIs. A consulta de itens disponíveis no estoque é permitida somente para montar kits. Contas administradoras mantêm acesso a todas as áreas.

## Relatórios

Na área **Relatórios**, selecione partos próximos, estoque ou histórico de doações e clique em **Emitir relatório**. É possível definir o período de partos (0 a 365 dias) e filtrar as doações por data. O histórico é paginado; a impressão contém apenas a página exibida. Assistentes Sociais têm acesso somente ao relatório de partos próximos.

## Eventos

Na primeira instalação/atualização, execute `backend/eventos-schema.sql` no banco configurado no `.env`. A migração adiciona sexo do bebê ao cadastro de gestantes e cria as tabelas de eventos, palestras e participantes, além dos vínculos opcionais de eventos às doações e aos kits. A tela **Eventos** permite cadastrar encontros, associar palestras a colaboradores com cargo de psicólogo, registrar presença de gestantes e vincular kits entregues. Ao registrar participante, o sexo do bebê é mostrado a partir do cadastro da gestante. Administradores e Assistentes Sociais podem gerenciar eventos.
