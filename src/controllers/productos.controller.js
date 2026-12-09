const pool = require('../config/db');

// Obtener categorías activas
exports.obtenerCategorias = async (req, res) => {
  try {
    const [categorias] = await pool.query('SELECT * FROM categorias ORDER BY nombre ASC');
    res.json(categorias);
  } catch (error) {
    console.error('Error al obtener categorías:', error);
    res.status(500).json({ mensaje: 'Error al consultar categorías' });
  }
};

// Listar todos los productos con datos de su categoría
exports.obtenerProductos = async (req, res) => {
  try {
    const [productos] = await pool.query(`
      SELECT p.id_producto, p.id_categoria, p.codigo_barras, p.nombre, p.descripcion,
             p.precio_venta, p.costo, p.stock_actual, p.stock_minimo,
             p.permite_venta_sin_stock, p.estado, 
             COALESCE(c.nombre, 'General') AS categoria
      FROM productos p
      LEFT JOIN categorias c ON p.id_categoria = c.id_categoria
      ORDER BY p.nombre ASC
    `);
    res.json(productos);
  } catch (error) {
    console.error('Error al listar productos:', error);
    res.status(500).json({ mensaje: 'Error al obtener productos' });
  }
};

// Registrar nuevo producto
exports.crearProducto = async (req, res) => {
  const { id_categoria, codigo_barras, nombre, descripcion, precio_venta, costo, stock_actual, stock_minimo } = req.body;

  if (!id_categoria || !nombre || precio_venta === undefined) {
    return res.status(400).json({ mensaje: 'Categoría, nombre y precio de venta son requeridos' });
  }

  try {
    const [resultado] = await pool.query(`
      INSERT INTO productos (id_categoria, codigo_barras, nombre, descripcion, precio_venta, costo, stock_actual, stock_minimo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      id_categoria,
      codigo_barras || null,
      nombre,
      descripcion || null,
      parseFloat(precio_venta) || 0,
      parseFloat(costo) || 0,
      parseFloat(stock_actual) || 0,
      parseFloat(stock_minimo) || 5
    ]);

    // Si entra con inventario inicial mayor a cero, registrar en kardex
    const stockInicial = parseFloat(stock_actual) || 0;
    if (stockInicial > 0) {
      await pool.query(`
        INSERT INTO movimientos_inventario (id_producto, id_usuario, tipo_movimiento, cantidad, stock_anterior, stock_posterior, motivo)
        VALUES (?, ?, 'ENTRADA', ?, 0, ?, 'Inventario inicial al crear producto')
      `, [resultado.insertId, req.usuario.id_usuario, stockInicial, stockInicial]);
    }

    res.status(201).json({ mensaje: 'Producto registrado exitosamente', id_producto: resultado.insertId });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ mensaje: 'El código de barras ya pertenece a otro producto' });
    }
    console.error('Error al crear producto:', error);
    res.status(500).json({ mensaje: 'Error al registrar el producto' });
  }
};

// Modificar producto existente
exports.actualizarProducto = async (req, res) => {
  const { id } = req.params;
  const { id_categoria, codigo_barras, nombre, descripcion, precio_venta, costo, stock_minimo } = req.body;

  try {
    await pool.query(`
      UPDATE productos 
      SET id_categoria = ?, codigo_barras = ?, nombre = ?, descripcion = ?, precio_venta = ?, costo = ?, stock_minimo = ?
      WHERE id_producto = ?
    `, [
      id_categoria,
      codigo_barras || null,
      nombre,
      descripcion || null,
      parseFloat(precio_venta) || 0,
      parseFloat(costo) || 0,
      parseFloat(stock_minimo) || 5,
      id
    ]);

    res.json({ mensaje: 'Producto actualizado exitosamente' });
  } catch (error) {
    console.error('Error al actualizar producto:', error);
    res.status(500).json({ mensaje: 'Error al modificar el producto' });
  }
};

// Alternar estado (Activar / Desactivar)
exports.cambiarEstadoProducto = async (req, res) => {
  const { id } = req.params;
  const { estado } = req.body;

  try {
    await pool.query('UPDATE productos SET estado = ? WHERE id_producto = ?', [estado, id]);
    res.json({ mensaje: 'Estado del producto actualizado' });
  } catch (error) {
    console.error('Error al cambiar estado:', error);
    res.status(500).json({ mensaje: 'Error al actualizar estado del producto' });
  }
};

// Registrar movimiento manual en Kardex (Entrada o Salida de stock)
exports.registrarAjusteInventario = async (req, res) => {
  const { id_producto, tipo_movimiento, cantidad, motivo } = req.body;
  const cant = parseFloat(cantidad);

  if (!id_producto || !tipo_movimiento || !cant || cant <= 0) {
    return res.status(400).json({ mensaje: 'Datos de movimiento inválidos o incompletos' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query('SELECT stock_actual FROM productos WHERE id_producto = ? FOR UPDATE', [id_producto]);
    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ mensaje: 'Producto no encontrado' });
    }

    const stockAnterior = parseFloat(rows[0].stock_actual);
    let stockPosterior = 0;

    if (tipo_movimiento === 'ENTRADA') {
      stockPosterior = stockAnterior + cant;
    } else if (tipo_movimiento === 'SALIDA') {
      if (cant > stockAnterior) {
        await connection.rollback();
        return res.status(400).json({ mensaje: 'No hay suficiente stock para realizar esta salida' });
      }
      stockPosterior = stockAnterior - cant;
    } else {
      await connection.rollback();
      return res.status(400).json({ mensaje: 'Tipo de movimiento no admitido' });
    }

    // Actualizar producto
    await connection.query('UPDATE productos SET stock_actual = ? WHERE id_producto = ?', [stockPosterior, id_producto]);

    // Registrar en kardex
    await connection.query(`
      INSERT INTO movimientos_inventario (id_producto, id_usuario, tipo_movimiento, cantidad, stock_anterior, stock_posterior, motivo)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [id_producto, req.usuario.id_usuario, tipo_movimiento, cant, stockAnterior, stockPosterior, motivo || 'Ajuste manual']);

    await connection.commit();
    res.json({ mensaje: 'Movimiento registrado correctamente', stock_actual: stockPosterior });
  } catch (error) {
    await connection.rollback();
    console.error('Error al registrar movimiento:', error);
    res.status(500).json({ mensaje: 'Error al procesar el inventario' });
  } finally {
    connection.release();
  }
};