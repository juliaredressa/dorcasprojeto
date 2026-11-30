const express = require("express");

const router = express.Router();
const { requireAuthentication } = require("../middleware/sessionAuthentication");
const { solicitarRecuperacao, redefinirSenha } = require("../controllers/passwordRecoveryController");
const { solicitarCadastro, ativar } = require("../controllers/registrationController");

const {
    login,
    verificarLogin,
    logout,
    alterarSenha
} = require("../controllers/loginController");

router.post("/cadastro", solicitarCadastro);
router.post("/ativar-conta", ativar);
router.post("/recuperar-senha", solicitarRecuperacao);
router.post("/redefinir-senha", redefinirSenha);
router.post("/", login);

router.get("/verificar", requireAuthentication, verificarLogin);

router.post("/logout", logout);

router.put("/alterar-senha", requireAuthentication, alterarSenha);

module.exports = router;