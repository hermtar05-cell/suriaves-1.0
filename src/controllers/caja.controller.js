const pool = require('../config/db');

// Obtener la sesión de caja activa del usuario autenticado (o la última abierta en el sistema)
exports.obtenerEstadoCaja = async (req, res) => {
  try {
    const [sesiones] = await pool.query(
      `SELECT s.*, u.nombre_completo AS usuario
       FROM sesiones_caja s
       INNER JOIN usuarios u ON s.id_usuario = u.id_usuario
       WHERE s.estado = 'ABIERTA'
       ORDER BY s.id_sesion DESC
       LIMIT 1`
    );

    if (sesiones.length === 0) {
      return res.json({ cajaAbierta: false, sesion: null });
    }

    const sesion = sesiones[0];

    // Calcular ingresos y egresos registrados en la sesión actual
    const [totalesVentas] = await pool.query(
      `SELECT 
         mp.nombre AS medio_pago,
         COALESCE(SUM(pv.monto), 0) AS total_medio
       FROM ventas v
       INNER JOIN pagos_venta pv ON v.id_venta = pv.id_venta
       INNER JOIN medios_pago mp ON pv.id_medio_pago = mp.id_medio_pago
       WHERE v.id_sesion_caja = ? AND v.estado = 'COMPLETADA'
       GROUP BY mp.nombre`,
      [sesion.id_sesion]
    );

    const [totalesMovimientos] = await pool.query(
      `SELECT 
         tipo,
         COALESCE(SUM(monto), 0) AS total
       FROM movimientos_caja
       WHERE id_sesion = ?
       GROUP BY tipo`,
      [sesion.id_sesion]
    );

    let ventasEfectivo = 0;
    let ventasNequi = 0;
    let ventasDaviplata = 0;

    totalesVentas.forEach(tv => {
      const medio = tv.medio_pago.toUpperCase();
      const monto = parseFloat(tv.total_medio) || 0;
      if (medio.includes('EFECTIVO')) ventasEfectivo += monto;
      else if (medio.includes('NEQUI')) ventasNequi += monto;
      else if (medio.includes('DAVIPLATA')) ventasDaviplata += monto;
    });

    let egresos = 0;
    let ingresosExtra = 0;
    totalesMovimientos.forEach(tm => {
      if (tm.tipo === 'EGRESO') egresos += parseFloat(tm.total) || 0;
      if (tm.tipo === 'INGRESO') ingresosExtra += parseFloat(tm.total) || 0;
    });

    const saldoInicial = parseFloat(sesion.monto_apertura) || 0;
    const efectivoEsperado = saldoInicial + ventasEfectivo + ingresosExtra - egresos;

    res.json({
      cajaAbierta: true,
      sesion: {
        id_sesion: sesion.id_sesion,
        usuario: sesion.usuario,
        monto_apertura: saldoInicial,
        fecha_apertura: sesion.fecha_apertura,
        ventas_efectivo: ventasEfectivo,
        ventas_nequi: ventasNequi,
        ventas_daviplata: ventasDaviplata,
        ingresos_extra: ingresosExtra,
        egresos: egresos,
        efectivo_esperado: efectivoEsperado
      }
    });
  } catch (error) {
    console.error('Error al consultar estado de caja:', error);
    res.status(500).json({ mensaje: 'Error al consultar estado de la caja' });
  }
};

// Registrar apertura de caja
exports.abrirCaja = async (req, res) => {
  const { monto_apertura } = req.body;
  const monto = parseFloat(monto_apertura);

  if (isNaN(monto) || monto < 0) {
    return res.status(400).json({ mensaje: 'El monto de apertura debe ser un número válido igual o mayor a cero' });
  }

  try {
    // Validar si ya existe una caja abierta en el restaurante
    const [cajasAbiertas] = await pool.query(
      "SELECT id_sesion FROM sesiones_caja WHERE estado = 'ABIERTA' LIMIT 1"
    );

    if (cajasAbiertas.length > 0) {
      return res.status(409).json({ mensaje: 'Ya existe una sesión de caja abierta en el sistema' });
    }

    const [resultado] = await pool.query(
      `INSERT INTO sesiones_caja (id_usuario, monto_apertura, estado)
       VALUES (?, ?, 'ABIERTA')`,
      [req.usuario.id_usuario, monto]
    );

    res.status(201).json({
      mensaje: 'Caja abierta exitosamente',
      id_sesion: resultado.insertId
    });
  } catch (error) {
    console.error('Error al abrir caja:', error);
    res.status(500).json({ mensaje: 'Error al abrir la caja' });
  }
};

