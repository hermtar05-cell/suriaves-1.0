const pool = require('../config/db');
const bcrypt = require('bcryptjs');

exports.obtenerUsuarios = async (req, res) => {
  try {
    const [usuarios] = await pool.query(
      `SELECT u.id_usuario, u.id_rol, u.nombre_completo, u.username, u.estado, u.fecha_creacion, r.nombre AS rol
       FROM usuarios u
       INNER JOIN roles r ON u.id_rol = r.id_rol
       ORDER BY u.id_usuario ASC`
    );
    res.json(usuarios);
  } catch (error) {
    console.error('Error al listar usuarios:', error);
    res.status(500).json({ mensaje: 'Error al consultar usuarios' });
  }
};

exports.crearUsuario = async (req, res) => {
  const { id_rol, nombre_completo, username, password } = req.body;

  if (!id_rol || !nombre_completo || !username || !password) {
    return res.status(400).json({ mensaje: 'Todos los campos obligatorios deben ser diligenciados' });
  }

  try {
    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);

    const [resultado] = await pool.query(
      `INSERT INTO usuarios (id_rol, nombre_completo, username, password_hash, estado)
       VALUES (?, ?, ?, ?, 1)`,
      [id_rol, nombre_completo, username, password_hash]
    );

    res.status(201).json({
      mensaje: 'Usuario registrado exitosamente',
      id_usuario: resultado.insertId
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'El nombre de usuario o correo ya está registrado' });
    }
    console.error('Error al registrar usuario:', error);
    res.status(500).json({ mensaje: 'Error al guardar el usuario' });
  }
};

exports.cambiarEstadoUsuario = async (req, res) => {
  const { id } = req.params;
  const { estado } = req.body;

  if (typeof estado !== 'boolean') {
    return res.status(400).json({ mensaje: 'El campo estado debe ser booleano' });
  }

  try {
    await pool.query('UPDATE usuarios SET estado = ? WHERE id_usuario = ?', [estado, id]);
    res.json({ mensaje: 'Estado del usuario actualizado exitosamente' });
  } catch (error) {
    console.error('Error al actualizar estado:', error);
    res.status(500).json({ mensaje: 'Error al cambiar estado de usuario' });
  }
};

exports.obtenerRoles = async (req, res) => {
  try {
    const [roles] = await pool.query('SELECT id_rol, nombre, descripcion FROM roles');
    res.json(roles);
  } catch (error) {
    console.error('Error al consultar roles:', error);
    res.status(500).json({ mensaje: 'Error al listar roles' });
  }
};