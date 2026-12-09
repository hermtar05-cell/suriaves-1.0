const express = require('express');
const router = express.Router();
const usuariosController = require('../controllers/usuarios.controller');
const { verificarToken, requerirRol } = require('../middlewares/auth.middleware');

router.use(verificarToken);

router.get('/', usuariosController.obtenerUsuarios);
router.get('/roles', usuariosController.obtenerRoles);
router.post('/', requerirRol('Administrador'), usuariosController.crearUsuario);
router.patch('/:id/estado', requerirRol('Administrador'), usuariosController.cambiarEstadoUsuario);

module.exports = router;