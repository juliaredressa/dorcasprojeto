const express = require("express");

const router = express.Router();
const { requireAuthentication } = require("../middleware/sessionAuthentication");
const { solicitarRecuperacao, redefinirSenha } = require("../controllers/passwordRecoveryController");

const {
    listarColaboradoresDisponiveis,
    cadastrarUsuario,
    login,
    verificarLogin,
    logout,
    alterarSenha
} = require("../controllers/loginController");

router.get("/colaboradores-disponiveis", listarColaboradoresDisponiveis);
router.post("/cadastro", cadastrarUsuario);
router.post("/recuperar-senha", solicitarRecuperacao);
router.post("/redefinir-senha", redefinirSenha);
router.post("/", login);

router.get("/verificar", requireAuthentication, verificarLogin);

router.post("/logout", logout);

router.put("/alterar-senha", requireAuthentication, alterarSenha);

module.exports = router;