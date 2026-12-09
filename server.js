const express = require('express');
const path = require('path');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares globales
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Servir archivos estáticos del frontend
app.use(express.static(path.join(__dirname, 'public')));

// Rutas API
app.use('/api/auth', require('./src/routes/auth.routes'));
app.use('/api/usuarios', require('./src/routes/usuarios.routes'));
app.use('/api/productos', require('./src/routes/productos.routes'));
app.use('/api/caja', require('./src/routes/caja.routes'));
app.use('/api/ventas', require('./src/routes/ventas.routes'));
app.use('/api/dashboard', require('./src/routes/dashboard.routes'));

// Ruta por defecto para SPA o redirección
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Servidor SURIAVES V1.0 activo en: http://localhost:${PORT}`);
});