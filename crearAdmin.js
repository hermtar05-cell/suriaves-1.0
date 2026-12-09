const pool = require('./src/config/db');
const bcrypt = require('bcryptjs');

async function crearSuperAdmin() {
  try {
    const passwordPlana = 'Admin123*';
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(passwordPlana, salt);

    // Asegurar que exista el rol Administrador (id_rol = 1)
    await pool.query(`
      INSERT INTO roles (id_rol, nombre, descripcion) 
      VALUES (1, 'Administrador', 'Acceso total al sistema')
      ON DUPLICATE KEY UPDATE nombre = 'Administrador'
    `);

    // Limpiar si ya existía el usuario
    await pool.query(`DELETE FROM usuarios WHERE username = 'admin@suriaves.com'`);

    // Insertar usuario con hash verificado
    await pool.query(`
      INSERT INTO usuarios (id_rol, nombre_completo, username, password_hash, estado)
      VALUES (1, 'Administrador Suriaves', 'admin@suriaves.com', ?, 1)
    `, [passwordHash]);

    console.log('✅ Usuario admin@suriaves.com creado exitosamente en MySQL.');
    console.log('Clave asignada: Admin123*');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error al registrar administrador:', error);
    process.exit(1);
  }
}

crearSuperAdmin();