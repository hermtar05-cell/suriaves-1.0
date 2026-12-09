const pool = require('../config/db');

// Generador de consecutivo de factura (Ej: SUR-000001)
async function generarNumeroFactura(connection) {
  const [rows] = await connection.query('SELECT COUNT(*) AS total FROM ventas');
  const consecutivo = (rows[0].total + 1).toString().padStart(6, '0');
  return `SUR-${consecutivo}`;
}

// Obtener medios de pago activos
exports.obtenerMediosPago = async (req, res) => {
  try {
    const [medios] = await pool.query('SELECT * FROM medios_pago WHERE activo = 1');
    res.json(medios);
  } catch (error) {
    console.error('Error al listar medios de pago:', error);
    res.status(500).json({ mensaje: 'Error al obtener medios de pago' });
  }
};

// Registrar venta completa con transacción SQL atómica
exports.crearVenta = async (req, res) => {
  const { productos, id_medio_pago, monto_recibido, subtotal, impuesto, total } = req.body;

  if (!productos || !Array.isArray(productos) || productos.length === 0) {
    return res.status(400).json({ mensaje: 'No se puede procesar una venta sin productos' });
  }

  if (!id_medio_pago) {
    return res.status(400).json({ mensaje: 'Debe seleccionar un medio de pago' });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // 1. Validar que exista una caja abierta
    const [cajas] = await connection.query(
      "SELECT id_sesion FROM sesiones_caja WHERE estado = 'ABIERTA' ORDER BY id_sesion DESC LIMIT 1"
    );

    if (cajas.length === 0) {
      await connection.rollback();
      return res.status(400).json({ mensaje: 'No hay ninguna sesión de caja abierta. Debe abrir caja antes de facturar.' });
    }

    const idSesionCaja = cajas[0].id_sesion;
    const numeroFactura = await generarNumeroFactura(connection);

    // 2. Insertar encabezado de venta
    const [resVenta] = await connection.query(`
      INSERT INTO ventas (numero_factura, id_sesion_caja, id_usuario, subtotal, impuesto, total, estado)
      VALUES (?, ?, ?, ?, ?, ?, 'COMPLETADA')
    `, [numeroFactura, idSesionCaja, req.usuario.id_usuario, subtotal || 0, impuesto || 0, total]);

    const idVenta = resVenta.insertId;

    // 3. Procesar detalles, validar y descontar inventario
    for (const item of productos) {
      const { id_producto, cantidad, precio_unitario } = item;
      const cant = parseFloat(cantidad);

      if (cant <= 0) {
        await connection.rollback();
        return res.status(400).json({ mensaje: `Cantidad inválida para el producto ID ${id_producto}` });
      }

      // Bloquear fila del producto para lectura y actualización segura
      const [prodRows] = await connection.query(
        'SELECT nombre, stock_actual, permite_venta_sin_stock FROM productos WHERE id_producto = ? FOR UPDATE',
        [id_producto]
      );

      if (prodRows.length === 0) {
        await connection.rollback();
        return res.status(404).json({ mensaje: `El producto ID ${id_producto} no existe` });
      }

      const prod = prodRows[0];
      const stockAnterior = parseFloat(prod.stock_actual);

      if (!prod.permite_venta_sin_stock && stockAnterior < cant) {
        await connection.rollback();
        return res.status(400).json({
          mensaje: `Stock insuficiente para "${prod.nombre}". Existencia: ${stockAnterior}, Solicitado: ${cant}`
        });
      }

      const subtotalLinea = cant * parseFloat(precio_unitario);

      // Guardar detalle
      await connection.query(`
        INSERT INTO detalle_ventas (id_venta, id_producto, cantidad, precio_unitario, subtotal_linea)
        VALUES (?, ?, ?, ?, ?)
      `, [idVenta, id_producto, cant, precio_unitario, subtotalLinea]);

      // Descontar inventario
      const stockPosterior = stockAnterior - cant;
      await connection.query(
        'UPDATE productos SET stock_actual = ? WHERE id_producto = ?',
        [stockPosterior, id_producto]
      );

      // Registrar movimiento Kardex
      await connection.query(`
        INSERT INTO movimientos_inventario (id_producto, id_usuario, id_venta, tipo_movimiento, cantidad, stock_anterior, stock_posterior, motivo)
        VALUES (?, ?, ?, 'VENTA', ?, ?, ?, ?)
      `, [id_producto, req.usuario.id_usuario, idVenta, cant, stockAnterior, stockPosterior, `Venta Factura #${numeroFactura}`]);
    }

    // 4. Registrar pago
    const montoPagar = parseFloat(total);
    const recibido = parseFloat(monto_recibido) || montoPagar;
    const cambio = recibido >= montoPagar ? recibido - montoPagar : 0;

    await connection.query(`
      INSERT INTO pagos_venta (id_venta, id_medio_pago, monto, monto_recibido, cambio)
      VALUES (?, ?, ?, ?, ?)
    `, [idVenta, id_medio_pago, montoPagar, recibido, cambio]);

    await connection.commit();

    res.status(201).json({
      mensaje: 'Venta realizada exitosamente',
      id_venta: idVenta,
      numero_factura: numeroFactura,
      total: montoPagar,
      recibido: recibido,
      cambio: cambio
    });

  } catch (error) {
    await connection.rollback();
    console.error('Error al registrar venta:', error);
    res.status(500).json({ mensaje: 'Error al procesar la venta en base de datos' });
  } finally {
    connection.release();
  }
};

// Historial de ventas para el módulo de reportes
exports.obtenerHistorialVentas = async (req, res) => {
  try {
    const [ventas] = await pool.query(`
      SELECT v.id_venta, v.numero_factura, v.fecha_venta, v.total, v.estado,
             u.nombre_completo AS cajero,
             mp.nombre AS medio_pago
      FROM ventas v
      INNER JOIN usuarios u ON v.id_usuario = u.id_usuario
      LEFT JOIN pagos_venta pv ON v.id_venta = pv.id_venta
      LEFT JOIN medios_pago mp ON pv.id_medio_pago = mp.id_medio_pago
      ORDER BY v.id_venta DESC
      LIMIT 100
    `);
    res.json(ventas);
  } catch (error) {
    console.error('Error al obtener ventas:', error);
    res.status(500).json({ mensaje: 'Error al consultar historial de ventas' });
  }
};