// ==========================================
// 1. SESIÓN Y VARIABLES GLOBALES
// ==========================================
const token = localStorage.getItem('suriaves_token');
const usuarioSesion = JSON.parse(localStorage.getItem('suriaves_user') || '{}');

if (!token && !window.location.pathname.includes('login.html')) {
  window.location.href = '/login.html';
}

let sesionCajaActual = null;
let catalogoProductos = [];
let carrito = [];

// ==========================================
// 2. NAVEGACIÓN ENTRE VISTAS (EXPUESTA A WINDOW)
// ==========================================
window.showSection = function(sectionId, element) {
  document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));

  const targetSection = document.getElementById('sec-' + sectionId);
  if (targetSection) targetSection.classList.add('active');
  if (element) element.classList.add('active');

  // Refrescar según pestaña activa
  if (sectionId === 'inicio') cargarMetricasDashboard();
  if (sectionId === 'usuarios') cargarUsuarios();
  if (sectionId === 'inventario') cargarProductos();
  if (sectionId === 'caja') actualizarEstadoCaja();
  if (sectionId === 'reportes') cargarHistorialVentas();
  if (sectionId === 'facturacion') renderCatalogoPOS();
};

window.triggerNav = function(sectionId) {
  const items = document.querySelectorAll('.nav-item');
  items.forEach(item => {
    const clickAttr = item.getAttribute('onclick');
    if (clickAttr && clickAttr.includes(sectionId)) {
      window.showSection(sectionId, item);
    }
  });
};

// ==========================================
// 3. PANEL DE INICIO (DASHBOARD REAL)
// ==========================================
async function cargarMetricasDashboard() {
  try {
    const res = await fetch('/api/dashboard/metricas', {
      headers: { 'Authorization': `Bearer ${token}` }
    });

    if (!res.ok) {
      console.warn('No se pudieron obtener métricas del dashboard:', res.status);
      return;
    }

    const data = await res.json();

    const elVentas = document.getElementById('dash-ventas-dia');
    const elPedidos = document.getElementById('dash-pedidos-dia');
    const elSaldo = document.getElementById('dash-saldo-caja');
    const elAlertas = document.getElementById('dash-alertas-stock');

    if (elVentas) elVentas.textContent = `$${Number(data.ventas_hoy || 0).toLocaleString('es-CO')}`;
    if (elPedidos) elPedidos.textContent = data.pedidos_hoy || 0;
    if (elSaldo) elSaldo.textContent = `$${Number(data.saldo_caja || 0).toLocaleString('es-CO')}`;
    if (elAlertas) elAlertas.textContent = data.alertas_stock || 0;
  } catch (err) {
    console.error('Error al actualizar dashboard:', err);
  }
}

