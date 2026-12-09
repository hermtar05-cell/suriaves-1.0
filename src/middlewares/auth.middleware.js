const jwt = require('jsonwebtoken');

function verificarToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ mensaje: 'Acceso denegado: Token no proporcionado' });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(403).json({ mensaje: 'Token inválido o expirado' });
    }
    req.usuario = decoded;
    next();
  });
}

function requerirRol(nombreRol) {
  return (req, res, next) => {
    if (!req.usuario || req.usuario.rol !== nombreRol) {
      return res.status(403).json({ mensaje: 'No tiene permisos suficientes para esta acción' });
    }
    next();
  };
}

module.exports = {
  verificarToken,
  requerirRol
};