// Registrar egreso o ingreso adicional en efectivo
exports.registrarMovimientoCaja = async (req, res) => {
  const { id_sesion, tipo, monto, concepto } = req.body;
  const valor = parseFloat(monto);

  if (!id_sesion || !tipo || isNaN(valor) || valor <= 0 || !concepto) {
    return res.status(400).json({ mensaje: 'Todos los campos del movimiento son obligatorios' });
  }

  try {
    const [sesion] = await pool.query(
      "SELECT estado FROM sesiones_caja WHERE id_sesion = ?",
      [id_sesion]
    );

    if (sesion.length === 0 || sesion[0].estado !== 'ABIERTA') {
      return res.status(400).json({ mensaje: 'La caja especificada no se encuentra abierta' });
    }

    await pool.query(
      `INSERT INTO movimientos_caja (id_sesion, tipo, monto, concepto)
       VALUES (?, ?, ?, ?)`,
      [id_sesion, tipo.toUpperCase(), valor, concepto.trim()]
    );

    res.status(201).json({ mensaje: 'Movimiento de caja registrado exitosamente' });
  } catch (error) {
    console.error('Error al registrar movimiento:', error);
    res.status(500).json({ mensaje: 'Error al registrar movimiento de caja' });
  }
};

// Cierre de caja y arqueo físico
exports.cerrarCaja = async (req, res) => {
  const { id_sesion, monto_cierre_real, observaciones } = req.body;
  const conteoFisico = parseFloat(monto_cierre_real);

  if (!id_sesion || isNaN(conteoFisico) || conteoFisico < 0) {
    return res.status(400).json({ mensaje: 'Debe ingresar el valor del conteo físico en efectivo' });
  }

  try {
    const [sesiones] = await pool.query(
      "SELECT * FROM sesiones_caja WHERE id_sesion = ? AND estado = 'ABIERTA'",
      [id_sesion]
    );

    if (sesiones.length === 0) {
      return res.status(404).json({ mensaje: 'No se encontró una sesión de caja abierta con ese ID' });
    }

    const sesion = sesiones[0];

    // Obtener total en efectivo de ventas
    const [ventas] = await pool.query(
      `SELECT COALESCE(SUM(pv.monto), 0) AS total_efectivo
       FROM ventas v
       INNER JOIN pagos_venta pv ON v.id_venta = pv.id_venta
       INNER JOIN medios_pago mp ON pv.id_medio_pago = mp.id_medio_pago
       WHERE v.id_sesion_caja = ? AND v.estado = 'COMPLETADA' AND UPPER(mp.nombre) LIKE '%EFECTIVO%'`,
      [id_sesion]
    );

    // Obtener movimientos de caja
    const [movs] = await pool.query(
      `SELECT 
         COALESCE(SUM(CASE WHEN tipo = 'INGRESO' THEN monto ELSE 0 END), 0) AS ingresos,
         COALESCE(SUM(CASE WHEN tipo = 'EGRESO' THEN monto ELSE 0 END), 0) AS egresos
       FROM movimientos_caja
       WHERE id_sesion = ?`,
      [id_sesion]
    );

    const base = parseFloat(sesion.monto_apertura);
    const efectivoVentas = parseFloat(ventas[0].total_efectivo);
    const ingresosExtra = parseFloat(movs[0].ingresos);
    const egresos = parseFloat(movs[0].egresos);

    const efectivoEsperado = base + efectivoVentas + ingresosExtra - egresos;
    const diferencia = conteoFisico - efectivoEsperado;

    await pool.query(
      `UPDATE sesiones_caja 
       SET monto_cierre_esperado = ?,
           monto_cierre_real = ?,
           diferencia = ?,
           estado = 'CERRADA',
           fecha_cierre = CURRENT_TIMESTAMP,
           observaciones = ?
       WHERE id_sesion = ?`,
      [efectivoEsperado, conteoFisico, diferencia, observaciones || null, id_sesion]
    );

    res.json({
      mensaje: 'Caja cerrada y arqueo confirmado exitosamente',
      resumen: {
        monto_apertura: base,
        ventas_efectivo: efectivoVentas,
        efectivo_esperado: efectivoEsperado,
        conteo_fisico: conteoFisico,
        diferencia: diferencia
      }
    });
  } catch (error) {
    console.error('Error al cerrar caja:', error);
    res.status(500).json({ mensaje: 'Error al procesar el cierre de caja' });
  }
};