// ==========================================
// 4. MÓDULO DE INVENTARIO Y CATÁLOGO
// ==========================================
async function cargarProductos() {
  const tbody = document.querySelector('#sec-inventario tbody');
  try {
    const respuesta = await fetch('/api/productos', {
      headers: { 'Authorization': `Bearer ${token}` }
    });

    if (respuesta.status === 401 || respuesta.status === 403) {
      localStorage.clear();
      window.location.href = '/login.html';
      return;
    }

    catalogoProductos = await respuesta.json();

    if (tbody) {
      tbody.innerHTML = '';
      if (catalogoProductos.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted);">No hay productos registrados.</td></tr>`;
      } else {
        catalogoProductos.forEach(prod => {
          const stock = parseFloat(prod.stock_actual);
          const stockMin = parseFloat(prod.stock_minimo);
          const badgeStock = stock <= stockMin 
            ? `<span class="badge badge-danger">Bajo Stock (${stock})</span>` 
            : `<span class="badge badge-success">OK (${stock})</span>`;

          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td>${prod.codigo_barras || 'N/A'}</td>
            <td><strong>${prod.nombre}</strong></td>
            <td>${prod.categoria}</td>
            <td>$${Number(prod.precio_venta).toLocaleString('es-CO')}</td>
            <td>${stock}</td>
            <td>${stockMin}</td>
            <td>${badgeStock}</td>
          `;
          tbody.appendChild(tr);
        });
      }
    }

    renderCatalogoPOS();
  } catch (error) {
    console.error('Error cargando inventario:', error);
  }
}

// ==========================================
// 5. FACTURACIÓN Y CARRITO POS
// ==========================================
window.renderCatalogoPOS = function(filtro = '') {
  const listaContenedor = document.getElementById('pos-items-container') || document.querySelector('#sec-facturacion .product-list');
  if (!listaContenedor) return;

  if (!catalogoProductos || catalogoProductos.length === 0) {
    listaContenedor.innerHTML = `<p style="padding:15px; color:var(--text-muted); font-size:13px; text-align:center;">No hay productos cargados en la base de datos.</p>`;
    return;
  }

  const query = (filtro || '').toLowerCase().trim();
  const filtrados = catalogoProductos.filter(p => p.nombre.toLowerCase().includes(query));

  if (filtrados.length === 0) {
    listaContenedor.innerHTML = `<p style="padding:15px; color:var(--text-muted); font-size:13px; text-align:center;">No se encontraron productos con ese nombre.</p>`;
    return;
  }

  listaContenedor.innerHTML = '';

  filtrados.forEach(prod => {
    const itemEnCarrito = carrito.find(c => c.id_producto === prod.id_producto);
    const cant = itemEnCarrito ? itemEnCarrito.cantidad : 0;
    const precio = parseFloat(prod.precio_venta) || 0;
    const stock = parseFloat(prod.stock_actual) || 0;

    const div = document.createElement('div');
    div.className = 'product-item';
    div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:12px; border:1px solid #eee; border-radius:8px; margin-bottom:8px; background:#fafafa;';

    div.innerHTML = `
      <div>
        <strong style="font-size: 15px; color: #333;">${prod.nombre}</strong>
        <div style="font-size: 12px; color: #777;">$${Number(precio).toLocaleString('es-CO')} c/u | Stock: ${stock}</div>
      </div>
      <div style="display: flex; align-items: center; gap: 12px;">
        <div class="qty-controls" style="display: flex; align-items: center; gap: 6px;">
          <button type="button" class="btn btn-secondary" style="padding: 2px 10px; font-weight: bold; cursor: pointer;" onclick="modificarCantidad(${prod.id_producto}, -1)">-</button>
          <input type="text" value="${cant}" readonly style="width: 38px; text-align: center; border: 1px solid #ccc; border-radius: 4px; padding: 3px 0; background:#fff; font-weight:bold;">
          <button type="button" class="btn btn-primary" style="padding: 2px 10px; font-weight: bold; cursor: pointer;" onclick="modificarCantidad(${prod.id_producto}, 1)">+</button>
        </div>
        <strong style="min-width: 80px; text-align: right; color: #2e7d32; font-size: 15px;">$${Number(cant * precio).toLocaleString('es-CO')}</strong>
      </div>
    `;
    listaContenedor.appendChild(div);
  });

  actualizarTotalesPOS();
};

window.filtrarProductosPOS = function(texto) {
  window.renderCatalogoPOS(texto);
};

window.modificarCantidad = function(idProducto, cambio) {
  const producto = catalogoProductos.find(p => p.id_producto === idProducto);
  if (!producto) return;

  const itemIndex = carrito.findIndex(c => c.id_producto === idProducto);

  if (itemIndex > -1) {
    const nuevaCant = carrito[itemIndex].cantidad + cambio;
    if (nuevaCant <= 0) {
      carrito.splice(itemIndex, 1);
    } else {
      if (!producto.permite_venta_sin_stock && nuevaCant > producto.stock_actual) {
        alert(`No puedes superar el inventario actual (${producto.stock_actual})`);
        return;
      }
      carrito[itemIndex].cantidad = nuevaCant;
    }
  } else if (cambio > 0) {
    if (!producto.permite_venta_sin_stock && producto.stock_actual < 1) {
      alert('Producto agotado sin stock disponible');
      return;
    }
    carrito.push({
      id_producto: producto.id_producto,
      nombre: producto.nombre,
      precio_unitario: parseFloat(producto.precio_venta),
      cantidad: 1
    });
  }

  const inputBuscar = document.getElementById('pos-search-input');
  window.renderCatalogoPOS(inputBuscar ? inputBuscar.value : '');
};

function actualizarTotalesPOS() {
  let subtotal = 0;
  carrito.forEach(item => {
    subtotal += item.cantidad * item.precio_unitario;
  });

  const elSubtotal = document.getElementById('pos-subtotal');
  const elImpuesto = document.getElementById('pos-impuesto');
  const elTotal = document.getElementById('pos-total');

  if (elSubtotal) elSubtotal.textContent = `$${Number(subtotal).toLocaleString('es-CO')}`;
  if (elImpuesto) elImpuesto.textContent = `$0`;
  if (elTotal) elTotal.textContent = `$${Number(subtotal).toLocaleString('es-CO')}`;
}

window.procesarVenta = async function() {
  if (carrito.length === 0) {
    alert('Debe agregar al menos un producto al carrito');
    return;
  }

  if (!sesionCajaActual) {
    alert('La caja está cerrada. Abra caja antes de registrar ventas.');
    return;
  }

  const radioSeleccionado = document.querySelector('#sec-facturacion input[name="pay"]:checked');
  const idMedioPago = radioSeleccionado ? parseInt(radioSeleccionado.value) : 1;

  let totalVenta = 0;
  carrito.forEach(i => totalVenta += (i.cantidad * i.precio_unitario));

  try {
    const respuesta = await fetch('/api/ventas', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        productos: carrito,
        id_medio_pago: idMedioPago,
        subtotal: totalVenta,
        impuesto: 0,
        total: totalVenta,
        monto_recibido: totalVenta
      })
    });

    const data = await respuesta.json();
    if (!respuesta.ok) {
      alert(data.mensaje || 'Error al procesar la venta');
      return;
    }

    alert(`¡Venta realizada con éxito!\nFactura: ${data.numero_factura}\nTotal: $${Number(data.total).toLocaleString('es-CO')}`);
    
    carrito = [];
    await cargarProductos();
    await actualizarEstadoCaja();
    await cargarHistorialVentas();
    await cargarMetricasDashboard();
    window.renderCatalogoPOS();
  } catch (error) {
    console.error('Error al facturar:', error);
    alert('Error de conexión al registrar la venta');
  }
};

// ==========================================
// 6. GESTIÓN DE CAJA
// ==========================================
async function actualizarEstadoCaja() {
  const badgeCaja = document.querySelector('.topbar-status .status-badge');
  try {
    const res = await fetch('/api/caja/estado', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();

    if (data.cajaAbierta) {
      sesionCajaActual = data.sesion;
      if (badgeCaja) {
        badgeCaja.className = 'status-badge';
        badgeCaja.style.background = '#e8f5e9';
        badgeCaja.style.color = '#2e7d32';
        badgeCaja.innerHTML = '<i class="fa-solid fa-lock-open"></i> Caja Abierta';
      }
      pintarDatosCaja(data.sesion);
    } else {
      sesionCajaActual = null;
      if (badgeCaja) {
        badgeCaja.className = 'status-badge';
        badgeCaja.style.background = '#ffebee';
        badgeCaja.style.color = '#c62828';
        badgeCaja.innerHTML = '<i class="fa-solid fa-lock"></i> Caja Cerrada';
      }
      pintarCajaCerrada();
    }
  } catch (err) {
    console.error('Error al actualizar estado de caja:', err);
  }
}

function pintarDatosCaja(sesion) {
  const cardResumen = document.querySelector('#sec-caja .grid-2 > div:first-child .card');
  if (!cardResumen) return;

  cardResumen.innerHTML = `
    <div class="card-title"><i class="fa-solid fa-calculator"></i> Resumen del Turno (Caja #${sesion.id_sesion})</div>
    <div class="summary-row"><span>Saldo Inicial (Base):</span> <strong>$${Number(sesion.monto_apertura).toLocaleString('es-CO')}</strong></div>
    <div class="summary-row"><span>Ventas Efectivo:</span> <strong>$${Number(sesion.ventas_efectivo).toLocaleString('es-CO')}</strong></div>
    <div class="summary-row"><span>Ventas Nequi:</span> <strong>$${Number(sesion.ventas_nequi).toLocaleString('es-CO')}</strong></div>
    <div class="summary-row"><span>Ventas Daviplata:</span> <strong>$${Number(sesion.ventas_daviplata).toLocaleString('es-CO')}</strong></div>
    <div class="summary-row"><span>Otros Ingresos:</span> <strong>+$${Number(sesion.ingresos_extra).toLocaleString('es-CO')}</strong></div>
    <div class="summary-row"><span>Salidas / Egresos:</span> <strong style="color:var(--red-danger);">-$${Number(sesion.egresos).toLocaleString('es-CO')}</strong></div>
    <div class="summary-row total">
      <span>Esperado en Caja (Efectivo):</span>
      <span style="color:var(--bg-brown);">$${Number(sesion.efectivo_esperado).toLocaleString('es-CO')}</span>
    </div>
  `;
}

function pintarCajaCerrada() {
  const cardResumen = document.querySelector('#sec-caja .grid-2 > div:first-child .card');
  if (!cardResumen) return;

  cardResumen.innerHTML = `
    <div class="card-title"><i class="fa-solid fa-calculator"></i> Caja Cerrada</div>
    <p style="color:var(--text-muted); font-size:14px;">No hay una caja abierta actualmente. Ingrese el saldo base para iniciar un nuevo turno.</p>
    <div class="form-group">
      <label class="form-label">Monto de apertura (Base en Efectivo) *</label>
      <input type="number" id="input-monto-apertura" class="form-control" placeholder="Ej: 200000">
    </div>
    <button class="btn btn-primary btn-block" onclick="ejecutarAperturaCaja()">
      <i class="fa-solid fa-lock-open"></i> Abrir Caja
    </button>
  `;
}

window.ejecutarAperturaCaja = async function() {
  const input = document.getElementById('input-monto-apertura');
  const monto = parseFloat(input ? input.value : 0);

  if (isNaN(monto) || monto < 0) {
    alert('Por favor ingrese un monto inicial válido.');
    return;
  }

  try {
    const res = await fetch('/api/caja/apertura', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ monto_apertura: monto })
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.mensaje || 'Error al abrir caja');
      return;
    }
    alert('Caja abierta exitosamente.');
    actualizarEstadoCaja();
    cargarMetricasDashboard();
  } catch (err) {
    alert('Error al conectar con el servidor.');
  }
};

window.ejecutarCierreCaja = async function() {
  if (!sesionCajaActual) {
    alert('No hay una caja abierta para cerrar.');
    return;
  }

  const inputFisico = document.querySelector('#sec-caja input[type="number"]');
  const inputObs = document.querySelector('#sec-caja textarea');
  const montoFisico = parseFloat(inputFisico ? inputFisico.value : 0);

  if (isNaN(montoFisico) || montoFisico < 0) {
    alert('Debe ingresar el valor del conteo físico en efectivo.');
    return;
  }

  if (!confirm('¿Confirma el cierre y arqueo de la caja actual?')) return;

  try {
    const res = await fetch('/api/caja/cierre', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        id_sesion: sesionCajaActual.id_sesion,
        monto_cierre_real: montoFisico,
        observaciones: inputObs ? inputObs.value : ''
      })
    });

    const data = await res.json();
    if (!res.ok) {
      alert(data.mensaje || 'Error al cerrar caja');
      return;
    }

    const dif = data.resumen.diferencia;
    const msgDif = dif === 0 ? 'Caja cuadrada exactamente.' : (dif > 0 ? `Sobrante de: $${dif}` : `Faltante de: $${Math.abs(dif)}`);
    alert(`Caja cerrada exitosamente.\n${msgDif}`);
    actualizarEstadoCaja();
    cargarMetricasDashboard();
  } catch (err) {
    alert('Error al cerrar la caja');
  }
};

// ==========================================
// 7. HISTORIAL DE VENTAS
// ==========================================
async function cargarHistorialVentas() {
  const tbody = document.querySelector('#sec-reportes tbody');
  if (!tbody) return;

  try {
    const res = await fetch('/api/ventas/historial', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const ventas = await res.json();

    tbody.innerHTML = '';
    if (ventas.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted);">Sin ventas registradas.</td></tr>`;
      return;
    }

    ventas.forEach(v => {
      const fecha = new Date(v.fecha_venta).toLocaleString('es-CO', {
        dateStyle: 'short',
        timeStyle: 'short'
      });
      const badge = v.estado === 'COMPLETADA' 
        ? `<span class="badge badge-success">Finalizada</span>` 
        : `<span class="badge badge-danger">Anulada</span>`;

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>#${v.numero_factura}</strong></td>
        <td>${fecha}</td>
        <td>${v.cajero}</td>
        <td>${v.medio_pago || 'Efectivo'}</td>
        <td>$${Number(v.total).toLocaleString('es-CO')}</td>
        <td>${badge}</td>
        <td>
          <button class="btn btn-secondary" style="padding: 4px 8px;" onclick="window.print()"><i class="fa-solid fa-print"></i></button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error('Error al cargar historial de ventas:', err);
  }
}

// ==========================================
// 8. MODAL Y GESTIÓN DE NUEVO PRODUCTO
// ==========================================
window.abrirModalProducto = async function() {
  const modal = document.getElementById('modal-producto');
  const selectCat = document.getElementById('prod-categoria');
  if (!modal) return;

  try {
    const res = await fetch('/api/productos/categorias', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.ok) {
      const categorias = await res.json();
      selectCat.innerHTML = '<option value="">Seleccione categoría...</option>';
      categorias.forEach(cat => {
        selectCat.innerHTML += `<option value="${cat.id_categoria}">${cat.nombre}</option>`;
      });
    }
  } catch (err) {
    console.error('Error cargando categorías:', err);
  }

  modal.style.display = 'flex';
};

window.cerrarModalProducto = function() {
  const modal = document.getElementById('modal-producto');
  if (modal) {
    modal.style.display = 'none';
    const form = document.getElementById('form-nuevo-producto');
    if (form) form.reset();
  }
};

window.guardarNuevoProducto = async function(e) {
  e.preventDefault();

  const id_categoria = document.getElementById('prod-categoria').value;
  const codigo_barras = document.getElementById('prod-sku').value.trim();
  const nombre = document.getElementById('prod-nombre').value.trim();
  const precio_venta = parseFloat(document.getElementById('prod-precio').value) || 0;
  const costo = parseFloat(document.getElementById('prod-costo').value) || 0;
  const stock_actual = parseFloat(document.getElementById('prod-stock').value) || 0;
  const stock_minimo = parseFloat(document.getElementById('prod-stock-min').value) || 5;

  if (!id_categoria || !nombre || precio_venta <= 0) {
    alert('Complete los campos obligatorios y un precio válido.');
    return;
  }

  try {
    const res = await fetch('/api/productos', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        id_categoria,
        codigo_barras,
        nombre,
        precio_venta,
        costo,
        stock_actual,
        stock_minimo
      })
    });

    const data = await res.json();

    if (!res.ok) {
      alert(data.mensaje || 'Error al guardar el producto');
      return;
    }

    alert('Producto registrado exitosamente.');
    cerrarModalProducto();

    await cargarProductos();
    await cargarMetricasDashboard();
  } catch (error) {
    console.error('Error guardando producto:', error);
    alert('Error de conexión al guardar el producto.');
  }
};

// ==========================================
// 9. GESTIÓN DE USUARIOS
// ==========================================
window.cargarUsuarios = async function() {
  const tbody = document.getElementById('tabla-usuarios-body');
  if (!tbody) return;

  try {
    const res = await fetch('/api/usuarios', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) return;

    const usuarios = await res.json();
    tbody.innerHTML = '';

    usuarios.forEach(u => {
      const badgeRol = u.rol === 'Administrador' ? 'badge-info' : 'badge-warning';
      const badgeEstado = u.estado ? '<span class="badge badge-success">Activo</span>' : '<span class="badge badge-danger">Inactivo</span>';

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${u.nombre_completo}</strong><br><small style="color:var(--text-muted);">${u.username}</small></td>
        <td><span class="badge ${badgeRol}">${u.rol}</span></td>
        <td>${badgeEstado}</td>
        <td>
          <button type="button" class="btn btn-secondary" style="padding: 4px 8px;" onclick="prepararEdicionUsuario(${u.id_usuario}, '${u.nombre_completo}', '${u.username}', ${u.id_rol})">
            <i class="fa-solid fa-pen"></i>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error('Error al listar usuarios:', err);
  }
};

window.limpiarFormularioUsuario = function() {
  const idEl = document.getElementById('usr-id');
  const nomEl = document.getElementById('usr-nombre');
  const emEl = document.getElementById('usr-email');
  const pwdEl = document.getElementById('usr-password');
  const rolEl = document.getElementById('usr-rol');
  const pwdHelp = document.getElementById('pwd-help');
  const titleEl = document.getElementById('form-user-title');

  if (idEl) idEl.value = '';
  if (nomEl) nomEl.value = '';
  if (emEl) emEl.value = '';
  if (pwdEl) {
    pwdEl.value = '';
    pwdEl.required = true;
  }
  if (rolEl) rolEl.value = '';
  if (pwdHelp) pwdHelp.textContent = '*';
  if (titleEl) titleEl.innerHTML = '<i class="fa-solid fa-user-gear"></i> Registrar Usuario';
  if (nomEl) nomEl.focus();
};

window.prepararEdicionUsuario = function(id, nombre, email, idRol) {
  const idEl = document.getElementById('usr-id');
  const nomEl = document.getElementById('usr-nombre');
  const emEl = document.getElementById('usr-email');
  const pwdEl = document.getElementById('usr-password');
  const rolEl = document.getElementById('usr-rol');
  const pwdHelp = document.getElementById('pwd-help');
  const titleEl = document.getElementById('form-user-title');

  if (idEl) idEl.value = id;
  if (nomEl) nomEl.value = nombre;
  if (emEl) emEl.value = email;
  if (pwdEl) {
    pwdEl.value = '';
    pwdEl.required = false;
  }
  if (pwdHelp) pwdHelp.textContent = '(dejar vacío para conservar actual)';
  if (rolEl) rolEl.value = idRol;
  if (titleEl) titleEl.innerHTML = '<i class="fa-solid fa-user-pen"></i> Editar Usuario';
  if (nomEl) nomEl.focus();
};

window.guardarUsuario = async function(e) {
  e.preventDefault();

  const idUsuario = document.getElementById('usr-id').value;
  const nombre = document.getElementById('usr-nombre').value.trim();
  const username = document.getElementById('usr-email').value.trim();
  const password = document.getElementById('usr-password').value;
  const id_rol = document.getElementById('usr-rol').value;

  const url = idUsuario ? `/api/usuarios/${idUsuario}` : '/api/usuarios';
  const method = idUsuario ? 'PUT' : 'POST';

  const bodyData = {
    nombre_completo: nombre,
    username,
    id_rol
  };
  if (password) bodyData.password = password;

  try {
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(bodyData)
    });

    const data = await res.json();
    if (!res.ok) {
      alert(data.mensaje || 'Error al procesar el usuario');
      return;
    }

    alert(idUsuario ? 'Usuario actualizado con éxito' : 'Usuario registrado con éxito');
    limpiarFormularioUsuario();
    cargarUsuarios();
  } catch (err) {
    console.error('Error al guardar usuario:', err);
    alert('Error de conexión al guardar usuario.');
  }
};

// ==========================================
// 10. INICIALIZACIÓN
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  if (usuarioSesion && usuarioSesion.nombre) {
    const userProfile = document.querySelector('.user-profile span');
    const userAvatar = document.querySelector('.user-avatar');
    if (userProfile) userProfile.textContent = usuarioSesion.nombre;
    if (userAvatar) userAvatar.textContent = usuarioSesion.nombre.charAt(0).toUpperCase();
  }

  const logoutBtn = document.querySelector('.logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      localStorage.removeItem('suriaves_token');
      localStorage.removeItem('suriaves_user');
      window.location.href = '/login.html';
    });
  }

  const btnCierre = document.querySelector('#sec-caja button.btn-secondary');
  if (btnCierre) {
    btnCierre.addEventListener('click', window.ejecutarCierreCaja);
  }

  // Carga inicial de datos
  cargarMetricasDashboard();
  cargarUsuarios();
  cargarProductos();
  actualizarEstadoCaja();
  cargarHistorialVentas();
});