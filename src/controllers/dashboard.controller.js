const pool = require('../config/db');

exports.obtenerMetricas = async (req, res) => {
  try {
    // 1. Obtener la fecha local en formato YYYY-MM-DD
    const hoyLocal = new Date().toLocaleDateString('en-CA'); // 'YYYY-MM-DD'

    // Consultar ventas donde coincida el día local o las últimas 24 horas
    const [ventasDia] = await pool.query(`
      SELECT 
        COALESCE(SUM(total), 0) AS total_ventas,
        COUNT(id_venta) AS total_pedidos
      FROM ventas
      WHERE (DATE(fecha_venta) = ? OR fecha_venta >= DATE_SUB(NOW(), INTERVAL 24 HOUR))
        AND estado = 'COMPLETADA'
    `, [hoyLocal]);

    // 2. Saldo actual en caja (sesión activa o última sesión)
    const [cajas] = await pool.query(`
      SELECT id_sesion, monto_apertura 
      FROM sesiones_caja 
      WHERE estado = 'ABIERTA' 
      ORDER BY id_sesion DESC LIMIT 1
    `);

    let saldoCaja = 0;
    if (cajas.length > 0) {
      const idSesion = cajas[0].id_sesion;
      const base = parseFloat(cajas[0].monto_apertura) || 0;

      // Sumar pagos en efectivo de la sesión
      const [ventasEfectivo] = await pool.query(`
        SELECT COALESCE(SUM(pv.monto), 0) AS total_efectivo
        FROM ventas v
        INNER JOIN pagos_venta pv ON v.id_venta = pv.id_venta
        INNER JOIN medios_pago mp ON pv.id_medio_pago = mp.id_medio_pago
        WHERE v.id_sesion_caja = ? AND v.estado = 'COMPLETADA' AND UPPER(mp.nombre) LIKE '%EFECTIVO%'
      `, [idSesion]);

      // Movimientos manuales
      const [movs] = await pool.query(`
        SELECT 
          COALESCE(SUM(CASE WHEN tipo = 'INGRESO' THEN monto ELSE 0 END), 0) AS ingresos,
          COALESCE(SUM(CASE WHEN tipo = 'EGRESO' THEN monto ELSE 0 END), 0) AS egresos
        FROM movimientos_caja
        WHERE id_sesion = ?
      `, [idSesion]);

      saldoCaja = base + parseFloat(ventasEfectivo[0].total_efectivo) + parseFloat(movs[0].ingresos) - parseFloat(movs[0].egresos);
    }

    // 3. Conteo de alertas por stock mínimo
    const [alertasStock] = await pool.query(`
      SELECT COUNT(*) AS total_alertas
      FROM productos
      WHERE estado = 1 AND stock_actual <= stock_minimo
    `);

    res.json({
      ventas_hoy: parseFloat(ventasDia[0].total_ventas) || 0,
      pedidos_hoy: parseInt(ventasDia[0].total_pedidos) || 0,
      saldo_caja: saldoCaja,
      alertas_stock: parseInt(alertasStock[0].total_alertas) || 0
    });
  } catch (error) {
    console.error('Error al obtener métricas del dashboard:', error);
    res.status(500).json({ mensaje: 'Error al consultar métricas del dashboard' });
  }
};