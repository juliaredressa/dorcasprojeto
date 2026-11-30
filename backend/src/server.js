const express = require("express");
const cors = require("cors");
const session = require("express-session");
const swaggerUi = require("swagger-ui-express");
const { resolve } = require("node:path");

require("dotenv").config({ path: resolve(__dirname, "../.env.local"), quiet: true });
require("dotenv").config({ path: resolve(__dirname, "../.env") });

const swaggerDocument = require("./swagger");

const categoriaRoutes = require("./routes/categoriaRoutes");
const gestanteRoutes = require("./routes/gestanteRoutes");
const triagemRoutes = require("./routes/triagemRoutes");
const doacaoRoutes = require("./routes/doacaoRoutes");
const kitRoutes = require("./routes/kitRoutes");
const estoqueRoutes = require("./routes/estoqueRoutes");
const filaPrioridadeRoutes = require("./routes/filaPrioridadeRoutes");
const loginRoutes = require("./routes/loginRoutes");
const produtosRoutes = require("./routes/produtoRoutes");
const colaboradoresRoutes = require("./routes/colaboradoresRoutes");
const authRoutes = require("./routes/auth");
const requireRoleAccess = require("./middleware/roleAccess");
const eventosRoutes = require("./routes/eventosRoutes");
const relatoriosRoutes = require("./routes/relatoriosRoutes");
const { requireAuthentication } = require("./middleware/sessionAuthentication");
const { requireAdmin } = require("./controllers/registrationController");
const registrationRoutes = require("./routes/registrationRoutes");
const { startRegistrationNotifications } = require("./services/registrationNotifications");

const app = express();

if (process.env.NODE_ENV === "production" && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
    throw new Error("Em produção, SESSION_SECRET deve ter pelo menos 32 caracteres.");
}
if (process.env.TRUST_PROXY_HOPS) {
    if (!/^[1-9]\d*$/.test(process.env.TRUST_PROXY_HOPS)) {
        throw new Error("TRUST_PROXY_HOPS deve ser um inteiro positivo.");
    }
    app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS));
}
const corsOrigins = process.env.NODE_ENV === "production"
    ? []
    : ["http://localhost:5173", "http://127.0.0.1:5173"];
if (process.env.FRONTEND_URL) corsOrigins.push(new URL(process.env.FRONTEND_URL).origin);

app.use(
    cors({
        origin: corsOrigins,
        credentials: true
    })
);
app.use(express.json());

app.use(
    session({
        secret: process.env.SESSION_SECRET || "dorcas-secret",
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 1000 * 60 * 60 * 8
        }
    })
);

app.use(
    "/api-docs",
    swaggerUi.serve,
    swaggerUi.setup(swaggerDocument)
);

// ROTAS
app.use("/gestante", requireAuthentication, requireRoleAccess, gestanteRoutes);
app.use("/produtos", requireAuthentication, requireRoleAccess, produtosRoutes);
app.use("/colaboradores", requireAuthentication, requireRoleAccess, colaboradoresRoutes);
app.use("/auth", authRoutes);
app.use("/api/categorias", requireAuthentication, requireRoleAccess, categoriaRoutes);
app.use("/api/gestantes", requireAuthentication, requireRoleAccess, gestanteRoutes);
app.use("/api/triagens", requireAuthentication, requireRoleAccess, triagemRoutes);
app.use("/api/doacoes", requireAuthentication, requireRoleAccess, doacaoRoutes);
app.use("/api/kits", requireAuthentication, requireRoleAccess, kitRoutes);
app.use("/api/estoque", requireAuthentication, requireRoleAccess, estoqueRoutes);
app.use("/api/fila-prioridade", requireAuthentication, requireRoleAccess, filaPrioridadeRoutes);
app.use("/api/eventos", requireAuthentication, requireRoleAccess, eventosRoutes);
app.use("/api/relatorios", requireAuthentication, requireRoleAccess, relatoriosRoutes);
app.use("/api/solicitacoes-cadastro", requireAuthentication, requireAdmin, registrationRoutes);

app.get("/", (req, res) => {
    res.json({
        mensagem: "API DorcasGestão funcionando!"
    });
});
app.use("/api/produtos", requireAuthentication, requireRoleAccess, produtosRoutes);
app.use("/api/colaboradores", requireAuthentication, requireRoleAccess, colaboradoresRoutes);
app.use("/api/login", loginRoutes);

const PORT = process.env.PORT || 3000;



app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
    startRegistrationNotifications();
});
