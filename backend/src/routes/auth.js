const express = require('express');

const router = express.Router();
const { requireAuthentication } = require("../middleware/sessionAuthentication");

const {
    login,
    verificarLogin,
    logout,
    alterarSenha
} = require("../controllers/loginController");

router.post("/login", login);
router.get("/verificar", requireAuthentication, verificarLogin);
router.post("/logout", logout);
router.put("/senha", requireAuthentication, alterarSenha);

module.exports = router;