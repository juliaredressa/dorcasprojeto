const express = require("express");
const router = express.Router();
const controller = require("../controllers/registrationController");

router.get("/", controller.listarSolicitacoes);
router.get("/contagem", controller.contarPendentes);
router.get("/colaboradores", controller.listarColaboradores);
router.post("/:id/decisao", controller.decidir);
router.post("/:id/reenviar", controller.reenviar);

module.exports = router;
