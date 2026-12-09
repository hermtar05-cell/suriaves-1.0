const express = require('express');
const router = express.Router();
const cajaController = require('../controllers/caja.controller');
const { verificarToken } = require('../middlewares/auth.middleware');

router.use(verificarToken);

router.get('/estado', cajaController.obtenerEstadoCaja);
router.post('/apertura', cajaController.abrirCaja);
router.post('/movimiento', cajaController.registrarMovimientoCaja);
router.post('/cierre', cajaController.cerrarCaja);

module.exports = router;