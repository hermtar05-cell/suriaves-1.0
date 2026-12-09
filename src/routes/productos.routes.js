const express = require('express');
const router = express.Router();
const productosController = require('../controllers/productos.controller');
const { verificarToken, requerirRol } = require('../middlewares/auth.middleware');

router.use(verificarToken);

router.get('/categorias', productosController.obtenerCategorias);
router.get('/', productosController.obtenerProductos);
router.post('/', requerirRol('Administrador'), productosController.crearProducto);
router.put('/:id', requerirRol('Administrador'), productosController.actualizarProducto);
router.patch('/:id/estado', requerirRol('Administrador'), productosController.cambiarEstadoProducto);
router.post('/ajuste', requerirRol('Administrador'), productosController.registrarAjusteInventario);

module.exports = router;