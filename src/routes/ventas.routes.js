const express = require('express');
const router = express.Router();
const ventasController = require('../controllers/ventas.controller');
const { verificarToken } = require('../middlewares/auth.middleware');

router.use(verificarToken);

router.get('/medios-pago', ventasController.obtenerMediosPago);
router.get('/historial', ventasController.obtenerHistorialVentas);
router.post('/', ventasController.crearVenta);

module.exports = router;